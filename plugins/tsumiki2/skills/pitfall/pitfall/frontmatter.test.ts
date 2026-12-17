/**
 * `frontmatter.ts`(躓き)の単体検査。実 `docs/pitfalls/` は1バイトも読まない。
 * 検査観点 F1〜F8 は各テスト名の先頭に付けてある。
 */

import { describe, expect, test } from "bun:test";
import {
  type PitfallMeta,
  parseFrontmatterRaw,
  parsePitfallFrontmatter,
  pitfallFileName,
  pitfallMetaKeys,
  serializePitfallFrontmatter,
  validatePitfallMeta,
} from "./frontmatter.ts";

const BASE: PitfallMeta = {
  number: 1,
  title: "bun が見つからない",
  status: "active",
  superseded_by: [],
  supersedes: [],
  topic: ["bun", "mise"],
  summary: "bun が command not found になる",
  found: "2026-10-18",
  resolved_by: "",
};

function entriesOf(meta: PitfallMeta): [string, string][] {
  const raw = parseFrontmatterRaw(serializePitfallFrontmatter(meta)).entries;
  if (raw === null) throw new Error("直列化した front matter を読み戻せなかった");
  return raw;
}

/** 値を差し替える(null ならキーごと消す)。 */
function errorsWith(overrides: Record<string, string | null>, meta: PitfallMeta = BASE): string[] {
  const rows = entriesOf(meta)
    .filter(([key]) => overrides[key] !== null)
    .map(([key, value]): [string, string] => [key, overrides[key] ?? value]);
  return validatePitfallMeta(rows).errors;
}

describe("F1 正しい front matter を読める", () => {
  test("F1: 見本の形を読んで PitfallMeta になる。キーは9個で先頭は pitfall", () => {
    expect(pitfallMetaKeys()).toEqual([
      "pitfall", "title", "status", "superseded_by", "supersedes", "topic", "summary", "found", "resolved_by",
    ]);
    const { meta, body } = parsePitfallFrontmatter(`${serializePitfallFrontmatter(BASE)}# 題\n`);
    expect(meta).toEqual(BASE);
    expect(body).toBe("# 題\n");
    expect(pitfallFileName(12)).toBe("pitfall-0012.md");
    expect(pitfallFileName("20261031-tz-shift")).toBe("pitfall-20261031-tz-shift.md");
  });

  test("F1: resolved と superseded の正しい組も読める", () => {
    const resolved: PitfallMeta = { ...BASE, status: "resolved", resolved_by: "mise.toml で固定した" };
    expect(validatePitfallMeta(entriesOf(resolved)).errors).toEqual([]);
    const superseded: PitfallMeta = { ...BASE, status: "superseded", superseded_by: [2] };
    expect(validatePitfallMeta(entriesOf(superseded)).errors).toEqual([]);
  });
});

describe("F2 必須キー欠落・未知キー", () => {
  test("F2: キーが足りないと赤", () => {
    expect(errorsWith({ found: null }).join("\n")).toContain("足りない");
  });
  test("F2: 未知キーは赤", () => {
    const rows = [...entriesOf(BASE), ["from", "user"] as [string, string]];
    expect(validatePitfallMeta(rows).errors.join("\n")).toContain("余計なキー");
  });
  test("F2: 同じキーの重複と、キー: 値に読めない行は赤", () => {
    const dup = [...entriesOf(BASE), ["title", "x"] as [string, string]];
    expect(validatePitfallMeta(dup).errors.join("\n")).toContain("2回以上");
    const bad = [...entriesOf(BASE), ["", "ゴミ"] as [string, string]];
    expect(validatePitfallMeta(bad).errors.join("\n")).toContain("読めない行");
  });
});

describe("F3 status の値域", () => {
  test("F3: active / resolved / superseded 以外は赤", () => {
    expect(errorsWith({ status: "accepted" }).join("\n")).toContain("active / resolved / superseded");
  });
});

describe("F4 superseded と superseded_by の整合", () => {
  test("F4: superseded なのに superseded_by が空なら赤", () => {
    expect(errorsWith({ status: "superseded" }).join("\n")).toContain("superseded_by");
  });
  test("F4: active なのに superseded_by があれば赤", () => {
    expect(errorsWith({ superseded_by: "[2]" }).join("\n")).toContain("superseded_by");
  });
  test("F4: ID として読めない要素の配列は赤", () => {
    expect(errorsWith({ supersedes: "[a]" }).join("\n")).toContain("ID として読めない");
  });
});

