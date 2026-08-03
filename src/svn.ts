import { execFile } from "child_process";
import { workspace } from "vscode";
import { XMLParser } from "fast-xml-parser";

export interface ISvnPathChange {
  action: string;
  path: string;
}

export interface ISvnLogEntry {
  revision: string;
  author: string;
  date: string;
  msg: string;
  paths: ISvnPathChange[];
}

export interface ISvnFileInfo {
  /** 현재 파일의 리포지토리 URL */
  url: string;
  /** 리포지토리 루트 URL */
  repoRoot: string;
  /** add만 되고 아직 커밋되지 않은 신규 파일 여부 (svn log 불가) */
  isNewFile: boolean;
}

function config<T>(key: string, defaultValue: T): T {
  return workspace.getConfiguration("svnHistory").get<T>(key, defaultValue);
}

export function getLogLength(): number {
  const n = config("logLength", 50);
  return n > 0 ? n : 50;
}

export function getEncoding(): string {
  return config("encoding", "utf8");
}

export function execSvn(args: string[], cwd: string): Promise<Buffer> {
  const svnPath = config("svnPath", "svn");
  return new Promise((resolve, reject) => {
    execFile(
      svnPath,
      ["--non-interactive", ...args],
      { cwd, maxBuffer: 100 * 1024 * 1024, encoding: "buffer" },
      (err, stdout) => {
        if (err) {
          reject(err);
        } else {
          resolve(stdout as unknown as Buffer);
        }
      }
    );
  });
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false
});

function asArray<T>(x: T | T[] | undefined): T[] {
  if (x === undefined) {
    return [];
  }
  return Array.isArray(x) ? x : [x];
}

export async function svnInfo(
  fsPath: string,
  cwd: string
): Promise<ISvnFileInfo> {
  const out = await execSvn(["info", "--xml", fsPath], cwd);
  const xml = parser.parse(out.toString("utf8"));
  const entry = xml.info.entry;
  const wcInfo = entry["wc-info"];
  return {
    url: String(entry.url),
    repoRoot: String(entry.repository.root),
    isNewFile: wcInfo !== undefined && String(wcInfo.schedule) === "add"
  };
}

/**
 * 파일 히스토리 조회. -v 이므로 각 리비전의 전체 변경 파일 목록이 함께 온다.
 * fromRev 지정 시 그 리비전부터 과거 방향으로 조회(페이징).
 */
export async function svnLogFile(
  fsPath: string,
  cwd: string,
  limit: number,
  fromRev?: string
): Promise<ISvnLogEntry[]> {
  const args = ["log", "--xml", "-v", "-l", String(limit)];
  if (fromRev !== undefined) {
    args.push("-r", `${fromRev}:1`);
  }
  args.push(fsPath);
  const out = await execSvn(args, cwd);
  const xml = parser.parse(out.toString("utf8"));
  if (!xml.log) {
    return [];
  }
  return asArray<any>(xml.log.logentry).map(e => ({
    revision: String(e["@_revision"]),
    author: e.author !== undefined ? String(e.author) : "",
    date: e.date !== undefined ? String(e.date) : "",
    msg: e.msg !== undefined ? String(e.msg) : "",
    paths: asArray<any>(e.paths ? e.paths.path : undefined).map(p => ({
      action: String(p["@_action"] || ""),
      path: String(p["#text"] || "")
    }))
  }));
}
