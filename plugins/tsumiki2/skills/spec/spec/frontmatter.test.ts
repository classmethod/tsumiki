/**
 * `frontmatter.ts`(仕様)の単体検査。実 `docs/spec/` は1バイトも読まない。
 */

import { describe, expect, test } from "bun:test";
import {
  parseFrontmatterRaw,
  parseSpecFrontmatter,
  SPEC_FROMS,
  SPEC_KIND_LABELS,
  SPEC_KINDS,
  SPEC_STATUSES,
  type SpecMeta,
  serializeSpecFrontmatter,
  specFileName,
  specMetaKeys,
  validateSpecMeta,
} from "./frontmatter.ts";

const SAMPLE_META: SpecMeta = {
  kind: "model",
  number: 1,
  title: "ユーザ",
  status: "accepted",
  superseded_by: [],
  amended_by: [],
  supersedes: [],
  topic: [],
  summary: "利用者の管理をするモデル。権限管理も含む",
  from: "user",
};

function entriesOf(meta: SpecMeta): [string, string][] {
  const raw = parseFrontmatterRaw(serializeSpecFrontmatter(meta)).entries;
  if (raw === null) throw new Error("直列化した front matter を読み戻せなかった");
  return raw;
}

function errorsWith(overrides: Record<string, string | null>, meta: SpecMeta = SAMPLE_META): string[] {
  const rows = entriesOf(meta)
    .filter(([key]) => overrides[key] !== null)
    .map(([key, value]): [string, string] => [key, overrides[key] ?? value]);
  return validateSpecMeta(meta.kind, rows).errors;
}

describe("語彙の定義そのもの", () => {
  test("種別は7つ・status は4値・from は2値・キーは9個で、先頭のキーは種別名", () => {
    expect([...SPEC_KINDS]).toEqual(["request", "model", "state", "function", "screen", "role", "rule"]);
    expect([...SPEC_STATUSES]).toEqual(["accepted", "amended", "superseded", "rejected"]);
    expect([...SPEC_FROMS]).toEqual(["user", "ai"]);
    expect(specMetaKeys("screen")).toEqual([
      "screen",
      "title",
      "status",
      "superseded_by",
      "amended_by",
      "supersedes",
      "topic",
      "summary",
      "from",
    ]);
    expect(specFileName("model", 1)).toBe("model-0001.md");
    expect(specFileName("model", "20261031-member")).toBe("model-20261031-member.md");
  });
});

describe("parseSpecFrontmatter / serializeSpecFrontmatter", () => {
  test("直列化して読み戻すと同じ値になり、本文は1バイトも変わらない", () => {
    const body = "# ユーザ\n\n---\n\n本文中の水平線は終端ではない。\n";
    const { meta, body: readBody } = parseSpecFrontmatter("model", serializeSpecFrontmatter(SAMPLE_META) + body);
    expect(meta).toEqual(SAMPLE_META);
    expect(readBody).toBe(body);
  });

  test("引用が要る題・要約も往復できる", () => {
    const meta: SpecMeta = { ...SAMPLE_META, title: "[角括弧] で始まる", summary: "末尾にコロン:" };
    expect(parseSpecFrontmatter("model", serializeSpecFrontmatter(meta)).meta).toEqual(meta);
  });

  test("front matter が無ければ meta は null で、本文は全文", () => {
    const text = "# 本文だけ\n";
    expect(parseSpecFrontmatter("model", text)).toEqual({ meta: null, body: text });
  });
});