describe("F5 resolved と resolved_by の整合", () => {
  test("F5: resolved なのに resolved_by が空なら赤", () => {
    expect(errorsWith({ status: "resolved" }).join("\n")).toContain("resolved_by");
  });
  test("F5: resolved 以外で resolved_by が空文字でなければ赤", () => {
    expect(errorsWith({ resolved_by: "直した" }).join("\n")).toContain("resolved_by");
  });
  test("F5: resolved_by が改行を含む(引用符の中の \\n)なら赤", () => {
    expect(errorsWith({ status: "resolved", resolved_by: '"a\\nb"' }).join("\n")).toContain("1行");
  });
});

describe("F6 found の形式", () => {
  test("F6: YYYY-MM-DD 以外は赤。実在しない日付も赤", () => {
    expect(errorsWith({ found: "2026/10/18" }).join("\n")).toContain("YYYY-MM-DD");
    expect(errorsWith({ found: "2026-02-31" }).join("\n")).toContain("YYYY-MM-DD");
    expect(errorsWith({ found: "2026-10-18" })).toEqual([]);
  });
});

describe("F7 topic と summary", () => {
  test("F7: topic は0〜3語。4語は赤、0語は緑、重複は赤", () => {
    expect(errorsWith({ topic: "[a, b, c, d]" }).join("\n")).toContain("3個以下");
    expect(errorsWith({ topic: "[]" })).toEqual([]);
    expect(errorsWith({ topic: "[a, a]" }).join("\n")).toContain("同じ語");
  });
  test("F7: summary は80文字以内の空でない1行", () => {
    expect(errorsWith({ summary: JSON.stringify("あ".repeat(81)) }).join("\n")).toContain("80文字以内");
    expect(errorsWith({ summary: JSON.stringify("あ".repeat(80)) })).toEqual([]);
    expect(errorsWith({ summary: '""' }).join("\n")).toContain("空");
    expect(errorsWith({ summary: '"a\\nb"' }).join("\n")).toContain("改行");
  });
});

describe("F8 往復", () => {
  test("F8: serialize → parse が元に戻る(引用が要る文字を含む題・要約でも)", () => {
    const metas: PitfallMeta[] = [
      BASE,
      { ...BASE, title: "`bun test` が 0 件になる: 値に # と \"", summary: "a: b # c", topic: [] },
      { ...BASE, status: "resolved", resolved_by: "mise.toml で bun 1.4.0 を固定した" },
      { ...BASE, number: 3, status: "superseded", superseded_by: [4, 5], supersedes: [2] },
    ];
    for (const meta of metas) {
      const text = `${serializePitfallFrontmatter(meta)}本文\n`;
      expect(parsePitfallFrontmatter(text).meta).toEqual(meta);
    }
  });
});

describe("F9 新形式の ID(YYYYMMDD-slug)", () => {
  test("F9: pitfall に新形式の ID を書け、クォートの有無どちらでも読める。関係リストは混在可", () => {
    const meta: PitfallMeta = {
      ...BASE,
      number: "20261031-tz-shift",
      status: "superseded",
      superseded_by: ["20261101-tz-shift-2"],
      supersedes: [3, "20261030-old"],
    };
    const text = serializePitfallFrontmatter(meta);
    expect(text).toContain("pitfall: 20261031-tz-shift\n");
    expect(text).toContain("supersedes: [3, 20261030-old]\n");
    expect(parsePitfallFrontmatter(`${text}本文\n`).meta).toEqual(meta);
    const quoted = text.replace("pitfall: 20261031-tz-shift", 'pitfall: "20261031-tz-shift"');
    expect(parsePitfallFrontmatter(`${quoted}本文\n`).meta).toEqual(meta);
  });

  test("F9: どちらの形でもない ID は赤", () => {
    expect(errorsWith({ pitfall: "20261031_tz" }).join("\n")).toContain("pitfall");
    expect(errorsWith({ pitfall: "いち" }).join("\n")).toContain("pitfall");
  });
});
