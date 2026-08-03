import * as path from "path";
import {
  commands,
  env,
  Event,
  EventEmitter,
  TextEditor,
  ThemeIcon,
  TreeDataProvider,
  TreeItem,
  TreeItemCollapsibleState,
  TreeView,
  Uri,
  window
} from "vscode";
import { contentUri, sideName } from "./contentProvider";
import {
  getLogLength,
  ISvnFileInfo,
  ISvnLogEntry,
  ISvnPathChange,
  svnInfo,
  svnLogFile
} from "./svn";

export type Node =
  | { type: "commit"; entry: ISvnLogEntry }
  | { type: "path"; change: ISvnPathChange; entry: ISvnLogEntry }
  | { type: "more" }
  | { type: "message"; label: string };

interface ICurrentFile {
  fsPath: string;
  cwd: string;
  info: ISvnFileInfo;
}

function actionIcon(action: string): ThemeIcon {
  switch (action) {
    case "A":
      return new ThemeIcon("diff-added");
    case "D":
      return new ThemeIcon("diff-removed");
    case "R":
      return new ThemeIcon("diff-renamed");
    default:
      return new ThemeIcon("diff-modified");
  }
}

function commitLabel(entry: ISvnLogEntry): string {
  const first = entry.msg.split(/\r?\n/, 1)[0].trim();
  return first || "<empty message>";
}

function commitDescription(entry: ISvnLogEntry): string {
  const date = entry.date ? entry.date.slice(0, 10) : "";
  return `r${entry.revision} · ${date} · ${entry.author}`;
}

export class HistoryProvider implements TreeDataProvider<Node> {
  private _onDidChangeTreeData = new EventEmitter<Node | undefined>();
  public readonly onDidChangeTreeData: Event<Node | undefined> =
    this._onDidChangeTreeData.event;

  private current?: ICurrentFile;
  private entries: ISvnLogEntry[] = [];
  private complete = false;
  private loading = false;
  private treeView?: TreeView<Node>;

  public attach(view: TreeView<Node>) {
    this.treeView = view;
  }

  // ---------- 트리 ----------

  public getTreeItem(node: Node): TreeItem {
    if (node.type === "commit") {
      const ti = new TreeItem(
        commitLabel(node.entry),
        node.entry.paths.length
          ? TreeItemCollapsibleState.Collapsed
          : TreeItemCollapsibleState.None
      );
      ti.id = `r${node.entry.revision}`;
      ti.description = commitDescription(node.entry);
      ti.tooltip = `Revision: ${node.entry.revision}\nAuthor: ${node.entry.author}\nDate: ${node.entry.date}\n\n${node.entry.msg}`;
      ti.iconPath = new ThemeIcon("git-commit");
      ti.contextValue = "commit";
      ti.command = {
        command: "svnHistory.openDiff",
        title: "Open diff",
        arguments: [node]
      };
      return ti;
    }
    if (node.type === "path") {
      const p = node.change.path;
      const ti = new TreeItem(path.posix.basename(p));
      ti.id = `r${node.entry.revision}:${p}`;
      ti.description = `${node.change.action}  ${path.posix.dirname(p)}`;
      ti.tooltip = `${node.change.action} ${p}`;
      ti.iconPath = actionIcon(node.change.action);
      ti.command = {
        command: "svnHistory.openFileDiff",
        title: "Open diff",
        arguments: [node]
      };
      return ti;
    }
    if (node.type === "more") {
      const ti = new TreeItem(`Load ${getLogLength()} more revisions`);
      ti.iconPath = new ThemeIcon("unfold");
      ti.command = {
        command: "svnHistory.loadMore",
        title: "Load more"
      };
      return ti;
    }
    return new TreeItem(node.label);
  }

  public async getChildren(node?: Node): Promise<Node[]> {
    if (node === undefined) {
      if (!this.current) {
        return [
          { type: "message", label: "Open an SVN-versioned file in the editor" }
        ];
      }
      if (this.current.info.isNewFile) {
        return [
          { type: "message", label: "New file — no committed revision yet" }
        ];
      }
      if (this.entries.length === 0 && !this.complete) {
        await this.fetchMore();
      }
      const result: Node[] = this.entries.map(entry => ({
        type: "commit" as const,
        entry
      }));
      if (!this.complete) {
        result.push({ type: "more" });
      }
      return result;
    }
    if (node.type === "commit") {
      return [...node.entry.paths]
        .sort((a, b) => a.path.localeCompare(b.path))
        .map(change => ({
          type: "path" as const,
          change,
          entry: node.entry
        }));
    }
    return [];
  }

  // ---------- 상태 갱신 ----------

  public async editorChanged(te?: TextEditor) {
    if (!te || te.document.uri.scheme !== "file") {
      return; // diff 등 가상 문서로 포커스가 가도 기존 히스토리 유지
    }
    const fsPath = te.document.uri.fsPath;
    if (this.current && this.current.fsPath === fsPath) {
      return;
    }
    const cwd = path.dirname(fsPath);
    try {
      const info = await svnInfo(fsPath, cwd);
      this.current = { fsPath, cwd, info };
      this.entries = [];
      this.complete = false;
      if (this.treeView) {
        this.treeView.description = path.basename(fsPath);
      }
      this._onDidChangeTreeData.fire(undefined);
    } catch {
      // SVN 워킹카피가 아닌 파일이면 기존 상태 유지
    }
  }

