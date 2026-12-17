import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleHtml } from "./bundle";

const CLI = join(import.meta.dir, "cli.ts");
const OK = join(import.meta.dir, "__fixtures__/ok");

function run(...args: string[]) {
  const p = Bun.spawnSync(["bun", CLI, ...args]);
  return { code: p.exitCode, json: JSON.parse(p.stdout.toString()) };
}

describe("cli", () => {
  test("check: 通る見本は exit 0", () => {
    const r = run("check", OK, "--phase", "3");
    expect(r.code).toBe(0);
    expect(r.json.ok).toBe(true);
  });
  test("引数の誤りは exit 2", () => {
    expect(run("nope", OK).code).toBe(2);
    expect(run("check", OK, "--phase", "4").code).toBe(2);
    expect(run("bundle", OK, "--phase", "1").code).toBe(2);
    expect(run("shot", OK, "--browsers", "ie").code).toBe(2);
  });
  test("bundle: CSS を埋め込んだ 1 枚を dist/ に作り、link を残さない", () => {
    const d = mkdtempSync(join(tmpdir(), "design-bundle-"));
    cpSync(OK, d, { recursive: true, filter: (p) => !p.includes("/dist") });
    const r = run("bundle", d);
    expect(r.code).toBe(0);
    const out = readFileSync(join(d, "dist/screens/list.html"), "utf8");
    expect(out).not.toMatch(/<link[^>]*stylesheet/);
    expect(out).toContain("--color-primary:");
    expect(r.json.outputs.map((o: { from: string }) => o.from).sort()).toEqual(["screens/list.html", "stylebook.html"]);
  });
});

describe("bundleHtml", () => {
  test("外部の CSS はそのまま、無いファイルは誤り", () => {
    const r = bundleHtml(`<link rel="stylesheet" href="https://fonts.googleapis.com/x"><link rel="stylesheet" href="nope.css"><link rel="icon" href="a.png">`, OK, OK);
    expect(r.html).toContain("fonts.googleapis.com");
    expect(r.errors).toEqual(["nope.css: 見つからない"]);
  });
});

describe.skipIf(!existsSync(join(import.meta.dir, "node_modules/playwright")))("shot(chromium)", () => {
  test("通る見本ははみ出しも状態の切り替えの誤りも無い", () => {
    const d = mkdtempSync(join(tmpdir(), "design-shot-"));
    cpSync(OK, d, { recursive: true, filter: (p) => !p.includes("/dist") });
    const r = run("shot", d, "--browsers", "chromium");
    expect(r.json.issues).toEqual([]);
    expect(r.json.shots.length).toBe(15);
  }, 120_000);
});
