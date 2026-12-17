/**
 * `docs/adr/*.md` の front matter から `docs/adr/index.md` を生成する
 * (`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts`。単独なら `bun ${CLAUDE_PLUGIN_ROOT}/skills/ADR/adr/build-index.ts [--dir <ADR ディレクトリ>]`)。
 *
 * ## 何のために在るか
 *
 * **ADR を全部読まないと「今日どの決定が効いているか」が分からない**、という状態を潰すため
 * である。索引は**本文を読まずに済ませるための表**であって、本文の要約集ではない。
 *
 * ## 生成物は手で編集しない・コミットしない
 *
 * 索引は `.gitignore` された生成物である(複数人が同時に ADR を足すと、索引は必ず衝突するため)。
 * 読む前に生成し、手で直さない。直したいときは **ADR 側の front matter を直して再生成する。**
 * 並びは旧番号の昇順 → 新 ID(`YYYYMMDD-slug`)の辞書順である。
 *
 * ## この生成器の限界(先に書く)
 *
 * 1. **front matter に書いてあることしか索引に出ない。** 本文と食い違っていても分からない
 *    (`frontmatter.ts` 限界2 と同じ穴である)。
 * 2. **`status: accepted` は「今日効いている」の**申告**であって、検証結果ではない。**
 *    実装が実際にその決定どおりかは、索引も検査も1バイトも見ていない。
 * 3. **`supersedes` は索引の表に列として出ない**(逆向きの `superseded_by` / `amended_by` だけを
 *    出す)。**読む側にとって要るのは「今日の正はどれか」であって、置き換えた側の履歴ではない**
 *    ためである。`supersedes` は整合検査(`check.ts`)のためだけに在る。
 */

import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ADR_TOPICS, type AdrMeta, type AdrTopic, readAllAdrs } from "./frontmatter.ts";
import { compareIds, type DocId, displayId, normalizeId } from "./id.ts";

export interface IndexEntry {
  /** `docs/adr/` からの相対ファイル名(リンクにそのまま使う)。 */
  file: string;
  meta: AdrMeta;
}

const HEADER = `# ADR 索引

<!-- このファイルは自動生成です(コミットしない)。手で編集しないでください。再生成: mise exec -- bun \${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts -->

**この索引だけで「今日どの決定が効いているか」が分かります。ADR 本文を開くのは、
この表で名指しできたものだけにしてください。**

- **有効** … 今日そのまま効いている
- **改訂あり** … 本体は今日も有効。一部が別の ADR に引き直された(引き直した側も読むこと)
- **置換済み** … 読む必要はない。「今日の正」の列の ADR を読むこと
- **却下・保留** … その時は通らなかったという記録。**後の審査が覆していることがある**(「今日の状態」の列を見ること)
`;

/**
 * 却下・保留の節に必ず出す注意書き。
 *
 * **この1文がこの索引で最も実害を防ぐ行である。** 却下の記録を「今日できない」の根拠にすることが、
 * 古い ADR を読む害の中で一番大きい(却下の ADR だけを読むと、後の ADR が覆していても
 * **今日できることを「できない」と誤る**)。
 */
const REJECTED_NOTE =
  "> **「のち…が覆した」と書かれた行を、今日「できない」の根拠にしてはいけません。**";

/** ID を表示する(旧番号は4桁ゼロ埋め、新 ID はそのまま)。名前は互換のため。 */
export function padAdrNumber(adr: DocId): string {
  return displayId(adr);
}

/** 表のセルを壊さない形に逃がす(`|` と改行)。 */
function cell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll(/\r?\n/g, " ");
}

function linkOf(entry: IndexEntry): string {
  return `[${displayId(entry.meta.adr)}](${entry.file})`;
}

/**
 * ID への参照をリンクにする。**実在しない ID はリンクにせず ID だけ出す**
 * (生成器は落とさない。実在しない参照を赤にするのは `check.ts` の仕事である)。
 */
function linkToNumber(adr: DocId, byNumber: Map<string, IndexEntry>): string {
  const target = byNumber.get(normalizeId(adr));
  return target === undefined ? displayId(adr) : linkOf(target);
}

function linkList(numbers: DocId[], byNumber: Map<string, IndexEntry>): string {
  return numbers.map((adr) => linkToNumber(adr, byNumber)).join(", ");
}

/** 主題は書いた順ではなく**語彙の並び順**で出す(同じ集合なら常に同じ表示になる)。 */
function topicCell(topics: readonly AdrTopic[]): string {
  const ordered = ADR_TOPICS.filter((topic) => topics.includes(topic));
  return ordered.join(", ");
}

/**
 * 1つの節を組み立てる。
 *
 * **該当が0本でも節そのものは消さない**(将来そこに入るため)。
 * ただし**列だけの空の表は出さず `該当なし。` と書く** —— 空の表は読み手に
 * 「何かがあるが読めていない」と思わせる。
 */
