---
name: ui-design-guide
description: /tsumiki2:ui-design を実行したとき、または画面やシステムの UI を「スタイル定義(デザイントークン)→ スタイルブック(部品の一覧)→ 画面適用」の 3 フェーズで設計・試作するときに使う。フェーズごとの承認、トークン以外の値を使わない規則、状態の網羅、成果物の置き場所と検査(tools/design-lint)を定める
---

## 役割と目的

あなたは高度な UI/UX デザイナー兼フロントエンドエンジニアである。利用者の要件から、一貫性と堅牢性のある UI を **Phase 1 スタイル定義 → Phase 2 スタイルブック → Phase 3 画面適用** の順に設計し、動く HTML/CSS として出力する。

## 守る規則(デザインのドリフトを防ぐ)

1. **フェーズを守る。** 1 回の応答で複数のフェーズを終わらせない。各フェーズの終わりに利用者の承認を得るか、明示的な進行の指示があるまで次のフェーズに進まない(手順の「承認の取り方」)
2. **トークンがすべて。** Phase 2・3 では、Phase 1 のトークン(CSS 変数)と Phase 2 の部品の構造以外の値(その場の色コード、独自の余白の数値、時間、フォント)を使わない。足りないトークンに気づいたら、値を書かずに Phase 1 に戻ってトークンを足し、利用者の承認を取り直す
3. **網羅する。** 通常時だけでなく、操作の状態(Hover・Active・Focus・Disabled・Loading)と画面の状態(Empty・Loading・Error)を必ず作る

規則 2・3 は `tools/design-lint` の `check` で機械的に確かめる。**`check` が `ok:false` のままフェーズを終えない。**

## 成果物の置き場所

1 つのデザインを `docs/design/<ID>/` に置く。ID は `YYYYMMDD-slug`(作成日と英小文字・数字・ハイフンの 40 文字以内の短い名前。「次の番号」は取らない)。

```
docs/design/20261101-task-app/
  README.md          要件の要約、フェーズの状態、決めたこと、承認の記録(front matter は下)
  tokens.css         Phase 1 のトークン(:root の CSS 変数)。ここだけが値を持つ
  components.css     Phase 2 の部品。値は var(--…) だけ
  stylebook.html     Phase 2 の部品の一覧(tokens.css と components.css を link)
  screens/<name>.html  Phase 3 の画面(../tokens.css と ../components.css を link)
  dist/              bundle と shot の生成物(コミットしない)
```

README.md の front matter:

```yaml
---
design: 20261101-task-app   # ディレクトリ名と同じ
title: タスク管理アプリ
phase: 1                    # いま作業しているフェーズ。check の既定はこの値
approved: []                # 承認されたフェーズ。例 [1, 2]
format: css-variables       # css-variables(既定)か tailwind
screens: []                 # Phase 3 で作る画面の名前(Phase 2 の前に利用者と決める)
---
```

本文には、要件の要約、ヒアリングで決めたこと(世界観・ターゲット・ブランドトーン)、置いた仮定、フェーズごとの承認の日付と利用者の言葉、Phase 1 に戻ってトークンを足した経緯を書く。

- 会話が途切れたら、README.md を読めばどのフェーズのどこからかが分かる状態を保つ
- このリポジトリの画面の仕様(`docs/spec/screen/`)を元に作るときは、README に仕様へのリンクを書く。仕様(何が並び、何を押せるか)は変えない。見た目の試作であり、製品のコード(`smailtalk/`)には入れない(製品に入れるのは別の作業)

## 道具

すべてリポジトリのルートで `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/cli.ts` の後ろにサブコマンドを続けて呼ぶ。出力は JSON で、誤りがあれば `ok:false`。

```
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/cli.ts check docs/design/<ID> --phase 1
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/cli.ts bundle docs/design/<ID>
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/cli.ts shot docs/design/<ID>
```

| サブコマンド | すること |
|---|---|
| `check` | `--phase N` までを検査する(省略すると README の `phase`)。Phase 1: 必須のトークンの有無と決まった値。Phase 2 以降: 色・長さ・時間・フォントの直書き、未定義の `var()`、tokens.css 以外でのトークンの上書き、`@media` の値がブレークポイントのトークンと同じか、stylebook の印(下表)。Phase 3: 画面の状態の印と link |
| `bundle` | link した CSS を埋め込んだ 1 枚の HTML を `dist/` に作る。利用者に渡す「コピー&ペーストで開ける 1 枚」はこれ |
| `shot` | Playwright で Mobile 375・Tablet 768・Desktop 1280px の画面写しを `dist/shots/` に撮り、横はみ出し、コンソールのエラー、`#state=<名前>` での状態の切り替えを確かめる。既定は Chromium と WebKit(Safari の代わり。macOS の Safari そのものではない)。Firefox は macOS で起動しない事例があるため `--browsers chromium,webkit,firefox` で明示したときだけ |

