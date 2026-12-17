/**
 * 躓きの記録(`docs/pitfalls/pitfall-<ID>.md`)のメタデータ(front matter)の読み書き。
 *
 * ID は新形式 `YYYYMMDD-slug`(`pitfall-20261031-tz-shift.md`)と旧形式の整数
 * (`pitfall-0001.md`)の両方を受け付ける(`../../ADR/adr/id.ts`)。新しい記録は新形式で作る。
 *
 * ## ADR / spec との関係
 *
 * 読める YAML は ADR と同じ部分集合であり、読み書きの部品は `../../ADR/adr/frontmatter.ts` を
 * そのまま使う(複製しない)。spec と違うのは次の点である。
 *
 * 1. **承認が無い。** status は `active`(今も踏みうる)/ `resolved`(根本から解消済み)/
 *    `superseded`(別の記録に置き換わった)の3値で、`from` も持たない。
 * 2. **`found` と `resolved_by` を持つ。** 見つけた日(`YYYY-MM-DD`)と、解消した手段の1行。
 * 3. **関係リストは `superseded_by` / `supersedes` の2つだけ**(一部の引き直しは無い)。
 *
 * `topic` の語彙は自由(0〜3語)。`summary` は80文字以内の1行。
 *
 * ## この道具の限界(先に書く)
 *
 * 1. **本文の意味は1バイトも見ていない。** front matter と本文が食い違っていても検出できない。
 * 2. **`resolved` が本当に解消済みかは誰も見ていない。** `resolved_by` に1行あることしか見ない。
 * 3. **`found` は日付として実在するかしか見ない。** 本当にその日に見つかったかは分からない。
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseFrontmatterRaw,
  parseIdListOrError,
  parseListValue,
  parseScalarValue,
  type RawEntry,
  serializeScalar,
} from "../../ADR/adr/frontmatter.ts";
import { type DocId, displayId, parseDocId, serializeId } from "../../ADR/adr/id.ts";

export type { DocId };

export { parseFrontmatterRaw, parseListValue, parseScalarValue, type RawEntry };

/** `status` に書ける3値。 */
export const PITFALL_STATUSES = ["active", "resolved", "superseded"] as const;

export type PitfallStatus = (typeof PITFALL_STATUSES)[number];

/** `topic` に書ける個数の上限(0個以上・3個以下)。 */
export const PITFALL_TOPIC_MAX = 3;

/** `summary` の長さの上限(コードポイント数)。 */
export const PITFALL_SUMMARY_MAX = 80;

/** front matter のキー。**この順序で出力する。** */
export function pitfallMetaKeys(): readonly string[] {
  return [
    "pitfall",
    "title",
    "status",
    "superseded_by",
    "supersedes",
    "topic",
    "summary",
    "found",
    "resolved_by",
  ];
}

export interface PitfallMeta {
  /** ID。旧形式は整数、新形式は `YYYYMMDD-slug` の文字列(フィールド名は互換のため `number`)。 */
  number: DocId;
  title: string;
  status: PitfallStatus;
  /** 関係リストは整数と ID 文字列を混ぜて書ける。比較は `normalizeId` で行う。 */
  superseded_by: DocId[];
  supersedes: DocId[];
  topic: string[];
  summary: string;
  /** 見つけた日(`YYYY-MM-DD`)。 */
  found: string;
  /** `resolved` のときだけ空でない1行。それ以外は空文字。 */
  resolved_by: string;
}

const LIST_KEYS = ["superseded_by", "supersedes"] as const;

/** ID を表示する(旧番号は4桁ゼロ埋め、新 ID はそのまま)。 */
export function padPitfallNumber(number: DocId): string {
  return displayId(number);
}

/** ID からファイル名を作る(`pitfall-0001.md` / `pitfall-20261031-tz-shift.md`)。 */
export function pitfallFileName(number: DocId): string {
  return `pitfall-${padPitfallNumber(number)}.md`;
}

