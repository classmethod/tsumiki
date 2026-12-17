/**
 * skill(`skills/ui-design/SKILL.md`)・command・README の手順と CLI のサブコマンド・フラグ、
 * 検査の必須の印が一致することの検査。
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FLAGS, SUBCOMMANDS } from "./cli";
import { CATALOG, COMPONENT_STATES, SCREEN_STATES } from "./lint";

const ROOT = join(import.meta.dir, "../..");
const SKILL = readFileSync(join(ROOT, "skills/ui-design/SKILL.md"), "utf8");
const COMMAND = readFileSync(join(ROOT, "commands/ui-design.md"), "utf8");
const README = readFileSync(join(import.meta.dir, "README.md"), "utf8");

function calls(t: string) {
  return [...t.matchAll(/tools\/design-lint\/cli\.ts ([a-z-]+)([^\n`]*)/g)].map((m) => ({
    sub: m[1]!,
    flags: [...m[2]!.matchAll(/--([a-z-]+)/g)].map((x) => x[1]!),
  }));
}

describe("SKILL.md", () => {
  test("frontmatter: name は ui-design-guide", () => {
    expect(SKILL).toMatch(/^---\nname: ui-design-guide\ndescription: \S/);
  });
  test.each([["SKILL.md", SKILL], ["README.md", README]])("%s の呼び出しは CLI に在るサブコマンドとフラグだけ", (_n, t) => {
    const cs = calls(t);
    expect(cs.length).toBeGreaterThan(0);
    for (const c of cs) {
      expect(SUBCOMMANDS as readonly string[]).toContain(c.sub);
      for (const f of c.flags) expect(FLAGS[c.sub as keyof typeof FLAGS]).toContain(f);
    }
    for (const s of SUBCOMMANDS) expect(cs.map((c) => c.sub)).toContain(s);
  });
  test("検査が探す印をすべて書いている", () => {
    for (const v of [...CATALOG, ...COMPONENT_STATES, ...SCREEN_STATES]) expect(SKILL).toContain(`\`${v}\``);
  });
});

describe("command", () => {
  test("tsumiki2:ui-design-guide skill を読み込み、Phase 1 から始める", () => {
    expect(COMMAND).toMatch(/^---\ndescription: \S[\s\S]*argument-hint: \S/);
    expect(COMMAND).toContain("`tsumiki2:ui-design-guide`");
    expect(COMMAND).toContain("$ARGUMENTS");
    expect(COMMAND).toContain("Phase 1");
  });
});
