/**
 * ADR に front matter を挿入する**一度きり**の道具。
 *
 * ```
 * bun ${CLAUDE_PLUGIN_ROOT}/skills/ADR/adr/apply-metadata.ts <metadata.jsonl> [--dry-run] [--dir <ADR ディレクトリ>]
 * ```
 *
 * 入力は JSON Lines(1行1 ADR)。各行は front matter と同じ9キーのオブジェクトである:
 *
 * ```json
 * {"adr":87,"title":"…","status":"amended","superseded_by":[],"amended_by":[153],
 *  "supersedes":[],"topic":["view","preset"],"summary":"…","from":"user"}
 * ```
 *
 * ## この道具が自分に課している2つの約束
 *
 * 1. **本文を1バイトも変えない。** 書き込む文字列から front matter を剥がした残りが、
 *    書き込み前のそれと**完全一致**することを、**書く前に**自分で検査する。
 *    違ったら**そのファイルを書かずに落ちる。**
 * 2. **全部揃わなければ1ファイルも書かない。** 誤りは全件集めてから報告する
 *    (1件目で打ち切ると、直しては流し直す往復が増える)。
 *    途中まで書かれた状態を作らないので、失敗しても `git diff` は空のままである。
 *
 * ## 冪等である
 *
 * 既に front matter があるファイルは、**その front matter を新しい値で置き換える**
 * (本文には触らない)。同じ入力を2回流しても結果は同じである。
 *
 * ## 限界(先に書く)
 *
 * 1. **JSONL の中身が正しいかは誰も検証していない。** 語彙・形は検査するが、
 *    「その ADR が本当に `accepted` か」「要約が本文と合っているか」は**人が書いた申告のまま**である。
 * 2. **ID とファイルの対応はファイル名だけで決める**(新形式は `<ID>.md`、旧形式は先頭4桁)。
 *    同じ ID のファイルが2つあればどちらに書くか決めずに落ちる。
 * 3. **ファイルの追加・削除・改名は一切しない。** 書き換えるのは既存ファイルの先頭だけである。
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ADR_DIR, padAdrNumber } from "./build-index.ts";
import { adrFileId } from "./check.ts";
import {
  ADR_META_KEYS,
  type AdrMeta,
  parseFrontmatterRaw,
  type RawEntry,
  serializeFrontmatter,
  validateMeta,
} from "./frontmatter.ts";
import { normalizeId } from "./id.ts";

export interface ApplyPlanItem {
  /** 書き換える ADR のファイル名(ディレクトリからの相対)。 */
  file: string;
  /** 書き込む全文(front matter + 元の本文)。 */
  text: string;
  meta: AdrMeta;
  /** 元のファイルに既に front matter があったか(置き換えなのか挿入なのか)。 */
  replaced: boolean;
}

/**
 * **入力(JSONL)にだけ書いてよく、front matter には出ないキー。**
 *
 * - `file`: 書き込み先のファイル名。**書いてあれば番号から引いた結果と一致するかを検査する**
 *   (番号とファイルの取り違えを止めるための保険であり、書かなくてもよい)。
 * - `evidence`: そのメタデータの根拠(本文の引用など)。**捨てる。**
 *   索引にも front matter にも出ないが、入力を作った側の作業記録として残していることがある。
 *
 * **これ以外の知らないキーは誤りにする**(綴り間違いを黙って捨てないため)。
 */
const INPUT_ONLY_KEYS = new Set(["file", "evidence"]);

/** JSON の値を front matter の生の行に変換する(検査を `validateMeta` に一本化するため)。 */
function toRawEntries(record: Record<string, unknown>): RawEntry[] {
  const entries: RawEntry[] = [];
  for (const key of Object.keys(record)) {
    if (INPUT_ONLY_KEYS.has(key)) continue;
    const value = record[key];
    if (typeof value === "number") entries.push([key, String(value)]);
    else if (typeof value === "string") entries.push([key, JSON.stringify(value)]);
    else if (Array.isArray(value)) {
      entries.push([key, `[${value.map((item) => String(item)).join(", ")}]`]);
    } else entries.push([key, String(value)]);
  }
  return entries;
}

/** ID(正規形)から ADR ファイルを引く表を作る。同じ ID が2つあれば両方を保持して後で落とす。 */
function adrFilesByNumber(dir: string): Map<string, string[]> {
  const byNumber = new Map<string, string[]>();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md") || entry.name === "index.md") continue;
    const key = adrFileId(entry.name);
    if (key === null) continue;
    byNumber.set(key, [...(byNumber.get(key) ?? []), entry.name]);
  }
  return byNumber;
}

/**
 * 書き込みの計画を立てる。**ファイルは1バイトも書かない。**
 *
 * 誤りが1件でもあれば `plan` は空である(全部揃わなければ1ファイルも書かない、という約束)。
 */
