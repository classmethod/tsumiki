/**
 * 統合の精査の機械処理(`scan`)。base 側(他の作業で main に入った内容)と head 側(今回のブランチ)を
 * merge-base から比べ、機械的な問題と「意味の精査候補」を集める。
 *
 * 元のリポジトリの作業ツリー・ブランチ・index は変えない。木の中身は `git archive` で一時ディレクトリに
 * 書き出して読み、試しマージは一時 worktree で行う(`git.ts` の `withTrialMerge`)。
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import {
  checkDocs, bodyLinks, comparableGroups, docKey, DOC_PATHS, loadDocs, readDoc,
  type Doc, type DocError,
} from "./docs";
import {
  changes, defaultBase, fetchBranch, fetchTarget, git, isDirty, remotes, exportPaths, GitError, makeTmp, mergeBase, parents, repoTop, resolveCommit, withTrialMerge,
  type Change,
} from "./git";

export interface ScanOptions {
  repo: string;
  base?: string;
  head?: string;
  merge?: string;
  /** true なら fetch しない(既定は fetch する)。 */
  noFetch?: boolean;
}

/** base の取得状況。`no-remote`: リモートが無い / `not-needed`: --merge / `not-applicable`: 追跡の無い ref / `skipped`: --no-fetch */
export type FetchInfo =
  | { remote: string; branch: string; before: string | null; after: string }
  | "no-remote" | "not-needed" | "not-applicable" | "skipped";

export interface DocSide {
  kind: string;
  id: string | null;
  file: string;
  title: string | null;
  status: string | null;
  summary: string | null;
  topic: string[];
}

export type ReviewReason = "topic-overlap" | "ref-retired-by-base" | "ref-retired-by-head";

export interface ReviewPair {
  reason: ReviewReason;
  /** 何が引っかかったか(重なった topic、または参照の仕方)。 */
  detail: string;
  topics: string[];
  head: DocSide;
  base: DocSide;
}

export interface RelationState {
  status: string | null;
  superseded_by: string[];
  amended_by: string[];
}

export interface DoubleSupersede {
  kind: string;
  id: string;
  file: string;
  mergeBase: RelationState;
  base: RelationState;
  head: RelationState;
}

export type CodeOverlap =
  | { type: "same-file"; path: string }
  | { type: "same-dir"; dir: string; base: string[]; head: string[] };

export interface ScanResult {
  ok: true;
  repo: string;
  base: string;
  head: string;
  baseSha: string;
  headSha: string;
  mergeBase: string;
  merge?: string;
  /** docErrors の出どころ: 試しマージの木 / マージコミットの木 / テキスト衝突のため未実施。 */
  docCheck: "trial-merge" | "merge-commit" | "skipped-conflicts";
  textConflicts: string[];
  docErrors: (DocError & { alsoInBase: boolean })[];
  bothModified: string[];
  doubleSupersede: DoubleSupersede[];
  reviewPairs: ReviewPair[];
  codeOverlap: CodeOverlap[];
  changes: { base: Change[]; head: Change[] };
  summary: Record<string, number>;
  /** textConflicts・docErrors・doubleSupersede が空なら true。reviewPairs は判定の対象であって失敗ではない。 */
  clean: boolean;
}

const RETIRED = new Set(["superseded", "rejected", "amended"]);
const SUPERSEDING = new Set(["superseded", "amended"]);

const side = (d: Doc): DocSide => ({
  kind: d.kind, id: d.id, file: d.path, title: d.title, status: d.status, summary: d.summary, topic: [...d.topic],
});
const rel = (d: Doc | undefined): RelationState => ({
  status: d?.status ?? null, superseded_by: [...(d?.superseded_by ?? [])], amended_by: [...(d?.amended_by ?? [])],
});

function byKey(docs: Doc[]): Map<string, Doc> {
  const m = new Map<string, Doc>();
  for (const d of docs) if (d.id !== null && !m.has(docKey(d))) m.set(docKey(d), d);
  return m;
}

