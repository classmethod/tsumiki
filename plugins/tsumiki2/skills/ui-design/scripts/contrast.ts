/**
 * tokens.css の色のトークンから、文字と背景の組のコントラスト比(WCAG 2.x の相対輝度)を計算し、
 * README にそのまま貼れる Markdown の表を出す。値は tokens.css から読むので、表と実際の値がずれない。
 *
 *   bun ${CLAUDE_PLUGIN_ROOT}/skills/ui-design/scripts/contrast.ts docs/design/<ID>/tokens.css [--pair --fg:--bg[:min]]...
 *
 * 既定の組は SKILL.md の Phase 1 手順 3 のもの。加えて、--color-X と --color-X-light がともにあれば X を X-light に載せた組。
 * 部品で使った組(バッジ・チップ・通知・選択中の行など)は --pair で足す。min の既定は 4.5(本文)。枠線・フォーカスリングは 3。
 * 基準を下回る組か、色として読めない組があれば exit 1。
 */
import { readFileSync } from "node:fs";

type Pair = { fg: string; bg: string; min: number };

const args = process.argv.slice(2);
const file = args[0];
if (!file || file.startsWith("--")) {
  console.error("usage: contrast.ts <tokens.css> [--pair --fg:--bg[:min]]...");
  process.exit(2);
}

const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = new Map<string, string>();
// 最初の定義を採る(後ろの @media (prefers-color-scheme: dark) の :root で上書きしない。ダークは別に --pair で確かめる)
for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) if (!tokens.has(m[1])) tokens.set(m[1], m[2].trim());

function resolve(name: string, depth = 0): string | undefined {
  const v = tokens.get(name);
  if (v === undefined || depth > 10) return undefined;
  const ref = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(v);
  return ref ? resolve(ref[1], depth + 1) : v;
}

/** [r, g, b, a](0〜255, a は 0〜1)。読めなければ undefined。 */
function parseColor(v: string): [number, number, number, number] | undefined {
  const s = v.trim().toLowerCase();
  if (s === "white") return [255, 255, 255, 1];
  if (s === "black") return [0, 0, 0, 1];
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return undefined;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return undefined;
    const ch = (p: string) => (p.endsWith("%") ? (parseFloat(p) / 100) * 255 : parseFloat(p));
    const a = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    return [ch(parts[0]), ch(parts[1]), ch(parts[2]), a];
  }
  return undefined;
}

function luminance([r, g, b]: number[]): number {
  const lin = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const has = (n: string) => tokens.has(n);
const pairs: Pair[] = [];
const add = (fg: string, bg: string, min = 4.5) => {
  if (has(fg) && has(bg) && !pairs.some((p) => p.fg === fg && p.bg === bg)) pairs.push({ fg, bg, min });
};

for (const t of ["--color-text", "--color-text-secondary", "--color-text-muted"]) {
  add(t, "--color-bg");
  add(t, "--color-surface");
}
add("--color-on-primary", "--color-primary");
add("--color-on-primary", "--color-primary-hover");
add("--color-primary", "--color-primary-light");
add("--color-primary", "--color-surface");
add("--color-on-primary", "--color-danger");
add("--color-on-primary", "--color-danger-hover");
for (const t of ["--color-success", "--color-warning", "--color-danger", "--color-info"]) add(t, "--color-surface");
for (const name of tokens.keys()) {
  const m = /^(--color-[\w-]+)-light$/.exec(name);
  if (m && m[1] !== "--color-primary") add(m[1], name);
}
add("--color-focus-ring", "--color-surface", 3);
add("--color-focus-ring", "--color-bg", 3);

for (let i = 1; i < args.length; i++) {
  if (args[i] !== "--pair") continue;
  const [fg, bg, min] = (args[++i] ?? "").split(":").map((s) => s.trim());
  if (!fg || !bg) {
    console.error(`--pair の形が違う: ${args[i]}(--fg:--bg[:min])`);
    process.exit(2);
  }
  if (min !== undefined && !(Number(min) > 0)) {
    console.error(`--pair の基準が数でない: ${args[i]}(例 --color-text:--chip-bg:3)`);
    process.exit(2);
  }
  const w = (n: string) => (n.startsWith("--") ? n : `--${n}`);
  if (!has(w(fg)) || !has(w(bg))) {
    console.error(`tokens.css に無いトークン: ${!has(w(fg)) ? w(fg) : w(bg)}`);
    process.exit(2);
  }
  const p = pairs.find((x) => x.fg === w(fg) && x.bg === w(bg));
  if (p) p.min = min ? Number(min) : p.min;
  else pairs.push({ fg: w(fg), bg: w(bg), min: min ? Number(min) : 4.5 });
}

let bad = 0;
console.log("| 前景 | 背景 | 比 | 基準 | 判定 |");
console.log("|---|---|---|---|---|");
for (const p of pairs) {
  const fv = resolve(p.fg);
  const bv = resolve(p.bg);
  const f = fv && parseColor(fv);
  const b = bv && parseColor(bv);
  if (!f || !b || f[3] < 1 || b[3] < 1) {
    bad++;
    console.log(`| \`${p.fg}\` ${fv ?? "?"} | \`${p.bg}\` ${bv ?? "?"} | — | ${p.min}:1 | 計算できない(色として読めないか半透明) |`);
    continue;
  }
  const [hi, lo] = [luminance(f), luminance(b)].sort((x, y) => y - x);
  const ratio = (hi + 0.05) / (lo + 0.05);
  const ok = ratio >= p.min;
  if (!ok) bad++;
  console.log(`| \`${p.fg}\` ${fv} | \`${p.bg}\` ${bv} | ${ratio.toFixed(2)} | ${p.min}:1 | ${ok ? "✓" : "✗"} |`);
}
process.exit(bad === 0 ? 0 : 1);
