/**
 * 文書(ADR / 仕様 / 躓き)の ID。**新旧2形式を受け付ける。**
 *
 * - **旧形式**: 整数(`adr: 12`、ファイル名は4桁ゼロ埋め)。既存の文書はこのまま有効である。
 * - **新形式**: `YYYYMMDD-slug`(例 `20261031-cache-policy`)。日付は作成日、slug は英小文字・数字を
 *   ハイフンでつないだ40文字以内の短い名前。**新しい文書はこちらで作る。**
 *   複数人が並行して文書を足しても「次の番号」を取り合わずに済むための形である。
 *
 * 関係リスト(`supersedes` など)には両形式を混ぜて書ける。比較は `normalizeId` の正規形で行う
 * (整数 12 と文字列 `"0012"` は同じ文書を指す)。
 *
 * front matter を読む部品(`frontmatter.ts`)はこのモジュールを使う。循環を避けるため、
 * ここでは `frontmatter.ts` を import しない。
 */

/** 文書 ID。旧形式は number、新形式は `YYYYMMDD-slug` の文字列。 */
export type DocId = number | string;

/** 新形式の ID の形。 */
export const NEW_ID_PATTERN = /^\d{8}-[a-z0-9]+(-[a-z0-9]+)*$/;

/** 新形式の slug(日付とハイフンの後ろ)の長さの上限。 */
export const ID_SLUG_MAX = 40;

/** `YYYYMMDD` が暦の上で実在する日付か。 */
function isRealCompactDate(text: string): boolean {
  const matched = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (matched === null) return false;
  const [year, month, day] = [Number(matched[1]), Number(matched[2]), Number(matched[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** 新形式の ID として何が悪いかを日本語で返す。問題が無ければ `null`。 */
export function newIdProblem(text: string): string | null {
  if (!NEW_ID_PATTERN.test(text)) {
    return `\`${text}\` は \`YYYYMMDD-slug\`(slug は英小文字・数字をハイフンでつなぐ)の形ではない`;
  }
  const slug = text.slice(9);
  if (slug.length > ID_SLUG_MAX) {
    return `\`${text}\` の slug が ${String(slug.length)} 文字ある。${String(ID_SLUG_MAX)}文字以内にすること`;
  }
  if (!isRealCompactDate(text.slice(0, 8))) {
    return `\`${text}\` の日付 ${text.slice(0, 8)} は暦に無い`;
  }
  return null;
}

/** 新形式の ID か。 */
export function isNewId(text: string): boolean {
  return newIdProblem(text) === null;
}

function stripQuotes(text: string): string | null {
  const trimmed = text.trim();
  const head = trimmed.slice(0, 1);
  if (head === '"' || head === "'") {
    if (trimmed.length < 2 || !trimmed.endsWith(head)) return null;
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * front matter の生の値を ID として読む。引用符(`"` / `'`)の有無は問わない。
 * 整数なら number、新形式なら文字列、どちらでもなければ `null`。
 */
export function parseDocId(raw: string): DocId | null {
  const text = stripQuotes(raw);
  if (text === null || text === "") return null;
  if (/^\d+$/.test(text)) return Number(text);
  return isNewId(text) ? text : null;
}

/**
 * フロー形式の配列(`[]` / `[12, 20261031-x]`)を ID の並びとして読む。
 * 配列の形でなければ `null`。読めない要素は `bad` に入れて返す(読めた要素は `ids`)。
 */
export function parseDocIdList(raw: string): { ids: DocId[]; bad: string[] } | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (inner === "") return { ids: [], bad: [] };
  const ids: DocId[] = [];
  const bad: string[] = [];
  for (const item of inner.split(",").map((part) => part.trim())) {
    const id = parseDocId(item);
    if (id === null) bad.push(item === "" ? "(空の要素)" : item);
    else ids.push(id);
  }
  return { ids, bad };
}

/** 比較用の正規形。旧番号は先頭のゼロを落とした整数の文字列(`12`)、新 ID はそのまま。 */
export function normalizeId(id: DocId): string {
  if (typeof id === "number") return String(id);
  return /^\d+$/.test(id) ? String(Number(id)) : id;
}

/** 2つの ID が同じ文書を指すか。 */
export function sameId(a: DocId, b: DocId): boolean {
  return normalizeId(a) === normalizeId(b);
}

/** 旧形式(整数)の ID か。 */
export function isLegacyId(id: DocId): boolean {
  return typeof id === "number" || /^\d+$/.test(id);
}

/** 表示用。旧番号は4桁ゼロ埋め(`0012`)、新 ID はそのまま。 */
export function displayId(id: DocId): string {
  const key = normalizeId(id);
  return /^\d+$/.test(key) ? key.padStart(4, "0") : key;
}

/**
 * front matter に書く形。**引用符を付けない。**
 * 新形式は先頭が8桁の数字とハイフンなので、YAML でも数値・日付・真偽値には読まれない。
 */
export function serializeId(id: DocId): string {
  return typeof id === "number" ? String(id) : id;
}

/** 並び順: 旧番号の昇順 → 新 ID の辞書順(= 日付順)。 */
export function compareIds(a: DocId, b: DocId): number {
  const ka = normalizeId(a);
  const kb = normalizeId(b);
  const la = /^\d+$/.test(ka);
  const lb = /^\d+$/.test(kb);
  if (la && lb) return Number(ka) - Number(kb);
  if (la) return -1;
  if (lb) return 1;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}