/** merge-base から見て、その側が文書を superseded / amended にしたか(関係リストへの追加も含む)。 */
function supersededOnSide(mb: Doc, now: Doc | undefined): boolean {
  if (now === undefined) return false;
  if (now.status !== mb.status && now.status !== null && SUPERSEDING.has(now.status)) return true;
  const added = (k: "superseded_by" | "amended_by") => now[k].some((x) => !mb[k].includes(x));
  return added("superseded_by") || added("amended_by");
}

/** merge-base から見て、その側が文書を superseded / rejected / amended に変えたか。 */
function retiredOnSide(mb: Doc | undefined, now: Doc): boolean {
  return mb !== undefined && now.status !== mb.status && now.status !== null && RETIRED.has(now.status);
}

const touched = (cs: Change[]): Set<string> => new Set(cs.filter((c) => c.status !== "D").map((c) => c.path));

/** 上 2 階層のディレクトリ。ルート直下のファイルは null(重なりの対象にしない)。 */
export function dir2(path: string): string | null {
  const parts = path.split("/");
  if (parts.length < 2) return null;
  return parts.slice(0, Math.min(2, parts.length - 1)).join("/");
}

export function codeOverlap(base: Change[], head: Change[]): CodeOverlap[] {
  const code = (cs: Change[]) => [...new Set(cs.map((c) => c.path).filter((p) => !p.startsWith("docs/")))].sort();
  const b = code(base);
  const h = code(head);
  const same = b.filter((p) => h.includes(p));
  const out: CodeOverlap[] = same.map((path) => ({ type: "same-file", path }));
  const group = (ps: string[]) => {
    const m = new Map<string, string[]>();
    for (const p of ps) {
      const d = dir2(p);
      if (d !== null) m.set(d, [...(m.get(d) ?? []), p]);
    }
    return m;
  };
  const gb = group(b);
  const gh = group(h);
  for (const [dir, bs] of [...gb].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) {
    const hs = gh.get(dir);
    if (hs === undefined) continue;
    if ([...bs, ...hs].every((p) => same.includes(p))) continue;
    out.push({ type: "same-dir", dir, base: bs, head: hs });
  }
  return out;
}

/** 文書 d が参照するもの: 同じ種別の関係リストの ID と、本文のリンク先のパス。 */
function refsOf(d: Doc, root: string): { ids: Set<string>; paths: Set<string> } {
  return {
    ids: new Set([...d.supersedes, ...d.superseded_by, ...d.amended_by]),
    paths: new Set(bodyLinks(readDoc(root, d.path), d.path)),
  };
}

function refPairs(
  referrers: Doc[], referrerRoot: string, retired: Doc[],
): { referrer: Doc; target: Doc; detail: string }[] {
  const out: { referrer: Doc; target: Doc; detail: string }[] = [];
  for (const r of referrers) {
    const { ids, paths } = refsOf(r, referrerRoot);
    for (const t of retired) {
      if (r.path === t.path || (t.id !== null && docKey(r) === docKey(t))) continue;
      const how: string[] = [];
      if (r.kind === t.kind && t.id !== null && ids.has(t.id)) how.push("関係リスト");
      if (paths.has(t.path)) how.push("本文のリンク");
      if (how.length > 0) out.push({ referrer: r, target: t, detail: `${how.join("・")}で参照(参照先の status: ${t.status})` });
    }
  }
  return out;
}

