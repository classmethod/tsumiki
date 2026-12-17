/**
 * /ui-design の成果物(docs/design/<id>/)の検査。トークン至上主義(色・長さ・時間・フォントの直書きの禁止)と
 * 網羅性(stylebook と画面の状態の印)を字面で確かめる。手順は ${CLAUDE_PLUGIN_ROOT}/skills/ui-design/SKILL.md。
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { walk } from "./files";

export type Level = "error" | "warn";
export interface Issue {
  level: Level;
  rule: string;
  file: string;
  line: number;
  message: string;
}

/** Phase 1 で必ず定義するトークン。雛形は ${CLAUDE_PLUGIN_ROOT}/skills/ui-design/references/tokens-template.css。 */
export const REQUIRED_TOKENS = [
  "--color-primary", "--color-primary-hover", "--color-primary-light", "--color-on-primary",
  "--color-bg", "--color-surface", "--color-border",
  "--color-text", "--color-text-secondary", "--color-text-muted",
  "--color-success", "--color-warning", "--color-danger", "--color-info", "--color-focus-ring",
  "--font-family-base",
  "--font-size-h1", "--font-size-h2", "--font-size-h3", "--font-size-body-lg", "--font-size-body", "--font-size-caption",
  "--line-height-tight", "--line-height-base", "--letter-spacing-tight", "--letter-spacing-base",
  "--space-1", "--space-2", "--space-3", "--space-4", "--space-6", "--space-8", "--space-12", "--space-16",
  "--shadow-sm", "--shadow-md", "--shadow-lg",
  "--radius-sm", "--radius-md", "--radius-lg", "--radius-full",
  "--bp-tablet", "--bp-desktop",
  "--container-max", "--grid-columns-mobile", "--grid-columns-desktop", "--grid-gutter",
  "--tap-target-min", "--border-width", "--focus-ring-width",
  "--duration-fast", "--duration-base",
] as const;

/** 値まで決まっているトークン(案の Spacing Scale と Breakpoints)。 */
export const FIXED_TOKENS: Record<string, string> = {
  "--space-1": "4px", "--space-2": "8px", "--space-3": "12px", "--space-4": "16px",
  "--space-6": "24px", "--space-8": "32px", "--space-12": "48px", "--space-16": "64px",
  "--bp-tablet": "640px", "--bp-desktop": "1025px",
  "--grid-columns-mobile": "4", "--grid-columns-desktop": "12",
};

export const CATALOG = [
  "button", "form-input", "form-select", "form-checkbox", "card", "typography", "icon",
  "responsive", "layout-shell", "grid", "navigation",
] as const;
export const COMPONENT_STATES = ["hover", "active", "disabled", "loading", "focus", "error"] as const;
export const BUTTON_VARIANTS = ["primary", "secondary", "danger"] as const;
export const SCREEN_STATES = ["default", "empty", "loading", "error"] as const;
export const ERROR_KINDS = ["validation", "network"] as const;

