/**
 * `skills/ADR/adr/build-index.ts` の生成器の単体検査。
 *
 * **実 `docs/adr/` を1バイトも読まない。** 合成した ADR だけで「索引の形」を丸ごと固定する
 * (**この形で確定**と決めたので、golden 文字列との完全一致で固定するのが妥当である)。
 * 索引はコミットしない生成物なので、実物との突合(ドリフト検査)は無い。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIndex, type IndexEntry } from "./build-index.ts";
import { serializeFrontmatter } from "./frontmatter.ts";

const ENTRIES: IndexEntry[] = [
  {
    file: "0001-repo-layout.md",
    meta: {
      adr: 1,
      title: "リポジトリ構成",
      status: "accepted",
      superseded_by: [],
      amended_by: [],
      supersedes: [],
      topic: ["storage"],
      summary: "置き場を決めた",
      from: "ai",
    },
  },
  {
    file: "0008-view-display-name.md",
    meta: {
      adr: 8,
      title: "表示名",
      status: "amended",
      superseded_by: [],
      amended_by: [12],
      supersedes: [],
      topic: ["view", "form"],
      summary: "表示名を決めた",
      from: "ai",
    },
  },
  {
    file: "0009-sort-order.md",
    meta: {
      adr: 9,
      title: "並び順",
      status: "superseded",
      superseded_by: [12],
      amended_by: [],
      supersedes: [],
      topic: ["storage"],
      summary: "並び順を決めた",
      from: "ai",
    },
  },
  {
    file: "0012-view-removal.md",
    meta: {
      adr: 12,
      title: "画面の削除",
      status: "accepted",
      superseded_by: [],
      amended_by: [],
      supersedes: [8, 9],
      topic: ["view", "vocabulary"],
      summary: "消し方を決めた",
      from: "ai",
    },
  },
  {
    // **却下なのに後の ADR が覆した**という形(82 を 86 が覆した)。
    // この行を「今日できない」の根拠にされることが、索引が防ぎたい実害そのものである。
    file: "0082-number-format.md",
    meta: {
      adr: 82,
      title: "数値の書式",
      status: "rejected",
      superseded_by: [],
      amended_by: [86],
      supersedes: [],
      topic: ["view"],
      summary: "単位表示を却下した",
      from: "ai",
    },
  },
  {
    file: "0086-field-value-unit.md",
    meta: {
      adr: 86,
      title: "値の単位",
      status: "accepted",
      superseded_by: [],
      amended_by: [],
      supersedes: [82],
      topic: ["view"],
      summary: "単位表示を限定採用した",
      from: "ai",
    },
  },
  {
    file: "0096-component-name.md",
    meta: {
      adr: 96,
      title: "部品名",
      status: "rejected",
      superseded_by: [],
      amended_by: [],
      supersedes: [],
      topic: ["vocabulary"],
      summary: "部品名の語彙化を却下した",
      from: "ai",
    },
  },
];

const EXPECTED = `# ADR 索引

<!-- このファイルは自動生成です(コミットしない)。手で編集しないでください。再生成: mise exec -- bun \${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts -->

**この索引だけで「今日どの決定が効いているか」が分かります。ADR 本文を開くのは、
この表で名指しできたものだけにしてください。**

- **有効** … 今日そのまま効いている
- **改訂あり** … 本体は今日も有効。一部が別の ADR に引き直された(引き直した側も読むこと)
- **置換済み** … 読む必要はない。「今日の正」の列の ADR を読むこと
- **却下・保留** … その時は通らなかったという記録。**後の審査が覆していることがある**(「今日の状態」の列を見ること)

## 有効(3本)

| # | 題 | 主題 | 何を決めたか |
|---|---|---|---|
| [0001](0001-repo-layout.md) | リポジトリ構成 | storage | 置き場を決めた |
| [0012](0012-view-removal.md) | 画面の削除 | vocabulary, view | 消し方を決めた |
| [0086](0086-field-value-unit.md) | 値の単位 | view | 単位表示を限定採用した |

## 改訂あり(1本)—— 本体は有効。一部が引き直された

| # | 題 | 主題 | 引き直した ADR | 何を決めたか |
|---|---|---|---|---|
| [0008](0008-view-display-name.md) | 表示名 | view, form | [0012](0012-view-removal.md) | 表示名を決めた |

## 置換済み(1本)—— 本文を読む必要はない

| # | 題 | 今日の正 |
|---|---|---|
| [0009](0009-sort-order.md) | 並び順 | [0012](0012-view-removal.md) |

## 却下・保留(2本)

> **「のち…が覆した」と書かれた行を、今日「できない」の根拠にしてはいけません。**

| # | 題 | 今日の状態 | 何を却下したか |
|---|---|---|---|
| [0082](0082-number-format.md) | 数値の書式 | のち [0086](0086-field-value-unit.md) が覆した | 単位表示を却下した |
| [0096](0096-component-name.md) | 部品名 | 却下のまま | 部品名の語彙化を却下した |

## 主題からの逆引き(有効・改訂あり のみ)

- **storage**: [0001](0001-repo-layout.md)
- **vocabulary**: [0012](0012-view-removal.md)
- **view**: [0008](0008-view-display-name.md), [0012](0012-view-removal.md), [0086](0086-field-value-unit.md)
- **form**: [0008](0008-view-display-name.md)
`;

describe("buildIndex", () => {
  test("決めた形どおりの索引を1バイト違わず生成する", () => {
    expect(buildIndex(ENTRIES)).toBe(EXPECTED);
  });

  test("入力の並びが番号順でなくても番号順に並べ直す", () => {
    const shuffled = [...ENTRIES].reverse();
    expect(buildIndex(shuffled)).toBe(EXPECTED);
  });

  test("同じ入力からは常に同じ出力が出る(生成が決定的である)", () => {
    expect(buildIndex(ENTRIES)).toBe(buildIndex(ENTRIES));
  });

  test("該当が0本の区分は見出しを残したまま `該当なし。` と出す(区分そのものは消さない)", () => {
    // **区分を消さない**のは、将来そこに入るからである(今日「置換済み」は0本だが、
    // ADR 全体が置き換わる日は来る)。**表の頭だけを出すと、空の表は読みにくい。**
    const onlyAccepted = ENTRIES.filter((entry) => entry.meta.status === "accepted");
    const text = buildIndex(onlyAccepted);
    expect(text).toContain("## 改訂あり(0本)—— 本体は有効。一部が引き直された\n\n該当なし。\n");
    expect(text).toContain("## 置換済み(0本)—— 本文を読む必要はない\n\n該当なし。\n");
    expect(text).toContain("該当なし。\n\n## 主題からの逆引き");
    expect(text).not.toContain("| # | 題 | 今日の正 |");
    // 却下・保留 の節は0本でも注意書きを残す(注意書きは節の性質の説明であって行の説明ではない)。
    expect(text).toContain(
      "## 却下・保留(0本)\n\n> **「のち…が覆した」と書かれた行を、今日「できない」の根拠にしてはいけません。**\n\n該当なし。\n",
    );
  });

  test("却下の ADR が後の ADR に覆されたことを「今日の状態」の列に出す", () => {
    const rows = buildIndex(ENTRIES)
      .split("\n")
      .filter((line) => line.startsWith("| [0082]") || line.startsWith("| [0096]"));
    expect(rows).toEqual([
      "| [0082](0082-number-format.md) | 数値の書式 | のち [0086](0086-field-value-unit.md) が覆した | 単位表示を却下した |",
      "| [0096](0096-component-name.md) | 部品名 | 却下のまま | 部品名の語彙化を却下した |",
    ]);
  });

  test("覆した ADR が複数あるときは読点で区切る", () => {
    const entry = ENTRIES[4];
    if (entry === undefined) throw new Error("前提の合成 ADR が無い");
    const text = buildIndex(
      ENTRIES.map((current) =>
        current === entry
          ? { file: entry.file, meta: { ...entry.meta, amended_by: [86, 96] } }
          : current,
      ),
    );
    const row = text.split("\n").find((line) => line.startsWith("| [0082]"));
    expect(row).toContain(
      "のち [0086](0086-field-value-unit.md)、[0096](0096-component-name.md) が覆した",
    );
  });

  test("主題の逆引きは18語彙の並び順で、実際に使われたものだけを出す", () => {
    const section = buildIndex(ENTRIES).split("## 主題からの逆引き(有効・改訂あり のみ)\n")[1];
    const topics = (section ?? "")
      .split("\n")
      .filter((line) => line.startsWith("- **"))
      .map((line) => line.slice(4, line.indexOf("**:")));
    expect(topics).toEqual(["storage", "vocabulary", "view", "form"]);
  });

  test("表の中の `|` と改行はセルを壊さない形に逃がす", () => {
    const entry = ENTRIES[0];
    if (entry === undefined) throw new Error("前提の合成 ADR が無い");
    const text = buildIndex([
      { file: entry.file, meta: { ...entry.meta, title: "a|b", summary: "c|d" } },
    ]);
    const row = text.split("\n").find((line) => line.startsWith("| [0001]"));
    expect(row).toBe("| [0001](0001-repo-layout.md) | a\\|b | storage | c\\|d |");
  });

  test("実在しない番号を指しているときもリンクにせず番号だけ出す(落ちない)", () => {
    const entry = ENTRIES[1];
    if (entry === undefined) throw new Error("前提の合成 ADR が無い");
    const text = buildIndex([{ file: entry.file, meta: { ...entry.meta, amended_by: [999] } }]);
    expect(text).toContain("| 0999 |");
  });
});

describe("buildIndex(新形式の ID)", () => {
  const base = ENTRIES[0]?.meta;
  if (base === undefined) throw new Error("前提の合成 ADR が無い");
  const NEW_ENTRIES: IndexEntry[] = [
    { file: "20261101-later.md", meta: { ...base, adr: "20261101-later", title: "後" } },
    {
      file: "20261031-cache-policy.md",
      meta: { ...base, adr: "20261031-cache-policy", title: "先", supersedes: [9] },
    },
    {
      file: "0009-sort-order.md",
      meta: { ...base, adr: 9, title: "旧", status: "superseded", superseded_by: ["20261031-cache-policy"] },
    },
    { file: "0001-repo-layout.md", meta: base },
  ];

  test("旧番号の昇順 → 新 ID の辞書順に並べ、新 ID はそのまま表示する", () => {
    const rows = buildIndex(NEW_ENTRIES)
      .split("## 有効")[1]
      ?.split("## 改訂あり")[0]
      ?.split("\n")
      .filter((line) => line.startsWith("| ["));
    expect(rows).toEqual([
      "| [0001](0001-repo-layout.md) | リポジトリ構成 | storage | 置き場を決めた |",
      "| [20261031-cache-policy](20261031-cache-policy.md) | 先 | storage | 置き場を決めた |",
      "| [20261101-later](20261101-later.md) | 後 | storage | 置き場を決めた |",
    ]);
  });

  test("旧番号の ADR から新 ID の ADR への参照もリンクになる", () => {
    expect(buildIndex(NEW_ENTRIES)).toContain(
      "| [0009](0009-sort-order.md) | 旧 | [20261031-cache-policy](20261031-cache-policy.md) |",
    );
  });

  test("整数 9 と文字列 \"0009\" は同じ ADR を指す", () => {
    const text = buildIndex(
      NEW_ENTRIES.map((entry) =>
        entry.file === "20261031-cache-policy.md"
          ? { ...entry, meta: { ...entry.meta, status: "amended" as const, amended_by: ["0009"] } }
          : entry,
      ),
    );
    expect(text).toContain("| [20261031-cache-policy](20261031-cache-policy.md) | 先 | storage | [0009](0009-sort-order.md) |");
  });
});

describe("buildIndexFromDir", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "adr-build-index-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("ディレクトリの実ファイルから同じ索引を組み立てる", async () => {
    for (const entry of ENTRIES) {
      writeFileSync(
        join(dir, entry.file),
        `${serializeFrontmatter(entry.meta)}# ${entry.meta.title}\n\n本文\n`,
      );
    }
    writeFileSync(join(dir, "index.md"), "# 古い索引\n");

    const { buildIndexFromDir } = await import("./build-index.ts");
    expect(buildIndexFromDir(dir)).toBe(EXPECTED);
  });

  test("front matter を持たない ADR があれば、どのファイルかを名指しして落ちる", async () => {
    writeFileSync(join(dir, "0001-repo-layout.md"), "# front matter が無い\n");
    const { buildIndexFromDir } = await import("./build-index.ts");
    expect(() => buildIndexFromDir(dir)).toThrow(/0001-repo-layout\.md/);
  });
});
