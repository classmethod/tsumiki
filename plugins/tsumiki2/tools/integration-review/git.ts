/**
 * git の呼び出し。**元のリポジトリの作業ツリー・ブランチ・index を変えない操作だけ**を置く。
 * 試しマージは一時 worktree の中で行い、終われば必ず消す(`withTrialMerge`)。
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** hooks を動かさず、識別子が未設定でも動くように付ける設定。 */
const SAFE = [
  "-c", "core.hooksPath=/dev/null",
  "-c", "user.name=integration-review",
  "-c", "user.email=integration-review@localhost",
  "-c", "commit.gpgsign=false",
];

export class GitError extends Error {}

export function git(cwd: string, ...args: string[]): string {
  return gitRaw(cwd, ...args).toString("utf8").replace(/\n+$/, "");
}

export function gitRaw(cwd: string, ...args: string[]): Buffer {
  const r = spawnSync("git", [...SAFE, ...args], { cwd, maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new GitError(`git ${args.join(" ")} failed: ${(r.stderr?.toString("utf8") ?? "").trim()}`);
  }
  return r.stdout;
}

/** 終了コードも返す版(merge のように失敗が想定内のもの)。 */
export function gitTry(cwd: string, ...args: string[]): { code: number; stdout: string; stderr: string } {
  const r = spawnSync("git", [...SAFE, ...args], { cwd, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

export function repoTop(path: string): string {
  return git(path, "rev-parse", "--show-toplevel");
}

/** ref をコミットの SHA に解決する。解決できなければ ref 名を含むエラー。 */
export function resolveCommit(repo: string, ref: string): string {
  const r = gitTry(repo, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  if (r.code !== 0) throw new GitError(`cannot resolve ref: ${ref}`);
  return r.stdout.trim();
}

export function remotes(repo: string): string[] {
  return git(repo, "remote").split("\n").map((x) => x.trim()).filter(Boolean);
}

/** ref を指す SHA。無ければ null(エラーにしない)。 */
export function tryResolve(repo: string, ref: string): string | null {
  const r = gitTry(repo, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  return r.code === 0 ? r.stdout.trim() : null;
}

/**
 * base をどのリモートのどのブランチから取ってくれば最新になるかを決める。
 * - `origin/main`・`refs/remotes/origin/main` のようなリモート追跡ブランチなら、そのリモートとブランチ
 * - ローカルのブランチ名(`main`)で、同名のリモート追跡ブランチがあれば、そのリモート(origin を優先)
 * - それ以外(SHA やタグ、追跡の無いブランチ)は null
 */
export function fetchTarget(repo: string, base: string): { remote: string; branch: string; local: boolean } | null {
  const rs = remotes(repo);
  const ref = base.startsWith("refs/remotes/") ? base.slice("refs/remotes/".length) : base;
  for (const r of rs) {
    if (ref.startsWith(`${r}/`) && ref.length > r.length + 1) return { remote: r, branch: ref.slice(r.length + 1), local: false };
  }
  const branch = base.startsWith("refs/heads/") ? base.slice("refs/heads/".length) : base;
  if (tryResolve(repo, `refs/heads/${branch}`) === null) return null;
  const ordered = rs.includes("origin") ? ["origin", ...rs.filter((r) => r !== "origin")] : rs;
  for (const r of ordered) {
    if (tryResolve(repo, `refs/remotes/${r}/${branch}`) !== null) return { remote: r, branch, local: true };
  }
  return null;
}

/**
 * リモート追跡ブランチ `refs/remotes/<remote>/<branch>` だけを更新する。作業ツリー・ローカルのブランチ・index は変えない。
 * 失敗したら GitError(古い ref のまま黙って比べないため)。
 */
export function fetchBranch(repo: string, remote: string, branch: string): { before: string | null; after: string } {
  const tracking = `refs/remotes/${remote}/${branch}`;
  const before = tryResolve(repo, tracking);
  const r = gitTry(repo, "fetch", "--quiet", "--no-tags", remote, `+refs/heads/${branch}:${tracking}`);
  if (r.code !== 0) {
    throw new GitError(
      `git fetch ${remote} ${branch} failed: ${r.stderr.trim()}\n` +
      `古い ${remote}/${branch} のまま比べると、他の作業で main に入った内容を見落とすので止めた。` +
      `オフラインなどで承知の上で比べるなら --no-fetch を付ける(結果に警告が付く)`,
    );
  }
  return { before, after: resolveCommit(repo, tracking) };
}

/** 作業ツリーか index に、追跡中のファイルの未コミットの変更があるか。 */
export function isDirty(repo: string): boolean {
  return git(repo, "status", "--porcelain", "--untracked-files=no") !== "";
}

/** 既定の base: `git remote` が空でなければ `origin/main`、空なら `main`。 */
export function defaultBase(repo: string): string {
  return git(repo, "remote").trim() === "" ? "main" : "origin/main";
}

export function parents(repo: string, sha: string): string[] {
  return git(repo, "rev-list", "--parents", "-n", "1", sha).split(/\s+/).slice(1);
}

export function mergeBase(repo: string, a: string, b: string): string {
  const r = gitTry(repo, "merge-base", a, b);
  if (r.code !== 0) throw new GitError(`no merge-base between ${a} and ${b}`);
  return r.stdout.trim();
}

export interface Change {
  /** A / M / D / R / C / T など(`git diff --name-status` の先頭 1 文字)。 */
  status: string;
  path: string;
  oldPath?: string;
}

/** from..to の変更(`git diff --name-status -M`)。 */
export function changes(repo: string, from: string, to: string): Change[] {
  const out = git(repo, "diff", "--name-status", "-M", "-z", from, to);
  const parts = out.split("\0").filter((x) => x !== "");
  const res: Change[] = [];
  for (let i = 0; i < parts.length; ) {
    const st = parts[i++]!;
    const status = st.charAt(0);
    if (status === "R" || status === "C") {
      const oldPath = parts[i++]!;
      const path = parts[i++]!;
      res.push({ status, path, oldPath });
    } else {
      res.push({ status, path: parts[i++]! });
    }
  }
  return res;
}

/** ref の木から、指定パス(ディレクトリ)の下だけを dest へ書き出す。無いパスは飛ばす。 */
export function exportPaths(repo: string, ref: string, paths: string[], dest: string): void {
  mkdirSync(dest, { recursive: true });
  const present = paths.filter((p) => git(repo, "ls-tree", "--name-only", ref, "--", p) !== "");
  if (present.length === 0) return;
  const tar = gitRaw(repo, "archive", "--format=tar", ref, "--", ...present);
  execFileSync("tar", ["-x", "-f", "-", "-C", dest], { input: tar, maxBuffer: 512 * 1024 * 1024 });
}

/** `git show <ref>:<path>` の中身。無ければ null。 */
export function showFile(repo: string, ref: string, path: string): string | null {
  const r = gitTry(repo, "show", `${ref}:${path}`);
  return r.code === 0 ? r.stdout : null;
}

export function makeTmp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/**
 * base を一時 worktree に detach で出し、head を `--no-commit --no-ff` で試しマージして fn を呼ぶ。
 * fn の成否にかかわらず worktree を `--force` で消し、`git worktree prune` する。
 */
export function withTrialMerge<T>(
  repo: string, baseSha: string, headSha: string,
  fn: (dir: string, conflicts: string[]) => T,
): T {
  const parent = makeTmp("integration-review-wt-");
  const dir = join(parent, "tree");
  let added = false;
  try {
    git(repo, "worktree", "add", "--detach", "--quiet", dir, baseSha);
    added = true;
    const m = gitTry(dir, "merge", "--no-commit", "--no-ff", "--quiet", headSha);
    const conflicts = git(dir, "diff", "--name-only", "--diff-filter=U").split("\n").filter((x) => x !== "");
    if (m.code !== 0 && conflicts.length === 0) {
      throw new GitError(`trial merge failed: ${(m.stderr || m.stdout).trim()}`);
    }
    return fn(dir, [...new Set(conflicts)].sort());
  } finally {
    if (added) {
      gitTry(dir, "merge", "--abort");
      gitTry(repo, "worktree", "remove", "--force", dir);
    }
    rmSync(parent, { recursive: true, force: true });
    gitTry(repo, "worktree", "prune");
  }
}
