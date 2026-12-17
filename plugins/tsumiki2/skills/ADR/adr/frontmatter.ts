/**
 * ADR のメタデータ(front matter)の読み書き。
 *
 * ## なぜ自前の YAML なのか
 *
 * **依存を1本も足さないため**である。このリポジトリには `package.json` が無く、
 * スクリプトは bun 単体で(`bun <ファイル>` / `bun test <ファイル>`)動かす。
 *
 * **代わりに、扱える YAML を意図的に狭くしている** —— 本モジュールが読めるのは
 * 「1行1キー・スカラーは1行・配列はフロー形式(`[a, b]`)」だけである。
 * ブロック配列(`- a` の並び)・入れ子・複数行文字列・アンカー・コメントは**1つも読めない**。
 * front matter を人が手で書くときは `serializeFrontmatter` が出す形に合わせること。
 *
 * ## この道具の限界(先に書く)
 *
 * 1. **YAML の部分集合しか読めない。** 上記のとおり。読めない行は「`key: value` として
 *    読めない行」として `validateMeta` が名指しで落とす —— **黙って無視はしない**が、
 *    **正しい YAML なのに読めない**ということは起こりうる。
 * 2. **本文の意味は1バイトも見ていない。** front matter と本文の食い違い(例: 本文の
 *    `## Status` には Superseded と書いてあるのに `status: accepted`)は検出できない。
 *    front matter は**本文の要約であって、本文から導出されたものではない。**
 * 3. **`summary` の中身の正しさは誰も見ていない。** 80文字以内で1行、という形しか見ない。
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type DocId, parseDocId, parseDocIdList, serializeId } from "./id.ts";

export type { DocId };

/** front matter のキー。**この順序で出力する**(順序も固定である)。 */
export const ADR_META_KEYS = [
  "adr",
  "title",
  "status",
  "superseded_by",
  "amended_by",
  "supersedes",
  "topic",
  "summary",
  "from",
] as const;

export type AdrMetaKey = (typeof ADR_META_KEYS)[number];

/** `status` に書ける4値。**これ以外は書けない。** */
export const ADR_STATUSES = ["accepted", "amended", "superseded", "rejected"] as const;

export type AdrStatus = (typeof ADR_STATUSES)[number];

/**
 * `from` に書ける2値。その ADR が誰の要求・決定から生まれたか。
 *
 * - `user`: ユーザの要求・決定による。打ち消し・引き直しには事前にユーザの決定が要る。
 *   **ユーザの要求で既存 ADR を変えるときは、一部の変更でも丸ごと置き換える(superseded)。**
 * - `ai`: AI が決めた。整合が取れていれば AI が変更してよい。
 */
export const ADR_FROMS = ["user", "ai"] as const;

export type AdrFrom = (typeof ADR_FROMS)[number];

/**
 * `topic` に書ける18語彙。**この並び順が索引の逆引きの並び順でもある。**
 *
 * **ここに語を足すことは、ADR の分類軸を1本増やすことである。**
 * 増やしたら索引の逆引きが増え、既存 ADR の分類を見直す必要が出る。安易に足さないこと。
 */
export const ADR_TOPICS = [
  "meta",
  "kernel",
  "storage",
  "vocabulary",
  "view",
  "form",
  "theme",
  "preset",
  "workflow",
  "function",
  "auth",
  "authz",
  "security",
  "ai",
  "concurrency",
  "requirements-doc",
  "ops",
  "distribution",
] as const;

export type AdrTopic = (typeof ADR_TOPICS)[number];

/** `topic` に書ける個数の上限(1個以上・3個以下)。 */
export const ADR_TOPIC_MAX = 3;

/** `summary` の長さの上限(コードポイント数)。 */
export const ADR_SUMMARY_MAX = 80;

export interface AdrMeta {
  /** 旧形式は整数(`12`)、新形式は `YYYYMMDD-slug` の文字列(`id.ts`)。 */
  adr: DocId;
  title: string;
  status: AdrStatus;
  /** 関係リストは整数と ID 文字列を混ぜて書ける。比較は `normalizeId` で行う。 */
  superseded_by: DocId[];
  amended_by: DocId[];
  supersedes: DocId[];
  topic: AdrTopic[];
  summary: string;
  from: AdrFrom;
}

/** 生の front matter の1行(キーと、まだ型の付いていない値)。 */
export type RawEntry = [key: string, value: string];

const LIST_KEYS = ["superseded_by", "amended_by", "supersedes"] as const;

const KEY_LINE = /^([A-Za-z_][A-Za-z0-9_-]*):[ \t]*(.*)$/;

function stripCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

