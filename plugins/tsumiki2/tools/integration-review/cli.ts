/**
 * integration-review CLI: `bun ${CLAUDE_PLUGIN_ROOT}/tools/integration-review/cli.ts <sub> [--flags]`。結果は JSON で stdout に出す。
 * エラーは `{ok:false,error}` を出して exit 1。外部依存なし。
 *
 * - `scan [--base <ref>] [--head <ref>] [--merge <sha>] [--repo <path>] [--no-fetch]`
 * - `context --out <dir> [--base <ref>] [--head <ref>] [--merge <sha>] [--repo <path>] [--no-fetch] [--max-diff-bytes N]`
 *
 * 手順は `${CLAUDE_PLUGIN_ROOT}/skills/integration-review/SKILL.md`。
 */
import { resolve } from "node:path";
import { context } from "./context";
import { scan } from "./scan";

export const SUBCOMMANDS = ["scan", "context"] as const;
export type Subcommand = (typeof SUBCOMMANDS)[number];

/** サブコマンドごとに受け付けるフラグ(SKILL.md との一致を skill-doc.test.ts で検査する)。 */
export const FLAGS: Record<Subcommand, readonly string[]> = {
  scan: ["base", "head", "merge", "repo", "no-fetch"],
  context: ["out", "base", "head", "merge", "repo", "no-fetch", "max-diff-bytes"],
};

/** 値を取らないフラグ。 */
const BOOLEAN_FLAGS: ReadonlySet<string> = new Set(["no-fetch"]);

export type Out = Record<string, unknown>;
export interface MainResult { code: number; out: Out }

class CliError extends Error {}
const fail = (msg: string): never => { throw new CliError(msg); };

type Flags = Record<string, string>;

function parseFlags(sub: Subcommand, args: string[]): Flags {
  const f: Flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!a.startsWith("--")) fail(`unexpected argument: ${a}`);
    const eq = a.indexOf("=");
    const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
    if (!FLAGS[sub].includes(name)) fail(`unknown flag for ${sub}: --${name} (use: ${FLAGS[sub].map((x) => `--${x}`).join(", ")})`);
    if (BOOLEAN_FLAGS.has(name)) {
      if (eq > 0) fail(`--${name} takes no value`);
      f[name] = "true";
      continue;
    }
    if (eq > 0) { f[name] = a.slice(eq + 1); continue; }
    const v = args[i + 1];
    if (v === undefined || v.startsWith("--")) fail(`--${name} needs a value`);
    f[name] = v!;
    i++;
  }
  return f;
}

export async function main(argv: string[], cwd: string = process.cwd()): Promise<MainResult> {
  try {
    const [sub, ...rest] = argv;
    if (!sub || !(SUBCOMMANDS as readonly string[]).includes(sub)) {
      fail(`unknown subcommand: ${sub ?? "(none)"} (use one of: ${SUBCOMMANDS.join(", ")})`);
    }
    const s = sub as Subcommand;
    const f = parseFlags(s, rest);
    const common = {
      repo: resolve(cwd, f.repo ?? "."),
      ...(f.base !== undefined ? { base: f.base } : {}),
      ...(f.head !== undefined ? { head: f.head } : {}),
      ...(f.merge !== undefined ? { merge: f.merge } : {}),
      ...(f["no-fetch"] !== undefined ? { noFetch: true } : {}),
    };
    if (s === "scan") return { code: 0, out: { ...scan(common) } };
    if (f.out === undefined || f.out === "") fail("--out is required");
    let maxDiffBytes: number | undefined;
    if (f["max-diff-bytes"] !== undefined) {
      maxDiffBytes = Number(f["max-diff-bytes"]);
      if (!Number.isInteger(maxDiffBytes) || maxDiffBytes < 0) fail(`--max-diff-bytes must be an integer >= 0 (got ${f["max-diff-bytes"]})`);
    }
    const out = context({ ...common, out: resolve(cwd, f.out!), ...(maxDiffBytes !== undefined ? { maxDiffBytes } : {}) });
    return { code: 0, out: { ...out } };
  } catch (e) {
    return { code: 1, out: { ok: false, error: e instanceof Error ? e.message : String(e) } };
  }
}

if (import.meta.main) {
  const r = await main(process.argv.slice(2));
  process.stdout.write(JSON.stringify(r.out, null, 2) + "\n");
  process.exit(r.code);
}
