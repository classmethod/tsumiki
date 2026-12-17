/**
 * プラグイン化で捨てた前提(元リポジトリの .claude/skills・mise タスク・リポジトリ相対の tools/)が
 * 残っていないことの検査。`.claude/worktrees` は利用側リポジトリを指すので許す。
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const PLUGIN = join(import.meta.dir, "../..");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules") return [];
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const rel = (p: string) => relative(PLUGIN, p);
const mdFiles = ["commands", "skills"].flatMap((d) => walk(join(PLUGIN, d))).filter((p) => p.endsWith(".md"));
const tsFiles = ["skills", "tools"]
  .flatMap((d) => walk(join(PLUGIN, d)))
  .filter((p) => p.endsWith(".ts") && p !== import.meta.path);

function hits(files: string[], re: RegExp): string[] {
  return files.flatMap((f) =>
    readFileSync(f, "utf8")
      .split("\n")
      .flatMap((line, i) => (re.test(line) ? [`${rel(f)}:${String(i + 1)}: ${line.trim()}`] : [])),
  );
}

describe("残存参照", () => {
  const all = [...mdFiles, ...tsFiles];
  test("files が空でない", () => {
    expect(mdFiles.length).toBeGreaterThan(0);
    expect(tsFiles.length).toBeGreaterThan(0);
  });
  test(".claude/skills が無い", () => expect(hits(all, /\.claude\/skills/)).toEqual([]));
  test(".claude/commands が無い", () => expect(hits(all, /\.claude\/commands/)).toEqual([]));
  test("mise run が無い", () => expect(hits(all, /mise run /)).toEqual([]));
  test("harness2 が無い", () => expect(hits(all, /harness2/)).toEqual([]));
  test("md にリポジトリ相対の bun tools/ が無い", () => expect(hits(mdFiles, /bun tools\//)).toEqual([]));
  test(".claude/ の参照は worktrees だけ", () => {
    expect(hits(all, /\.claude\/(?!worktrees)/)).toEqual([]);
  });
});
