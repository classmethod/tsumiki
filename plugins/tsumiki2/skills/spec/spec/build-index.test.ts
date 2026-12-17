/**
 * `build-index.ts`(仕様)の生成器の単体検査。実 `docs/spec/` は1バイトも読まない。
 * 索引はコミットしない生成物なので、実物との突合(ドリフト検査)は無い。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAllIndexes, buildKindIndex, buildRootIndex, type SpecIndexEntry } from "./build-index.ts";
import { type SpecMeta, serializeSpecFrontmatter } from "./frontmatter.ts";

function meta(number: SpecMeta["number"], overrides: Partial<SpecMeta> = {}): SpecMeta {
  return {
    kind: "model",
    number,
    title: `モデル${String(number)}`,
    status: "accepted",
    superseded_by: [],
    amended_by: [],
    supersedes: [],
    topic: [],
    summary: `要約${String(number)}`,
    from: "ai",
    ...overrides,
  };
}

function entry(number: number, overrides: Partial<SpecMeta> = {}): SpecIndexEntry {
  return { file: `model-${String(number).padStart(4, "0")}.md`, meta: meta(number, overrides) };
}

const NOTE =
  "<!-- このファイルは自動生成です(コミットしない)。手で編集しないでください。再生成: mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts -->";

describe("buildKindIndex", () => {
  test("有効な仕様だけを番号順に、リンクと summary の1行で出す", () => {
    const text = buildKindIndex("model", [
      entry(3, { status: "amended", amended_by: [4] }),
      entry(1),
      entry(2, { status: "superseded", superseded_by: [5] }),
      entry(4, { supersedes: [3] }),
      entry(5, { supersedes: [2], from: "user" }),
      entry(6, { status: "rejected" }),
    ]);
    expect(text).toBe(
      [
        "# model(データモデル)索引",
        "",
        NOTE,
        "",
        "有効な仕様(accepted / amended)だけを載せる。「一部を引き直し」と書かれた仕様は、引き直した側も読むこと。",
        "",
        "- [モデル1](docs/spec/model/model-0001.md) 要約1",
        "- [モデル3](docs/spec/model/model-0003.md) 要約3(一部を引き直し: [モデル4](docs/spec/model/model-0004.md))",
        "- [モデル4](docs/spec/model/model-0004.md) 要約4",
        "- [モデル5](docs/spec/model/model-0005.md) 要約5",
        "",
      ].join("\n"),
    );
  });

  test("有効な仕様が0本なら `該当なし。` と出す", () => {
    expect(buildKindIndex("rule", [entry(1, { status: "rejected" })])).toContain("\n該当なし。\n");
  });

  test("題の `[` `]` はリンクを壊さない形に逃がす", () => {
    expect(buildKindIndex("model", [entry(1, { title: "[仮] ユーザ" })])).toContain(
      "- [\\[仮\\] ユーザ](docs/spec/model/model-0001.md) 要約1",
    );
  });
});

describe("buildKindIndex(新形式の ID)", () => {
  test("旧番号の昇順 → 新 ID の辞書順に並べ、混在した参照もリンクにする", () => {
    const text = buildKindIndex("model", [
      { file: "model-20261101-b.md", meta: meta("20261101-b") },
      { file: "model-20261031-a.md", meta: meta("20261031-a", { supersedes: ["0002"] }) },
      entry(2, { status: "amended", amended_by: ["20261031-a"] }),
      entry(1),
    ]);
    expect(text.split("\n").filter((line) => line.startsWith("- ["))).toEqual([
      "- [モデル1](docs/spec/model/model-0001.md) 要約1",
      "- [モデル2](docs/spec/model/model-0002.md) 要約2(一部を引き直し: [モデル20261031-a](docs/spec/model/model-20261031-a.md))",
      "- [モデル20261031-a](docs/spec/model/model-20261031-a.md) 要約20261031-a",
      "- [モデル20261101-b](docs/spec/model/model-20261101-b.md) 要約20261101-b",
    ]);
  });
});

describe("buildRootIndex", () => {
  test("7種別すべての索引へのリンクと有効な本数を出す", () => {
    const text = buildRootIndex({ request: 2, model: 1, state: 0, function: 0, screen: 0, role: 0, rule: 0 });
    expect(text).toContain("- [request](docs/spec/request/index.md) ユーザ要求(WHY)(有効 2 本)");
    expect(text).toContain("- [rule](docs/spec/rule/index.md) 業務ルール(有効 0 本)");
    expect(text.split("\n").filter((line) => line.startsWith("- [")).length).toBe(7);
  });
});

describe("buildAllIndexes", () => {
  let root = "";

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "spec-index-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("ディレクトリの実ファイルから、種別ごとの索引と入口の索引を組み立てる", () => {
    mkdirSync(join(root, "model"));
    writeFileSync(join(root, "model", "model-0001.md"), `${serializeSpecFrontmatter(meta(1))}# 本文\n`);
    const out = buildAllIndexes(root);
    expect([...out.keys()].sort()).toEqual(
      ["index.md", ...["request", "model", "state", "function", "screen", "role", "rule"].map((k) => `${k}/index.md`)].sort(),
    );
    expect(out.get("model/index.md")).toContain("- [モデル1](docs/spec/model/model-0001.md) 要約1");
    expect(out.get("index.md")).toContain("データモデル(有効 1 本)");
  });

  test("front matter を持たない仕様があれば、どのファイルかを名指しして落ちる", () => {
    mkdirSync(join(root, "screen"));
    writeFileSync(join(root, "screen", "screen-0001.md"), "# front matter なし\n");
    expect(() => buildAllIndexes(root)).toThrow(/screen\/screen-0001\.md/);
  });
});
