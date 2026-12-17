/**
 * `skills/ADR/adr/apply-metadata.ts` の単体検査。
 *
 * **実 `docs/adr/` を1バイトも読み書きしない。** 合成した ADR を一時ディレクトリに作って検査する。
 * この道具は**既存 ADR を書き換える唯一の道具**なので、
 * 「**本文を1バイトも変えない**」「**壊れていたら1ファイルも書かない**」の2点を重点的に固定する。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyMetadata, planApply } from "./apply-metadata.ts";
import { parseFrontmatter } from "./frontmatter.ts";

const BODY = [
  "# ADR-0001: リポジトリ構成",
  "",
  "## Status",
  "",
  "Accepted。",
  "",
  "---",
  "",
  "| 表 | も | ある |",
  "|---|---|---|",
  "",
  "末尾に改行が1つある本文。",
  "",
].join("\n");

const RECORD = {
  adr: 1,
  title: "リポジトリ構成",
  status: "accepted",
  superseded_by: [],
  amended_by: [],
  supersedes: [],
  topic: ["storage"],
  summary: "置き場を決めた",
  from: "user",
};

function jsonl(...records: unknown[]): string {
  return `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;
}

describe("apply-metadata", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "adr-apply-"));
    writeFileSync(join(dir, "0001-repo-layout.md"), BODY);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const read = (): string => readFileSync(join(dir, "0001-repo-layout.md"), "utf8");

  test("front matter を先頭に入れ、本文を1バイトも変えない", () => {
    const result = applyMetadata(dir, jsonl(RECORD));
    expect(result.written).toEqual(["0001-repo-layout.md"]);

    const after = read();
    expect(after.startsWith("---\nadr: 1\n")).toBe(true);

    const parsed = parseFrontmatter(after);
    expect(parsed.body).toBe(BODY);
    expect(parsed.meta?.title).toBe("リポジトリ構成");
    expect(parsed.meta?.topic).toEqual(["storage"]);
  });

  test("2回流しても結果が同じ(冪等)", () => {
    applyMetadata(dir, jsonl(RECORD));
    const once = read();
    applyMetadata(dir, jsonl(RECORD));
    expect(read()).toBe(once);
  });

  test("既にある front matter は置き換える(本文は触らない・重複しない)", () => {
    applyMetadata(dir, jsonl(RECORD));
    applyMetadata(
      dir,
      jsonl({ ...RECORD, summary: "置き場を決め直した", topic: ["storage", "meta"] }),
    );

    const after = read();
    expect(after.split("\n").filter((line) => line === "---").length).toBe(3); // 開始 + 終了 + 本文の水平線
    const parsed = parseFrontmatter(after);
    expect(parsed.body).toBe(BODY);
    expect(parsed.meta?.summary).toBe("置き場を決め直した");
    expect(parsed.meta?.topic).toEqual(["storage", "meta"]);
  });

  test("--dry-run では1バイトも書かない", () => {
    const before = read();
    const result = applyMetadata(dir, jsonl(RECORD), { dryRun: true });
    expect(result.written).toEqual([]);
    expect(result.plan.map((item) => item.file)).toEqual(["0001-repo-layout.md"]);
    expect(read()).toBe(before);
  });

  test("新形式の ID の ADR(`YYYYMMDD-slug.md`)にも書ける。ID はクォートなしで書く", () => {
    writeFileSync(join(dir, "20261031-cache-policy.md"), BODY);
    const result = applyMetadata(
      dir,
      jsonl({ ...RECORD, adr: "20261031-cache-policy", supersedes: [1] }, { ...RECORD, status: "superseded", superseded_by: ["20261031-cache-policy"] }),
    );
    expect(result.written.sort()).toEqual(["0001-repo-layout.md", "20261031-cache-policy.md"]);
    const text = readFileSync(join(dir, "20261031-cache-policy.md"), "utf8");
    expect(text.startsWith("---\nadr: 20261031-cache-policy\n")).toBe(true);
    expect(parseFrontmatter(text).meta?.adr).toBe("20261031-cache-policy");
    expect(parseFrontmatter(text).body).toBe(BODY);
    expect(read()).toContain("superseded_by: [20261031-cache-policy]\n");
  });

  describe("落ちるとき(1ファイルも書かない)", () => {
    test("番号に対応する ADR ファイルが無い", () => {
      const before = read();
      expect(() => applyMetadata(dir, jsonl(RECORD, { ...RECORD, adr: 999 }))).toThrow(/0999/);
      expect(read()).toBe(before);
    });

    test("語彙の外の status", () => {
      const before = read();
      expect(() => applyMetadata(dir, jsonl({ ...RECORD, status: "draft" }))).toThrow(/draft/);
      expect(read()).toBe(before);
    });

    test("同じ番号が2回出てくる", () => {
      const before = read();
      expect(() => applyMetadata(dir, jsonl(RECORD, RECORD))).toThrow(/2回/);
      expect(read()).toBe(before);
    });

    test("JSON として読めない行(行番号を出す)", () => {
      const before = read();
      expect(() => applyMetadata(dir, `${JSON.stringify(RECORD)}\n{壊れている\n`)).toThrow(
        /2 行目/,
      );
      expect(read()).toBe(before);
    });

    test("複数のうち1件でも駄目なら、正しい側も書かない", () => {
      writeFileSync(join(dir, "0002-storage-layout.md"), "# ADR-0002\n");
      const before = read();
      expect(() =>
        applyMetadata(dir, jsonl(RECORD, { ...RECORD, adr: 2, status: "draft" })),
      ).toThrow();
      expect(read()).toBe(before);
      expect(readFileSync(join(dir, "0002-storage-layout.md"), "utf8")).toBe("# ADR-0002\n");
    });

    test("一時ファイルを残さない", () => {
      try {
        applyMetadata(dir, jsonl({ ...RECORD, status: "draft" }));
      } catch {
        // 落ちること自体は上の検査で見ている。ここでは後始末だけを見る。
      }
      expect(readdirSync(dir)).toEqual(["0001-repo-layout.md"]);
    });
  });

  describe("planApply", () => {
    test("誤りは書き込み前に全部集めて返す(1件目で打ち切らない)", () => {
      const { plan, errors } = planApply(
        dir,
        jsonl({ ...RECORD, status: "draft" }, { ...RECORD, adr: 999 }),
      );
      expect(plan).toEqual([]);
      expect(errors.length).toBeGreaterThanOrEqual(2);
      expect(errors.join("\n")).toContain("draft");
      expect(errors.join("\n")).toContain("0999");
    });

    test("同じ番号のファイルが2つあれば、どちらに書くか決めずに誤りにする", () => {
      writeFileSync(join(dir, "0001-repo-layout-old.md"), "# 二重\n");
      const { plan, errors } = planApply(dir, jsonl(RECORD));
      expect(plan).toEqual([]);
      expect(errors.join("\n")).toContain("0001");
    });

    test("front matter に載らない余計なキーがあれば誤りにする", () => {
      const { errors } = planApply(dir, jsonl({ ...RECORD, author: "だれか" }));
      expect(errors.join("\n")).toContain("author");
    });

    test("入力側だけのキー(file / evidence)は受け取るが front matter には出さない", () => {
      const { plan, errors } = planApply(
        dir,
        jsonl({ ...RECORD, file: "0001-repo-layout.md", evidence: "L24: 「…」" }),
      );
      expect(errors).toEqual([]);
      expect(plan[0]?.text.includes("evidence")).toBe(false);
      expect(plan[0]?.text.includes("file:")).toBe(false);
      expect(
        plan[0]?.text
          .split("\n")
          .slice(1, 10)
          .map((line) => line.split(":")[0]),
      ).toEqual([
        "adr",
        "title",
        "status",
        "superseded_by",
        "amended_by",
        "supersedes",
        "topic",
        "summary",
        "from",
      ]);
    });

    test("`file` が番号から引いたファイルと違えば誤りにする(取り違えを止める)", () => {
      const { plan, errors } = planApply(dir, jsonl({ ...RECORD, file: "0002-storage-layout.md" }));
      expect(plan).toEqual([]);
      expect(errors.join("\n")).toContain("0002-storage-layout.md");
    });
  });
});
