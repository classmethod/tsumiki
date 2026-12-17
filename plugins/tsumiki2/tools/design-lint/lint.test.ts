import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { breakpointValues, checkDir, type Ctx, lintCss, lintHtml, literalIssues, parseCss, parseTokens, REQUIRED_TOKENS } from "./lint";

const OK = join(import.meta.dir, "__fixtures__/ok");
const TEMPLATE = join(import.meta.dir, "../../skills/ui-design/references/tokens-template.css");
const tokens = parseTokens(readFileSync(TEMPLATE, "utf8"));
const ctx: Ctx = { tokens, localVars: new Set(["--btn-bg"]), breakpoints: breakpointValues(tokens) };
const rules = (xs: { rule: string }[]) => xs.map((x) => x.rule);

/** 通る見本をコピーし、ファイルを差し替えた一時ディレクトリ。 */
function variant(edit: Record<string, (s: string) => string>): string {
  const d = mkdtempSync(join(tmpdir(), "design-lint-"));
  cpSync(OK, d, { recursive: true, filter: (p) => !p.includes("/dist") });
  for (const [f, fn] of Object.entries(edit)) writeFileSync(join(d, f), fn(readFileSync(join(d, f), "utf8")));
  return d;
}

describe("tokens", () => {
  test("雛形は必須のトークンをすべて持つ", () => {
    for (const t of REQUIRED_TOKENS) expect(tokens.has(t)).toBe(true);
  });
  test("@media の中の :root も読む。最初の定義を採る", () => {
    const m = parseTokens(":root{--a:1px}@media (prefers-color-scheme: dark){:root{--a:2px;--b:3px}}");
    expect(m.get("--a")).toBe("1px");
    expect(m.get("--b")).toBe("3px");
  });
  test("ブレークポイントは値と 1px 小さい値を許す", () => {
    expect([...breakpointValues(tokens)].sort()).toEqual(["1024px", "1025px", "639px", "640px"]);
  });
});

describe("literalIssues", () => {
  test.each([
    ["color", "#fff", "color-literal"],
    ["background", "rgb(0 0 0 / 0.5)", "color-literal"],
    ["border-color", "red", "color-literal"],
    ["padding", "13px", "length-literal"],
    ["margin", "var(--space-4) 1.5rem", "length-literal"],
    ["transform", "translateY(-2px)", "length-literal"],
    ["transition", "opacity 150ms", "duration-literal"],
    ["font-family", "Arial, sans-serif", "font-literal"],
    ["--local", "12px", "length-literal"],
  ])("%s: %s は %s", (prop, value, rule) => {
    expect(rules(literalIssues(prop, value))).toContain(rule);
  });
  test.each([
    ["padding", "var(--space-4) var(--space-2)"],
    ["margin", "0"],
    ["min-height", "100vh"],
    ["inline-size", "100%"],
    ["line-height", "var(--line-height-base)"],
    ["opacity", "0.5"],
    ["transform", "rotate(360deg)"],
    ["padding", "calc(var(--space-4) * 2)"],
    ["color", "currentColor"],
    ["border", "var(--border-width) solid transparent"],
    ["font-family", "var(--font-family-base)"],
    ["grid-template-columns", "repeat(var(--grid-columns-desktop), minmax(0, 1fr))"],
  ])("%s: %s は通る", (prop, value) => {
    expect(literalIssues(prop, value).filter((x) => x.level === "error")).toEqual([]);
  });
  test("var() の名前に含まれる数字や色名は直書きとみなさない", () => {
    expect(literalIssues("padding", "var(--space-16)")).toEqual([]);
    expect(literalIssues("color", "var(--color-red-500)")).toEqual([]);
  });
});

