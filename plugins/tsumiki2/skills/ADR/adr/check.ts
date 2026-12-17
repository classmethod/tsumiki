/**
 * **ADR の集合(`docs/adr/*.md`)の検査。** 実データの検査 CLI と、検査関数の置き場である。
 *
 * ```
 * bun ${CLAUDE_PLUGIN_ROOT}/skills/ADR/adr/check.ts [--dir <ADR ディレクトリ>]   # 既定は docs/adr
 * ```
 *
 * 結果を JSON で標準出力に出し、問題が1件でもあれば終了コード 1 で終わる。
 * 通常は `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` から呼ばれる。
 *
 * ## 何を見るか
 *
 * - front matter が在り、キーと値域・status と関係リストの整合を満たす(`validateMeta`)
 * - ファイル名が `YYYYMMDD-slug.md`(新形式)か `NNNN-題.md`(旧形式)で、front matter の `adr` と一致する
 * - ID が重複しない、参照先が実在する、参照が双方向、`from: user` による変更は superseded で書く
 *   (`doc-check.ts` の `checkRecords`)
 *
 * **索引(`index.md`)は見ない。** 索引はコミットしない生成物なので、ドリフト検査は無い。
 *
 * ## 統合の精査から使う
 *
 * `checkAdrDir(adrDir)` と `loadAdrRecords(adrDir)` は任意のディレクトリ(試しマージした一時
 * worktree の `docs/adr` など)を受け取る。ディレクトリが無ければ 0 件・問題なしを返す。
 *
 * ## 限界(先に書く)
 *
 * **申告どうしの整合と語彙しか見ていない。** front matter と本文の食い違い、`status` の正しさ、
 * `topic` の付け方の妥当性は見ていない。
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ADR_DIR, dirFromArgv } from "./build-index.ts";
import { checkRecords, type DocRecord } from "./doc-check.ts";
import { parseFrontmatterRaw, validateMeta } from "./frontmatter.ts";
import { displayId, isNewId, normalizeId } from "./id.ts";

export type { DocRecord };

/** ファイル名の規則(誤りの文に出す)。 */
export const ADR_FILE_RULE =
  "`YYYYMMDD-slug.md`(新形式。slug は英小文字・数字・ハイフンで40文字以内)か `NNNN-題.md`(旧形式)";

/** ファイル名から ID(正規形)を読む。どちらの形にも合わなければ `null`。 */
export function adrFileId(file: string): string | null {
  if (!file.endsWith(".md")) return null;
  const base = file.slice(0, -3);
  if (isNewId(base)) return base;
  const matched = /^(\d{4})-[^/]+$/.exec(base);
  return matched === null ? null : normalizeId(matched[1] ?? "");
}

/**
 * ADR を全部読んで `DocRecord` の並び(ファイル名順)にする。`index.md` と `.md` 以外は対象外。
 * ディレクトリが無ければ空を返す。
 */
export function loadAdrRecords(adrDir: string): DocRecord[] {
  if (!existsSync(adrDir)) return [];
  return readdirSync(adrDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md")
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((file): DocRecord => {
      const { entries } = parseFrontmatterRaw(readFileSync(join(adrDir, file), "utf8"));
      const { meta, errors } = entries === null ? { meta: null, errors: [] } : validateMeta(entries);
      return {
        kind: "adr",
        file,
        fileId: adrFileId(file),
        id: meta === null ? null : normalizeId(meta.adr),
        displayId: meta === null ? null : displayId(meta.adr),
        hasFrontmatter: entries !== null,
        title: meta?.title ?? null,
        status: meta?.status ?? null,
        from: meta?.from ?? null,
        supersedes: (meta?.supersedes ?? []).map(normalizeId),
        superseded_by: (meta?.superseded_by ?? []).map(normalizeId),
        amended_by: (meta?.amended_by ?? []).map(normalizeId),
        topic: [...(meta?.topic ?? [])],
        summary: meta?.summary ?? null,
        errors,
      };
    });
}

/** ADR のディレクトリを検査し、問題の一覧(先頭はディレクトリからの相対パス)と件数を返す。 */
export function checkAdrDir(adrDir: string): { errors: string[]; checked: number } {
  const records = loadAdrRecords(adrDir);
  const errors = checkRecords(records, {
    label: (_kind, id) => `ADR-${displayId(id)}`,
    fileRule: () => ADR_FILE_RULE,
    sampleHint: "${CLAUDE_PLUGIN_ROOT}/skills/ADR/sample/",
  });
  return { errors, checked: records.length };
}

if (import.meta.main) {
  const dir = dirFromArgv(process.argv.slice(2), ADR_DIR);
  const { errors, checked } = checkAdrDir(dir);
  console.log(JSON.stringify({ kind: "adr", dir, ok: errors.length === 0, checked, errors }, null, 2));
  process.exit(errors.length === 0 ? 0 : 1);
}
