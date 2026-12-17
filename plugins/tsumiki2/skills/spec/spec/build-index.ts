/**
 * `docs/spec/<種別>/*.md` の front matter から索引を生成する
 * (`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts`。単独なら `bun ${CLAUDE_PLUGIN_ROOT}/skills/spec/spec/build-index.ts [--dir <spec のルート>]`)。
 *
 * 生成するのは次の2種類である。
 *
 * - `docs/spec/<種別>/index.md` —— その種別の**有効な仕様**(accepted / amended)へのリンクと summary を1行ずつ。
 *   `grep` で範囲を絞ってから個別ファイルを開くための表である。
 * - `docs/spec/index.md` —— 種別ごとの索引への入口。
 *
 * 並びは旧番号の昇順 → 新 ID(`YYYYMMDD-slug`)の辞書順である。
 *
 * ## 生成物は手で編集しない・コミットしない
 *
 * 索引は `.gitignore` された生成物である。読む前に生成し、手で直さない。
 * 直したいときは**仕様側の front matter を直して再生成する。**
 *
 * ## この生成器の限界(先に書く)
 *
 * 1. **front matter に書いてあることしか索引に出ない。** 本文と食い違っていても分からない。
 * 2. **置き換え済み(superseded)・否認(rejected)の仕様は載せない。** 有効なものだけを探すための索引である。
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dirFromArgv } from "../../ADR/adr/build-index.ts";
import { compareIds, type DocId, normalizeId } from "../../ADR/adr/id.ts";
import {
  padSpecNumber,
  readSpecKind,
  SPEC_KIND_LABELS,
  SPEC_KINDS,
  type SpecKind,
  type SpecMeta,
} from "./frontmatter.ts";

export interface SpecIndexEntry {
  /** 種別ディレクトリ内のファイル名(`model-0001.md`)。 */
  file: string;
  meta: SpecMeta;
}

const GENERATED_NOTE =
  "<!-- このファイルは自動生成です(コミットしない)。手で編集しないでください。再生成: mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts -->";

/** リポジトリのルートからのパス(索引のリンクにそのまま使う)。 */
function specPath(kind: SpecKind, file: string): string {
  return `docs/spec/${kind}/${file}`;
}

/** リンク文字列を壊さない形に逃がす(`[` `]` と改行)。 */
function linkText(text: string): string {
  return text.replaceAll("[", "\\[").replaceAll("]", "\\]").replaceAll(/\r?\n/g, " ");
}

function isLive(meta: SpecMeta): boolean {
  return meta.status === "accepted" || meta.status === "amended";
}

/** 1つの種別の索引を組み立てる(純粋関数。ファイル系を触らない)。 */
export function buildKindIndex(kind: SpecKind, entries: readonly SpecIndexEntry[]): string {
  const sorted = [...entries].sort((a, b) => compareIds(a.meta.number, b.meta.number));
  const byNumber = new Map<string, SpecIndexEntry>(
    sorted.map((entry) => [normalizeId(entry.meta.number), entry]),
  );
  const live = sorted.filter((entry) => isLive(entry.meta));

  const linkTo = (number: DocId): string => {
    const found = byNumber.get(normalizeId(number));
    return found === undefined
      ? `${kind}-${padSpecNumber(number)}`
      : `[${linkText(found.meta.title)}](${specPath(kind, found.file)})`;
  };

  const lines = [
    `# ${kind}(${SPEC_KIND_LABELS[kind]})索引`,
    "",
    GENERATED_NOTE,
    "",
    "有効な仕様(accepted / amended)だけを載せる。「一部を引き直し」と書かれた仕様は、引き直した側も読むこと。",
    "",
  ];
  if (live.length === 0) {
    lines.push("該当なし。");
  } else {
    for (const entry of live) {
      const head = `- [${linkText(entry.meta.title)}](${specPath(kind, entry.file)}) ${linkText(entry.meta.summary)}`;
      lines.push(
        entry.meta.status === "amended"
          ? `${head}(一部を引き直し: ${entry.meta.amended_by.map(linkTo).join("、")})`
          : head,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

/** `docs/spec/index.md` を組み立てる。種別ごとの有効な仕様の本数を添える。 */
export function buildRootIndex(liveCounts: Readonly<Record<SpecKind, number>>): string {
  const lines = [
    "# 仕様 索引",
    "",
    GENERATED_NOTE,
    "",
    "種別ごとの索引から探す。各索引には有効な仕様(accepted / amended)だけが載っている。",
    "",
  ];
  for (const kind of SPEC_KINDS) {
    lines.push(
      `- [${kind}](docs/spec/${kind}/index.md) ${SPEC_KIND_LABELS[kind]}(有効 ${String(liveCounts[kind])} 本)`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * ディレクトリを読んで全索引を組み立てる。戻り値は `<root>` からの相対パス → 全文。
 * front matter を持たない(壊れている)仕様が1本でもあれば落ちる。
 */
export function buildAllIndexes(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const liveCounts = {} as Record<SpecKind, number>;
  const broken: string[] = [];
  for (const kind of SPEC_KINDS) {
    const files = readSpecKind(root, kind);
    const entries: SpecIndexEntry[] = [];
    for (const file of files) {
      if (file.meta === null) broken.push(`${kind}/${file.file}`);
      else entries.push({ file: file.file, meta: file.meta });
    }
    liveCounts[kind] = entries.filter((entry) => isLive(entry.meta)).length;
    out.set(`${kind}/index.md`, buildKindIndex(kind, entries));
  }
  if (broken.length > 0) {
    throw new Error(
      `front matter が無い(または壊れている)仕様があるため索引を作れない: ${broken.join(", ")}。` +
        "`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` を実行すると、どのファイルの何が悪いかが出る",
    );
  }
  out.set("index.md", buildRootIndex(liveCounts));
  return out;
}

/** `docs/spec/` の絶対パス(利用側リポジトリ = cwd 基準)。 */
export const SPEC_ROOT = join(process.cwd(), "docs", "spec");

if (import.meta.main) {
  const root = dirFromArgv(process.argv.slice(2), SPEC_ROOT);
  for (const [relative, text] of buildAllIndexes(root)) {
    const out = join(root, relative);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text, "utf8");
    console.log(`${out} を生成した`);
  }
}
