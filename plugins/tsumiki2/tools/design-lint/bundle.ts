/**
 * 原本の HTML(tokens.css・components.css を link する)から、CSS を埋め込んだ 1 枚の HTML を dist/ に作る。
 * 原本はトークンを重複して持たず、渡す物はコピー&ペーストでそのまま開ける。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { listHtml } from "./files";

export interface BundleResult {
  ok: boolean;
  outputs: { from: string; to: string; inlined: string[] }[];
  errors: string[];
}

export function bundleHtml(html: string, baseDir: string, rootDir: string): { html: string; inlined: string[]; errors: string[] } {
  const inlined: string[] = [];
  const errors: string[] = [];
  const out = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel\s*=\s*["']stylesheet["']/i.test(tag)) return tag;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || /^(https?:)?\/\//.test(href) || href.startsWith("data:")) return tag;
    const p = resolve(baseDir, href.split(/[?#]/)[0]!);
    if (!existsSync(p)) {
      errors.push(`${href}: 見つからない`);
      return tag;
    }
    inlined.push(relative(rootDir, p));
    return `<style data-from="${relative(rootDir, p)}">\n${readFileSync(p, "utf8")}\n</style>`;
  });
  return { html: out, inlined, errors };
}

export function bundleDir(dir: string): BundleResult {
  const outputs: BundleResult["outputs"] = [];
  const errors: string[] = [];
  for (const p of listHtml(dir)) {
    const r = bundleHtml(readFileSync(p, "utf8"), dirname(p), dir);
    errors.push(...r.errors.map((e) => `${relative(dir, p)}: ${e}`));
    const to = join(dir, "dist", relative(dir, p));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, r.html);
    outputs.push({ from: relative(dir, p), to: relative(dir, to), inlined: r.inlined });
  }
  return { ok: errors.length === 0, outputs, errors };
}
