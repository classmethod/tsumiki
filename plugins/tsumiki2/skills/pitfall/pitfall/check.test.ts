/**
 * `check.ts`(躓きの集合の検査)の単体検査。
 *
 * **実 `docs/pitfalls/` もリポジトリのルートも読まない。** 見本(`../sample/`)と、一時ディレクトリに
 * 合成した記録だけを使う。実物の検査は `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts`(`check.ts` の CLI)が行う。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPitfallDir, loadPitfallRecords, pitfallFileId } from "./check.ts";
import { type PitfallMeta, serializePitfallFrontmatter } from "./frontmatter.ts";

const SAMPLE_DIR = join(import.meta.dir, "..", "sample");

function meta(number: PitfallMeta["number"], overrides: Partial<PitfallMeta> = {}): PitfallMeta {
  return {
    number,
    title: `躓き ${String(number)}`,
    status: "active",
    superseded_by: [],
    supersedes: [],
    topic: [],
    summary: "合成した躓き",
    found: "2026-10-31",
    resolved_by: "",
    ...overrides,
  };
}

describe("見本(sample/)", () => {
  test("旧形式と新形式の見本を読み、問題が無い(空振りで緑になっていない)", () => {
    const files = loadPitfallRecords(SAMPLE_DIR).map((record) => record.file);
    expect(files).toContain("pitfall-0001.md");
    expect(files.some((file) => /^pitfall-\d{8}-[a-z0-9-]+\.md$/.test(file))).toBe(true);
    expect(checkPitfallDir(SAMPLE_DIR)).toEqual({ errors: [], checked: files.length });
  });
});

describe("pitfallFileId", () => {
  test("`pitfall-<ID>.md` と `pitfall-NNNN.md` を読み、それ以外は null", () => {
    expect(pitfallFileId("pitfall-20261031-tz-shift.md")).toBe("20261031-tz-shift");
    expect(pitfallFileId("pitfall-0007.md")).toBe("7");
    expect(pitfallFileId("pitfall-7.md")).toBeNull();
    expect(pitfallFileId("tz-shift.md")).toBeNull();
  });
});

describe("checkPitfallDir(合成した記録)", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pitfall-check-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const put = (file: string, m: PitfallMeta | null): void => {
    writeFileSync(join(dir, file), `${m === null ? "" : serializePitfallFrontmatter(m)}# 本文\n`);
  };
  const errors = (): string => checkPitfallDir(dir).errors.join("\n");

  test("ディレクトリが無ければ問題なし・0件", () => {
    expect(checkPitfallDir(join(dir, "none"))).toEqual({ errors: [], checked: 0 });
  });

  test("新旧の混在・混在した参照が双方向なら緑。index.md は読まない", () => {
    put("pitfall-0001.md", meta(1, { status: "superseded", superseded_by: ["20261031-new"] }));
    put("pitfall-20261031-new.md", meta("20261031-new", { supersedes: ["0001"] }));
    writeFileSync(join(dir, "index.md"), "古い索引");
    expect(checkPitfallDir(dir)).toEqual({ errors: [], checked: 2 });
  });

  test("余計なファイル・ディレクトリ、名前の違う記録", () => {
    put("tz.md", meta(1));
    writeFileSync(join(dir, "memo.txt"), "x");
    mkdirSync(join(dir, "sub"));
    expect(errors()).toContain("tz.md: ファイル名は");
    expect(errors()).toContain("memo.txt: 置けるのは");
    expect(errors()).toContain("sub/: 置けるのは");
  });

  test("front matter が無い・壊れている", () => {
    put("pitfall-0001.md", null);
    put("pitfall-0002.md", meta(2, { status: "resolved" }));
    expect(errors()).toContain("pitfall-0001.md: front matter が無い");
    expect(errors()).toContain("pitfall-0002.md: `status: resolved` なのに `resolved_by` が空");
  });

  test("ファイル名と ID の不一致・ID の重複", () => {
    put("pitfall-0003.md", meta(4));
    put("pitfall-0004.md", meta(4));
    put("pitfall-20261031-a.md", meta("20261031-b"));
    expect(errors()).toContain("pitfall-0003.md: front matter の ID は 0004");
    expect(errors()).toContain("pitfall-20261031-a.md: front matter の ID は 20261031-b");
    expect(errors()).toContain("pitfall-0004 が 2 件ある");
  });

  test("参照先が無い・自分自身・片側だけ", () => {
    put("pitfall-0001.md", meta(1, { supersedes: [99] }));
    put("pitfall-20261031-self.md", meta("20261031-self", { supersedes: ["20261031-self"] }));
    put("pitfall-0002.md", meta(2, { status: "superseded", superseded_by: ["20261101-x"] }));
    put("pitfall-20261101-x.md", meta("20261101-x"));
    expect(errors()).toContain("supersedes が pitfall-0099 を指しているが");
    expect(errors()).toContain("自分自身");
    expect(errors()).toContain("pitfall-0002 は superseded_by に pitfall-20261101-x を挙げているのに");
  });
});

describe("loadPitfallRecords", () => {
  test("ID・status・関係リスト・topic・summary を正規形で返す", () => {
    const dir = mkdtempSync(join(tmpdir(), "pitfall-load-"));
    try {
      writeFileSync(
        join(dir, "pitfall-20261031-new.md"),
        `${serializePitfallFrontmatter(meta("20261031-new", { supersedes: ["0003"], topic: ["date"] }))}本文\n`,
      );
      expect(loadPitfallRecords(dir)[0]).toMatchObject({
        kind: "pitfall",
        file: "pitfall-20261031-new.md",
        fileId: "20261031-new",
        id: "20261031-new",
        status: "active",
        from: null,
        supersedes: ["3"],
        topic: ["date"],
        summary: "合成した躓き",
        errors: [],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
