/**
 * /design の成果物の道具。出力は JSON。エラーがあれば exit 1、引数の誤りは exit 2。
 *   check <dir> [--phase 1|2|3]   トークン至上主義と網羅性の検査
 *   bundle <dir>                  CSS を埋め込んだ 1 枚の HTML を <dir>/dist/ に作る
 *   shot <dir> [--browsers chromium,webkit[,firefox]]   Playwright で画面写しと横はみ出しの確認(既定 chromium,webkit)
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { bundleDir } from "./bundle";
import { checkDir } from "./lint";
import { BROWSERS, type BrowserName, DEFAULT_BROWSERS, shotDir } from "./shot";

export const SUBCOMMANDS = ["check", "bundle", "shot"] as const;
export const FLAGS: Record<(typeof SUBCOMMANDS)[number], string[]> = {
  check: ["phase"],
  bundle: [],
  shot: ["browsers"],
};

function fail(msg: string, code = 2): never {
  console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
  process.exit(code);
}

export async function main(argv: string[]): Promise<number> {
  const [sub, dirArg, ...rest] = argv;
  if (!sub || !(SUBCOMMANDS as readonly string[]).includes(sub)) fail(`サブコマンドは ${SUBCOMMANDS.join(" / ")}`);
  if (!dirArg) fail("成果物のディレクトリ(docs/design/<id>)を渡す");
  const dir = resolve(dirArg);
  if (!existsSync(dir)) fail(`ディレクトリが無い: ${dirArg}`);
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const m = /^--([a-z-]+)$/.exec(rest[i]!);
    if (!m) fail(`分からない引数: ${rest[i]}`);
    if (!FLAGS[sub as keyof typeof FLAGS].includes(m[1]!)) fail(`${sub} に --${m[1]} は無い`);
    const v = rest[++i];
    if (v === undefined) fail(`--${m[1]} に値が無い`);
    flags[m[1]!] = v;
  }
  let result: { ok: boolean };
  if (sub === "check") {
    const p = flags.phase;
    if (p !== undefined && !/^[123]$/.test(p)) fail("--phase は 1 / 2 / 3");
    result = checkDir(dir, p ? (Number(p) as 1 | 2 | 3) : undefined);
  } else if (sub === "bundle") {
    result = bundleDir(dir);
  } else {
    const bs = (flags.browsers ?? DEFAULT_BROWSERS.join(",")).split(",");
    for (const b of bs) if (!(BROWSERS as readonly string[]).includes(b)) fail(`--browsers は ${BROWSERS.join(",")} から`);
    result = await shotDir(dir, bs as BrowserName[]);
  }
  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
