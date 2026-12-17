/** 成果物のディレクトリの走査。dist/・node_modules・ドット始まりは飛ばす。 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function walk(dir: string, exts: string[]): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "dist" || e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, exts));
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out.sort();
}

/** stylebook.html と screens/*.html(原本)。 */
export function listHtml(dir: string): string[] {
  return walk(dir, [".html"]);
}
