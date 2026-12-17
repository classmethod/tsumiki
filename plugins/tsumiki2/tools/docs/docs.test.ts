/**
 * tools/docs/index.ts と check.ts の検査。利用側リポジトリを模した一時ディレクトリ(docs/ に見本をコピー)を
 * cwd にして実行し、プラグイン内のスクリプトが import.meta.dir から解決されることを確かめる。
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const PLUGIN = join(import.meta.dir, "../..");
const INDEX = join(import.meta.dir, "index.ts");
const CHECK = join(import.meta.dir, "check.ts");

let repo = "";

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "tsumiki2-docs-"));
  cpSync(join(PLUGIN, "skills/ADR/sample"), join(repo, "docs/adr"), { recursive: true });
  cpSync(join(PLUGIN, "skills/spec/sample"), join(repo, "docs/spec"), { recursive: true });
  cpSync(join(PLUGIN, "skills/pitfall/sample"), join(repo, "docs/pitfalls"), { recursive: true });
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

const run = (script: string) => spawnSync(process.execPath, [script], { cwd: repo, encoding: "utf8" });

describe("index.ts", () => {
  test("cwd の docs/adr・docs/spec・docs/pitfalls に索引を生成する", () => {
    const r = run(INDEX);
    expect(r.status).toBe(0);
    for (const p of ["docs/adr/index.md", "docs/spec/index.md", "docs/pitfalls/index.md"]) {
      expect(existsSync(join(repo, p))).toBe(true);
    }
    expect(readFileSync(join(repo, "docs/adr/index.md"), "utf8")).toContain("tools/docs/index.ts");
  });

  test("プラグイン側には何も書かない", () => {
    run(INDEX);
    expect(existsSync(join(PLUGIN, "docs"))).toBe(false);
  });
});

describe("check.ts", () => {
  test("見本は通り、3 種の JSON を出して 0 で終わる", () => {
    const r = run(CHECK);
    expect(r.status).toBe(0);
    for (const k of ['"kind": "adr"', '"kind": "spec"', '"kind": "pitfall"']) expect(r.stdout).toContain(k);
    expect(r.stdout).not.toContain('"ok": false');
  });

  test("front matter を壊すと非 0 で終わり、残りの種別も検査する", () => {
    const f = join(repo, "docs/pitfalls/pitfall-0001.md");
    writeFileSync(f, readFileSync(f, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "---\nbogus: 1\n---\n"));
    const r = run(CHECK);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain('"ok": false');
    expect(r.stdout).toContain('"kind": "spec"');
  });

  test("docs が無い利用側でも落ちずに結果を出す(ディレクトリ無しは 0 件)か、明確に非 0", () => {
    const empty = mkdtempSync(join(tmpdir(), "tsumiki2-empty-"));
    mkdirSync(join(empty, "x"));
    const r = spawnSync(process.execPath, [CHECK], { cwd: empty, encoding: "utf8" });
    rmSync(empty, { recursive: true, force: true });
    expect(typeof r.status).toBe("number");
    expect(r.stderr).not.toContain("Cannot find module");
  });
});
