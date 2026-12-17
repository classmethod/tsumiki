import { describe, expect, test } from "bun:test";
import { bodyLinks, comparableGroups } from "./docs";
import { codeOverlap, dir2 } from "./scan";

describe("bodyLinks", () => {
  test("リポジトリ相対の docs/...md と相対リンクを拾い、外部 URL と自分自身と docs 外は捨てる", () => {
    const text = [
      "前提は docs/adr/20261001-a.md と `docs/spec/rule/rule-0001.md`。",
      "[b](../adr/20261002-b.md#context) / [c](./model/model-0002.md) / [self](rule-0003.md)",
      "[x](https://example.com/docs/adr/x.md) [y](../../src/y.md) xdocs/adr/no.md",
    ].join("\n");
    expect(bodyLinks(text, "docs/spec/rule-0003.md")).toEqual([
      "docs/adr/20261001-a.md",
      "docs/adr/20261002-b.md",
      "docs/spec/model/model-0002.md",
      "docs/spec/rule/rule-0001.md",
    ]);
  });
});

describe("comparableGroups", () => {
  test("同じ系統と ADR⇔spec だけ", () => {
    expect(comparableGroups("adr", "adr")).toBe(true);
    expect(comparableGroups("adr", "spec")).toBe(true);
    expect(comparableGroups("spec", "adr")).toBe(true);
    expect(comparableGroups("pitfall", "pitfall")).toBe(true);
    expect(comparableGroups("pitfall", "adr")).toBe(false);
    expect(comparableGroups("spec", "pitfall")).toBe(false);
  });
});

describe("dir2 / codeOverlap", () => {
  test("上 2 階層のディレクトリ", () => {
    expect(dir2("a.ts")).toBeNull();
    expect(dir2("src/a.ts")).toBe("src");
    expect(dir2("src/app/a.ts")).toBe("src/app");
    expect(dir2("src/app/deep/a.ts")).toBe("src/app");
  });
  test("ルート直下は同じファイルのときだけ、docs は対象外", () => {
    const m = (path: string) => ({ status: "M", path });
    expect(codeOverlap([m("README.md"), m("x.toml"), m("docs/adr/a.md")], [m("README.md"), m("y.toml"), m("docs/adr/a.md")]))
      .toEqual([{ type: "same-file", path: "README.md" }]);
  });
});