/** `YYYY-MM-DD` で、暦の上で実在する日付か。 */
function isRealDate(text: string): boolean {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (matched === null) return false;
  const [year, month, day] = [Number(matched[1]), Number(matched[2]), Number(matched[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * 生の並びを検査して `PitfallMeta` に組み上げる。
 *
 * **誤りは日本語の文で返す。** 誤りが1つでもあれば `meta` は `null` である。
 */
export function validatePitfallMeta(entries: RawEntry[]): { meta: PitfallMeta | null; errors: string[] } {
  const errors: string[] = [];
  const keys = pitfallMetaKeys();

  for (const [key, value] of entries) {
    if (key === "") {
      errors.push(
        `front matter に \`キー: 値\` の形として読めない行がある: \`${value}\`。1行1キーで書き、配列は \`[a, b]\` の形で書くこと`,
      );
    }
  }

  const seen = new Map<string, string>();
  for (const [key, value] of entries) {
    if (key === "") continue;
    if (seen.has(key)) {
      errors.push(`front matter でキー \`${key}\` が2回以上書かれている。1回だけ書くこと`);
      continue;
    }
    seen.set(key, value);
  }

  const missing = keys.filter((key) => !seen.has(key));
  if (missing.length > 0) {
    errors.push(
      `front matter に必要なキーが足りない: ${missing.join(", ")}。必要なキーは ${keys.join(", ")} の${String(keys.length)}個で、空の配列は \`[]\`、空の resolved_by は \`""\` と明示して書くこと`,
    );
  }
  const extra = [...seen.keys()].filter((key) => !keys.includes(key));
  if (extra.length > 0) {
    errors.push(
      `front matter に余計なキーがある: ${extra.join(", ")}。躓きの記録に書けるのは ${keys.join(", ")} の${String(keys.length)}個だけである`,
    );
  }

  const numberRaw = seen.get("pitfall");
  let number: DocId | null = null;
  if (numberRaw !== undefined) {
    number = parseDocId(numberRaw);
    if (number === null) {
      errors.push(
        `\`pitfall\` は \`YYYYMMDD-slug\`(新形式。slug は英小文字・数字・ハイフンで40文字以内)か整数(旧形式)でなければならない(今は \`${numberRaw}\`)`,
      );
    }
  }

  const titleRaw = seen.get("title");
  let title: string | null = null;
  if (titleRaw !== undefined) {
    const parsed = parseScalarValue(titleRaw);
    if (parsed === null || parsed === "") {
      errors.push(`\`title\` は空でない1行の文字列でなければならない(今は \`${titleRaw}\`)`);
    } else title = parsed;
  }

  const statusRaw = seen.get("status");
  let status: PitfallStatus | null = null;
  if (statusRaw !== undefined) {
    const parsed = parseScalarValue(statusRaw) ?? "";
    if ((PITFALL_STATUSES as readonly string[]).includes(parsed)) status = parsed as PitfallStatus;
    else {
      errors.push(
        `\`status\` に書けるのは ${PITFALL_STATUSES.join(" / ")} の3値だけである(今は \`${parsed}\`)`,
      );
    }
  }

  const lists = new Map<string, DocId[]>();
  for (const key of LIST_KEYS) {
    const raw = seen.get(key);
    if (raw === undefined) continue;
    const parsed = parseIdListOrError(key, raw, errors);
    if (parsed !== null) lists.set(key, parsed);
  }

  const topicRaw = seen.get("topic");
  let topic: string[] | null = null;
  if (topicRaw !== undefined) {
    const items = parseListValue(topicRaw);
    if (items === null) {
      errors.push("`topic` は `[]` または `[bun, mise]` の形の文字列配列でなければならない");
    } else if (items.length > PITFALL_TOPIC_MAX) {
      errors.push(
        `\`topic\` は${String(PITFALL_TOPIC_MAX)}個以下でなければならない(今は ${String(items.length)} 個)`,
      );
    } else {
      const duplicated = items.filter((item, index) => items.indexOf(item) !== index);
      if (duplicated.length > 0) {
        errors.push(`\`topic\` に同じ語が2回以上ある: ${[...new Set(duplicated)].join(", ")}`);
      } else topic = items;
    }
  }

  const summaryRaw = seen.get("summary");
  let summary: string | null = null;
  if (summaryRaw !== undefined) {
    const parsed = parseScalarValue(summaryRaw);
    if (parsed === null) {
      errors.push(`\`summary\` の引用符が閉じていない(今は \`${summaryRaw}\`)`);
    } else if (parsed.trim() === "") {
      errors.push("`summary` が空である。どんな躓きかを1行で書くこと");
    } else if (parsed.includes("\n")) {
      errors.push("`summary` に改行を含めてはならない。1行で書くこと");
    } else if ([...parsed].length > PITFALL_SUMMARY_MAX) {
      errors.push(
        `\`summary\` は${String(PITFALL_SUMMARY_MAX)}文字以内でなければならない(今は ${String([...parsed].length)} 文字)`,
      );
    } else summary = parsed;
  }

  const foundRaw = seen.get("found");
  let found: string | null = null;
  if (foundRaw !== undefined) {
    const parsed = parseScalarValue(foundRaw) ?? "";
    if (isRealDate(parsed)) found = parsed;
    else errors.push(`\`found\` は実在する日付を YYYY-MM-DD の形で書くこと(今は \`${foundRaw}\`)`);
  }

  const resolvedByRaw = seen.get("resolved_by");
  let resolvedBy: string | null = null;
  if (resolvedByRaw !== undefined) {
    const parsed = parseScalarValue(resolvedByRaw);
    if (parsed === null) {
      errors.push(`\`resolved_by\` の引用符が閉じていない(今は \`${resolvedByRaw}\`)`);
    } else if (parsed.includes("\n")) {
      errors.push("`resolved_by` に改行を含めてはならない。1行で書くこと");
    } else resolvedBy = parsed;
  }

  // status と関係リスト・resolved_by の整合。
  const supersededBy = lists.get("superseded_by");
  if (status !== null && supersededBy !== undefined) {
    if (status === "superseded" && supersededBy.length === 0) {
      errors.push("`status: superseded` なのに `superseded_by` が空である。どの記録に置き換わったのかを ID で書くこと");
    }
    if (status !== "superseded" && supersededBy.length > 0) {
      errors.push(
        `\`status: ${status}\` のときは \`superseded_by\` を空(\`[]\`)にすること。置き換えられたのなら status は superseded である`,
      );
    }
  }
  if (status !== null && resolvedBy !== null) {
    if (status === "resolved" && resolvedBy.trim() === "") {
      errors.push("`status: resolved` なのに `resolved_by` が空である。何で解消したのかを1行で書くこと");
    }
    if (status !== "resolved" && resolvedBy !== "") {
      errors.push(`\`status: ${status}\` のときは \`resolved_by\` を空文字(\`""\`)にすること。解消したのなら status は resolved である`);
    }
  }

  if (errors.length > 0) return { meta: null, errors };

  const supersedes = lists.get("supersedes");
  if (
    number === null ||
    title === null ||
    status === null ||
    supersededBy === undefined ||
    supersedes === undefined ||
    topic === null ||
    summary === null ||
    found === null ||
    resolvedBy === null
  ) {
    return { meta: null, errors: ["front matter を組み立てられなかった(検査の取りこぼし)"] };
  }

  return {
    meta: {
      number,
      title,
      status,
      superseded_by: supersededBy,
      supersedes,
      topic,
      summary,
      found,
      resolved_by: resolvedBy,
    },
    errors: [],
  };
}

/** `PitfallMeta` を front matter の文字列にする(末尾の改行まで含む)。キーの順序は `pitfallMetaKeys` で固定。 */
export function serializePitfallFrontmatter(meta: PitfallMeta): string {
  const list = (items: readonly string[]): string => `[${items.join(", ")}]`;
  return [
    "---",
    `pitfall: ${serializeId(meta.number)}`,
    `title: ${serializeScalar(meta.title)}`,
    `status: ${meta.status}`,
    `superseded_by: ${list(meta.superseded_by.map(serializeId))}`,
    `supersedes: ${list(meta.supersedes.map(serializeId))}`,
    `topic: ${list(meta.topic)}`,
    `summary: ${serializeScalar(meta.summary)}`,
    `found: ${meta.found}`,
    `resolved_by: ${serializeScalar(meta.resolved_by)}`,
    "---",
    "",
  ].join("\n");
}

/** front matter を読んで型の付いた `PitfallMeta` と本文を返す。壊れていれば `meta` は `null`。 */
export function parsePitfallFrontmatter(text: string): { meta: PitfallMeta | null; body: string } {
  const { entries, body } = parseFrontmatterRaw(text);
  if (entries === null) return { meta: null, body };
  return { meta: validatePitfallMeta(entries).meta, body };
}

export interface PitfallFile {
  /** ディレクトリ内のファイル名(`pitfall-0001.md` / `pitfall-<ID>.md`)。 */
  file: string;
  meta: PitfallMeta | null;
  body: string;
}

/**
 * `<dir>`(`docs/pitfalls/`)の記録を**ファイル名順**に全部読む。`index.md`(自動生成物)と `.md` 以外は対象外。
 * ディレクトリがまだ無ければ空を返す。
 */
export function readPitfalls(dir: string): PitfallFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md")
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((file) => {
      const { meta, body } = parsePitfallFrontmatter(readFileSync(join(dir, file), "utf8"));
      return { file, meta, body };
    });
}