export function planApply(dir: string, jsonl: string): { plan: ApplyPlanItem[]; errors: string[] } {
  const errors: string[] = [];
  const plan: ApplyPlanItem[] = [];
  const byNumber = adrFilesByNumber(dir);
  const seenNumbers = new Set<string>();

  const lines = jsonl.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (line === "") continue;
    const lineNumber = String(i + 1);

    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch (error) {
      errors.push(
        `${lineNumber} 行目を JSON として読めない: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    if (typeof record !== "object" || record === null || Array.isArray(record)) {
      errors.push(`${lineNumber} 行目がオブジェクトではない。1行に1 ADR のオブジェクトを書くこと`);
      continue;
    }

    const { meta, errors: metaErrors } = validateMeta(
      toRawEntries(record as Record<string, unknown>),
    );
    if (meta === null) {
      for (const message of metaErrors) errors.push(`${lineNumber} 行目: ${message}`);
      continue;
    }

    const padded = padAdrNumber(meta.adr);
    const key = normalizeId(meta.adr);
    if (seenNumbers.has(key)) {
      errors.push(
        `${lineNumber} 行目: ADR-${padded} が2回以上書かれている。1番号につき1行だけ書くこと`,
      );
      continue;
    }
    seenNumbers.add(key);

    const candidates = byNumber.get(key) ?? [];
    if (candidates.length === 0) {
      errors.push(
        `${lineNumber} 行目: ADR-${padded} に対応するファイルが ${dir} に無い。番号を確かめること`,
      );
      continue;
    }
    if (candidates.length > 1) {
      errors.push(
        `${lineNumber} 行目: ADR-${padded} の ID を持つファイルが ${String(candidates.length)} 個ある(${candidates.join(", ")})。どちらに書くか決められない`,
      );
      continue;
    }

    const file = candidates[0] ?? "";

    // `file` を書いてあれば、番号から引いた結果と一致するかを見る(取り違えの保険)。
    const declaredFile = (record as Record<string, unknown>).file;
    if (typeof declaredFile === "string" && declaredFile !== file) {
      errors.push(
        `${lineNumber} 行目: file に \`${declaredFile}\` と書いてあるが、adr: ${String(meta.adr)} から引いたファイルは \`${file}\` である。番号かファイル名のどちらかが間違っている`,
      );
      continue;
    }

    const original = readFileSync(join(dir, file), "utf8");
    const stripped = parseFrontmatterRaw(original);
    const body = stripped.body;
    const text = serializeFrontmatter(meta) + body;

    // 約束1: 書く前に「本文が1バイトも変わらないこと」を自分で検査する。
    const rewritten = parseFrontmatterRaw(text);
    if (rewritten.entries === null) {
      errors.push(`${lineNumber} 行目: ${file} に書く予定の front matter を読み戻せなかった`);
      continue;
    }
    if (rewritten.body !== body) {
      errors.push(
        `${lineNumber} 行目: ${file} の本文が変わってしまう(front matter を剥がした残りが元と一致しない)ので書かない`,
      );
      continue;
    }
    if (stripped.entries === null && body !== original) {
      errors.push(
        `${lineNumber} 行目: ${file} は front matter を持たないのに、剥がした本文が全文と一致しない。読み取りが壊れているので書かない`,
      );
      continue;
    }
    if (rewritten.entries.map(([key]) => key).join(",") !== ADR_META_KEYS.join(",")) {
      errors.push(`${lineNumber} 行目: ${file} に書く front matter のキーの並びが定めた順と違う`);
      continue;
    }

    plan.push({ file, text, meta, replaced: stripped.entries !== null });
  }

  if (errors.length > 0) return { plan: [], errors };
  return { plan, errors };
}

/**
 * 計画を立てて書き込む。誤りが1件でもあれば**1ファイルも書かずに**例外で落ちる。
 */
export function applyMetadata(
  dir: string,
  jsonl: string,
  options: { dryRun?: boolean } = {},
): { plan: ApplyPlanItem[]; written: string[] } {
  const { plan, errors } = planApply(dir, jsonl);
  if (errors.length > 0) {
    throw new Error(
      `front matter を挿入できない(${String(errors.length)} 件):\n- ${errors.join("\n- ")}`,
    );
  }
  if (options.dryRun === true) return { plan, written: [] };

  const written: string[] = [];
  for (const item of plan) {
    writeFileSync(join(dir, item.file), item.text, "utf8");
    written.push(item.file);
  }
  return { plan, written };
}

function parseArgv(argv: string[]): { jsonlPath: string | null; dir: string; dryRun: boolean } {
  let jsonlPath: string | null = null;
  let dir = ADR_DIR;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--dir") {
      dir = argv[i + 1] ?? dir;
      i++;
    } else if (jsonlPath === null) jsonlPath = arg;
  }
  return { jsonlPath, dir, dryRun };
}

if (import.meta.main) {
  const { jsonlPath, dir, dryRun } = parseArgv(process.argv.slice(2));
  if (jsonlPath === null) {
    console.error(
      "使い方: bun ${CLAUDE_PLUGIN_ROOT}/skills/ADR/adr/apply-metadata.ts <metadata.jsonl> [--dry-run] [--dir <ADR ディレクトリ>]",
    );
    process.exit(1);
  }
  const jsonl = readFileSync(jsonlPath, "utf8");
  const { plan, written } = applyMetadata(dir, jsonl, { dryRun });
  const inserted = plan.filter((item) => !item.replaced).length;
  const replaced = plan.length - inserted;
  if (dryRun) {
    console.log(
      `[--dry-run] 1ファイルも書いていない。挿入 ${String(inserted)} 件 / 置き換え ${String(replaced)} 件が対象:`,
    );
    for (const item of plan) console.log(`  ${item.replaced ? "置換" : "挿入"} ${item.file}`);
  } else {
    console.log(
      `${String(written.length)} ファイルに front matter を書いた(挿入 ${String(inserted)} 件 / 置き換え ${String(replaced)} 件)`,
    );
  }
}