/**
 * front matter を「キーと生の文字列」の並びとして読む。
 *
 * **知らないキーも捨てない**(余計なキーを検出するのは `validateMeta` の仕事であり、
 * ここで落とすと「余計なキーがある」と言えなくなる)。
 * front matter が無い場合は `entries: null` と、**入力そのもの**を `body` として返す。
 */
export function parseFrontmatterRaw(text: string): { entries: RawEntry[] | null; body: string } {
  if (!/^---\r?\n/.test(text)) return { entries: null, body: text };

  const lines = text.split("\n");
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (stripCarriageReturn(lines[i] ?? "") === "---") {
      end = i;
      break;
    }
  }
  // 閉じの `---` が無いものは front matter ではない(本文を食わないための判断)。
  if (end === -1) return { entries: null, body: text };

  const entries: RawEntry[] = [];
  for (let i = 1; i < end; i++) {
    const line = stripCarriageReturn(lines[i] ?? "");
    if (line.trim() === "") continue;
    const matched = KEY_LINE.exec(line);
    if (matched === null) {
      // 読めない行も落とさずに残す。キーを空にして「読めなかった」と印を付ける。
      entries.push(["", line]);
      continue;
    }
    entries.push([matched[1] ?? "", matched[2] ?? ""]);
  }

  return { entries, body: lines.slice(end + 1).join("\n") };
}

function unquote(value: string): string | null {
  let out = "";
  for (let i = 1; i < value.length - 1; i++) {
    const ch = value[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = value[i + 1];
    i++;
    if (next === "n") out += "\n";
    else if (next === "t") out += "\t";
    else if (next === '"') out += '"';
    else if (next === "\\") out += "\\";
    else return null;
  }
  return out;
}

/**
 * 1行スカラーを読む。二重引用符で囲まれていれば外し、そうでなければ末尾の空白を落とす。
 * 引用符が閉じていない/知らないエスケープがあるときは `null`。
 */
export function parseScalarValue(raw: string): string | null {
  const trimmed = raw.trimEnd();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return unquote(trimmed);
  }
  return trimmed;
}

/** フロー形式の配列(`[]` / `[a, b]`)を読む。形が違えば `null`。 */
export function parseListValue(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (inner === "") return [];
  const items = inner.split(",").map((item) => item.trim());
  if (items.some((item) => item === "")) return null;
  return items;
}

const YAML_SPECIAL_HEAD = new Set([
  "-",
  "?",
  ":",
  ",",
  "[",
  "]",
  "{",
  "}",
  "#",
  "&",
  "*",
  "!",
  "|",
  ">",
  "'",
  '"',
  "%",
  "@",
  "`",
]);

function needsQuote(value: string): boolean {
  if (value === "") return true;
  if (value !== value.trim()) return true;
  if (YAML_SPECIAL_HEAD.has(value.slice(0, 1))) return true;
  if (value.includes(": ") || value.endsWith(":")) return true;
  if (value.includes(" #")) return true;
  if (value.includes('"') || value.includes("\\")) return true;
  if (value.includes("\n") || value.includes("\r") || value.includes("\t")) return true;
  if (/^(?:true|false|null|yes|no|on|off|~)$/i.test(value)) return true;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) return true;
  return false;
}

/** 1行スカラーを front matter に書ける形にする(必要なときだけ二重引用符で囲む)。 */
export function serializeScalar(value: string): string {
  if (!needsQuote(value)) return value;
  const escaped = value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\n")
    .replaceAll("\t", "\\t");
  return `"${escaped}"`;
}

/**
 * 関係リスト(`[12, 20261031-x]`)を読む。誤りは `errors` に積み、そのときは `null` を返す。
 * spec / pitfall からも使う。
 */
export function parseIdListOrError(key: string, raw: string, errors: string[]): DocId[] | null {
  const parsed = parseDocIdList(raw);
  if (parsed === null) {
    errors.push(
      `\`${key}\` は \`[]\` または \`[20261031-some-slug, 12]\` の形の ID の配列でなければならない(今は \`${raw}\`)`,
    );
    return null;
  }
  if (parsed.bad.length > 0) {
    errors.push(
      `\`${key}\` に ID として読めない要素がある: ${parsed.bad.join(", ")}。書けるのは \`YYYYMMDD-slug\`(新形式)か整数(旧形式)だけ`,
    );
    return null;
  }
  return parsed.ids;
}

/**
 * 生の並びを検査して `AdrMeta` に組み上げる。
 *
 * **誤りは日本語の文で返す。** 呼び出し側(検査・ツール)はファイル名を頭に付けて出すだけでよい。
 * 誤りが1つでもあれば `meta` は `null` である(**半端に型が付いた値を渡さない**)。
 */
