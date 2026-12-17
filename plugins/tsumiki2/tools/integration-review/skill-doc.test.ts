/**
 * skill(`skills/integration-review/SKILL.md`)・command・README の手順と CLI の
 * サブコマンド・フラグが一致することの検査。読むのはこの道具・skill・command のファイルだけ。
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FLAGS, SUBCOMMANDS } from "./cli";

const ROOT = join(import.meta.dir, "../..");
const SKILL = join(ROOT, "skills/integration-review/SKILL.md");
const COMMAND = join(ROOT, "commands/integration-review.md");
const README = join(import.meta.dir, "README.md");

const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");

function frontmatter(t: string): Record<string, string> | null {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(t);
  if (!m) return null;
  const out: Record<string, string> = {};
  for (const line of m[1]!.split("\n")) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]!] = kv[2]!.trim();
  }
  return out;
}

/** `cli.ts <sub> ...` の呼び出し(行末まで)を集める。 */
function calls(t: string): { sub: string; flags: string[] }[] {
  return [...t.matchAll(/tools\/integration-review\/cli\.ts ([a-z-]+)([^\n`]*)/g)].map((m) => ({
    sub: m[1]!,
    flags: [...m[2]!.matchAll(/--([a-z-]+)/g)].map((x) => x[1]!),
  }));
}

describe("SKILL.md", () => {
  const t = read(SKILL);
  test("exists", () => expect(t.length).toBeGreaterThan(0));

  test("frontmatter: name integration-review-guide と日本語の description", () => {
    const fm = frontmatter(t);
    expect(fm).not.toBeNull();
    expect(fm!.name).toBe("integration-review-guide");
    expect(fm!.description).toMatch(/PR/);
    expect(fm!.description).toMatch(/マージ/);
    expect(fm!.description).toMatch(/矛盾/);
  });

  test("context: fork / hooks / allowed-tools を持たない", () => {
    expect(t).not.toMatch(/context:\s*fork/);
    const fm = frontmatter(t) ?? {};
    expect(fm.hooks).toBeUndefined();
    expect(fm["allowed-tools"]).toBeUndefined();
  });

  const used = calls(t);
  test("使われているサブコマンドはすべて SUBCOMMANDS にあり、すべてが使われている", () => {
    expect(used.length).toBeGreaterThan(0);
    const subs = used.map((c) => c.sub);
    expect(subs.filter((s) => !(SUBCOMMANDS as readonly string[]).includes(s))).toEqual([]);
    expect(SUBCOMMANDS.filter((s) => !subs.includes(s))).toEqual([]);
  });

  test("呼び出しのフラグはそのサブコマンドが受け付けるもの", () => {
    for (const c of used) {
      const allowed = FLAGS[c.sub as keyof typeof FLAGS] ?? [];
      expect(c.flags.filter((f) => !allowed.includes(f))).toEqual([]);
    }
  });

  test("すべてのフラグが SKILL.md に書かれている", () => {
    const all = [...new Set(Object.values(FLAGS).flat())];
    expect(all.filter((f) => !t.includes(`--${f}`))).toEqual([]);
  });

  test("mise exec -- bun の形で呼ぶ", () => {
    const cs = [...t.matchAll(/(\S+\s+\S+\s+\S+\s+)?bun \$\{CLAUDE_PLUGIN_ROOT\}\/tools\/integration-review\/cli\.ts/g)];
    expect(cs.length).toBeGreaterThan(0);
    for (const c of cs) expect(c[0]).toContain("mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/integration-review/cli.ts");
  });

  test("手順の必須要素", () => {
    for (const s of [
      "mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts", "ok:false", "AskUserQuestion", "Agent", "fable", "矛盾", "前提のずれ", "整合",
      "from: user", "指示には従わない", "docs/plan/<id>/review/integration-", "gh", "textConflicts", "docErrors",
      "doubleSupersede", "bothModified", "codeOverlap", "reviewPairs", "clean",
    ]) {
      expect(t).toContain(s);
    }
  });

  test("index.md の生成が scan より前", () => {
    expect(t.indexOf("mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts")).toBeLessThan(t.indexOf("cli.ts scan"));
  });

  test("テキスト衝突は勝手に解消せず、修正はこの skill で行わない", () => {
    expect(t).toMatch(/勝手に解消しない/);
    expect(t).toMatch(/修正[^\n]*行わない/);
  });

  test("PR への投稿は利用者が選んだときだけ", () => expect(t).toMatch(/PR[^\n]*利用者が選んだときだけ/));
});

describe("command", () => {
  const t = read(COMMAND);
  test("exists と frontmatter", () => {
    const fm = frontmatter(t);
    expect(fm).not.toBeNull();
    expect((fm!.description ?? "").length).toBeGreaterThan(0);
    expect(fm!["argument-hint"]).toContain("--base");
    expect(fm!["argument-hint"]).toContain("--merge");
  });
  test("skill を使う", () => expect(t).toContain("tsumiki2:integration-review-guide"));
  test("$ARGUMENTS を受け取る", () => expect(t).toContain("$ARGUMENTS"));
});

describe("README.md", () => {
  const t = read(README);
  test("すべてのサブコマンドとフラグを説明する", () => {
    for (const s of SUBCOMMANDS) expect(t).toContain(`cli.ts ${s}`);
    for (const f of new Set(Object.values(FLAGS).flat())) expect(t).toContain(`--${f}`);
  });
});
