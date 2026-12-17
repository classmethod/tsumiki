/**
 * テスト用の道具: 一時ディレクトリに合成データだけの git リポジトリを作る。
 * 実プロジェクトの docs は読まない・写さない。
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const dirs: string[] = [];

export function tmp(prefix: string): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(d);
  return d;
}

export function cleanupTmp(): void {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
}

export function git(cwd: string, ...args: string[]): string {
  const r = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args],
    { cwd, encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

export function put(root: string, rel: string, body: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), body);
}

export interface DocOpts {
  title?: string;
  status?: string;
  superseded_by?: string[];
  amended_by?: string[];
  supersedes?: string[];
  topic: string[];
  summary?: string;
  from?: string;
  body?: string;
}

const list = (xs: string[] | undefined) => `[${(xs ?? []).join(", ")}]`;

function doc(key: string, id: string, o: DocOpts): string {
  return [
    "---",
    `${key}: ${id}`,
    `title: ${o.title ?? `題 ${id}`}`,
    `status: ${o.status ?? "accepted"}`,
    `superseded_by: ${list(o.superseded_by)}`,
    `amended_by: ${list(o.amended_by)}`,
    `supersedes: ${list(o.supersedes)}`,
    `topic: ${list(o.topic)}`,
    `summary: ${o.summary ?? `要約 ${id}`}`,
    `from: ${o.from ?? "ai"}`,
    "---",
    `# ${o.title ?? id}`,
    "",
    o.body ?? "本文。",
    "",
  ].join("\n");
}

/** ADR の本文(`docs/adr/<id>.md` に置く)。 */
export const adr = (id: string, o: DocOpts): string => doc("adr", id, o);
/** 仕様の本文(`docs/spec/<kind>/<kind>-<id>.md` に置く)。 */
export const spec = (kind: string, id: string, o: DocOpts): string => doc(kind, id, o);

/**
 * main に ADR 2 件(alpha: storage、beta: view)とコード 2 ファイルを置いた初期リポジトリ。
 * feature ブランチを main から切った状態で、main を checkout して返す。
 */
export function makeRepo(): string {
  const repo = tmp("irv-repo-");
  git(repo, "init", "-q", "-b", "main");
  put(repo, "docs/adr/20261001-alpha.md", adr("20261001-alpha", { topic: ["storage"] }));
  put(repo, "docs/adr/20261002-beta.md", adr("20261002-beta", { topic: ["view"] }));
  put(repo, "src/app/a.ts", "export const a = 1;\n");
  put(repo, "src/app/b.ts", "export const b = 1;\n");
  put(repo, "lib/util/u.ts", "export const u = 1;\n");
  put(repo, "README.md", "合成データのリポジトリ\n");
  commitAll(repo, "init");
  git(repo, "branch", "feature");
  return repo;
}

export function commitAll(repo: string, msg: string): string {
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", msg);
  return git(repo, "rev-parse", "HEAD");
}

/** branch を checkout して files を書き、コミットする。 */
export function onBranch(repo: string, branch: string, files: Record<string, string>, msg = `edit ${branch}`): string {
  git(repo, "checkout", "-q", branch);
  for (const [rel, body] of Object.entries(files)) put(repo, rel, body);
  return commitAll(repo, msg);
}

/** 元のリポジトリの状態(HEAD・ブランチ・index・作業ツリー・worktree・ブランチ一覧)。 */
export function snapshot(repo: string): Record<string, string> {
  return {
    head: git(repo, "rev-parse", "HEAD"),
    branch: git(repo, "symbolic-ref", "-q", "HEAD"),
    index: git(repo, "ls-files", "-s"),
    status: git(repo, "status", "--porcelain"),
    worktrees: git(repo, "worktree", "list", "--porcelain"),
    // fetch が動かすのはリモート追跡の ref(refs/remotes/)だけなので、それ以外を比べる
    branches: git(repo, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/tags"),
  };
}

/** bare のリモート(origin)を作って main を push し、別の clone から main を進める道具。 */
export function withRemote(repo: string): { remote: string; advance: (files: Record<string, string>) => string } {
  const remote = tmp("irv-remote-");
  git(remote, "init", "-q", "--bare");
  git(repo, "remote", "add", "origin", remote);
  git(repo, "push", "-q", "origin", "main");
  git(repo, "fetch", "-q", "origin");
  const other = tmp("irv-other-");
  git(other, "clone", "-q", remote, ".");
  return {
    remote,
    advance: (files) => {
      for (const [rel, body] of Object.entries(files)) put(other, rel, body);
      git(other, "add", "-A");
      git(other, "commit", "-q", "-m", "other");
      git(other, "push", "-q", "origin", "main");
      return git(other, "rev-parse", "HEAD");
    },
  };
}
