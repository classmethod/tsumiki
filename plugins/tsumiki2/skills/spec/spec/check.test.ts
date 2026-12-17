/**
 * `check.ts`(仕様の集合の検査)の単体検査。
 *
 * **実 `docs/spec/` もリポジトリのルートも読まない。** 見本(`../sample/`)と、一時ディレクトリに
 * 合成した仕様だけを使う。実物の検査は `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts`(`check.ts` の CLI)が行う。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkSpecDir, loadSpecRecords, specFileId } from "./check.ts";
import { type SpecKind, type SpecMeta, serializeSpecFrontmatter } from "./frontmatter.ts";

const SAMPLE_ROOT = join(import.meta.dir, "..", "sample");

function meta(kind: SpecKind, number: SpecMeta["number"], overrides: Partial<SpecMeta> = {}): SpecMeta {
  return {
    kind,
    number,
    title: `${kind} ${String(number)}`,
    status: "accepted",
    superseded_by: [],
    amended_by: [],
    supersedes: [],
    topic: [],
    summary: "合成した仕様",
    from: "ai",
    ...overrides,
  };
}

describe("見本(sample/)", () => {
  test("旧形式と新形式の見本を読み、問題が無い(空振りで緑になっていない)", () => {
    const files = loadSpecRecords(SAMPLE_ROOT).map((record) => record.file);
    expect(files).toContain("model/model-0001.md");
    expect(files.some((file) => /^[a-z]+\/[a-z]+-\d{8}-[a-z0-9-]+\.md$/.test(file))).toBe(true);
    expect(checkSpecDir(SAMPLE_ROOT)).toEqual({ errors: [], checked: files.length });
  });
});

describe("specFileId", () => {
  test("`<種別>-<ID>.md` と `<種別>-NNNN.md` を読み、それ以外は null", () => {
    expect(specFileId("model", "model-20261031-member.md")).toBe("20261031-member");
    expect(specFileId("model", "model-0012.md")).toBe("12");
    expect(specFileId("model", "screen-0012.md")).toBeNull();
    expect(specFileId("model", "model-12.md")).toBeNull();
  });
});

describe("checkSpecDir(合成した仕様)", () => {
  let root = "";
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "spec-check-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const put = (kind: string, file: string, m: SpecMeta | null): void => {
    mkdirSync(join(root, kind), { recursive: true });
    writeFileSync(join(root, kind, file), `${m === null ? "" : serializeSpecFrontmatter(m)}# 本文\n`);
  };
  const errors = (): string => checkSpecDir(root).errors.join("\n");

  test("ディレクトリが無ければ問題なし・0件", () => {
    expect(checkSpecDir(join(root, "none"))).toEqual({ errors: [], checked: 0 });
  });

  test("新旧の混在・混在した参照が双方向なら緑。index.md は読まない", () => {
    put("model", "model-0001.md", meta("model", 1, { status: "superseded", superseded_by: ["20261031-new"] }));
    put("model", "model-20261031-new.md", meta("model", "20261031-new", { supersedes: ["0001"], from: "user" }));
    writeFileSync(join(root, "model", "index.md"), "古い索引");
    writeFileSync(join(root, "index.md"), "古い索引");
    expect(checkSpecDir(root)).toEqual({ errors: [], checked: 2 });
  });

  test("種別の外のディレクトリ・直下の .md・名前の違う仕様", () => {
    mkdirSync(join(root, "misc"));
    writeFileSync(join(root, "note.md"), "x");
    put("model", "user.md", meta("model", 1));
    expect(errors()).toContain("misc/: 置けるのは");
    expect(errors()).toContain("note.md: 置けるのは");
    expect(errors()).toContain("model/user.md: ファイル名は");
  });

  test("front matter が無い・壊れている", () => {
    put("rule", "rule-0001.md", null);
    put("rule", "rule-0002.md", meta("rule", 2, { status: "amended" }));
    expect(errors()).toContain("rule/rule-0001.md: front matter が無い");
    expect(errors()).toContain("rule/rule-0002.md: `status: amended` なのに `amended_by` が空");
  });

  test("ファイル名と ID の不一致・同じ種別の中での ID の重複(種別が違えば同じ ID でよい)", () => {
    put("model", "model-0003.md", meta("model", 4));
    put("model", "model-0004.md", meta("model", 4));
    put("screen", "screen-0004.md", meta("screen", 4));
    put("model", "model-20261031-a.md", meta("model", "20261031-b"));
    expect(errors()).toContain("model/model-0003.md: front matter の ID は 0004");
    expect(errors()).toContain("model/model-20261031-a.md: front matter の ID は 20261031-b");
    expect(errors()).toContain("model-0004 が 2 件ある");
    expect(errors()).not.toContain("screen-0004 が");
  });

  test("参照先は同じ種別の中を指す。無い・自分自身・片側だけは赤", () => {
    put("model", "model-0001.md", meta("model", 1, { supersedes: [2] }));
    put("screen", "screen-0002.md", meta("screen", 2));
    put("model", "model-20261031-self.md", meta("model", "20261031-self", { supersedes: ["20261031-self"] }));
    put("rule", "rule-0001.md", meta("rule", 1, { status: "amended", amended_by: ["20261031-x"] }));
    put("rule", "rule-20261031-x.md", meta("rule", "20261031-x"));
    expect(errors()).toContain("model/model-0001.md: supersedes が model-0002 を指しているが");
    expect(errors()).toContain("自分自身");
    expect(errors()).toContain("rule-0001 は amended_by に rule-20261031-x を挙げているのに");
  });

  test("from: user の仕様による変更は amended ではなく superseded で書く", () => {
    put("rule", "rule-0001.md", meta("rule", 1, { status: "amended", amended_by: ["20261031-user"] }));
    put("rule", "rule-20261031-user.md", meta("rule", "20261031-user", { supersedes: [1], from: "user" }));
    expect(errors()).toContain("(from: user)を挙げている");
  });
});

describe("loadSpecRecords", () => {
  test("種別・ID・関係リストを正規形で返す", () => {
    const root = mkdtempSync(join(tmpdir(), "spec-load-"));
    try {
      mkdirSync(join(root, "state"));
      writeFileSync(
        join(root, "state", "state-20261031-order.md"),
        `${serializeSpecFrontmatter(meta("state", "20261031-order", { supersedes: ["0002"], topic: ["注文"] }))}本文\n`,
      );
      expect(loadSpecRecords(root)[0]).toMatchObject({
        kind: "state",
        file: "state/state-20261031-order.md",
        fileId: "20261031-order",
        id: "20261031-order",
        status: "accepted",
        from: "ai",
        supersedes: ["2"],
        topic: ["注文"],
        summary: "合成した仕様",
        errors: [],
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