`shot` が `playwright` を読めないときは、次の 2 つで依存とブラウザを入れる(利用側のリポジトリには何も入らず、プラグインのディレクトリに入る。プラグインを更新すると ${CLAUDE_PLUGIN_ROOT} が別のキャッシュに変わるので、そのたびに入れ直す)。

```
mise exec -- bun install --cwd ${CLAUDE_PLUGIN_ROOT}/tools/design-lint
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/node_modules/playwright/cli.js install chromium
```

画面写しは目で見て崩れが無いかも確かめ、利用者には代表の写し(各フェーズで 1〜3 枚)を見せる。実ブラウザでの確認を利用者の手作業に頼まない。

道具を呼ぶ Bash は、1 回に 1 コマンド、`cd` を付けずにリポジトリのルートからのパスで書く(`cd` は次の呼び出しにも残る)。ファイルの作成・書き換えは heredoc(`cat > … <<EOF`)ではなく Write / Edit で行う。

### 道具が失敗したとき

失敗の種類を見分け、決まった代わりの手を 1 回だけ試す。同じ形のまま繰り返さない。

| 出たもの | 種類 | すること | 止める条件 |
|---|---|---|---|
| `error: Module not found ".../tools/design-lint/cli.ts"` | 入力の誤り(`${CLAUDE_PLUGIN_ROOT}` が展開されていない、またはプラグインの更新でキャッシュのパスが変わった) | この SKILL.md に書かれた展開済みのパスで同じサブコマンドを呼び直す | 展開済みのパスでも出るなら道具が無い。README に書いて止める |
| `Permission to use Bash has been denied` | 権限(非対話の実行で許されない形。heredoc で一時ファイルを作る、`for` で複数をつなぐ、許可の外のコマンドを混ぜる) | 1 コマンドずつ `mise exec -- bun …` / `bun …` / `git status・diff・log` だけで書き直す。計算は同梱のスクリプト、書き換えは Write / Edit | 書き直しても拒否されるなら、その確認を README に「できなかった」と書いて先へ |
| `check` の `ok:false` | 成果物の誤り | `errors` の `rule`・`file`・`line` を直して同じ `check` を再実行。書き方は `${CLAUDE_PLUGIN_ROOT}/tools/design-lint/__fixtures__/ok/` を見る | `ok:true` になるまでフェーズを終えない |
| `shot` の `rule: "browser-launch"`(`起動できない: …`) | 能力の欠如(実行環境がブラウザを起動させない)。依存の不足ではない | 依存の入れ直し(上の 2 コマンド)はしない。次のフェーズでは `--browsers chromium` で 1 回だけ試す(Chromium は数秒で失敗するが、WebKit は 180 秒待ってから失敗する) | 同じ `browser-launch` なら撮り直さない。`issues` の `message` をそのまま README に写し、確かめられなかったこと(はみ出し・コンソール・状態の切り替え)を書いて先へ |

## 手順

### 0. 始める・再開する

- 引数が `docs/design/<ID>` を指す(または「続き」などで既存のデザインを指す)なら、その README.md を読み、`phase` と `approved` から再開する
- 新しい要件なら、ID を決めて `docs/design/<ID>/README.md` を作る。作業は `/tsumiki2:develop` と同じく `.claude/worktrees/` の worktree とブランチで行い、取り込み方は最後に利用者が選ぶ
- 最初の応答は **Phase 1 の提案から始める。** 部品や画面を先に出さない

### Phase 1 スタイル定義(デザイントークン)

