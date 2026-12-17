/**
 * **躓きの記録の集合(`docs/pitfalls/*.md`)の検査。** 実データの検査 CLI と、検査関数の置き場である。
 *
 * ```
 * bun ${CLAUDE_PLUGIN_ROOT}/skills/pitfall/pitfall/check.ts [--dir <躓きのディレクトリ>]   # 既定は docs/pitfalls
 * ```
 *
 * 結果を JSON で標準出力に出し、問題が1件でもあれば終了コード 1 で終わる。
 * 通常は `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` から呼ばれる。
 *
 * ## 何を見るか
 *
 * - 置けるのは `pitfall-<ID>.md` と `index.md` だけ(余計なファイル・ディレクトリを置かない)
 * - front matter が在り、キーと値域・status と `superseded_by` / `resolved_by` の整合を満たす
 * - ファイル名の ID(`pitfall-YYYYMMDD-slug.md` / 旧 `pitfall-NNNN.md`)と front matter の `pitfall` が一致する
 * - ID が重複しない、参照先が実在し自分自身を指さない、参照が双方向(`doc-check.ts`)
 *
 * **索引(`index.md`)は見ない。** 索引はコミットしない生成物である。
 * 本文の見出し(症状/原因/対処…)の型も見ていない。
 *
 * ## 統合の精査から使う
 *
 * `checkPitfallDir(dir)` と `loadPitfallRecords(dir)` は任意のディレクトリを受け取る。
 * ディレクトリが無ければ 0 件・問題なしを返す。
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dirFromArgv } from "../../ADR/adr/build-index.ts";
import { checkRecords, type DocRecord } from "../../ADR/adr/doc-check.ts";
import { displayId, isNewId, normalizeId } from "../../ADR/adr/id.ts";
import { PITFALL_ROOT } from "./build-index.ts";
import { parseFrontmatterRaw, validatePitfallMeta } from "./frontmatter.ts";

export type { DocRecord };

/** ファイル名の規則(誤りの文に出す)。 */
export const PITFALL_FILE_RULE =
  "`pitfall-YYYYMMDD-slug.md`(新形式。slug は英小文字・数字・ハイフンで40文字以内)か `pitfall-NNNN.md`(旧形式)";

/** ファイル名から ID(正規形)を読む。どちらの形にも合わなければ `null`。 */
export function pitfallFileId(file: string): string | null {
  const matched = /^pitfall-(.+)\.md$/.exec(file);
  if (matched === null) return null;
  const id = matched[1] ?? "";
  if (isNewId(id)) return id;
  return /^\d{4}$/.test(id) ? normalizeId(id) : null;
}

function listMarkdown(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md")
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** 記録を全部読んで `DocRecord` の並び(ファイル名順)にする。ディレクトリが無ければ空。 */
export function loadPitfallRecords(dir: string): DocRecord[] {
  if (!existsSync(dir)) return [];
  return listMarkdown(dir).map((file): DocRecord => {
    const { entries } = parseFrontmatterRaw(readFileSync(join(dir, file), "utf8"));
    const { meta, errors } = entries === null ? { meta: null, errors: [] } : validatePitfallMeta(entries);
    return {
      kind: "pitfall",
      file,
      fileId: pitfallFileId(file),
      id: meta === null ? null : normalizeId(meta.number),
      displayId: meta === null ? null : displayId(meta.number),
      hasFrontmatter: entries !== null,
      title: meta?.title ?? null,
      status: meta?.status ?? null,
      from: null,
      supersedes: (meta?.supersedes ?? []).map(normalizeId),
      superseded_by: (meta?.superseded_by ?? []).map(normalizeId),
      amended_by: [],
      topic: [...(meta?.topic ?? [])],
      summary: meta?.summary ?? null,
      errors,
    };
  });
}

/** 躓きのディレクトリを検査し、問題の一覧(先頭はディレクトリからの相対パス)と件数を返す。 */
export function checkPitfallDir(dir: string): { errors: string[]; checked: number } {
  if (!existsSync(dir)) return { errors: [], checked: 0 };
  const strays: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) strays.push(`${entry.name}/`);
    else if (entry.name !== "index.md" && !entry.name.endsWith(".md")) strays.push(entry.name);
  }
  const records = loadPitfallRecords(dir);
  const errors = [
    ...strays.map((stray) => `${stray}: 置けるのは pitfall-<ID>.md と index.md だけ`),
    ...checkRecords(records, {
      label: (_kind, id) => `pitfall-${displayId(id)}`,
      fileRule: () => PITFALL_FILE_RULE,
      sampleHint: "${CLAUDE_PLUGIN_ROOT}/skills/pitfall/sample/",
    }),
  ];
  return { errors, checked: records.length };
}

if (import.meta.main) {
  const dir = dirFromArgv(process.argv.slice(2), PITFALL_ROOT);
  const { errors, checked } = checkPitfallDir(dir);
  console.log(JSON.stringify({ kind: "pitfall", dir, ok: errors.length === 0, checked, errors }, null, 2));
  process.exit(errors.length === 0 ? 0 : 1);
}
