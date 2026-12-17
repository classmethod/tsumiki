/**
 * `docs/pitfalls/pitfall-<ID>.md` の front matter から索引を生成する
 * (`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts`。単独なら `bun ${CLAUDE_PLUGIN_ROOT}/skills/pitfall/pitfall/build-index.ts [--dir <dir>]`)。
 *
 * 生成するのは `docs/pitfalls/index.md` の1ファイルである。並びは次のとおり。
 *
 * 1. 有効(active)の表 —— 今も踏みうる躓き。
 * 2. 主題(topic)からの逆引き —— **active のみ**。
 * 3. 解消済み(resolved)—— 解消した手段(`resolved_by`)つき。別枠。
 * 4. 置換済み(superseded)—— 置換先へのリンクつき。別枠。
 *
 * 並びは各表とも旧番号の昇順 → 新 ID(`YYYYMMDD-slug`)の辞書順である。
 *
 * ## 生成物は手で編集しない・コミットしない
 *
 * 索引は `.gitignore` された生成物である。読む前に生成し、手で直さない。
 * 直したいときは**記録側の front matter を直して再生成する。**
 *
 * ## この生成器の限界(先に書く)
 *
 * 1. **front matter に書いてあることしか索引に出ない。** 本文と食い違っていても分からない。
 * 2. **active かどうかは申告を信じるだけ。** 実際にまだ踏むかは見ていない。
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dirFromArgv } from "../../ADR/adr/build-index.ts";
import { compareIds, type DocId, normalizeId } from "../../ADR/adr/id.ts";
import { type PitfallMeta, padPitfallNumber, readPitfalls } from "./frontmatter.ts";

export interface PitfallIndexEntry {
  /** ディレクトリ内のファイル名(`pitfall-0001.md`)。 */
  file: string;
  meta: PitfallMeta;
}

const GENERATED_NOTE =
  "<!-- このファイルは自動生成です(コミットしない)。手で編集しないでください。再生成: mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts -->";

/** 表のセルを壊さない形に逃がす(`|` と改行)。 */
function cell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll(/\r?\n/g, " ");
}

/** リンク文字列を壊さない形に逃がす(`[` `]` と改行)。 */
function linkText(text: string): string {
  return text.replaceAll("[", "\\[").replaceAll("]", "\\]").replaceAll(/\r?\n/g, " ");
}

/** 索引を組み立てる(純粋関数。ファイル系を触らない)。 */
export function buildIndex(entries: readonly PitfallIndexEntry[]): string {
  const sorted = [...entries].sort((a, b) => compareIds(a.meta.number, b.meta.number));
  const byNumber = new Map<string, PitfallIndexEntry>(
    sorted.map((entry) => [normalizeId(entry.meta.number), entry]),
  );
  const number = (entry: PitfallIndexEntry): string => `[${padPitfallNumber(entry.meta.number)}](${entry.file})`;

  const active = sorted.filter((entry) => entry.meta.status === "active");
  const resolved = sorted.filter((entry) => entry.meta.status === "resolved");
  const superseded = sorted.filter((entry) => entry.meta.status === "superseded");

  const linkTo = (target: DocId): string => {
    const found = byNumber.get(normalizeId(target));
    return found === undefined
      ? `pitfall-${padPitfallNumber(target)}`
      : `[${linkText(found.meta.title)}](${found.file})`;
  };

  const lines = [
    "# 躓き 索引",
    "",
    GENERATED_NOTE,
    "",
    "**この索引だけで「今も踏みうる躓き」が分かります。本文を開くのは、この表で名指しできたものだけにしてください。**",
    "",
    "- **有効** … 今も踏みうる。詰まったらここから探す",
    "- **解消済み** … 根本から直った。読む必要はない",
    "- **置換済み** … 別の記録に置き換わった。読む必要はない",
    "",
    `## 有効(${String(active.length)}件)`,
    "",
  ];
  if (active.length === 0) lines.push("該当なし。");
  else {
    lines.push("| # | 題 | 主題 | 概要 |", "|---|---|---|---|");
    for (const entry of active) {
      lines.push(
        `| ${number(entry)} | ${cell(entry.meta.title)} | ${cell(entry.meta.topic.join(", "))} | ${cell(entry.meta.summary)} |`,
      );
    }
  }

  lines.push("", "## 主題からの逆引き(有効のみ)", "");
  const topics = new Map<string, PitfallIndexEntry[]>();
  for (const entry of active) {
    for (const topic of entry.meta.topic) topics.set(topic, [...(topics.get(topic) ?? []), entry]);
  }
  if (topics.size === 0) lines.push("該当なし。");
  else {
    for (const [topic, list] of topics) lines.push(`- **${topic}**: ${list.map(number).join(", ")}`);
  }

  lines.push("", `## 解消済み(${String(resolved.length)}件)`, "");
  if (resolved.length === 0) lines.push("該当なし。");
  else {
    lines.push("| # | 題 | 解消した手段 |", "|---|---|---|");
    for (const entry of resolved) {
      lines.push(`| ${number(entry)} | ${cell(entry.meta.title)} | ${cell(entry.meta.resolved_by)} |`);
    }
  }

  lines.push("", `## 置換済み(${String(superseded.length)}件)`, "");
  if (superseded.length === 0) lines.push("該当なし。");
  else {
    lines.push("| # | 題 | 置換先 |", "|---|---|---|");
    for (const entry of superseded) {
      lines.push(
        `| ${number(entry)} | ${cell(entry.meta.title)} | ${entry.meta.superseded_by.map(linkTo).join("、")} |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * ディレクトリを読んで索引の全文を組み立てる。
 * front matter を持たない(壊れている)記録が1本でもあれば落ちる。
 */
export function buildAllIndexes(dir: string): string {
  const entries: PitfallIndexEntry[] = [];
  const broken: string[] = [];
  for (const file of readPitfalls(dir)) {
    if (file.meta === null) broken.push(file.file);
    else entries.push({ file: file.file, meta: file.meta });
  }
  if (broken.length > 0) {
    throw new Error(
      `front matter が無い(または壊れている)記録があるため索引を作れない: ${broken.join(", ")}。` +
        "`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` を実行すると、どのファイルの何が悪いかが出る",
    );
  }
  return buildIndex(entries);
}

/** `docs/pitfalls/` の絶対パス(利用側リポジトリ = cwd 基準)。 */
export const PITFALL_ROOT = join(process.cwd(), "docs", "pitfalls");

if (import.meta.main) {
  const dir = dirFromArgv(process.argv.slice(2), PITFALL_ROOT);
  mkdirSync(dir, { recursive: true });
  const out = join(dir, "index.md");
  writeFileSync(out, buildAllIndexes(dir), "utf8");
  console.log(`${out} を生成した`);
}