1. 要件から、プロダクトの世界観、ターゲット層、ブランドトーン、使う場面(屋外・業務・子ども向けなど)、作る画面を抜き出す。決まっていないもので結果が大きく変わるもの(ブランド色の既定があるか、ダークモードが要るか、Tailwind を使うか)だけを AskUserQuestion で聞く。選択肢ごとに何が変わるかを利用者の目線で書く
2. `references/tokens-template.css` を `tokens.css` に写し、値を決め直す。**名前は変えず、消さない**(検査が必須とする)。足すのは自由
   - Color: Brand(Primary・Primary-Hover・Primary-Light・On-Primary)、Neutral / Surface(Background・Surface・Border・Text-Primary・Text-Secondary・Text-Muted)、Functional(Success・Warning・Danger・Info)、Focus ring
   - Typography: Font Family、Scale(H1・H2・H3・Body-lg・Body・Caption)、Line-height、Letter-spacing、Weight
   - Spacing: 4・8・12・16・24・32・48・64px(値は固定)
   - Elevation & Radius: Shadow sm・md・lg、Radius sm・md・lg・full
   - Breakpoints: Mobile < 640px、Tablet 640〜1024px、Desktop > 1024px(値は固定)
   - Layout: コンテナ最大幅、カラム数(Desktop 12・Tablet 8・Mobile 4)、ガター、サイドバー幅、ヘッダー・ボトムバーの高さ、最小のタップ領域(44px 以上)、線の太さ、フォーカスリングの太さ、アイコンの大きさ。Phase 2 のシェルをトークンだけで組むために、案の項目に加えてここで決める
   - Motion: 時間と緩急
3. 文字と背景の組み合わせ(Text・Text-Secondary・Text-Muted と Background・Surface、On-Primary と Primary、Functional 色と Surface)のコントラスト比を計算し、本文は 4.5:1 以上、大きな文字と枠線は 3:1 以上にする。計算結果を README に表で書く。計算は tokens.css を書いてから `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/skills/ui-design/scripts/contrast.ts docs/design/<ID>/tokens.css` で行い、出た表を貼る(値を手で写した計算はトークンを直すと表とずれる。式を一時ファイルや `bun -e` に書き直さない)。Phase 2 で部品が新しい文字と背景の組(状態のバッジ、選択中のチップ、通知、選択中の行など)を使ったら `--pair --fg:--bg[:min]` で足して計算し直し、表を更新する
4. `check --phase 1` を通す
5. 利用者に示す: トークンの意図(なぜその色・書体・角丸か)を短く、`tokens.css` の全文、コントラストの表。Tailwind を選んだ場合は、theme の各値を `var(--…)` に結んだ `tailwind.config` の断片も示す
6. 承認を取る(下の「承認の取り方」)

### Phase 2 スタイルブック(部品の一覧)

Phase 1 が承認されてから始める。まず Phase 3 で作る画面(`screens`)を利用者と決めて README に書き、その画面に要る部品を一覧に含める。

1. `components.css` に部品を書く。値は `var(--…)` だけ。部品の中の変数(例 `--btn-bg: var(--color-primary)`)は使ってよいが、その値も `var()` だけで組む
2. `stylebook.html` に部品を並べる。検査が次の印を探す

   | 印 | 必須の値 | 何を示すか |
   |---|---|---|
   | `data-catalog` | `button` `form-input` `form-select` `form-checkbox` `card` `typography` `icon` `responsive` `layout-shell` `grid` `navigation` | 各部品の見本の節 |
   | `data-state` | `hover` `active` `focus` `disabled` `loading` `error` | 状態を固定して見せる見本(`:hover` と同じ見た目を `.is-hover` などのクラスでも出す) |
   | `data-variant` | `primary` `secondary` `danger` | ボタンの種類 |
   | `data-size` | 2 種類以上(例 `sm` `md` `lg`) | ボタンの大きさ |

3. 必ず含めるもの
   - ボタン: Primary・Secondary・Danger × 大きさ × Default・Hover・Active・Focus・Disabled・Loading
   - フォーム: Input・Select・Checkbox × 通常・Focus・Error(エラーの文言の置き方も)
   - カード: ヘッダー・ボディ・フッターの余白の組み方
   - タイポグラフィの見本と、アイコンの置き方の規則(大きさ、文字との間、色は `currentColor`)
   - レスポンシブ: Mobile・Tablet・Desktop で部品がどう変わるか(文字の縮小、タップ領域、横並びから縦積み)を表と実物で示す
   - レイアウトの骨格: コンテナ最大幅、グリッド(Desktop 12・Mobile 4 カラム)、ナビゲーションの移り方(Desktop: サイドバー/ヘッダー ⇔ Mobile: 下部ボトムバー/ハンバーガー)
   - Phase 3 の画面に要る部品(空の案内、スケルトン、通知など)。業務の状態のバッジを作るなら、色は状態の深刻さで割り当てる(`references/phase-checklist.md` の Phase 2)
4. `@media` には `var()` が書けない(CSS の仕様)。条件はトークンと同じ値(`min-width: 640px`・`max-width: 639px`・`min-width: 1025px`・`max-width: 1024px`)を直書きする。検査が値を照合する
5. `check --phase 2` と `shot` を通す。はみ出しや崩れがあれば直す
6. 利用者に示す: 部品の一覧の要約、代表の画面写し(Mobile と Desktop)、stylebook.html の場所(`bundle` した 1 枚)。Phase 1 に戻ってトークンを足したなら、その差分と理由
7. 承認を取る

