/**
 * 仕様(`docs/spec/<種別>/<種別>-<ID>.md`)のメタデータ(front matter)の読み書き。
 *
 * ID は新形式 `YYYYMMDD-slug`(`model/model-20261031-member.md`)と旧形式の整数
 * (`model/model-0001.md`)の両方を受け付ける(`../../ADR/adr/id.ts`)。新しい仕様は新形式で作る。
 *
 * ## ADR との関係
 *
 * 読める YAML は ADR と同じ部分集合であり、読み書きの部品は `../../ADR/adr/frontmatter.ts` を
 * そのまま使う。ADR と違うのは次の2点だけである。
 *
 * 1. **ID のキーが種別名である。** `docs/spec/model/model-0001.md` なら `model: 1`。
 * 2. **`topic` の語彙を固定しない。** 0〜3個の語を自由に書ける(仕様の主題は種別ごとに違うため)。
 *
 * `status` の4値と関係リストの整合、`from` の2値、`summary` の形は ADR と同じ規則である。
 *
 * ## この道具の限界(先に書く)
 *
 * 1. **本文の意味は1バイトも見ていない。** front matter と本文が食い違っていても検出できない。
 * 2. **`summary` の中身の正しさは誰も見ていない。** 80文字以内で1行、という形しか見ない。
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

/** 仕様の種別。`docs/spec/` 直下のディレクトリ名であり、番号のキー名でもある。 */
export const SPEC_KINDS = ["request", "model", "state", "function", "screen", "role", "rule"] as const;

export type SpecKind = (typeof SPEC_KINDS)[number];

/** 種別の説明(索引の見出しに使う)。 */
export const SPEC_KIND_LABELS: Record<SpecKind, string> = {
  request: "ユーザ要求(WHY)",
  model: "データモデル",
  state: "状態遷移",
  function: "機能",
  screen: "画面",
  role: "権限",
  rule: "業務ルール",
};

/** `status` に書ける4値。否認された仕様は `rejected` である。 */
export const SPEC_STATUSES = ["accepted", "amended", "superseded", "rejected"] as const;

export type SpecStatus = (typeof SPEC_STATUSES)[number];

/**
 * `from` に書ける2値。その仕様が誰の要求・決定から生まれたか。
 *
 * - `user`: ユーザの指示で作られた。AI は変更・承認できない。
 *   **ユーザの要求で既存の仕様を変えるときは、一部の変更でも丸ごと置き換える(superseded)。**
 * - `ai`: AI が決めた。Fable が承認する。
 */
export const SPEC_FROMS = ["user", "ai"] as const;

export type SpecFrom = (typeof SPEC_FROMS)[number];

/** `topic` に書ける個数の上限(0個以上・3個以下)。 */
export const SPEC_TOPIC_MAX = 3;

/** `summary` の長さの上限(コードポイント数)。 */
export const SPEC_SUMMARY_MAX = 80;

/** 種別ごとの front matter のキー。**この順序で出力する。** 先頭だけが種別名になる。 */
export function specMetaKeys(kind: SpecKind): readonly string[] {
  return [
    kind,
    "title",
    "status",
    "superseded_by",
    "amended_by",
    "supersedes",
    "topic",
    "summary",
    "from",
  ];
}

export interface SpecMeta {
  kind: SpecKind;
  /** ID。旧形式は整数、新形式は `YYYYMMDD-slug` の文字列(フィールド名は互換のため `number`)。 */
  number: DocId;
  title: string;
  status: SpecStatus;
  /** 関係リストは整数と ID 文字列を混ぜて書ける。比較は `normalizeId` で行う。 */
  superseded_by: DocId[];
  amended_by: DocId[];
  supersedes: DocId[];
  topic: string[];
  summary: string;
  from: SpecFrom;
}

const LIST_KEYS = ["superseded_by", "amended_by", "supersedes"] as const;

