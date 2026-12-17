---
name: dev-manual-proofread
description: This skill should be used when the user asks to "dev-manual-proofread", "マニュアルを校正", "文章校正", "proofread manual", "校正チェック", "用語チェック". 既存マニュアル（md）の文体・用語・形式を校正する。用語集・校正ルールに基づき、問題箇所を検出して修正案を提示する。dev-manual-generate からの自動連携と単独実行の両対応。
argument-hint: '<file-path-or-pattern> [--apply]'
---

# Dev Manual Proofread

既存マニュアル（md）の文体・用語・形式を校正し、統一ルールから逸脱した箇所を検出する。

## 前提知識

### dev-manual-* スキルフロー内の位置

```
dev-manual-generate  ──自動連携──▶  [dev-manual-proofread]  ──▶  dev-manual-review
                                          │
                                          │ 単独実行も可
                                          ▼
                                   修正案の提示 or 自動適用
```

### 引数フォーマット

```
/dev-manual-proofread docs/manuals/coupon-register.md        # 単一ファイル
/dev-manual-proofread "docs/manuals/coupon-*.md"             # glob パターン
/dev-manual-proofread docs/manuals/                          # ディレクトリ内の全 md
/dev-manual-proofread docs/manuals/coupon-register.md --apply # 検出した問題を自動修正
```

### モード

| モード | 判定 | 挙動 |
|-------|------|------|
| 検出モード（デフォルト） | `--apply` なし | 問題箇所と修正案を提示するのみ |
| 自動修正モード | `--apply` 指定 | 🟡（修正推奨）までを自動適用、🔴（明らかに修正が必要）はユーザー確認 |

## ワークフロー

### Phase 0: 前提確認

1. `docs/manuals/.conf/config.md` の存在を確認
   - 存在しない → デフォルト校正ルールを使用
   - 存在する → frontmatter の `glossary_path` `proofreading_rules_path` を取得
2. 対象ファイルを引数から解決
   - ⚠️ 解決した各ファイルの frontmatter を**この時点で先読みし**、`page_type` が `analysis` のものは**対象から外す**（コード分析の記録＝マニュアル本体ではないので、校正すると内容が壊れる）。⚠️ **ファイル直接指定・ディレクトリ・glob のどの経路でも外す**（意図的な直接指定に見えても、記録は校正対象ではない。記録は自動生成物で、`--apply` で書き換えると復旧手段は再生成しかない）＝`--apply` の有無にかかわらず外す。⚠️ **除外した結果が 0 件になった場合は、除外件数と理由を 1 行で報告して終わる**（黙って何もせず正常終了しない）

### Phase 1: 校正ルールと用語集の読み込み

1. 校正ルール
   - `config.md` の `proofreading_rules_path` が指定されていればそれを Read
   - 未指定または存在しない場合は `references/proofreading-rules.md` を使用
2. 用語集
   - `config.md` の `glossary_path` が指定されていればそれを Read
   - 未指定または存在しない場合は `references/glossary-default.csv` を使用

### Phase 2: 対象ファイルの解析

各 md ファイルについて:

1. frontmatter を抽出（存在する場合）
2. 本文をセクション単位（H2 見出しで分割）に分解
3. 各セクションで検出を実行

### Phase 3: 問題検出

校正ルール（`references/proofreading-rules.md`）の全項目をチェック:

#### 3-1. 用語チェック

用語集の CSV スキーマ: `用語, タグ, 説明, 読み, 誤用例, 公開説明, 概念ページ`（列の仕様＝`../dev-manual-init/references/config-template.md`「CSV カラム仕様」）

- **誤用例カラム優先**: 各用語の `誤用例`（`;` 区切り）に列挙された語が本文にあれば、正式用語への修正を 🔴 として検出
- **文脈判定で補完**: 誤用例カラムに無い表記ゆれも、用語集の定義と照らして誤用かを判断
- 検出例: 誤用例「エディタ」→ 正式用語「編集者」に修正
- 文脈判定で新たに見つかった表記ゆれは「`dev-manual-glossary` で誤用例への追加を推奨」と備考を添える

#### 3-2. 語尾チェック

- 操作手順の語尾が「〜します」で統一されているか
- 案内・誘導文が「〜してください」になっているか
- システム動作が「〜されます」で統一されているか
- ページ概要が「〜を説明します」で終わっているか
- 「〜してください」の3文・3項目以上連続がないか
- 同一リスト・箇条書き内の語尾が統一されているか

#### 3-3. 動詞チェック

