# design-lint

`/tsumiki2:ui-design`(`${CLAUDE_PLUGIN_ROOT}/skills/ui-design/SKILL.md`)の成果物 `docs/design/<ID>/` の検査・1 枚化・画面写し。

```sh
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/cli.ts check docs/design/<ID> [--phase 1|2|3]
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/cli.ts bundle docs/design/<ID>
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/cli.ts shot docs/design/<ID> [--browsers chromium,webkit[,firefox]]
mise exec -- bun test ${CLAUDE_PLUGIN_ROOT}/tools/design-lint                     # この道具自身の試験
```

出力は JSON。誤りがあれば `ok:false` で exit 1、引数の誤りは exit 2。`shot` は Playwright を使う(プラグインのディレクトリに `bun install` と `playwright install chromium` で入れる。手順は skills/ui-design/SKILL.md)。

| ファイル | 中身 |
|---|---|
| `lint.ts` | `check`。必須のトークン(`REQUIRED_TOKENS`)と決まった値(`FIXED_TOKENS`)、CSS の宣言を `{ } ;` で区切る簡易な読み方での直書きの検出、stylebook・画面の印の検査 |
| `bundle.ts` | `<link rel="stylesheet">` のローカルの CSS を `<style>` に埋め込み、`dist/` に書く |
| `shot.ts` | 375 / 768 / 1280px × ブラウザで `dist/shots/` に写しを撮る。横はみ出し、コンソールのエラー、`#state=` での状態の切り替えを確かめる。Firefox は macOS で起動しない事例があるため既定で外す |
| `files.ts` | 走査(`dist/`・`node_modules`・ドット始まりを飛ばす) |
| `__fixtures__/ok/` | すべての検査が通る最小の見本(skill からも見本として参照する) |

## 検査の規則

| rule | 見るもの |
|---|---|
| `missing-token` / `fixed-token` | tokens.css の `:root` に必須の名前があるか、Spacing・Breakpoints・カラム数が決まった値か |
| `color-literal` | `#hex`、`rgb()` などの色の関数、色名(色の属性と変数の値)、SVG の `fill`・`stroke` の直書き |
| `length-literal` / `duration-literal` | 0 以外の長さ(`100vh` などの画面いっぱいは除く)と時間 |
| `font-literal` | `font-family` の直書き(`font-weight` の数値は警告) |
| `unknown-token` / `token-redefine` | 未定義の `var(--x)`、tokens.css 以外での Phase 1 のトークンの上書き |
| `breakpoint-literal` | `@media` の長さがブレークポイントのトークン(とその 1px 小さい値)以外 |
| `tailwind-arbitrary` | class の任意値(`bg-[#fff]`)。変数だけの任意値は許す |
| `missing-coverage` / `missing-state` / `missing-link` / `missing-file` | stylebook の `data-catalog`・`data-state`・`data-variant`・`data-size`、画面の `data-screen-state`(`data-error-kind` は警告)、CSS の link、ファイルの有無 |
| `external-css`(警告) | Google Fonts 以外の外部 CSS |

## 限界

字面だけを見る。JavaScript で組み立てたスタイル、`data:` URI や文字列の中の `;`、トークンの意図と違う使い方、コントラストは見えない(SKILL.md の「検査の限界」)。