/** ID を表示する(旧番号は4桁ゼロ埋め、新 ID はそのまま)。 */
export function padSpecNumber(number: DocId): string {
  return displayId(number);
}

/** 種別と ID からファイル名を作る(`model-0001.md` / `model-20261031-member.md`)。 */
export function specFileName(kind: SpecKind, number: DocId): string {
  return `${kind}-${padSpecNumber(number)}.md`;
}

/**
 * 生の並びを検査して `SpecMeta` に組み上げる。
 *
 * **誤りは日本語の文で返す。** 誤りが1つでもあれば `meta` は `null` である。
 */
export function validateSpecMeta(
  kind: SpecKind,
  entries: RawEntry[],
): { meta: SpecMeta | null; errors: string[] } {
  const errors: string[] = [];
  const keys = specMetaKeys(kind);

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
      `front matter に必要なキーが足りない: ${missing.join(", ")}。必要なキーは ${keys.join(", ")} の${String(keys.length)}個で、空の配列も \`[]\` と明示して書くこと`,
    );
  }
  const extra = [...seen.keys()].filter((key) => !keys.includes(key));
  if (extra.length > 0) {
    errors.push(
      `front matter に余計なキーがある: ${extra.join(", ")}。${kind} の仕様に書けるのは ${keys.join(", ")} の${String(keys.length)}個だけである`,
    );
  }

  const numberRaw = seen.get(kind);
  let number: DocId | null = null;
  if (numberRaw !== undefined) {
    number = parseDocId(numberRaw);
    if (number === null) {
      errors.push(
        `\`${kind}\` は \`YYYYMMDD-slug\`(新形式。slug は英小文字・数字・ハイフンで40文字以内)か整数(旧形式)でなければならない(今は \`${numberRaw}\`)`,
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
  let status: SpecStatus | null = null;
  if (statusRaw !== undefined) {
    const parsed = parseScalarValue(statusRaw) ?? "";
    if ((SPEC_STATUSES as readonly string[]).includes(parsed)) status = parsed as SpecStatus;
    else {
      errors.push(
        `\`status\` に書けるのは ${SPEC_STATUSES.join(" / ")} の4値だけである(今は \`${parsed}\`)`,
      );
    }
  }

  const fromRaw = seen.get("from");
  let from: SpecFrom | null = null;
  if (fromRaw !== undefined) {
    const parsed = parseScalarValue(fromRaw) ?? "";
    if ((SPEC_FROMS as readonly string[]).includes(parsed)) from = parsed as SpecFrom;
    else {
      errors.push(`\`from\` に書けるのは ${SPEC_FROMS.join(" / ")} の2値だけである(今は \`${parsed}\`)`);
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
      errors.push("`topic` は `[]` または `[認証, 会員]` の形の文字列配列でなければならない");
    } else if (items.length > SPEC_TOPIC_MAX) {
      errors.push(
        `\`topic\` は${String(SPEC_TOPIC_MAX)}個以下でなければならない(今は ${String(items.length)} 個)`,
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
      errors.push("`summary` が空である。その仕様が何を定めたかを1行で書くこと");
    } else if (parsed.includes("\n")) {
      errors.push("`summary` に改行を含めてはならない。1行で書くこと");
    } else if ([...parsed].length > SPEC_SUMMARY_MAX) {
      errors.push(
        `\`summary\` は${String(SPEC_SUMMARY_MAX)}文字以内でなければならない(今は ${String([...parsed].length)} 文字)`,
      );
    } else summary = parsed;
  }

  // status と関係リストの整合(ADR と同じ規則)。
  const supersededBy = lists.get("superseded_by");
  const amendedBy = lists.get("amended_by");
  if (status !== null && supersededBy !== undefined && amendedBy !== undefined) {
    if (status === "superseded") {
      if (supersededBy.length === 0) {
        errors.push("`status: superseded` なのに `superseded_by` が空である。どの仕様に置き換わったのかを ID で書くこと");
      }
      if (amendedBy.length > 0) {
        errors.push("`status: superseded` のときは `amended_by` を空(`[]`)にすること");
      }
    }
    if (status === "amended") {
      if (amendedBy.length === 0) {
        errors.push("`status: amended` なのに `amended_by` が空である。どの仕様が引き直したのかを ID で書くこと");
      }
      if (supersededBy.length > 0) {
        errors.push("`status: amended` のときは `superseded_by` を空(`[]`)にすること。丸ごと置き換わったのなら status は superseded である");
      }
    }
    if (status === "accepted" && (supersededBy.length > 0 || amendedBy.length > 0)) {
      errors.push(
        "`status: accepted` のときは `superseded_by` と `amended_by` の両方を空(`[]`)にしなければならない。置き換えられたなら superseded、一部を引き直されたなら amended にすること",
      );
    }
    // 否認(rejected)は後の仕様が覆したことを `amended_by` に書いてよい。置き換えは無い。
    if (status === "rejected" && supersededBy.length > 0) {
      errors.push("`status: rejected` のときは `superseded_by` を空(`[]`)にすること。後の仕様が覆したのなら `amended_by` に書くこと");
    }
  }

  if (errors.length > 0) return { meta: null, errors };

  const supersedes = lists.get("supersedes");
  if (
    number === null ||
    title === null ||
    status === null ||
    supersededBy === undefined ||
    amendedBy === undefined ||
    supersedes === undefined ||
    topic === null ||
    summary === null ||
    from === null
  ) {
    return { meta: null, errors: ["front matter を組み立てられなかった(検査の取りこぼし)"] };
  }

  return {
    meta: {
      kind,
      number,
      title,
      status,
      superseded_by: supersededBy,
      amended_by: amendedBy,
      supersedes,
      topic,
      summary,
      from,
    },
    errors: [],
  };
}

/** `SpecMeta` を front matter の文字列にする(末尾の改行まで含む)。キーの順序は `specMetaKeys` で固定。 */
export function serializeSpecFrontmatter(meta: SpecMeta): string {
  const list = (items: readonly string[]): string => `[${items.join(", ")}]`;
  return [
    "---",
    `${meta.kind}: ${serializeId(meta.number)}`,
    `title: ${serializeScalar(meta.title)}`,
    `status: ${meta.status}`,
    `superseded_by: ${list(meta.superseded_by.map(serializeId))}`,
    `amended_by: ${list(meta.amended_by.map(serializeId))}`,
    `supersedes: ${list(meta.supersedes.map(serializeId))}`,
    `topic: ${list(meta.topic)}`,
    `summary: ${serializeScalar(meta.summary)}`,
    `from: ${meta.from}`,
    "---",
    "",
  ].join("\n");
}

/** front matter を読んで型の付いた `SpecMeta` と本文を返す。壊れていれば `meta` は `null`。 */
export function parseSpecFrontmatter(
  kind: SpecKind,
  text: string,
): { meta: SpecMeta | null; body: string } {
  const { entries, body } = parseFrontmatterRaw(text);
  if (entries === null) return { meta: null, body };
  return { meta: validateSpecMeta(kind, entries).meta, body };
}

export interface SpecFile {
  kind: SpecKind;
  /** 種別ディレクトリ内のファイル名(`model-0001.md` / `model-<ID>.md`)。 */
  file: string;
  meta: SpecMeta | null;
  body: string;
}

/**
 * `<root>/<種別>/` の仕様を**ファイル名順**に全部読む。`index.md`(自動生成物)と `.md` 以外は対象外。
 * 種別のディレクトリがまだ無ければ空を返す。
 */
export function readSpecKind(root: string, kind: SpecKind): SpecFile[] {
  const dir = join(root, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md")
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((file) => {
      const { meta, body } = parseSpecFrontmatter(kind, readFileSync(join(dir, file), "utf8"));
      return { kind, file, meta, body };
    });
}