export function reviewPairs(
  mbDocs: Doc[], baseDocs: Doc[], headDocs: Doc[], baseRoot: string, headRoot: string,
  baseChanges: Change[], headChanges: Change[],
): ReviewPair[] {
  const bt = touched(baseChanges);
  const ht = touched(headChanges);
  const baseChanged = baseDocs.filter((d) => bt.has(d.path));
  const headChanged = headDocs.filter((d) => ht.has(d.path));
  const mb = byKey(mbDocs);
  const pairs: ReviewPair[] = [];

  for (const h of headChanged) {
    for (const b of baseChanged) {
      if (!comparableGroups(h.group, b.group)) continue;
      if (h.path === b.path || (h.id !== null && docKey(h) === docKey(b))) continue;
      const bt2 = new Set(b.topic.map((t) => t.toLowerCase()));
      const topics = [...new Set(h.topic.filter((t) => bt2.has(t.toLowerCase())))];
      if (topics.length === 0) continue;
      pairs.push({ reason: "topic-overlap", detail: `topic が重なる: ${topics.join(", ")}`, topics, head: side(h), base: side(b) });
    }
  }

  const retiredBase = baseChanged.filter((d) => d.id !== null && retiredOnSide(mb.get(docKey(d)), d));
  for (const p of refPairs(headChanged, headRoot, retiredBase)) {
    pairs.push({ reason: "ref-retired-by-base", detail: p.detail, topics: [], head: side(p.referrer), base: side(p.target) });
  }
  const retiredHead = headChanged.filter((d) => d.id !== null && retiredOnSide(mb.get(docKey(d)), d));
  for (const p of refPairs(baseChanged, baseRoot, retiredHead)) {
    pairs.push({ reason: "ref-retired-by-head", detail: p.detail, topics: [], head: side(p.target), base: side(p.referrer) });
  }

  const seen = new Set<string>();
  return pairs.filter((p) => {
    const k = `${p.reason}|${p.head.file}|${p.base.file}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function doubleSupersede(mbDocs: Doc[], baseDocs: Doc[], headDocs: Doc[]): DoubleSupersede[] {
  const b = byKey(baseDocs);
  const h = byKey(headDocs);
  const out: DoubleSupersede[] = [];
  for (const m of mbDocs) {
    if (m.id === null) continue;
    const bd = b.get(docKey(m));
    const hd = h.get(docKey(m));
    if (!supersededOnSide(m, bd) || !supersededOnSide(m, hd)) continue;
    out.push({ kind: m.kind, id: m.id, file: m.path, mergeBase: rel(m), base: rel(bd), head: rel(hd) });
  }
  return out;
}

export function scan(opts: ScanOptions): ScanResult {
  const repo = repoTop(opts.repo);
  let baseLabel: string;
  let headLabel: string;
  let baseSha: string;
  let headSha: string;
  let mergeSha: string | undefined;
  let fetch: FetchInfo = "not-needed";
  const warnings: string[] = [];
  if (opts.merge !== undefined) {
    if (opts.base !== undefined || opts.head !== undefined) throw new GitError("--merge cannot be combined with --base / --head");
    mergeSha = resolveCommit(repo, opts.merge);
    const ps = parents(repo, mergeSha);
    if (ps.length !== 2) throw new GitError(`${opts.merge} is not a merge commit with exactly 2 parents (has ${ps.length})`);
    [baseSha, headSha] = ps as [string, string];
    baseLabel = `${opts.merge}^1`;
    headLabel = `${opts.merge}^2`;
  } else {
    baseLabel = opts.base ?? defaultBase(repo);
    headLabel = opts.head ?? "HEAD";
    const target = fetchTarget(repo, baseLabel);
    if (remotes(repo).length === 0) fetch = "no-remote";
    else if (opts.noFetch) {
      fetch = "skipped";
      warnings.push(
        `--no-fetch のため fetch していない。${target ? `${target.remote}/${target.branch}` : baseLabel} が古いと、` +
        "他の作業で main に入った内容を見落とす",
      );
    } else if (target === null) fetch = "not-applicable";
    else {
      fetch = { remote: target.remote, branch: target.branch, ...fetchBranch(repo, target.remote, target.branch) };
      if (target.local) {
        const tracking = `refs/remotes/${target.remote}/${target.branch}`;
        const behind = Number(git(repo, "rev-list", "--count", `${baseLabel}..${tracking}`));
        if (behind > 0) {
          warnings.push(
            `${baseLabel} が ${target.remote}/${target.branch} より遅れている(${behind} コミット)。` +
            `最新と比べるには --base ${target.remote}/${target.branch} を使う`,
          );
        }
      }
    }
    baseSha = resolveCommit(repo, baseLabel);
    headSha = resolveCommit(repo, headLabel);
  }
  if (opts.merge === undefined && headLabel === "HEAD" && isDirty(repo)) {
    warnings.push("作業ツリーに未コミットの変更がある。比べたのはコミット済みの HEAD だけなので、精査の前にコミットする");
  }
  const mb = mergeBase(repo, baseSha, headSha);
  const baseChanges = changes(repo, mb, baseSha);
  const headChanges = changes(repo, mb, headSha);

  const tmp = makeTmp("integration-review-trees-");
  try {
    const roots = { mb: join(tmp, "merge-base"), base: join(tmp, "base"), head: join(tmp, "head"), merge: join(tmp, "merge") };
    exportPaths(repo, mb, DOC_PATHS, roots.mb);
    exportPaths(repo, baseSha, DOC_PATHS, roots.base);
    exportPaths(repo, headSha, DOC_PATHS, roots.head);
    const mbDocs = loadDocs(roots.mb);
    const baseDocs = loadDocs(roots.base);
    const headDocs = loadDocs(roots.head);

    const { textConflicts, checked, errors, docCheck } = withTrialMerge(repo, baseSha, headSha, (dir, conflicts) => {
      if (mergeSha !== undefined) {
        exportPaths(repo, mergeSha, DOC_PATHS, roots.merge);
        const r = checkDocs(roots.merge);
        return { textConflicts: conflicts, checked: r.checked, errors: r.errors, docCheck: "merge-commit" as const };
      }
      if (conflicts.length > 0) {
        return { textConflicts: conflicts, checked: 0, errors: [] as DocError[], docCheck: "skipped-conflicts" as const };
      }
      const r = checkDocs(dir);
      return { textConflicts: conflicts, checked: r.checked, errors: r.errors, docCheck: "trial-merge" as const };
    });
    const baseErrors = new Set(checkDocs(roots.base).errors.map((e) => `${e.dir}\n${e.error}`));
    const docErrors = errors.map((e) => ({ ...e, alsoInBase: baseErrors.has(`${e.dir}\n${e.error}`) }));

    const bt = new Set(baseChanges.map((c) => c.path));
    const bothModified = [...new Set(headChanges.map((c) => c.path))]
      .filter((p) => p.startsWith("docs/") && bt.has(p)).sort();
    const ds = doubleSupersede(mbDocs, baseDocs, headDocs);
    const pairs = reviewPairs(mbDocs, baseDocs, headDocs, roots.base, roots.head, baseChanges, headChanges);
    const overlap = codeOverlap(baseChanges, headChanges);

    const clean = textConflicts.length === 0 && docErrors.length === 0 && ds.length === 0;
    return {
      ok: true,
      repo,
      base: baseLabel,
      head: headLabel,
      baseSha,
      headSha,
      mergeBase: mb,
      ...(mergeSha !== undefined ? { merge: mergeSha } : {}),
      fetch,
      warnings,
      docCheck,
      textConflicts,
      docErrors,
      bothModified,
      doubleSupersede: ds,
      reviewPairs: pairs,
      codeOverlap: overlap,
      changes: { base: baseChanges, head: headChanges },
      summary: {
        baseChanged: baseChanges.length,
        headChanged: headChanges.length,
        checkedDocs: checked,
        textConflicts: textConflicts.length,
        docErrors: docErrors.length,
        docErrorsNew: docErrors.filter((e) => !e.alsoInBase).length,
        bothModified: bothModified.length,
        doubleSupersede: ds.length,
        reviewPairs: pairs.length,
        codeOverlap: overlap.length,
      },
      clean,
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
