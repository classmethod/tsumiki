/**
 * `id.ts`(文書 ID の新旧2形式)の単体検査。ファイル系は触らない。
 */

import { describe, expect, test } from "bun:test";
import {
  compareIds,
  displayId,
  ID_SLUG_MAX,
  isNewId,
  newIdProblem,
  normalizeId,
  parseDocId,
  parseDocIdList,
  serializeId,
} from "./id.ts";

describe("isNewId / newIdProblem", () => {
  test("`YYYYMMDD-slug` を受け付ける", () => {
    expect(isNewId("20261031-cache-policy")).toBe(true);
    expect(isNewId("20260101-a")).toBe(true);
    expect(isNewId("20260101-a1-b2")).toBe(true);
  });

  test("形の違うものは受け付けない(大文字・下線・連続ハイフン・日付の桁違い・空の slug)", () => {
    for (const bad of [
      "20261031-Cache",
      "20261031-cache_policy",
      "20261031-cache--policy",
      "20261031-cache-",
      "2026-10-31-cache",
      "2026103-cache",
      "20261031-",
      "20261031",
      "12",
    ]) {
      expect(isNewId(bad), bad).toBe(false);
    }
  });

  test(`slug は${String(ID_SLUG_MAX)}文字まで`, () => {
    expect(isNewId(`20261031-${"a".repeat(ID_SLUG_MAX)}`)).toBe(true);
    expect(isNewId(`20261031-${"a".repeat(ID_SLUG_MAX + 1)}`)).toBe(false);
    expect(newIdProblem(`20261031-${"a".repeat(ID_SLUG_MAX + 1)}`)).toContain("40");
  });

  test("暦に無い日付は受け付けない", () => {
    expect(isNewId("20260231-x")).toBe(false);
    expect(newIdProblem("20260231-x")).toContain("日付");
    expect(newIdProblem("20260228-x")).toBeNull();
  });
});

describe("parseDocId", () => {
  test("整数(旧形式)は number、新形式は文字列で返す。引用符の有無は問わない", () => {
    expect(parseDocId("12")).toBe(12);
    expect(parseDocId("0012")).toBe(12);
    expect(parseDocId('"12"')).toBe(12);
    expect(parseDocId("20261031-cache-policy")).toBe("20261031-cache-policy");
    expect(parseDocId('"20261031-cache-policy"')).toBe("20261031-cache-policy");
    expect(parseDocId("'20261031-cache-policy'")).toBe("20261031-cache-policy");
    expect(parseDocId(" 7 ")).toBe(7);
  });

  test("どちらの形でもなければ null", () => {
    expect(parseDocId("いち")).toBeNull();
    expect(parseDocId("")).toBeNull();
    expect(parseDocId("ADR-12")).toBeNull();
    expect(parseDocId('"20261031-cache')).toBeNull();
  });
});

describe("parseDocIdList", () => {
  test("整数と ID 文字列の混在を読む", () => {
    expect(parseDocIdList('[12, "20261031-cache-policy", 20261101-other]')).toEqual({
      ids: [12, "20261031-cache-policy", "20261101-other"],
      bad: [],
    });
    expect(parseDocIdList("[]")).toEqual({ ids: [], bad: [] });
  });

  test("読めない要素を名指しする。配列の形でなければ null", () => {
    expect(parseDocIdList("[12, x]")).toEqual({ ids: [12], bad: ["x"] });
    expect(parseDocIdList("12")).toBeNull();
  });
});

describe("normalizeId / displayId / serializeId", () => {
  test("整数 12 と文字列 \"0012\" は同じ正規形になる", () => {
    expect(normalizeId(12)).toBe("12");
    expect(normalizeId("0012")).toBe("12");
    expect(normalizeId("20261031-x")).toBe("20261031-x");
  });

  test("表示は旧番号を4桁ゼロ埋め、新 ID はそのまま", () => {
    expect(displayId(12)).toBe("0012");
    expect(displayId("12")).toBe("0012");
    expect(displayId("20261031-x")).toBe("20261031-x");
  });

  test("書き出しは引用符なし。読み戻すと同じ値になる", () => {
    for (const id of [0, 12, "20261031-cache-policy", "20261031-1e5", "20261031-true"]) {
      const text = serializeId(id);
      expect(text.startsWith('"')).toBe(false);
      expect(parseDocId(text)).toEqual(id);
    }
  });
});

describe("compareIds", () => {
  test("旧番号の昇順 → 新 ID の辞書順(= 日付順)", () => {
    const ids = ["20261101-b", 30, "20261031-z", 2, "20261031-a", "0010"];
    expect([...ids].sort(compareIds)).toEqual([2, "0010", 30, "20261031-a", "20261031-z", "20261101-b"]);
  });
});