// CSS の色名(transparent・currentColor は対象外)
const NAMED_COLORS = new Set(
  ("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood " +
    "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray " +
    "darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
    "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue " +
    "firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew " +
    "hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
    "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
    "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue " +
    "mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred " +
    "midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
    "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
    "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue " +
    "slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white " +
    "whitesmoke yellow yellowgreen").split(" "),
);
const COLOR_PROPS = /^(color|background|background-color|border|border-(top|right|bottom|left|block|inline)(-(start|end))?(-color)?|border-color|outline|outline-color|fill|stroke|box-shadow|text-shadow|text-decoration(-color)?|caret-color|accent-color|column-rule(-color)?)$/;
const LENGTH = /(?<![\w#.-])(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|pt|pc|cm|mm|in|vh|vw|vmin|vmax|dvh|svh|lvh|dvw|svw|lvw|ch|ex|cqw|cqh|cqi|cqb)\b/g;
const TIME = /(?<![\w#.-])(-?(?:\d+\.?\d*|\.\d+))(ms|s)\b/g;
const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const COLOR_FN = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(/g;
const VAR_REF = /var\(\s*(--[\w-]+)/g;

const lineAt = (text: string, idx: number) => text.slice(0, idx).split("\n").length;

/** コメントを同じ長さの空白に置き換える(行番号を保つ)。 */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

export interface Decl {
  prop: string;
  value: string;
  line: number;
  /** 囲んでいる規則の前置き(セレクタや @media ...)。外側から順に。 */
  context: string[];
}

/** CSS を宣言の列にする。{ } ; で区切るだけの簡易な読み方で、文字列中の記号は考えない。 */
export function parseCss(css: string, lineOffset = 0): { decls: Decl[]; preludes: { text: string; line: number }[] } {
  const src = stripComments(css);
  const decls: Decl[] = [];
  const preludes: { text: string; line: number }[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch !== "{" && ch !== "}" && ch !== ";") continue;
    const seg = src.slice(start, i);
    const lead = seg.length - seg.trimStart().length;
    const text = seg.trim();
    const line = lineAt(src, start + lead) + lineOffset;
    if (ch === "{") {
      preludes.push({ text, line });
      stack.push(text);
    } else if (text) {
      const c = text.indexOf(":");
      if (c > 0 && stack.length > 0) {
        decls.push({ prop: text.slice(0, c).trim().toLowerCase(), value: text.slice(c + 1).trim(), line, context: [...stack] });
      }
    }
    if (ch === "}") stack.pop();
    start = i + 1;
  }
  return { decls, preludes };
}

/** :root の宣言からトークンを読む(@media 等の中の :root も含む)。 */
export function parseTokens(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of parseCss(css).decls) {
    if (d.prop.startsWith("--") && d.context.some((c) => /(^|[\s,]):root\b/.test(c))) {
      if (!out.has(d.prop)) out.set(d.prop, d.value);
    }
  }
  return out;
}

export interface Ctx {
  tokens: Map<string, string>;
  /** tokens.css 以外で定義された部品の内部変数(値は var() だけで組む)。 */
  localVars: Set<string>;
  /** @media に直書きしてよい長さ。 */
  breakpoints: Set<string>;
}

export function breakpointValues(tokens: Map<string, string>): Set<string> {
  const out = new Set<string>();
  for (const [k, v] of tokens) {
    if (!k.startsWith("--bp-")) continue;
    const m = /^(\d+)px$/.exec(v.trim());
    if (!m) continue;
    const n = Number(m[1]);
    out.add(`${n}px`);
    out.add(`${n - 1}px`); // max-width: 639px のような「未満」の書き方
  }
  return out;
}

/** 値から var(--x) と --x を除いた残り(直書きを探すため)。 */
function residue(value: string): string {
  return value.replace(/var\(\s*--[\w-]+\s*/g, "var(").replace(/--[\w-]+/g, "");
}

/** 1 つの値の中の直書きを探す。 */
export function literalIssues(prop: string, value: string): { rule: string; message: string; level: Level }[] {
  const out: { rule: string; message: string; level: Level }[] = [];
  const rest = residue(value);
  for (const m of rest.matchAll(HEX)) out.push({ level: "error", rule: "color-literal", message: `${prop}: 色の直書き ${m[0]}` });
  for (const m of rest.matchAll(COLOR_FN)) out.push({ level: "error", rule: "color-literal", message: `${prop}: 色の関数の直書き ${m[1]}()` });
  if (COLOR_PROPS.test(prop) || prop.startsWith("--")) {
    for (const w of rest.toLowerCase().match(/\b[a-z]+\b/g) ?? []) {
      if (NAMED_COLORS.has(w)) out.push({ level: "error", rule: "color-literal", message: `${prop}: 色名の直書き ${w}` });
    }
  }
  for (const m of rest.matchAll(LENGTH)) {
    const n = Number(m[1]);
    if (n === 0) continue;
    if (n === 100 && /^(vh|vw|dvh|svh|lvh|dvw|svw|lvw)$/.test(m[2]!)) continue; // 画面いっぱい
    out.push({ level: "error", rule: "length-literal", message: `${prop}: 長さの直書き ${m[0]}` });
  }
  for (const m of rest.matchAll(TIME)) {
    if (Number(m[1]) === 0) continue;
    out.push({ level: "error", rule: "duration-literal", message: `${prop}: 時間の直書き ${m[0]}` });
  }
  if ((prop === "font-family" || prop === "font") && !/^\s*(var\(--[\w-]+\)|inherit|initial|unset)\s*$/.test(value)) {
    if (prop === "font-family" || /["']|serif|sans-serif|monospace|system-ui/.test(rest)) {
      out.push({ level: "error", rule: "font-literal", message: `${prop}: フォントの直書き ${value}` });
    }
  }
  if (prop === "font-weight" && /^\s*\d+\s*$/.test(value)) {
    out.push({ level: "warn", rule: "font-literal", message: `font-weight: 太さの直書き ${value.trim()}(--font-weight-* を使う)` });
  }
  return out;
}

/** tokens.css 以外の CSS を検査する。 */
export function lintCss(css: string, file: string, ctx: Ctx, lineOffset = 0): Issue[] {
  const issues: Issue[] = [];
  const { decls, preludes } = parseCss(css, lineOffset);
  for (const p of preludes) {
    if (!p.text.startsWith("@media") && !p.text.startsWith("@container")) continue;
    for (const m of p.text.matchAll(LENGTH)) {
      if (m[2] === "px" && ctx.breakpoints.has(`${Number(m[1])}px`)) continue;
      issues.push({ level: "error", rule: "breakpoint-literal", file, line: p.line, message: `${p.text}: ブレークポイントのトークン(--bp-*)に無い値 ${m[0]}` });
    }
  }
  for (const d of decls) {
    if (d.prop.startsWith("--") && ctx.tokens.has(d.prop)) {
      issues.push({ level: "error", rule: "token-redefine", file, line: d.line, message: `${d.prop}: Phase 1 のトークンを tokens.css 以外で上書きしている` });
    }
    for (const m of d.value.matchAll(VAR_REF)) {
      const name = m[1]!;
      if (!ctx.tokens.has(name) && !ctx.localVars.has(name)) {
        issues.push({ level: "error", rule: "unknown-token", file, line: d.line, message: `${d.prop}: 定義されていないトークン ${name}` });
      }
    }
    for (const x of literalIssues(d.prop, d.value)) issues.push({ ...x, file, line: d.line });
  }
  return issues;
}

/** HTML の <style>・style 属性・SVG の fill/stroke・Tailwind の任意値を検査する。 */
export function lintHtml(html: string, file: string, ctx: Ctx): Issue[] {
  const issues: Issue[] = [];
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const bodyStart = m.index! + m[0].indexOf(">") + 1;
    issues.push(...lintCss(m[1]!, file, ctx, lineAt(html, bodyStart) - 1));
  }
  for (const m of html.matchAll(/\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const body = m[2] ?? m[3] ?? "";
    issues.push(...lintCss(`x{${body}}`, file, ctx, lineAt(html, m.index!) - 1));
  }
  for (const m of html.matchAll(/\s(fill|stroke|stop-color|color)\s*=\s*["']([^"']*)["']/gi)) {
    const v = m[2]!.trim();
    if (/^(none|currentcolor|inherit|transparent)$/i.test(v) || /^var\(--[\w-]+\)$/.test(v) || /^url\(/.test(v)) continue;
    issues.push({ level: "error", rule: "color-literal", file, line: lineAt(html, m.index!), message: `${m[1]}="${v}": 色の直書き(currentColor かトークンを使う)` });
  }
  for (const m of html.matchAll(/\sclass\s*=\s*["']([^"']*)["']/gi)) {
    for (const a of m[1]!.matchAll(/[\w:/-]*-\[([^\]]+)\]/g)) {
      const inner = a[1]!.replace(/_/g, " ");
      if (/^var\(--[\w-]+\)$/.test(inner) || /^--[\w-]+$/.test(inner)) continue;
      if (literalIssues("--tw", inner).length > 0) {
        issues.push({ level: "error", rule: "tailwind-arbitrary", file, line: lineAt(html, m.index!), message: `${a[0]}: Tailwind の任意値の直書き(theme に結んだトークンを使う)` });
      }
    }
  }
  for (const m of html.matchAll(/<link\b[^>]*rel\s*=\s*["']stylesheet["'][^>]*>/gi)) {
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1] ?? "";
    if (/^https?:/.test(href) && !/^https:\/\/fonts\.googleapis\.com\//.test(href)) {
      issues.push({ level: "warn", rule: "external-css", file, line: lineAt(html, m.index!), message: `外部の CSS ${href}(トークン外の値が入りうる)` });
    }
  }
  return issues;
}

function attrValues(html: string, attr: string): Set<string> {
  const out = new Set<string>();
  const re = new RegExp(`\\s${attr}\\s*=\\s*["']([^"']*)["']`, "gi");
  for (const m of html.matchAll(re)) for (const v of m[1]!.split(/\s+/)) if (v) out.add(v);
  return out;
}

/** README.md の front matter の phase。無ければ在るファイルから推し量る。 */
export function detectPhase(dir: string): 1 | 2 | 3 {
  const readme = join(dir, "README.md");
  if (existsSync(readme)) {
    const fm = /^---\n([\s\S]*?)\n---/.exec(readFileSync(readme, "utf8"))?.[1] ?? "";
    const m = /^phase:\s*([123])\b/m.exec(fm);
    if (m) return Number(m[1]) as 1 | 2 | 3;
  }
  if (walk(join(dir, "screens"), [".html"]).length > 0) return 3;
  if (existsSync(join(dir, "stylebook.html"))) return 2;
  return 1;
}

export interface CheckResult {
  ok: boolean;
  dir: string;
  phase: 1 | 2 | 3;
  files: string[];
  errors: Issue[];
  warnings: Issue[];
}

/** 成果物のディレクトリを、指定のフェーズまで検査する。 */
export function checkDir(dir: string, phase: 1 | 2 | 3 = detectPhase(dir)): CheckResult {
  const issues: Issue[] = [];
  const rel = (p: string) => relative(dir, p) || ".";
  const tokensPath = join(dir, "tokens.css");
  const files: string[] = [];
  let tokens = new Map<string, string>();

  // Phase 1: トークン
  if (!existsSync(tokensPath)) {
    issues.push({ level: "error", rule: "missing-file", file: "tokens.css", line: 0, message: "Phase 1 の tokens.css が無い" });
  } else {
    files.push("tokens.css");
    tokens = parseTokens(readFileSync(tokensPath, "utf8"));
    for (const t of REQUIRED_TOKENS) {
      if (!tokens.has(t)) issues.push({ level: "error", rule: "missing-token", file: "tokens.css", line: 0, message: `必須のトークン ${t} が無い` });
    }
    for (const [k, v] of Object.entries(FIXED_TOKENS)) {
      const got = tokens.get(k);
      if (got !== undefined && got.trim() !== v) {
        issues.push({ level: "error", rule: "fixed-token", file: "tokens.css", line: 0, message: `${k} は ${v} と決まっている(今は ${got})` });
      }
    }
  }

  if (phase >= 2) {
    const cssFiles = walk(dir, [".css"]).filter((p) => p !== tokensPath);
    const htmlFiles = walk(dir, [".html"]);
    const localVars = new Set<string>();
    for (const p of cssFiles) {
      for (const d of parseCss(readFileSync(p, "utf8")).decls) if (d.prop.startsWith("--") && !tokens.has(d.prop)) localVars.add(d.prop);
    }
    for (const p of htmlFiles) {
      for (const m of readFileSync(p, "utf8").matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
        for (const d of parseCss(m[1]!).decls) if (d.prop.startsWith("--") && !tokens.has(d.prop)) localVars.add(d.prop);
      }
    }
    const ctx: Ctx = { tokens, localVars, breakpoints: breakpointValues(tokens) };
    for (const p of cssFiles) { files.push(rel(p)); issues.push(...lintCss(readFileSync(p, "utf8"), rel(p), ctx)); }
    for (const p of htmlFiles) { files.push(rel(p)); issues.push(...lintHtml(readFileSync(p, "utf8"), rel(p), ctx)); }

    // Phase 2: 部品の一覧の網羅
    const sb = join(dir, "stylebook.html");
    if (!existsSync(join(dir, "components.css"))) {
      issues.push({ level: "error", rule: "missing-file", file: "components.css", line: 0, message: "Phase 2 の components.css が無い" });
    }
    if (!existsSync(sb)) {
      issues.push({ level: "error", rule: "missing-file", file: "stylebook.html", line: 0, message: "Phase 2 の stylebook.html が無い" });
    } else {
      const html = readFileSync(sb, "utf8");
      const need = (attr: string, values: readonly string[], what: string) => {
        const got = attrValues(html, attr);
        for (const v of values) if (!got.has(v)) issues.push({ level: "error", rule: "missing-coverage", file: "stylebook.html", line: 0, message: `${what} ${attr}="${v}" が無い` });
      };
      need("data-catalog", CATALOG, "部品の見本");
      need("data-state", COMPONENT_STATES, "部品の状態");
      need("data-variant", BUTTON_VARIANTS, "ボタンの種類");
      if (attrValues(html, "data-size").size < 2) {
        issues.push({ level: "error", rule: "missing-coverage", file: "stylebook.html", line: 0, message: "ボタンの大きさ(data-size)が 2 種類未満" });
      }
      if (!/\btokens\.css\b/.test(html) || !/\bcomponents\.css\b/.test(html)) {
        issues.push({ level: "error", rule: "missing-link", file: "stylebook.html", line: 0, message: "tokens.css と components.css を link していない" });
      }
    }
  }

  if (phase >= 3) {
    const screens = walk(join(dir, "screens"), [".html"]);
    if (screens.length === 0) issues.push({ level: "error", rule: "missing-file", file: "screens/", line: 0, message: "Phase 3 の screens/*.html が無い" });
    for (const p of screens) {
      const html = readFileSync(p, "utf8");
      const got = attrValues(html, "data-screen-state");
      for (const s of SCREEN_STATES) {
        if (!got.has(s)) issues.push({ level: "error", rule: "missing-state", file: rel(p), line: 0, message: `画面の状態 data-screen-state="${s}" が無い` });
      }
      const kinds = attrValues(html, "data-error-kind");
      for (const k of ERROR_KINDS) {
        if (!kinds.has(k)) issues.push({ level: "warn", rule: "missing-state", file: rel(p), line: 0, message: `エラーの種類 data-error-kind="${k}" が無い(該当しない画面なら README に理由を書く)` });
      }
      if (!/\btokens\.css\b/.test(html) || !/\bcomponents\.css\b/.test(html)) {
        issues.push({ level: "error", rule: "missing-link", file: rel(p), line: 0, message: "tokens.css と components.css を link していない" });
      }
    }
  }

  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warn");
  return { ok: errors.length === 0, dir, phase, files, errors, warnings };
}
