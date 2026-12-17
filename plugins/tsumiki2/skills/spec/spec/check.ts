/**
 * **仕様の集合(`docs/spec/<種別>/*.md`)の検査。** 実データの検査 CLI と、検査関数の置き場である。
 *
 * ```
 * bun ${CLAUDE_PLUGIN_ROOT}/skills/spec/spec/check.ts [--dir <spec のルート>]   # 既定は docs/spec
 * ```
 *
 * 結果を JSON で標準出力に出し、問題が1件でもあれば終了コード 1 で終わる。
 * 通常は `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` から呼ばれる。
 *
 * ## 何を見るか
 *
 * - ルート直下に置けるのは種別のディレクトリと `index.md` だけ
 * - 仕様は `<種別>/<種別>-YYYYMMDD-slug.md`(新形式)か `<種別>/<種別>-NNNN.md`(旧形式)で置き、
 *   front matter の ID(キーは種別名)と一致する
 * - front matter のキーと値域・status と関係リストの整合(`validateSpecMeta`)
 * - 同じ種別の中で ID が重複しない、参照先が同じ種別に実在し自分自身を指さない、参照が双方向、
 *   `from: user` による変更は superseded で書く(`doc-check.ts`)
 *
 * **索引(`index.md`)は見ない。** 索引はコミットしない生成物である。
 *
 * ## 統合の精査から使う
 *
 * `checkSpecDir(specRoot)` と `loadSpecRecords(specRoot)` は任意のディレクトリを受け取る。
 * ディレクトリが無ければ 0 件・問題なしを返す。
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dirFromArgv } from "../../ADR/adr/build-index.ts";
import { checkRecords, type DocRecord } from "../../ADR/adr/doc-check.ts";
import { displayId, isNewId, normalizeId } from "../../ADR/adr/id.ts";
import { SPEC_ROOT } from "./build-index.ts";
import { parseFrontmatterRaw, SPEC_KINDS, type SpecKind, validateSpecMeta } from "./frontmatter.ts";

export type { DocRecord };

/** ファイル名の規則(誤りの文に出す)。 */
export function specFileRule(kind: string): string {
  return `\`${kind}-YYYYMMDD-slug.md\`(新形式。slug は英小文字・数字・ハイフンで40文字以内)か \`${kind}-NNNN.md\`(旧形式)`;
}

/** 種別ディレクトリ内のファイル名から ID(正規形)を読む。どちらの形にも合わなければ `null`。 */
export function specFileId(kind: string, file: string): string | null {
  const prefix = `${kind}-`;
  if (!file.startsWith(prefix) || !file.endsWith(".md")) return null;
  const id = file.slice(prefix.length, -3);
  if (isNewId(id)) return id;
  return /^\d{4}$/.test(id) ? normalizeId(id) : null;
}

/**
 * 全種別の仕様を読んで `DocRecord` の並び(種別の定義順 → ファイル名順)にする。
 * `file` は `<種別>/<ファイル名>`。ルートが無ければ空。
 */
export function loadSpecRecords(specRoot: string): DocRecord[] {
  const records: DocRecord[] = [];
  for (const kind of SPEC_KINDS) {
    const dir = join(specRoot, kind);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md")
      .map((entry) => entry.name)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const file of files) {
      const { entries } = parseFrontmatterRaw(readFileSync(join(dir, file), "utf8"));
      const { meta, errors } =
        entries === null ? { meta: null, errors: [] } : validateSpecMeta(kind as SpecKind, entries);
      records.push({
        kind,
        file: `${kind}/${file}`,
        fileId: specFileId(kind, file),
        id: meta === null ? null : normalizeId(meta.number),
        displayId: meta === null ? null : displayId(meta.number),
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
      });
    }
  }
  return records;
}

/** spec のルートを検査し、問題の一覧(先頭はルートからの相対パス)と件数を返す。 */
export function checkSpecDir(specRoot: string): { errors: string[]; checked: number } {
  if (!existsSync(specRoot)) return { errors: [], checked: 0 };
  const strays: string[] = [];
  for (const entry of readdirSync(specRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && !(SPEC_KINDS as readonly string[]).includes(entry.name)) {
      strays.push(`${entry.name}/`);
    }
    if (entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md") {
      strays.push(entry.name);
    }
  }
  const records = loadSpecRecords(specRoot);
  const errors = [
    ...strays.map(
      (stray) => `${stray}: 置けるのは ${SPEC_KINDS.join(" / ")} のディレクトリと index.md だけ`,
    ),
    ...checkRecords(records, {
      label: (kind, id) => `${kind}-${displayId(id)}`,
      fileRule: specFileRule,
      sampleHint: "${CLAUDE_PLUGIN_ROOT}/skills/spec/sample/",
    }),
  ];
  return { errors, checked: records.length };
}

if (import.meta.main) {
  const dir = dirFromArgv(process.argv.slice(2), SPEC_ROOT);
  const { errors, checked } = checkSpecDir(dir);
  console.log(JSON.stringify({ kind: "spec", dir, ok: errors.length === 0, checked, errors }, null, 2));
  process.exit(errors.length === 0 ? 0 : 1);
}