  public refresh() {
    const active = window.activeTextEditor;
    if (active && active.document.uri.scheme === "file") {
      this.current = undefined; // 같은 파일이어도 강제 재조회
      void this.editorChanged(active);
    } else if (this.current) {
      // 활성 에디터가 없으면 마지막 파일 기준으로 재조회
      this.entries = [];
      this.complete = false;
      this._onDidChangeTreeData.fire(undefined);
    }
  }

  public async loadMore() {
    await this.fetchMore();
    this._onDidChangeTreeData.fire(undefined);
  }

  private async fetchMore() {
    if (!this.current || this.loading) {
      return;
    }
    this.loading = true;
    try {
      const limit = getLogLength();
      let fromRev: string | undefined;
      if (this.entries.length) {
        const last = this.entries[this.entries.length - 1];
        const prev = parseInt(last.revision, 10) - 1;
        if (prev < 1) {
          this.complete = true;
          return;
        }
        fromRev = String(prev);
      }
      const fetched = await svnLogFile(
        this.current.fsPath,
        this.current.cwd,
        limit,
        fromRev
      );
      this.entries.push(...fetched);
      if (
        fetched.length < limit ||
        (fetched.length > 0 &&
          fetched[fetched.length - 1].revision === "1")
      ) {
        this.complete = true;
      }
    } catch (e) {
      this.complete = true;
      window.showErrorMessage(
        "svn log failed: " + (e instanceof Error ? e.message : String(e))
      );
    } finally {
      this.loading = false;
    }
  }

  // ---------- diff ----------

  /** File History처럼: 현재 파일의 이전 리비전과 diff */
  public async openDiff(node: Node) {
    if (node.type !== "commit" || !this.current) {
      return;
    }
    const entry = node.entry;
    const idx = this.entries.indexOf(entry);
    let prev = idx >= 0 ? this.entries[idx + 1] : undefined;
    if (!prev && !this.complete) {
      await this.fetchMore();
      this._onDidChangeTreeData.fire(undefined);
      prev = this.entries[this.entries.indexOf(entry) + 1];
    }
    const { url } = this.current.info;
    const cwd = this.current.cwd;
    const name = path.basename(this.current.fsPath);
    const right = contentUri(sideName(name, entry.revision), {
      target: url,
      rev: entry.revision,
      cwd
    });
    if (!prev) {
      // 최초 리비전: 추가된 내용 전체를 빈 문서와 비교
      const left = contentUri(sideName(name, "0"), { cwd });
      return commands.executeCommand(
        "vscode.diff",
        left,
        right,
        `${name} (new : r${entry.revision})`,
        { preview: true }
      );
    }
    const left = contentUri(sideName(name, prev.revision), {
      target: url,
      rev: prev.revision,
      cwd
    });
    return commands.executeCommand(
      "vscode.diff",
      left,
      right,
      `${name} (r${prev.revision} : r${entry.revision})`,
      { preview: true }
    );
  }

  /** 선택 리비전과 현재 로컬 파일(워킹카피)의 diff */
  public async diffWithLocal(node: Node) {
    if (node.type !== "commit" || !this.current) {
      return;
    }
    const entry = node.entry;
    const { url } = this.current.info;
    const cwd = this.current.cwd;
    const name = path.basename(this.current.fsPath);
    const left = contentUri(sideName(name, entry.revision), {
      target: url,
      rev: entry.revision,
      cwd
    });
    const right = Uri.file(this.current.fsPath);
    return commands.executeCommand(
      "vscode.diff",
      left,
      right,
      `${name} (r${entry.revision} : local)`,
      { preview: true }
    );
  }

  /** 리비전 하위의 변경 파일: 그 리비전에서의 해당 파일 diff */
  public async openFileDiff(node: Node) {
    if (node.type !== "path" || !this.current) {
      return;
    }
    const { change, entry } = node;
    const url = this.current.info.repoRoot + encodeURI(change.path);
    const cwd = this.current.cwd;
    const rev = entry.revision;
    const prev = String(parseInt(rev, 10) - 1);
    const name = path.posix.basename(change.path);

    const emptySide = (revName: string) =>
      contentUri(sideName(name, revName), { cwd });

    let left: Uri;
    let right: Uri;
    if (change.action === "A") {
      left = emptySide("0");
      right = contentUri(sideName(name, rev), {
        target: url,
        rev,
        peg: rev,
        cwd
      });
    } else if (change.action === "D") {
      left = contentUri(sideName(name, prev), {
        target: url,
        rev: prev,
        peg: prev,
        cwd
      });
      right = emptySide(rev);
    } else {
      left = contentUri(sideName(name, prev), {
        target: url,
        rev: prev,
        peg: rev,
        cwd
      });
      right = contentUri(sideName(name, rev), {
        target: url,
        rev,
        peg: rev,
        cwd
      });
    }
    return commands.executeCommand(
      "vscode.diff",
      left,
      right,
      `${name} (r${prev} : r${rev})`,
      { preview: true }
    );
  }

  // ---------- 클립보드 ----------

  public async copyRevision(node: Node) {
    if (node.type === "commit") {
      await env.clipboard.writeText(node.entry.revision);
    }
  }

  public async copyMessage(node: Node) {
    if (node.type === "commit") {
      await env.clipboard.writeText(node.entry.msg);
    }
  }
}