describe("lintCss", () => {
  test("行番号はコメントを挟んでも保つ", () => {
    const i = lintCss("/* a\n b */\n.x {\n  color: #000;\n}", "c.css", ctx);
    expect(i[0]).toMatchObject({ rule: "color-literal", line: 4 });
  });
  test("トークンの上書き・未定義のトークン", () => {
    const i = lintCss(".x { --color-primary: var(--color-info); color: var(--nope); background: var(--btn-bg); }", "c.css", ctx);
    expect(rules(i)).toEqual(["token-redefine", "unknown-token"]);
  });
  test("@media はトークンの値だけ", () => {
    expect(lintCss("@media (min-width: 640px) and (max-width: 1024px) { .x { color: var(--color-text) } }", "c.css", ctx)).toEqual([]);
    expect(rules(lintCss("@media (min-width: 700px) { .x { color: var(--color-text) } }", "c.css", ctx))).toEqual(["breakpoint-literal"]);
  });
  test("セレクタの疑似クラスを宣言と取り違えない", () => {
    expect(parseCss("a:hover { color: var(--color-text) }").decls.map((d) => d.prop)).toEqual(["color"]);
  });
});

describe("lintHtml", () => {
  test("style 属性・<style>・SVG の色・Tailwind の任意値", () => {
    const html = `<style>\n.a { margin: 3px }\n</style>\n<div style="color: #123"></div>\n<svg><path fill="#fff" stroke="currentColor"/></svg>\n<p class="p-4 bg-[#fafafa] w-[var(--container-max)] top-[13px]"></p>`;
    const i = lintHtml(html, "x.html", ctx);
    expect(i.map((x) => [x.rule, x.line])).toEqual([
      ["length-literal", 2],
      ["color-literal", 4],
      ["color-literal", 5],
      ["tailwind-arbitrary", 6],
      ["tailwind-arbitrary", 6],
    ]);
  });
  test("Google Fonts 以外の外部 CSS は警告", () => {
    const i = lintHtml(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP"><link rel="stylesheet" href="https://cdn.example.com/x.css">`, "x.html", ctx);
    expect(i.map((x) => [x.level, x.rule])).toEqual([["warn", "external-css"]]);
  });
});

describe("checkDir", () => {
  test("通る見本は Phase 3 まで通る", () => {
    const r = checkDir(OK, 3);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
  test("必須のトークンの欠け・固定値の違い", () => {
    const d = variant({ "tokens.css": (s) => s.replace(/--color-info:[^;]+;/, "").replace("--space-4: 16px", "--space-4: 15px") });
    const r = checkDir(d, 1);
    expect(r.errors.map((e) => e.message)).toEqual(["必須のトークン --color-info が無い", "--space-4 は 16px と決まっている(今は 15px)"]);
  });
  test("Phase 1 では部品と画面を見ない", () => {
    const d = variant({ "components.css": (s) => `${s}\n.bad { color: red; }` });
    expect(checkDir(d, 1).ok).toBe(true);
    expect(checkDir(d, 2).errors.map((e) => e.rule)).toEqual(["color-literal"]);
  });
  test("stylebook の網羅の欠け", () => {
    const d = variant({ "stylebook.html": (s) => s.replace('data-catalog="grid"', "").replace(/data-state="loading"/, "").replace(/data-size="(sm|lg)"/g, "") });
    const msgs = checkDir(d, 2).errors.map((e) => e.message);
    expect(msgs).toContain('部品の見本 data-catalog="grid" が無い');
    expect(msgs).toContain('部品の状態 data-state="loading" が無い');
    expect(msgs).toContain("ボタンの大きさ(data-size)が 2 種類未満");
  });
  test("画面の状態の欠けは誤り、エラーの種類の欠けは警告", () => {
    const d = variant({ "screens/list.html": (s) => s.replace('data-screen-state="empty"', "").replace('data-error-kind="validation"', "") });
    const r = checkDir(d, 3);
    expect(r.errors.map((e) => e.message)).toEqual(['画面の状態 data-screen-state="empty" が無い']);
    expect(r.warnings.map((e) => e.rule)).toEqual(["missing-state"]);
  });
  test("phase は README の front matter から読む", () => {
    const d = variant({});
    writeFileSync(join(d, "README.md"), "---\ndesign: x\nphase: 2\n---\n");
    expect(checkDir(d).phase).toBe(2);
  });
});
