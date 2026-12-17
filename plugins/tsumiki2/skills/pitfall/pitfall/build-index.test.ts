/**
 * `build-index.ts`(躓き)の生成器の単体検査。実 `docs/pitfalls/` は1バイトも読まない。
 * 索引はコミットしない生成物なので、実物との突合(ドリフト検査)は無い。
 * 検査観点 B1〜B4 は各テスト名の先頭に付けてある。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAllIndexes, buildIndex, type PitfallIndexEntry } from "./build-index.ts";
import { type PitfallMeta, serializePitfallFrontmatter } from "./frontmatter.ts";

function meta(number: PitfallMeta["number"], overrides: Partial<PitfallMeta> = {}): PitfallMeta {
  return {
    number,
    title: `躓き${String(number)}`,
    status: "active",
    superseded_by: [],
    supersedes: [],
    topic: [],
    summary: `要約${String(number)}`,
    found: "2026-10-18",
    resolved_by: "",
    ...overrides,
  };
}

function entry(number: number, overrides: Partial<PitfallMeta> = {}): PitfallIndexEntry {
  return { file: `pitfall-${String(number).padStart(4, "0")}.md`, meta: meta(number, overrides) };
}

const ALL = [
  entry(1, { topic: ["bun", "mise"] }),
  entry(2, { status: "resolved", resolved_by: "mise.toml で固定した", topic: ["bun"] }),
  entry(3, { status: "superseded", superseded_by: [4], topic: ["adr"] }),
  entry(4, { supersedes: [3], topic: ["adr", "bun"] }),
];

/** 見出し `## <head>` から次の `## ` の手前までを取り出す。 */
function section(text: string, head: string): string {
  const start = text.indexOf(`## ${head}`);
  if (start < 0) throw new Error(`見出しが無い: ${head}`);
  const rest = text.slice(start + 3);
  const next = rest.indexOf("\n## ");
  return next < 0 ? rest : rest.slice(0, next);
}

describe("buildIndex", () => {
  test("B1: active の表に active だけが番号順に出る(resolved・superseded は出ない)", () => {
    const active = section(buildIndex(ALL), "有効");
    expect(active).toContain("[0001](pitfall-0001.md)");
    expect(active).toContain("[0004](pitfall-0004.md)");
    expect(active).not.toContain("pitfall-0002.md");
    expect(active).not.toContain("pitfall-0003.md");
    expect(active.indexOf("0001")).toBeLessThan(active.indexOf("0004"));
    expect(active).toContain("躓き1");
    expect(active).toContain("要約1");
    expect(active).toContain("bun, mise");
  });

  test("B1: 本文の前に自動生成の注意書きがある", () => {
    expect(buildIndex(ALL)).toContain("このファイルは自動生成です(コミットしない)。手で編集しないでください。再生成: mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts");
  });

  test("B5: 新形式の ID は旧番号の後ろに辞書順で並び、ID をそのまま表示する。混在した参照もリンクになる", () => {
    const text = buildIndex([
      { file: "pitfall-20261101-b.md", meta: meta("20261101-b") },
      { file: "pitfall-20261031-a.md", meta: meta("20261031-a", { supersedes: ["0002"] }) },
      entry(2, { status: "superseded", superseded_by: ["20261031-a"] }),
      entry(1),
    ]);
    const active = section(text, "有効");
    expect(active.indexOf("[0001]")).toBeLessThan(active.indexOf("[20261031-a](pitfall-20261031-a.md)"));
    expect(active.indexOf("[20261031-a]")).toBeLessThan(active.indexOf("[20261101-b](pitfall-20261101-b.md)"));
    expect(section(text, "置換済み")).toContain("| [0002](pitfall-0002.md) | 躓き2 | [躓き20261031-a](pitfall-20261031-a.md) |");
  });

  test("B2: 主題からの逆引きは active のみ", () => {
    const reverse = section(buildIndex(ALL), "主題からの逆引き");
    expect(reverse).toContain("**bun**: [0001](pitfall-0001.md), [0004](pitfall-0004.md)");
    expect(reverse).toContain("**adr**: [0004](pitfall-0004.md)");
    expect(reverse).not.toContain("mise.toml");
    expect(reverse).not.toContain("0002");
    expect(reverse).not.toContain("0003");
  });

  test("B2: 逆引きと表が先頭にあり、resolved・superseded はその後ろの別枠", () => {
    const text = buildIndex(ALL);
    const order = ["## 有効", "## 主題からの逆引き", "## 解消済み", "## 置換済み"].map((head) => text.indexOf(head));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test("B3: 解消済みの枠に resolved_by が、置換済みの枠に置換先リンクが出る", () => {
    const text = buildIndex(ALL);
    const resolved = section(text, "解消済み");
    expect(resolved).toContain("[0002](pitfall-0002.md)");
    expect(resolved).toContain("mise.toml で固定した");
    expect(resolved).not.toContain("pitfall-0001.md");
    const superseded = section(text, "置換済み");
    expect(superseded).toContain("[0003](pitfall-0003.md)");
    expect(superseded).toContain("[躓き4](pitfall-0004.md)");
  });

  test("B4: 0件の節は「該当なし」(逆引きも)", () => {
    const text = buildIndex([]);
    for (const head of ["有効", "主題からの逆引き", "解消済み", "置換済み"]) {
      expect(section(text, head)).toContain("該当なし。");
    }
    // topic が全く無い active だけでも逆引きは該当なし。
    expect(section(buildIndex([entry(1)]), "主題からの逆引き")).toContain("該当なし。");
  });

  test("表のセルの | と改行を壊さない", () => {
    const text = buildIndex([entry(1, { title: "a | b", summary: "c|d" })]);
    expect(text).toContain("a \\| b");
    expect(text).toContain("c\\|d");
  });
});

describe("buildAllIndexes", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pitfall-index-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("ディレクトリを読んで同じ結果を返す。index.md 自身は読まない", () => {
    writeFileSync(join(dir, "pitfall-0001.md"), `${serializePitfallFrontmatter(meta(1))}# 躓き1\n`);
    writeFileSync(join(dir, "index.md"), "古い索引");
    expect(buildAllIndexes(dir)).toBe(buildIndex([entry(1)]));
  });

  test("front matter が壊れた記録があれば落ちる", () => {
    writeFileSync(join(dir, "pitfall-0001.md"), "# front matter 無し\n");
    expect(() => buildAllIndexes(dir)).toThrow("pitfall-0001.md");
  });
});