export function validateMeta(entries: RawEntry[]): { meta: AdrMeta | null; errors: string[] } {
  const errors: string[] = [];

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

  const missing = ADR_META_KEYS.filter((key) => !seen.has(key));
  if (missing.length > 0) {
    errors.push(
      `front matter に必要なキーが足りない: ${missing.join(", ")}。必要なキーは ${ADR_META_KEYS.join(", ")} の${String(ADR_META_KEYS.length)}個で、空の配列も \`[]\` と明示して書くこと`,
    );
  }

  const extra = [...seen.keys()].filter(
    (key) => !(ADR_META_KEYS as readonly string[]).includes(key),
  );
  if (extra.length > 0) {
    errors.push(
      `front matter に余計なキーがある: ${extra.join(", ")}。書けるのは ${ADR_META_KEYS.join(", ")} の${String(ADR_META_KEYS.length)}個だけなので、この行を消すこと`,
    );
  }

  const adrRaw = seen.get("adr");
  let adr: DocId | null = null;
  if (adrRaw !== undefined) {
    adr = parseDocId(adrRaw);
    if (adr === null) {
      errors.push(
        `\`adr\` は \`YYYYMMDD-slug\`(新形式。slug は英小文字・数字・ハイフンで40文字以内)か整数(旧形式)でなければならない(今は \`${adrRaw}\`)`,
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
  let status: AdrStatus | null = null;
  if (statusRaw !== undefined) {
    const parsed = parseScalarValue(statusRaw) ?? "";
    if ((ADR_STATUSES as readonly string[]).includes(parsed)) status = parsed as AdrStatus;
    else {
      errors.push(
        `\`status\` に書けるのは ${ADR_STATUSES.join(" / ")} の4値だけである(今は \`${parsed}\`)`,
      );
    }
  }

  const fromRaw = seen.get("from");
  let from: AdrFrom | null = null;
  if (fromRaw !== undefined) {
    const parsed = parseScalarValue(fromRaw) ?? "";
    if ((ADR_FROMS as readonly string[]).includes(parsed)) from = parsed as AdrFrom;
    else {
      errors.push(
        `\`from\` に書けるのは ${ADR_FROMS.join(" / ")} の2値だけである(今は \`${parsed}\`)`,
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
  let topic: AdrTopic[] | null = null;
  if (topicRaw !== undefined) {
    const items = parseListValue(topicRaw);
    if (items === null) {
      errors.push(`\`topic\` は \`[view, preset]\` の形の文字列配列でなければならない`);
    } else {
      const unknown = items.filter((item) => !(ADR_TOPICS as readonly string[]).includes(item));
      if (unknown.length > 0) {
        errors.push(
          `\`topic\` に語彙の外の語がある: ${unknown.join(", ")}。書けるのは ${ADR_TOPICS.join(" / ")} の18語だけである`,
        );
      }
      if (items.length === 0 || items.length > ADR_TOPIC_MAX) {
        errors.push(
          `\`topic\` は1個以上${String(ADR_TOPIC_MAX)}個以下でなければならない(今は ${String(items.length)} 個)。主題を絞れないなら、その ADR は2本に割れている疑いがある`,
        );
      }
      const duplicated = items.filter((item, index) => items.indexOf(item) !== index);
      if (duplicated.length > 0) {
        errors.push(`\`topic\` に同じ語が2回以上ある: ${[...new Set(duplicated)].join(", ")}`);
      }
      if (unknown.length === 0) topic = items as AdrTopic[];
    }
  }

  const summaryRaw = seen.get("summary");
  let summary: string | null = null;
  if (summaryRaw !== undefined) {
    const parsed = parseScalarValue(summaryRaw);
    if (parsed === null) {
      errors.push(`\`summary\` の引用符が閉じていない(今は \`${summaryRaw}\`)`);
    } else if (parsed.trim() === "") {
      errors.push("`summary` が空である。その ADR が何を決めたかを1行で書くこと");
    } else if (parsed.includes("\n")) {
      errors.push("`summary` に改行を含めてはならない。1行で書くこと");
    } else if ([...parsed].length > ADR_SUMMARY_MAX) {
      errors.push(
        `\`summary\` は${String(ADR_SUMMARY_MAX)}文字以内でなければならない(今は ${String([...parsed].length)} 文字)。索引の1セルに収まる長さまで削ること`,
      );
    } else summary = parsed;
  }

  // status と関係リストの整合。「置換済みなのに置換先が無い」を許すと索引が行き止まりになる。
  const supersededBy = lists.get("superseded_by");
  const amendedBy = lists.get("amended_by");
  if (status !== null && supersededBy !== undefined && amendedBy !== undefined) {
    if (status === "superseded") {
      if (supersededBy.length === 0) {
        errors.push(
          "`status: superseded` なのに `superseded_by` が空である。どの ADR に置き換わったのかを ID で書くこと",
        );
      }
      if (amendedBy.length > 0) {
        errors.push(
          `\`status: superseded\` のときは \`amended_by\` を空(\`[]\`)にすること(今は [${amendedBy.join(", ")}])。丸ごと置き換わった ADR に「一部だけ引き直された」は無い`,
        );
      }
    }
    if (status === "amended") {
      if (amendedBy.length === 0) {
        errors.push(
          "`status: amended` なのに `amended_by` が空である。どの ADR が引き直したのかを ID で書くこと",
        );
      }
      if (supersededBy.length > 0) {
        errors.push(
          `\`status: amended\` のときは \`superseded_by\` を空(\`[]\`)にすること(今は [${supersededBy.join(", ")}])。丸ごと置き換わったのなら status は superseded である`,
        );
      }
    }
    if (status === "accepted" && (supersededBy.length > 0 || amendedBy.length > 0)) {
      errors.push(
        `\`status: accepted\` のときは \`superseded_by\` と \`amended_by\` の両方を空(\`[]\`)にしなければならない(今は superseded_by = [${supersededBy.join(", ")}] / amended_by = [${amendedBy.join(", ")}])。置き換えられたなら superseded、一部を引き直されたなら amended にすること`,
      );
    }
    // **却下は `amended_by` を持ってよい。** 却下の判定が**後の ADR で覆る**ことはある。
    // **その事実を書けないと、却下の記録を根拠に「今日できない」と誤って答える**という、
    // 古い ADR を読む害の中で最も実害が大きい形になる。
    // 一方で `superseded_by` は今日も空でなければならない ——
    // 「却下されたものが丸ごと別の ADR に置き換わる」は意味を成さない。
    if (status === "rejected" && supersededBy.length > 0) {
      errors.push(
        `\`status: rejected\` のときは \`superseded_by\` を空(\`[]\`)にすること(今は [${supersededBy.join(", ")}])。後の審査が覆したのなら \`amended_by\` に書くこと`,
      );
    }
  }

  if (errors.length > 0) return { meta: null, errors };

  const supersedes = lists.get("supersedes");
  if (
    adr === null ||
    title === null ||
    status === null ||
    supersededBy === undefined ||
    amendedBy === undefined ||
    supersedes === undefined ||
    topic === null ||
    summary === null ||
    from === null
  ) {
    // ここに来るのは上の検査が誤りを1件も積まずに値を落とした場合だけである(想定外)。
    return { meta: null, errors: ["front matter を組み立てられなかった(検査の取りこぼし)"] };
  }

  return {
    meta: {
      adr,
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

/**
 * front matter を読んで型の付いた `AdrMeta` と本文を返す。
 *
 * **本文は1バイトも加工しない。** front matter が無い/壊れている場合、`meta` は `null` になる
 * (壊れている場合でも、front matter を剥がした本文は返す)。誤りの中身が要るときは
 * `parseFrontmatterRaw` + `validateMeta` を使うこと。
 */
export function parseFrontmatter(text: string): { meta: AdrMeta | null; body: string } {
  const { entries, body } = parseFrontmatterRaw(text);
  if (entries === null) return { meta: null, body };
  return { meta: validateMeta(entries).meta, body };
}

/**
 * `AdrMeta` を front matter の文字列にする(末尾の改行まで含む)。
 *
 * **キーの順序は `ADR_META_KEYS` で固定**であり、**空配列も `[]` と明示して出す**
 * (キーを省くと「書き忘れ」と「空」が区別できなくなる)。
 */
export function serializeFrontmatter(meta: AdrMeta): string {
  const lines = ["---"];
  for (const key of ADR_META_KEYS) {
    if (key === "adr") lines.push(`adr: ${serializeId(meta.adr)}`);
    else if (key === "title") lines.push(`title: ${serializeScalar(meta.title)}`);
    else if (key === "status") lines.push(`status: ${meta.status}`);
    else if (key === "topic") lines.push(`topic: [${meta.topic.join(", ")}]`);
    else if (key === "summary") lines.push(`summary: ${serializeScalar(meta.summary)}`);
    else if (key === "from") lines.push(`from: ${meta.from}`);
    else lines.push(`${key}: [${meta[key].map(serializeId).join(", ")}]`);
  }
  lines.push("---", "");
  return lines.join("\n");
}

export interface AdrFile {
  /** ディレクトリ内のファイル名(`docs/adr/` からの相対。索引のリンクにそのまま使う)。 */
  file: string;
  meta: AdrMeta | null;
  body: string;
}

/**
 * ディレクトリ内の ADR を**ファイル名順**に全部読む。
 *
 * `index.md`(自動生成物)と `.md` 以外は対象外である。
 */
export function readAllAdrs(dir: string): AdrFile[] {
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md")
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return files.map((file) => {
    const text = readFileSync(join(dir, file), "utf8");
    const { meta, body } = parseFrontmatter(text);
    return { file, meta, body };
  });
}