- 新規データ作成系: 「作成する」「設定する」「追加する」→「登録する」
- 既存データ編集系: 「変更する」「修正する」→「更新する」「編集する」
- 削除系: 「消去する」「取り消す」→「削除する」

#### 3-4. 「参照」と「確認」の使い分け

- ドキュメント・セクションへの誘導 → 「参照する」
- 内容・状態・条件のチェック → 「確認する」
- 誤用を検出して修正案を提示

#### 3-5. 禁止表現チェック

- 「〜することができます」→「〜できます」
- 「〜となっています」→「〜です」

#### 3-6. レイアウトチェック

- 見出しレベルの逸脱（H4 以下の使用）
- テーブルのセル内改行が `<br>` 以外
- 必須項目に `*` が付いているか
- 登録後変更不可項目の `⚠️ 登録後は変更できません。` の有無
- 外部表示項目の `⚠️ この項目は[表示先]に表示されます。` の有無（`config.md` の `external_display_targets` に基づく）
- セクション内リンクの空欄検出（`• のみ` の行）

#### 3-7. FAQ チェック

FAQ は機能ごとに 1 ファイル（`page_type: faq`・テンプレート `../dev-manual-generate/templates/pages/faq.md`）。操作ページの中に FAQ の節は無い。

- 対象が `page_type: faq` のとき＝質問の見出し（`##`）が 3 個以上あるか（下限 3。操作種別による目安は持たない）／質問が 1 文で「？」で終わるか／回答が見出しの直下に本文で書かれているか（「A:」「回答:」のラベルを付けない）
- 対象が操作ページのとき＝ページ内に FAQ の節があれば「FAQ は別ファイル」として指摘する。FAQ ファイルへの誘導リンクの有無は任意（無くても指摘しない）

### Phase 4: 結果の提示

#### 検出モード（デフォルト）

各ファイルについて以下の形式でレポート出力:

```markdown
# 校正結果: [ファイル名]

## サマリ
- 🔴 修正必須: N件
- 🟡 修正推奨: N件

---

## 🔴 修正必須

### 1. [指摘タイトル]
**該当箇所**: セクション名（行番号）
**問題**: [何が問題か]
**修正案**:
```diff
- [現状]
+ [修正後]
```

---

## 🟡 修正推奨
...
```

カテゴリの判定:
- 🔴: 用語集の正式用語誤用、禁止表現、セクション内リンクの空欄
- 🟡: 語尾の揺れ、動詞の揺れ、「参照」「確認」の誤用、注意書きの追加漏れ

#### 自動修正モード（`--apply`）

1. 🟡 までの指摘を自動で修正し、diff を提示
2. 🔴 の指摘はユーザーに1件ずつ確認（AskUserQuestion で「適用 / スキップ」）
3. 全修正完了後、変更内容のサマリを出力

### Phase 5: 完了報告

```
✅ 校正が完了しました

📁 対象ファイル
- docs/manuals/coupon-register.md

📊 検出結果
- 🔴 修正必須: N件
- 🟡 修正推奨: N件

✍️ 修正状況（--apply 時のみ）
- 自動修正: N件
- ユーザー承認: N件
- スキップ: N件

🚀 次のステップ
- 全体レビュー: /dev-manual-review [ファイルパス]
```

## ルール・制約

### 参照する校正ルールの優先順位

1. `config.md` の `proofreading_rules_path` で指定されたファイル
2. `references/proofreading-rules.md`（デフォルト）

### 用語集の優先順位

1. `config.md` の `glossary_path` で指定されたファイル
2. `references/glossary-default.csv`（デフォルト）

### frontmatter の扱い

- 校正対象は本文のみ（frontmatter は対象外）
- frontmatter の preserve_sections 指定があっても、文体校正は全セクションに対して実施する
- 修正の適用（`--apply`）時も preserve_sections を尊重する

### 複数ファイルの扱い

- glob パターン・ディレクトリ指定の場合、全ファイルを順次処理
- 各ファイルごとに独立したレポートを出力
- 最後に全体サマリを表示

### チャット出力の抑制

- 中間の検出過程はチャットに出力しない
- 最終レポートのみ出力する

## 参考資料

- 校正ルール（デフォルト）: `references/proofreading-rules.md`
- 用語集（デフォルト）: `references/glossary-default.csv`
- 設定ファイル: `docs/manuals/.conf/config.md`
- テンプレート（節構成・列構成の正本）: `../dev-manual-generate/templates/README.md`
