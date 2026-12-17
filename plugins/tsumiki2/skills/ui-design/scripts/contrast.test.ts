import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "contrast.ts");
const TEMPLATE = join(import.meta.dir, "../references/tokens-template.css");

function tokens(css: string): string {
  const p = join(mkdtempSync(join(tmpdir(), "contrast-")), "tokens.css");
  writeFileSync(p, css);
  return p;
}

function run(...args: string[]) {
  const p = Bun.spawnSync(["bun", SCRIPT, ...args]);
  const out = p.stdout.toString();
  const rows = out.split("\n").filter((l) => l.startsWith("| `"));
  return { code: p.exitCode, out, err: p.stderr.toString(), rows };
}

/** 表の行から [前景, 背景, 比, 判定]。 */
function cells(row: string): string[] {
  const c = row.split("|").map((s) => s.trim());
  return [c[1]!.split(" ")[0]!.replace(/`/g, ""), c[2]!.split(" ")[0]!.replace(/`/g, ""), c[3]!, c[5]!];
}

describe("contrast.ts", () => {
  test("雛形のトークンはすべての組が基準を満たし、exit 0", () => {
    const r = run(TEMPLATE);
    expect(r.code).toBe(0);
    expect(r.out).toContain("| 前景 | 背景 | 比 | 基準 | 判定 |");
    const pairs = r.rows.map((x) => cells(x).slice(0, 2).join(" on "));
    expect(pairs).toContain("--color-text on --color-bg");
    expect(pairs).toContain("--color-on-primary on --color-primary");
    expect(pairs).toContain("--color-primary on --color-primary-light");
    expect(pairs).toContain("--color-focus-ring on --color-surface");
    expect(r.rows.every((x) => cells(x)[3] === "✓")).toBe(true);
  });

  test("比は WCAG の相対輝度で計算する(黒と白は 21、同色は 1)", () => {
    const r = run(tokens(":root { --color-text: #000; --color-bg: #ffffff; --color-surface: #000000; }"));
    const byPair = Object.fromEntries(r.rows.map((x) => [cells(x).slice(0, 2).join(" on "), cells(x)]));
    expect(byPair["--color-text on --color-bg"]![2]).toBe("21.00");
    expect(byPair["--color-text on --color-surface"]![2]).toBe("1.00");
    expect(byPair["--color-text on --color-surface"]![3]).toBe("✗");
    expect(r.code).toBe(1);
  });

  test("var() の参照を解き、rgb() も読む", () => {
    const r = run(tokens(":root { --gray-900: rgb(0 0 0); --color-text: var(--gray-900); --color-bg: #fff; }"));
    expect(r.rows.map(cells)).toEqual([["--color-text", "--color-bg", "21.00", "✓"]]);
  });

  test("--color-X-light があれば X を X-light に載せた組を足す", () => {
    const r = run(tokens(":root { --color-info: #1f6fb2; --color-info-light: #e6f0fa; }"));
    expect(r.rows.map((x) => cells(x).slice(0, 2))).toEqual([["--color-info", "--color-info-light"]]);
  });

  test("半透明や読めない色は黙って飛ばさず、計算できないとして exit 1", () => {
    const r = run(tokens(":root { --color-text: rgb(0 0 0 / 0.5); --color-bg: #fff; }"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("計算できない");
  });

  test("--pair で組を足し、基準を変えられる(-- は省略可)", () => {
    const css = tokens(":root { --color-text: #767676; --color-bg: #fff; --chip-bg: #eeeeee; }");
    const r = run(css, "--pair", "color-text:chip-bg:3");
    const chip = r.rows.map(cells).find((c) => c[1] === "--chip-bg")!;
    expect(chip[3]).toBe("✓");
    expect(r.out).toContain("| 3:1 |");
    expect(run(css, "--pair", "--color-text:--chip-bg").code).toBe(1);
  });

  test("引数の誤りは exit 2", () => {
    const css = tokens(":root { --color-text: #000; --color-bg: #fff; }");
    expect(run().code).toBe(2);
    expect(run(css, "--pair", "--color-text").code).toBe(2);
    expect(run(css, "--pair", "--color-text:--nope").code).toBe(2);
    expect(run(css, "--pair", "--color-text:--color-bg:abc").code).toBe(2);
  });

  test("ダークモードの上書き(@media の中の :root)があっても、最初の定義(ライト)で計算する", () => {
    const r = run(tokens(":root { --color-text: #000; --color-bg: #fff; }\n@media (prefers-color-scheme: dark) { :root { --color-text: #eee; --color-bg: #111; } }"));
    expect(r.rows.map(cells)).toEqual([["--color-text", "--color-bg", "21.00", "✓"]]);
  });
});