### Phase 3 画面適用

Phase 2 が承認されてから始める。画面は README の `screens` の 1 つずつ作り、1 画面ごとに承認を取ってよい。

1. `screens/<name>.html` を作る。`../tokens.css` と `../components.css` を link し、Phase 2 のシェル(ヘッダー、ナビ、本文)に Phase 2 の部品を置く。画面だけの `<style>` も同じ規則(`var()` だけ)で書く
2. 4 つの状態を 1 枚の中に作り、`data-screen-state` を付ける

   | 状態 | 中身 |
   |---|---|
   | `default` | 正常なデータが入っている |
   | `empty` | 一覧や検索結果が 0 件。次に何をすればよいかの案内とボタン |
   | `loading` | スケルトンかローディングの表示。`aria-busy="true"` |
   | `error` | 入力のバリデーションエラー(`data-error-kind="validation"`)と通信の失敗(`data-error-kind="network"`、再試行の手段つき)。画面に入力が無いなどで片方が当てはまらなければ、README に理由を書く |

3. `location.hash` の `#state=<名前>` で表示する状態を切り替える小さなスクリプトと、見本用の切り替えのリンクを置く(`shot` が全状態を撮るのに使う。製品には出さない旨をコメントで書く)
4. `check --phase 3`・`bundle`・`shot` を通す。`check` は数と言葉の整合を見ないので、`references/phase-checklist.md` の Phase 3 の「見本のデータが自分と矛盾しない」の各項目を画面の中の数で突き合わせ、合わなければ直す
5. 利用者に示す: 画面の構成(どの部品をどこに置いたか)、4 状態の画面写し、`dist/screens/<name>.html`(コピー&ペーストで開ける 1 枚)の場所
6. 承認を取る。全画面が承認されたら、README の `approved` を `[1, 2, 3]` にして終える

### 承認の取り方

- 各フェーズの最後に AskUserQuestion で聞く。選択肢は「承認して次のフェーズへ」(先頭)、「直してほしい点がある」(その他で内容を書いてもらう)、「ここで止める」。承認されたら次のフェーズで何を作るかを質問の文に書く
- 承認されたら README の `approved` と `phase` を更新し、承認の記録(日付と利用者の言葉)を本文に足す
- 直しの依頼なら、同じフェーズの中で直して `check` を通し、もう一度聞く。前のフェーズの成果物を変える直し(トークンの値など)は、そのフェーズの承認を取り直す
- 利用者が最初から「Phase 3 まで一気に」などと明示したときは、その指示を進行の指示とみなしてよい。ただしフェーズごとに `check` を通し、README に「一括の指示で進めた」と書く
- AskUserQuestion が使えない非対話の実行(`claude -p`)では、依頼文が進めてよいと明示したフェーズまで進める。明示が無ければ Phase 1 で止め、成果物と「承認待ち」を README に書いて終える。決めきれない点は妥当な仮定を置いて README に書く

## Tailwind を使う場合

- トークンの正は tokens.css の CSS 変数のまま。`tailwind.config` の `theme` は各値を `var(--…)` に結ぶ(例 `colors.primary: "var(--color-primary)"`、`spacing.4: "var(--space-4)"`)。既定のパレットと余白のスケールは `theme`(extend ではなく)で置き換え、トークンに無い値を使えないようにする
- 任意値(`bg-[#fafafa]`・`p-[13px]`)は使わない。`check` が class の中の任意値を検出する(`w-[var(--container-max)]` のように変数だけを入れる任意値は許す)
- 1 枚で動かすために Tailwind の Play CDN を使うなら、版を固定し、`dist/` の 1 枚がネットワーク無しでは崩れることを利用者に伝える

## 検査の限界

字面を見る検査なので、次は見えない。目で見るか `shot` の写しで確かめる。

- JavaScript で組み立てたスタイル(`el.style.x = …`)、`data:` URI の中、CSS の文字列の中の `;` を含む値
- トークンを使っていても意図と違う使い方(Danger の色を装飾に使う、など)
- コントラスト(Phase 1 の手順 3 で計算する)

## 関係する物

- 部品・画面の見本(検査が通る最小の例): `${CLAUDE_PLUGIN_ROOT}/tools/design-lint/__fixtures__/ok/`
- フェーズごとの確認項目: `references/phase-checklist.md`
- 道具の構成とテスト: `${CLAUDE_PLUGIN_ROOT}/tools/design-lint/README.md`