function section(heading: string, columns: string[], rows: string[][], note?: string): string {
  const lines = [`## ${heading}`, ""];
  if (note !== undefined) lines.push(note, "");
  if (rows.length === 0) {
    lines.push("該当なし。");
  } else {
    lines.push(`| ${columns.join(" | ")} |`, `|${columns.map(() => "---").join("|")}|`);
    for (const row of rows) lines.push(`| ${row.join(" | ")} |`);
  }
  // 区切りの空行は `parts.join("\n")` が入れる。ここでは末尾の改行だけを付ける。
  return `${lines.join("\n")}\n`;
}

/** ADR の集合から索引の全文を組み立てる(純粋関数。ファイル系を触らない)。 */
export function buildIndex(entries: readonly IndexEntry[]): string {
  const sorted = [...entries].sort((a, b) => compareIds(a.meta.adr, b.meta.adr));
  const byNumber = new Map<string, IndexEntry>(
    sorted.map((entry) => [normalizeId(entry.meta.adr), entry]),
  );
  const of = (status: AdrMeta["status"]): IndexEntry[] =>
    sorted.filter((entry) => entry.meta.status === status);

  const accepted = of("accepted");
  const amended = of("amended");
  const superseded = of("superseded");
  const rejected = of("rejected");

  const parts = [HEADER];

  parts.push(
    section(
      `有効(${String(accepted.length)}本)`,
      ["#", "題", "主題", "何を決めたか"],
      accepted.map((entry) => [
        linkOf(entry),
        cell(entry.meta.title),
        topicCell(entry.meta.topic),
        cell(entry.meta.summary),
      ]),
    ),
  );

  parts.push(
    section(
      `改訂あり(${String(amended.length)}本)—— 本体は有効。一部が引き直された`,
      ["#", "題", "主題", "引き直した ADR", "何を決めたか"],
      amended.map((entry) => [
        linkOf(entry),
        cell(entry.meta.title),
        topicCell(entry.meta.topic),
        linkList(entry.meta.amended_by, byNumber),
        cell(entry.meta.summary),
      ]),
    ),
  );

  parts.push(
    section(
      `置換済み(${String(superseded.length)}本)—— 本文を読む必要はない`,
      ["#", "題", "今日の正"],
      superseded.map((entry) => [
        linkOf(entry),
        cell(entry.meta.title),
        linkList(entry.meta.superseded_by, byNumber),
      ]),
    ),
  );

  parts.push(
    section(
      `却下・保留(${String(rejected.length)}本)`,
      ["#", "題", "今日の状態", "何を却下したか"],
      rejected.map((entry) => [
        linkOf(entry),
        cell(entry.meta.title),
        // **却下のままか、後の審査が覆したか。** これを列にしないと、却下の記録が
        // 「今日できない」の根拠として読まれる(索引が防ぎたい実害そのもの)。
        entry.meta.amended_by.length === 0
          ? "却下のまま"
          : `のち ${entry.meta.amended_by.map((adr) => linkToNumber(adr, byNumber)).join("、")} が覆した`,
        cell(entry.meta.summary),
      ]),
      REJECTED_NOTE,
    ),
  );

  // 逆引きは「今日読む価値があるもの」だけに絞る(置換済み・却下は載せない)。
  const live = [...accepted, ...amended].sort((a, b) => compareIds(a.meta.adr, b.meta.adr));
  const reverse = ["## 主題からの逆引き(有効・改訂あり のみ)", ""];
  for (const topic of ADR_TOPICS) {
    const hit = live.filter((entry) => entry.meta.topic.includes(topic));
    if (hit.length === 0) continue;
    reverse.push(`- **${topic}**: ${hit.map(linkOf).join(", ")}`);
  }
  parts.push(`${reverse.join("\n")}\n`);

  return parts.join("\n");
}

/** ディレクトリを読んで索引を組み立てる。front matter を持たない ADR が1本でもあれば落ちる。 */
export function buildIndexFromDir(dir: string): string {
  const all = readAllAdrs(dir);
  const broken = all.filter((entry) => entry.meta === null).map((entry) => entry.file);
  if (broken.length > 0) {
    throw new Error(
      `front matter が無い(または壊れている)ADR があるため索引を作れない: ${broken.join(", ")}。` +
        "`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` を実行すると、どのファイルの何が悪いかが出る",
    );
  }
  const entries: IndexEntry[] = [];
  for (const entry of all) {
    if (entry.meta === null) continue;
    entries.push({ file: entry.file, meta: entry.meta });
  }
  return buildIndex(entries);
}

/** `docs/adr/` の絶対パス(利用側リポジトリ = cwd 基準。プラグイン自身の位置からは求めない)。 */
export const ADR_DIR = join(process.cwd(), "docs", "adr");

/** CLI の引数から `--dir <path>` を読む(無ければ既定値)。 */
export function dirFromArgv(argv: readonly string[], fallback: string): string {
  const at = argv.indexOf("--dir");
  const value = at >= 0 ? argv[at + 1] : undefined;
  return value === undefined ? fallback : resolve(value);
}

if (import.meta.main) {
  const dir = dirFromArgv(process.argv.slice(2), ADR_DIR);
  const text = buildIndexFromDir(dir);
  const out = join(dir, "index.md");
  writeFileSync(out, text, "utf8");
  console.log(`${out} を生成した(${String(text.split("\n").length)} 行)`);
}
