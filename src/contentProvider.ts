import * as path from "path";
import { TextDocumentContentProvider, Uri } from "vscode";
import * as iconv from "iconv-lite";
import { execSvn, getEncoding } from "./svn";

export const SCHEME = "svn-history";

export interface IContentQuery {
  /** 리포지토리 URL (없으면 빈 문서) */
  target?: string;
  /** operative revision */
  rev?: string;
  /** peg revision (생략 시 HEAD 기준으로 추적) */
  peg?: string;
  cwd: string;
}

export function contentUri(name: string, q: IContentQuery): Uri {
  return Uri.from({
    scheme: SCHEME,
    path: "/" + name,
    query: JSON.stringify(q)
  });
}

export class SvnContentProvider implements TextDocumentContentProvider {
  public async provideTextDocumentContent(uri: Uri): Promise<string> {
    const q = JSON.parse(uri.query) as IContentQuery;
    if (!q.target || !q.rev) {
      return "";
    }
    const target = q.peg !== undefined ? `${q.target}@${q.peg}` : q.target;
    try {
      const buf = await execSvn(["cat", "-r", q.rev, target], q.cwd);
      return iconv.decode(buf, getEncoding());
    } catch {
      // 해당 리비전에 파일이 없는 경우(추가/삭제 등) 빈 문서로 처리
      return "";
    }
  }
}

/** diff 한쪽 편의 표시용 파일명 (r123 등 리비전 포함) */
export function sideName(filePath: string, rev: string): string {
  const base = path.posix.basename(filePath.replace(/\\/g, "/"));
  return `${base}@r${rev}`;
}
