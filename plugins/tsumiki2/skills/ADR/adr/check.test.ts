/**
 * `check.ts`(ADR の集合の検査)の単体検査。
 *
 * **実 `docs/adr/` もリポジトリのルートも読まない。** 見本(`../sample/`)と、一時ディレクトリに
 * 合成した ADR だけを使う。実物の検査は `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts`(`check.ts` の CLI)が行う。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adrFileId, checkAdrDir, loadAdrRecords } from "./check.ts";
import { type AdrMeta, serializeFrontmatter } from "./frontmatter.ts";

const SAMPLE_DIR = join(import.meta.dir, "..", "sample");

function meta(adr: AdrMeta["adr"], overrides: Partial<AdrMeta> = {}): AdrMeta {
  return {
    adr,
    title: `題 ${String(adr)}`,
    status: "accepted",
    superseded_by: [],
    amended_by: [],
    supersedes: [],
    topic: ["storage"],
    summary: "合成した ADR",
    from: "ai",
    ...overrides,
  };
}

describe("見本(sample/)", () => {
  test("旧形式と新形式の見本を1件ずつ以上読み、問題が無い(空振りで緑になっていない)", () => {
    const records = loadAdrRecords(SAMPLE_DIR);
    const files = records.map((record) => record.file);
    expect(files).toContain("0000-repo-layout.md");
    expect(files.some((file) => /^\d{8}-[a-z0-9-]+\.md$/.test(file))).toBe(true);
    expect(records.every((record) => record.id !== null)).toBe(true);
    const result = checkAdrDir(SAMPLE_DIR);
    expect(result.errors).toEqual([]);
    expect(result.checked).toBe(records.length);
  });
});

describe("adrFileId", () => {
  test("新形式 `<ID>.md` と旧形式 `NNNN-題.md` を読み、それ以外は null", () => {
    expect(adrFileId("20261031-cache-policy.md")).toBe("20261031-cache-policy");
    expect(adrFileId("0012-some-title.md")).toBe("12");
    expect(adrFileId("0000-repo-layout.md")).toBe("0");
    expect(adrFileId("notes.md")).toBeNull();
    expect(adrFileId("20261031-Cache.md")).toBeNull();
    expect(adrFileId("12-short.md")).toBeNull();
  });
});

describe("checkAdrDir(合成した ADR)", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "adr-check-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const put = (file: string, m: AdrMeta | null): void => {
    writeFileSync(join(dir, file), `${m === null ? "" : serializeFrontmatter(m)}# 本文\n`);
  };
  const errors = (): string => checkAdrDir(dir).errors.join("\n");

  test("ディレクトリが無ければ問題なし・0件(落ちない)", () => {
    expect(checkAdrDir(join(dir, "none"))).toEqual({ errors: [], checked: 0 });
  });

  test("新旧の混在・混在した参照(整数と ID 文字列)が双方向なら緑。index.md は読まない", () => {
    put("0012-old.md", meta(12, { status: "superseded", superseded_by: ["20261031-new"] }));
    put("0013-amended.md", meta(13, { status: "amended", amended_by: ["20261031-new"] }));
    put("20261031-new.md", meta("20261031-new", { supersedes: ["0012", 13] }));
    writeFileSync(join(dir, "index.md"), "# 古い索引\n");
    expect(checkAdrDir(dir)).toEqual({ errors: [], checked: 3 });
  });

  test("front matter が無い・壊れている", () => {
    put("0001-a.md", null);
    put("0002-b.md", meta(2, { status: "superseded" }));
    expect(errors()).toContain("0001-a.md: front matter が無い");
    expect(errors()).toContain("0002-b.md: `status: superseded` なのに `superseded_by` が空");
  });

  test("ファイル名がどちらの形でもない", () => {
    put("notes.md", meta(1));
    put("20261031-Bad.md", meta("20261031-bad"));
    expect(errors()).toContain("notes.md: ファイル名は");
    expect(errors()).toContain("20261031-Bad.md: ファイル名は");
  });

  test("ファイル名の ID と front matter の ID が違う(新旧どちらも)", () => {
    put("0003-a.md", meta(4));
    put("20261031-x.md", meta("20261031-y"));
    expect(errors()).toContain("0003-a.md: front matter の ID は 0004");
    expect(errors()).toContain("20261031-x.md: front matter の ID は 20261031-y");
  });

  test("ID の重複を赤にする(旧番号・新 ID)", () => {
    put("0005-a.md", meta(5));
    put("0005-b.md", meta(5));
    put("20261031-dup.md", meta("20261031-dup"));
    put("0006-c.md", meta("20261031-dup"));
    expect(errors()).toContain("ADR-0005 が 2 件ある");
    expect(errors()).toContain("ADR-20261031-dup が 2 件ある");
  });

  test("参照先が無い・自分自身を指す", () => {
    put("0001-a.md", meta(1, { supersedes: [99, "20261031-missing"] }));
    put("20261031-self.md", meta("20261031-self", { supersedes: ["20261031-self"] }));
    expect(errors()).toContain("supersedes が ADR-0099 を指しているが、そんな文書は無い");
    expect(errors()).toContain("supersedes が ADR-20261031-missing を指しているが");
    expect(errors()).toContain("20261031-self.md: supersedes が自分自身");
  });

  test("参照が片側だけ(逆向きが無い)", () => {
    put("0001-a.md", meta(1, { status: "superseded", superseded_by: ["20261031-new"] }));
    put("20261031-new.md", meta("20261031-new"));
    put("0002-b.md", meta(2));
    put("20261101-other.md", meta("20261101-other", { supersedes: [2] }));
    expect(errors()).toContain("ADR-0001 は superseded_by に ADR-20261031-new を挙げているのに");
    expect(errors()).toContain("ADR-20261101-other は supersedes に ADR-0002 を挙げているのに");
  });

  test("from: user の ADR による変更は amended ではなく superseded で書く", () => {
    put("0001-a.md", meta(1, { status: "amended", amended_by: ["20261031-user"] }));
    put("20261031-user.md", meta("20261031-user", { supersedes: [1], from: "user" }));
    expect(errors()).toContain("(from: user)を挙げている");
  });
});

describe("loadAdrRecords", () => {
  test("ID と関係リストを正規形で返す(統合の精査が比較に使う)", () => {
    const dir = mkdtempSync(join(tmpdir(), "adr-load-"));
    try {
      writeFileSync(
        join(dir, "20261031-new.md"),
        `${serializeFrontmatter(meta("20261031-new", { supersedes: ["0012", 13], topic: ["view", "form"], summary: "新" }))}本文\n`,
      );
      const [record] = loadAdrRecords(dir);
      expect(record).toMatchObject({
        kind: "adr",
        file: "20261031-new.md",
        fileId: "20261031-new",
        id: "20261031-new",
        displayId: "20261031-new",
        status: "accepted",
        from: "ai",
        supersedes: ["12", "13"],
        superseded_by: [],
        amended_by: [],
        topic: ["view", "form"],
        summary: "新",
        errors: [],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
