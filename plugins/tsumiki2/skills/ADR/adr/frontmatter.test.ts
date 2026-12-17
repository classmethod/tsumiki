/**
 * `skills/ADR/adr/frontmatter.ts` の単体検査。
 *
 * ## この検査が実 `docs/adr/` を1バイトも読まない理由
 *
 * 実物の検査は `check.ts` の CLI(`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts`)が行う。
 * 本ファイルは**パーサと直列化器そのものが正しいことを、合成したファイルだけで証明する。**
 * 実物の状態と無関係に緑でなければならない —— **赤くなったら道具が壊れている**、という切り分けの
 * ためにテストと実データの検査を分けている。
 *
 * ## 一時ファイルの置き場
 *
 * `readAllAdrs` の検査だけがファイル系を触る。置き場は `os.tmpdir()` 配下であり、
 * **`docs/adr/` には1バイトも書かない**(実物のディレクトリに一時ファイルを作ると、
 * 実物を検査する側が拾ってしまう)。
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ADR_FROMS,
  ADR_META_KEYS,
  ADR_STATUSES,
  ADR_TOPICS,
  type AdrMeta,
  parseFrontmatter,
  parseFrontmatterRaw,
  readAllAdrs,
  serializeFrontmatter,
  validateMeta,
} from "./frontmatter.ts";

const SAMPLE_BLOCK = [
  "---",
  "adr: 87",
  "title: 描画部品の基準線",
  "status: amended",
  "superseded_by: []",
  "amended_by: [153]",
  "supersedes: []",
  "topic: [view, preset]",
  "summary: 描画部品の基準となる部品集合と、その置き場を定めた",
  "from: user",
  "---",
  "",
].join("\n");

const SAMPLE_BODY = [
  "# ADR-0087: 描画部品の基準線",
  "",
  "## Status",
  "",
  "Accepted。",
  "",
  "---",
  "",
  "本文中の水平線は front matter の終端ではない。",
  "",
].join("\n");

const SAMPLE_META: AdrMeta = {
  adr: 87,
  title: "描画部品の基準線",
  status: "amended",
  superseded_by: [],
  amended_by: [153],
  supersedes: [],
  topic: ["view", "preset"],
  summary: "描画部品の基準となる部品集合と、その置き場を定めた",
  from: "user",
};

describe("語彙の定義そのもの", () => {
  test("status は4値・from は2値・topic は18語彙・キーは9個で固定されている", () => {
    expect([...ADR_FROMS]).toEqual(["user", "ai"]);
    expect([...ADR_STATUSES]).toEqual(["accepted", "amended", "superseded", "rejected"]);
    // 語彙の中身はプロジェクトの分類軸なので、ここでは数と一意性と先頭だけを固定する。
    expect(ADR_TOPICS.length).toBe(18);
    expect(new Set(ADR_TOPICS).size).toBe(18);
    expect(ADR_TOPICS[0]).toBe("meta");
    expect([...ADR_META_KEYS]).toEqual([
      "adr",
      "title",
      "status",
      "superseded_by",
      "amended_by",
      "supersedes",
      "topic",
      "summary",
      "from",
    ]);
  });
});

describe("parseFrontmatter", () => {
  test("先頭の front matter を読み、本文をそのまま残す", () => {
    const { meta, body } = parseFrontmatter(SAMPLE_BLOCK + SAMPLE_BODY);
    expect(meta).toEqual(SAMPLE_META);
    expect(body).toBe(SAMPLE_BODY);
  });

  test("本文中の `---` を終端と誤認しない(最初の1ブロックだけを食う)", () => {
    const { body } = parseFrontmatter(SAMPLE_BLOCK + SAMPLE_BODY);
    expect(body).toContain("本文中の水平線は front matter の終端ではない。");
    expect(body.split("\n").filter((line) => line === "---").length).toBe(1);
  });

  test("front matter が無いとき meta は null で本文は全文と一致する", () => {
    const text = "# ADR-0001\n\n本文だけ。\n";
    const { meta, body } = parseFrontmatter(text);
    expect(meta).toBeNull();
    expect(body).toBe(text);
  });

  test("終端の `---` が無いときは front matter とみなさない", () => {
    const text = "---\nadr: 1\ntitle: 未完\n";
    const { meta, body } = parseFrontmatter(text);
    expect(meta).toBeNull();
    expect(body).toBe(text);
  });

  test("値の型が壊れているとき meta は null になるが本文は失われない", () => {
    const text = "---\nadr: いち\ntitle: 壊れ\n---\n本文\n";
    const { meta, body } = parseFrontmatter(text);
    expect(meta).toBeNull();
    expect(body).toBe("本文\n");
  });

  test("CRLF 改行でも読める", () => {
    const text = SAMPLE_BLOCK.replaceAll("\n", "\r\n") + SAMPLE_BODY;
    expect(parseFrontmatter(text).meta).toEqual(SAMPLE_META);
  });
});

describe("parseFrontmatterRaw", () => {
  test("生のキーと値を出現順で返す(余計なキー・欠落キーの検出に使う)", () => {
    const { entries, body } = parseFrontmatterRaw(SAMPLE_BLOCK + SAMPLE_BODY);
    expect(entries?.map(([key]) => key)).toEqual([...ADR_META_KEYS]);
    expect(body).toBe(SAMPLE_BODY);
  });

  test("知らないキーも捨てずに返す", () => {
    const text = "---\nadr: 1\nauthor: だれか\n---\n本文\n";
    const { entries } = parseFrontmatterRaw(text);
    expect(entries).toEqual([
      ["adr", "1"],
      ["author", "だれか"],
    ]);
  });

  test("front matter が無いとき entries は null", () => {
    expect(parseFrontmatterRaw("# 本文\n").entries).toBeNull();
  });
});

describe("serializeFrontmatter", () => {
  test("キーは定めた順で出力し、空配列も `[]` と明示する", () => {
    expect(serializeFrontmatter(SAMPLE_META)).toBe(SAMPLE_BLOCK);
  });

  test("空配列のキーを省略しない", () => {
    const text = serializeFrontmatter({
      ...SAMPLE_META,
      status: "accepted",
      amended_by: [],
    });
    expect(text).toContain("superseded_by: []");
    expect(text).toContain("amended_by: []");
    expect(text).toContain("supersedes: []");
  });

  test("往復する(parse → serialize → parse で同じ meta・本文も不変)", () => {
    const original = SAMPLE_BLOCK + SAMPLE_BODY;
    const first = parseFrontmatter(original);
    expect(first.meta).not.toBeNull();
    if (first.meta === null) return;
    const rebuilt = serializeFrontmatter(first.meta) + first.body;
    expect(rebuilt).toBe(original);
    expect(parseFrontmatter(rebuilt).meta).toEqual(first.meta);
  });

  test("YAML にとって特別な文字を含む題や要約も往復する", () => {
    const tricky: AdrMeta[] = [
      { ...SAMPLE_META, title: "ADR-0087: 基準線", summary: "#1 を決めた" },
      { ...SAMPLE_META, title: '「"引用"」を含む題', summary: "バックスラッシュ \\ を含む" },
      { ...SAMPLE_META, title: "- 先頭がハイフン", summary: "末尾にコロン:" },
      { ...SAMPLE_META, title: "true", summary: "123" },
      { ...SAMPLE_META, title: "[角括弧] で始まる", summary: "{波括弧} を含む" },
      { ...SAMPLE_META, title: " 前後に空白 ", summary: "末尾に空白 " },
    ];
    for (const meta of tricky) {
      const text = `${serializeFrontmatter(meta)}本文\n`;
      const round = parseFrontmatter(text);
      expect(round.meta).toEqual(meta);
      expect(round.body).toBe("本文\n");
    }
  });

  test("配列の順序を並べ替えない", () => {
    const text = serializeFrontmatter({ ...SAMPLE_META, amended_by: [153, 3, 12] });
    expect(text).toContain("amended_by: [153, 3, 12]");
  });
});

describe("validateMeta", () => {
  function entriesOf(meta: AdrMeta): [string, string][] {
    const raw = parseFrontmatterRaw(serializeFrontmatter(meta)).entries;
    if (raw === null) throw new Error("直列化した front matter を読み戻せなかった");
    return raw;
  }

  test("正しい front matter は誤りゼロで meta を返す", () => {
    const { meta, errors } = validateMeta(entriesOf(SAMPLE_META));
    expect(errors).toEqual([]);
    expect(meta).toEqual(SAMPLE_META);
  });

  test("キーが欠けていることを日本語で名指しする", () => {
    const { errors } = validateMeta([["adr", "1"]]);
    expect(errors.join("\n")).toContain("title");
    expect(errors.join("\n")).toContain("足りない");
  });

  test("余計なキーを日本語で名指しする", () => {
    const { errors } = validateMeta([...entriesOf(SAMPLE_META), ["author", "だれか"]]);
    expect(errors.join("\n")).toContain("author");
    expect(errors.join("\n")).toContain("余計");
  });

  test("status が4値の外にあると誤りになる", () => {
    const rows = entriesOf(SAMPLE_META).map(([key, value]): [string, string] =>
      key === "status" ? [key, "draft"] : [key, value],
    );
    const { errors, meta } = validateMeta(rows);
    expect(meta).toBeNull();
    expect(errors.join("\n")).toContain("draft");
  });

  test("topic は18語彙の外を許さず、0個も4個も許さない", () => {
    const swap = (value: string): string[] => {
      const rows = entriesOf(SAMPLE_META).map(([key, current]): [string, string] =>
        key === "topic" ? [key, value] : [key, current],
      );
      return validateMeta(rows).errors;
    };
    expect(swap("[view, unknown-topic]").join("\n")).toContain("unknown-topic");
    expect(swap("[]").join("\n")).toContain("1個以上");
    expect(swap("[view, form, theme, preset]").join("\n")).toContain("3個以下");
    expect(swap("[view, form, theme]")).toEqual([]);
  });

  test("status と関係リストの整合を見る", () => {
    const errorsFor = (status: string, supersededBy: string, amendedBy: string): string[] => {
      const rows = entriesOf(SAMPLE_META).map(([k, v]): [string, string] => {
        if (k === "status") return [k, status];
        if (k === "superseded_by") return [k, supersededBy];
        if (k === "amended_by") return [k, amendedBy];
        return [k, v];
      });
      return validateMeta(rows).errors;
    };

    // superseded: 置換先が要る。改訂先は書けない(置き換わった ADR に「一部の引き直し」は無い)。
    expect(errorsFor("superseded", "[]", "[]").join("\n")).toContain("superseded_by");
    expect(errorsFor("superseded", "[12]", "[13]").join("\n")).toContain("amended_by");
    expect(errorsFor("superseded", "[12]", "[]")).toEqual([]);

    // amended: 改訂先が要る。置換先は書けない。
    expect(errorsFor("amended", "[]", "[]").join("\n")).toContain("amended_by");
    expect(errorsFor("amended", "[12]", "[13]").join("\n")).toContain("superseded_by");
    expect(errorsFor("amended", "[]", "[13]")).toEqual([]);

    // accepted: 両方とも空。
    expect(errorsFor("accepted", "[12]", "[]").join("\n")).toContain("空");
    expect(errorsFor("accepted", "[]", "[13]").join("\n")).toContain("空");
    expect(errorsFor("accepted", "[]", "[]")).toEqual([]);
  });

  test("却下・保留の ADR は amended_by を持ってよい(後の審査が覆した場合)", () => {
    // **これが実害の中心である。** 却下の ADR を後の ADR が覆したとき、
    // **却下側だけを読むと「今日できない」と誤る。**
    // したがって却下の記録に「のちに覆された」と書けなければならない。
    const errorsFor = (supersededBy: string, amendedBy: string): string[] => {
      const rows = entriesOf(SAMPLE_META).map(([k, v]): [string, string] => {
        if (k === "status") return [k, "rejected"];
        if (k === "superseded_by") return [k, supersededBy];
        if (k === "amended_by") return [k, amendedBy];
        return [k, v];
      });
      return validateMeta(rows).errors;
    };
    expect(errorsFor("[]", "[86]")).toEqual([]);
    expect(errorsFor("[]", "[]")).toEqual([]);
    // ただし「却下されたものが丸ごと別の ADR に置き換わる」は今日も認めない。
    expect(errorsFor("[86]", "[]").join("\n")).toContain("superseded_by");
  });

  test("from は user / ai のどちらかで、省けない", () => {
    const swap = (value: string | null): string[] => {
      const rows = entriesOf(SAMPLE_META)
        .filter(([key]) => !(key === "from" && value === null))
        .map(([key, current]): [string, string] =>
          key === "from" && value !== null ? [key, value] : [key, current],
        );
      return validateMeta(rows).errors;
    };
    expect(swap("ai")).toEqual([]);
    expect(swap("user")).toEqual([]);
    expect(swap("human").join("\n")).toContain("from");
    expect(swap(null).join("\n")).toContain("from");
  });

  test("summary は空でなく・改行を含まず・80文字以内", () => {
    const swap = (value: string): string[] => {
      const rows = entriesOf(SAMPLE_META).map(([key, current]): [string, string] =>
        key === "summary" ? [key, value] : [key, current],
      );
      return validateMeta(rows).errors;
    };
    expect(swap('""').join("\n")).toContain("空");
    expect(swap(`"${"あ".repeat(81)}"`).join("\n")).toContain("80");
    expect(swap(`"${"あ".repeat(80)}"`)).toEqual([]);
  });
});

describe("新形式の ID(YYYYMMDD-slug)", () => {
  const NEW_META: AdrMeta = {
    ...SAMPLE_META,
    adr: "20261031-cache-policy",
    status: "accepted",
    amended_by: [],
    supersedes: [87, "20261030-old-cache"],
  };

  test("adr に新形式の ID を書け、クォートの有無どちらでも読める", () => {
    const bare = serializeFrontmatter(NEW_META);
    expect(bare).toContain("adr: 20261031-cache-policy\n");
    expect(bare).toContain("supersedes: [87, 20261030-old-cache]\n");
    expect(parseFrontmatter(`${bare}本文\n`).meta).toEqual(NEW_META);

    const quoted = bare
      .replace("adr: 20261031-cache-policy", 'adr: "20261031-cache-policy"')
      .replace("[87, 20261030-old-cache]", '[87, "20261030-old-cache"]');
    expect(parseFrontmatter(`${quoted}本文\n`).meta).toEqual(NEW_META);
  });

  test("関係リストは整数と ID 文字列を混ぜて書ける", () => {
    const rows = parseFrontmatterRaw(serializeFrontmatter(SAMPLE_META)).entries ?? [];
    const swapped = rows.map(([k, v]): [string, string] =>
      k === "amended_by" ? [k, '[153, "20261031-cache-policy"]'] : [k, v],
    );
    const { meta, errors } = validateMeta(swapped);
    expect(errors).toEqual([]);
    expect(meta?.amended_by).toEqual([153, "20261031-cache-policy"]);
  });

  test("どちらの形でもない ID・要素は誤りにする", () => {
    const rows = parseFrontmatterRaw(serializeFrontmatter(SAMPLE_META)).entries ?? [];
    const withAdr = (value: string): string[] =>
      validateMeta(rows.map(([k, v]): [string, string] => (k === "adr" ? [k, value] : [k, v]))).errors;
    expect(withAdr("2026-10-31-x").join("\n")).toContain("adr");
    expect(withAdr("20261031-Cache").join("\n")).toContain("adr");
    expect(withAdr(`20261031-${"a".repeat(41)}`).join("\n")).toContain("adr");
    const withList = validateMeta(
      rows.map(([k, v]): [string, string] => (k === "supersedes" ? [k, "[12, foo]"] : [k, v])),
    ).errors;
    expect(withList.join("\n")).toContain("foo");
  });
});

describe("readAllAdrs", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "adr-frontmatter-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("`*.md` をファイル名順に読み、`index.md` と md 以外は外す", () => {
    writeFileSync(join(dir, "0012-later.md"), SAMPLE_BLOCK + SAMPLE_BODY);
    writeFileSync(join(dir, "20261031-new.md"), "# 新形式\n");
    writeFileSync(join(dir, "0001-first.md"), "# front matter が無い ADR\n");
    writeFileSync(join(dir, "index.md"), "# ADR 索引\n");
    writeFileSync(join(dir, "notes.txt"), "対象外");
    mkdirSync(join(dir, "sub"));

    const all = readAllAdrs(dir);
    expect(all.map((entry) => entry.file)).toEqual(["0001-first.md", "0012-later.md", "20261031-new.md"]);
    expect(all[0]?.meta).toBeNull();
    expect(all[0]?.body).toBe("# front matter が無い ADR\n");
    expect(all[1]?.meta).toEqual(SAMPLE_META);
  });

  test("1件も無いディレクトリでは空配列を返す(例外にしない)", () => {
    expect(readAllAdrs(dir)).toEqual([]);
  });
});
