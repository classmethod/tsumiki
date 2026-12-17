/**
 * 文書(ADR / 仕様 / 躓き)の読み込みと検査。検査関数は各 skill の `check.ts` のものをそのまま使う。
 * ここでは「木のルート(リポジトリのルートに相当するディレクトリ)」を受け取り、
 * ファイルのパスをリポジトリのルートからの相対パスに揃える。
 */
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { checkAdrDir, loadAdrRecords } from "../../skills/ADR/adr/check.ts";
import { checkPitfallDir, loadPitfallRecords } from "../../skills/pitfall/pitfall/check.ts";
import { checkSpecDir, loadSpecRecords } from "../../skills/spec/spec/check.ts";
import type { DocRecord } from "../../skills/ADR/adr/doc-check.ts";

export type { DocRecord };

export const DOC_DIRS = { adr: "docs/adr", spec: "docs/spec", pitfall: "docs/pitfalls" } as const;
export const DOC_PATHS = Object.values(DOC_DIRS);

/** 1 文書。`path` はリポジトリのルートからの相対パス。 */
export interface Doc extends DocRecord {
  path: string;
  /** 精査の組をつくる系統: adr / spec / pitfall。 */
  group: "adr" | "spec" | "pitfall";
}

export interface DocError {
  dir: string;
  error: string;
}

/** 木のルートの下の docs/adr・docs/spec・docs/pitfalls を全部読む。 */
export function loadDocs(root: string): Doc[] {
  const out: Doc[] = [];
  for (const r of loadAdrRecords(join(root, DOC_DIRS.adr))) out.push({ ...r, path: `${DOC_DIRS.adr}/${r.file}`, group: "adr" });
  for (const r of loadSpecRecords(join(root, DOC_DIRS.spec))) out.push({ ...r, path: `${DOC_DIRS.spec}/${r.file}`, group: "spec" });
  for (const r of loadPitfallRecords(join(root, DOC_DIRS.pitfall))) {
    out.push({ ...r, path: `${DOC_DIRS.pitfall}/${r.file}`, group: "pitfall" });
  }
  return out;
}

/** 木のルートの下の 3 種を検査する(`tools/docs/check.ts` と同じ関数)。 */
export function checkDocs(root: string): { errors: DocError[]; checked: number } {
  const errors: DocError[] = [];
  let checked = 0;
  const runs: [string, (d: string) => { errors: string[]; checked: number }][] = [
    [DOC_DIRS.adr, checkAdrDir], [DOC_DIRS.spec, checkSpecDir], [DOC_DIRS.pitfall, checkPitfallDir],
  ];
  for (const [dir, fn] of runs) {
    const r = fn(join(root, dir));
    checked += r.checked;
    for (const e of r.errors) errors.push({ dir, error: e });
  }
  return { errors, checked };
}

export const docKey = (d: Pick<Doc, "kind" | "id">): string => `${d.kind}:${d.id ?? ""}`;

/**
 * 本文中のリンク(リポジトリ相対の `docs/...md` と、Markdown の相対リンク)を、
 * リポジトリのルートからの相対パスに直して返す。docs/ の外は捨てる。
 */
export function bodyLinks(text: string, path: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/(?<![\w./-])docs\/[A-Za-z0-9_\-./]+?\.md/g)) found.add(posix.normalize(m[0]));
  for (const m of text.matchAll(/\]\(\s*([^)\s#]+?\.md)(?:#[^)]*)?\s*\)/g)) {
    const target = m[1]!;
    if (/^[a-z]+:/i.test(target) || target.startsWith("/")) continue;
    if (target.startsWith("docs/")) { found.add(posix.normalize(target)); continue; }
    found.add(posix.normalize(posix.join(posix.dirname(path), target)));
  }
  return [...found].filter((p) => p.startsWith("docs/") && p !== path).sort();
}

/** 木のルートの下の文書本文を読む。 */
export function readDoc(root: string, path: string): string {
  const p = join(root, path);
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}

export const isDocPath = (p: string): boolean => DOC_PATHS.some((d) => p.startsWith(`${d}/`));

/** 種別の組み合わせとして精査の組を作るか(同じ系統、または ADR⇔spec)。 */
export function comparableGroups(a: Doc["group"], b: Doc["group"]): boolean {
  if (a === b) return true;
  return (a === "adr" && b === "spec") || (a === "spec" && b === "adr");
}