describe("validateSpecMeta", () => {
  test("見本の形はそのまま通る", () => {
    expect(validateSpecMeta("model", entriesOf(SAMPLE_META)).errors).toEqual([]);
  });

  test("番号のキーは種別名でなければならない(model の仕様に adr: は書けない)", () => {
    const rows = entriesOf(SAMPLE_META).map(([key, value]): [string, string] =>
      key === "model" ? ["adr", value] : [key, value],
    );
    const errors = validateSpecMeta("model", rows).errors.join("\n");
    expect(errors).toContain("足りない: model");
    expect(errors).toContain("余計なキーがある: adr");
  });

  test("state 種別の仕様(`state: 1` + `status: accepted`)は front matter 検査を通る", () => {
    const meta: SpecMeta = { ...SAMPLE_META, kind: "state" };
    const rows = entriesOf(meta);
    expect(rows[0]).toEqual(["state", "1"]);
    expect(rows.find(([key]) => key === "status")).toEqual(["status", "accepted"]);
    expect(validateSpecMeta("state", rows).errors).toEqual([]);
    expect(specFileName("state", 1)).toBe("state-0001.md");
    expect(SPEC_KIND_LABELS.state).toBe("状態遷移");
  });

  test("status は種別ではない(ディレクトリ・番号キーとして置けない)", () => {
    expect((SPEC_KINDS as readonly string[]).includes("status")).toBe(false);
    expect((SPEC_KINDS as readonly string[]).includes("state")).toBe(true);
  });

  test("status・from は語彙の外を落とす", () => {
    expect(errorsWith({ status: "draft" }).join("\n")).toContain("status");
    expect(errorsWith({ from: "human" }).join("\n")).toContain("from");
    expect(errorsWith({ from: null }).join("\n")).toContain("from");
  });

  test("topic は0〜3個で、重複を許さない(語彙は固定しない)", () => {
    expect(errorsWith({ topic: "[認証, 会員, 決済]" })).toEqual([]);
    expect(errorsWith({ topic: "[a, b, c, d]" }).join("\n")).toContain("3個以下");
    expect(errorsWith({ topic: "[認証, 認証]" }).join("\n")).toContain("2回以上");
  });

  test("status と superseded_by / amended_by の整合は ADR と同じ規則", () => {
    const errorsFor = (status: string, supersededBy: string, amendedBy: string): string[] =>
      errorsWith({ status, superseded_by: supersededBy, amended_by: amendedBy });
    expect(errorsFor("superseded", "[]", "[]").join("\n")).toContain("superseded_by");
    expect(errorsFor("superseded", "[2]", "[]")).toEqual([]);
    expect(errorsFor("amended", "[]", "[]").join("\n")).toContain("amended_by");
    expect(errorsFor("amended", "[]", "[2]")).toEqual([]);
    expect(errorsFor("accepted", "[2]", "[]").join("\n")).toContain("空");
    expect(errorsFor("rejected", "[]", "[2]")).toEqual([]);
    expect(errorsFor("rejected", "[2]", "[]").join("\n")).toContain("superseded_by");
  });

  test("summary は空でなく・80文字以内", () => {
    expect(errorsWith({ summary: '""' }).join("\n")).toContain("空");
    expect(errorsWith({ summary: `"${"あ".repeat(81)}"` }).join("\n")).toContain("80");
    expect(errorsWith({ summary: `"${"あ".repeat(80)}"` })).toEqual([]);
  });
});

describe("新形式の ID(YYYYMMDD-slug)", () => {
  test("番号のキーに新形式の ID を書け、クォートの有無どちらでも読める。関係リストは混在可", () => {
    const meta: SpecMeta = {
      ...SAMPLE_META,
      number: "20261031-member",
      status: "amended",
      amended_by: ["20261101-member-2"],
      supersedes: [1, "20261030-old"],
    };
    const text = serializeSpecFrontmatter(meta);
    expect(text).toContain("model: 20261031-member\n");
    expect(text).toContain("supersedes: [1, 20261030-old]\n");
    expect(parseSpecFrontmatter("model", text).meta).toEqual(meta);
    const quoted = text.replace("model: 20261031-member", 'model: "20261031-member"');
    expect(parseSpecFrontmatter("model", quoted).meta).toEqual(meta);
  });

  test("どちらの形でもない ID・要素は誤りにする", () => {
    expect(errorsWith({ model: "20261031_member" }).join("\n")).toContain("model");
    expect(errorsWith({ supersedes: "[1, x]" }).join("\n")).toContain("x");
  });
});
