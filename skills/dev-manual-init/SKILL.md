---
name: dev-manual-init
description: This skill should be used when the user asks to "dev-manual-init", "マニュアル設定を初期化", "マニュアル生成をセットアップ", "initialize manual config", "setup manual generator", "マニュアル config 作成". 対話ヒアリングでプロジェクト固有のマニュアル生成設定（docs/manuals/.conf/config.md）と用語集雛形を生成する。dev-manual-generate の前提スキル。
argument-hint: '[--force]'
---

# Dev Manual Init

`dev-manual-*` スキル群で使うプロジェクト固有設定を対話ヒアリングで作成する。

## 前提知識

### dev-manual-* スキルフロー内の位置

```
[dev-manual-init]   ← 本スキル（初回のみ）
     │
     │ docs/manuals/.conf/config.md
     │ docs/manuals/.conf/glossary.csv（用語集の初期雛形）
     ▼
dev-manual-glossary ← 用語集を収集・育成（随時。任意だが生成前推奨）
     │
     ▼
dev-manual-generate ← コード分析 → マニュアル生成 → 校正 → レビューを自動連携
     │
     ├─ dev-manual-proofread（単独実行も可能）
     └─ dev-manual-review（単独実行も可能）
```

### 引数

```
/dev-manual-init          # 設定ファイル未存在なら新規作成、存在すれば確認
/dev-manual-init --force  # 既存設定を強制上書き
```

### 生成物

| ファイル | 内容 |
|---------|------|
| `docs/manuals/.conf/config.md` | プロジェクト固有設定（frontmatter + 説明） |
| `docs/manuals/.conf/glossary.csv` | 用語集雛形（権限3ロール + ヒアリングで追加した用語） |

## ワークフロー

### Phase 1: 既存設定の確認

1. `docs/manuals/.conf/config.md` の存在を確認する
2. 引数・状態で分岐:
   - `--force` が指定されている → Phase 2 へ（強制上書き）
   - ファイルが存在する → AskUserQuestion で「上書き更新 / バックアップして作成 / 中止」を確認
     - バックアップ時のファイル名: `config.md.backup.YYYY-MM-DD`
   - ファイルが存在しない → Phase 2 へ

### Phase 2: プロジェクト基本情報ヒアリング

AskUserQuestion ツールで以下を順次ヒアリングする。回答は `config.md` の frontmatter に反映する。
後から変えにくいもの（掲載モデル・出力先）を先に聞く。

#### Q1: 掲載モデル（`page_model`）

2 択を直接聞く。⛔ 画面の作りから推測して決めない（1 つの画面に複数の操作があっても、1 操作 1 ページで書きたいプロジェクトがある＝担当者が選ぶ）。

| 選択肢 | `page_model` | ファイルの例 |
|--------|--------------|-------------|
| 1 ページ ＝ 1 操作 | `one-operation` | `orders-search.md` / `orders-update.md` |
| 1 画面 ＝ 1 ページ | `one-screen` | `orders.md`（検索・確認・キャンセルなどの操作を小節で並べる） |

- 質問文に「後から変えると全ページの構造が変わるため、全ページの再生成が必要です」と 1 行添える
- この質問だけは Recommended を付けない（どちらが合うかはプロジェクトで決まる）

#### Q2: マニュアルの出力先（`output_dir`）

| 選択肢 | `output_dir` |
|--------|-------------|
| `docs/manuals/` (Recommended) | `docs/manuals/` |
| 別の場所を指定する | 自由入力（リポジトリルートからの相対パス） |

- 自由入力のときは末尾を `/` にそろえて書く
- ⚠️ 設定ファイルの置き場所（`docs/manuals/.conf/`）は `output_dir` を変えても動かない＝固定。出力先を変えたときは、完了報告でこの点を 1 行添える

#### Q3: システムの種類

回答から `operation_types` の既定を決める。`operation_types` は `識別子: 表示名` のマップで書く（識別子は `../dev-manual-generate/templates/README.md` の操作テンプレート一覧から選ぶ。表示名はプロジェクトの語彙に変えてよい）。

| 選択肢 | `operation_types` の既定 |
|--------|------------------------|
| Webアプリ（業務システム・CRM等） | `view: 閲覧` / `search: 検索` / `register: 登録` / `update: 更新` / `delete: 削除` |
| Webサイト（コンテンツ配信） | `view: 閲覧` / `search: 検索` / `status-change: 公開設定変更` |
| モバイルアプリ | `view: 閲覧` / `other: 操作` / `settings: 設定` |
| ツール・ユーティリティ | `other: 実行` / `settings: 設定` / `view: 履歴確認` |
| その他（カスタム） | 既定の 10 種から使うものを選び、表示名を付ける。選ばなければ `operation_types` を書かない（＝10 種全部） |

- マップに書く順は表の順（generate の選択肢の並びになる）
- `other` に割り当てた操作（モバイルアプリの「操作」・ツールの「実行」）は、生成のたびに操作固有の節名を担当者に聞かれる。同じ節名が続くようなら、`templates_dir/operations/` に操作テンプレートを足して識別子を登録する（`../dev-manual-generate/templates/operations/other.md`）
- ⛔ 既定の 10 種に無い識別子はここで作らない（作れるのは `templates_dir/operations/<識別子>.md` を置いたあと）

#### Q4: 主要なコードパス

AskUserQuestion で「コードパスを1つずつ追加しますか？」を提示し、対話的に以下を複数回繰り返す:

1. 識別子（frontend / backend / admin / mobile など）
2. リポジトリルートからの相対パス
3. 言語（typescript / kotlin / python / go / java / ...）
4. フレームワーク（任意）

終了条件: ユーザーが「追加を終了する」を選択、または最低1つ設定済み。

#### Q5: screen-spec 活用の有無

`docs/dev/screen-specs/_index.md` の存在を Bash で確認し、
- 存在する → デフォルト `use_screen_spec: true`、確認のみ
- 存在しない → `dev-screen-spec` の紹介をコメントで含めつつ `use_screen_spec: false` で仮設定

#### Q6: スクリーンショット方針

| 選択肢 | `screenshot_mode` |
|--------|-----------------|
| dev-webtest を利用して自動撮影 (Recommended) | `webtest` |
| 手動撮影した画像を配置 | `manual` |
| 含めない | `none` |

`webtest` を選んだ場合、`docker-compose.yaml` の playwright 定義を確認し、未定義なら dev-webtest の初期化を案内。

#### Q7: 外部表示先（プロパティ注意書き用）

「プロパティが外部に表示される場合の表示先名を入力してください（例: 会員向けアプリ、顧客向けサイト）」を AskUserQuestion の自由入力で受ける。
複数ある場合はカンマ区切り。

#### Q8: 権限ロール名

AskUserQuestion で以下を確認:

| 選択肢 | `roles` |
|--------|---------|
| 管理者・編集者・閲覧者 (Recommended) | 標準3ロール |
| 管理者のみ | 管理者 |
| カスタム定義 | ユーザー入力 |

### Phase 3: 用語集ヒアリング

AskUserQuestion で「プロジェクト固有の主要用語を追加しますか？」を確認:

- Yes → 用語名・タグ・説明・読み・誤用例（表記ゆれ。任意）を対話で1件ずつ追加
- No → デフォルト（権限3ロールのみ）で生成

用語は最低3件、最大10件を目安にする。「十分」とユーザーが判断したら終了。

> init はあくまで初期雛形。用語の網羅的な収集はコード・仕様・既存マニュアルから
> `dev-manual-glossary` で行えるため、ここでは主要用語のみで構わない旨を案内する。

### Phase 4: 生成物作成

1. `docs/manuals/.conf/` ディレクトリを作成（存在しなければ）
2. `docs/manuals/.conf/config.md` を作成
   - frontmatter に Phase 2・3 の回答を反映
   - ⚠️ `references/config-template.md` で**コメントアウトされている省略可キー**（`analysis_dir` 等）は、
     コメント行ごと転記する（利用者が後から有効化できるように、案内を残す）。
     ⚠️ 例の値がこのプロジェクトの `output_dir` / `screenshot_dir` と**同一になる場合のみ**、
     衝突しない位置へ差し替える（同一でなければテンプレの例値をそのまま残す＝ビルド・lint 対象外の
     位置を推奨している意図を保つ）
   - 本文の冒頭に `references/config-template.md` のガイド説明を要約して記載
3. `docs/manuals/.conf/glossary.csv` を作成
   - ヘッダは `用語,タグ,説明,読み,誤用例,公開説明,概念ページ`（列の仕様＝`references/config-template.md`「CSV カラム仕様」）
   - 権限3ロールの行 + Phase 3 で追加した用語
   - `誤用例` は表記ゆれをセミコロン `;` 区切りで記載（無ければ空欄）
   - `公開説明`・`概念ページ` は空欄で作る（`公開説明` は顧客向けの文で、`説明` から写さない）
4. `docs/manuals/images/.gitkeep` を作成（`screenshot_mode` が `none` 以外の場合）

### Phase 5: 完了報告

以下を含むサマリをチャットに出力:

```
✅ マニュアル設定を初期化しました

📁 生成ファイル
- docs/manuals/.conf/config.md
- docs/manuals/.conf/glossary.csv
- docs/manuals/images/.gitkeep （該当時）

📋 設定内容
- 掲載モデル: [1 ページ ＝ 1 操作 / 1 画面 ＝ 1 ページ]（`page_model: [値]`）
- 出力先: [output_dir]
- コードパス: N件
- 操作種別: [表示名のカンマ区切り]（省略時は「既定の 10 種」）
- スクリーンショット: [モード名]
- 用語集: N件

🚀 次のステップ
- 用語集を充実させるには `/dev-manual-glossary` を実行してください（推奨）。
- マニュアルを生成するには `/dev-manual-generate` を実行してください。
```

## ルール・制約

### 設定ファイルの形式

- frontmatter は YAML 形式
- config.md の本文（frontmatter 以降）は Markdown のフリーテキスト
- プロジェクトの説明・想定読者・特記事項をユーザーが加筆できる余地を残す

### ヒアリング方針

- AskUserQuestion は1問ずつ提示、選択肢は2〜4個に絞る
- Recommended 付きの選択肢を先頭に置く（Q1 の掲載モデルは除く）
- ユーザーの入力が不足している場合のみヒアリングし、引数や既存設定で決まるものは再確認しない

### ファイル書き込み

- 既存ファイルがある場合は必ず確認を取る
- バックアップ名は `[元ファイル名].backup.YYYY-MM-DD` 形式

## 参考資料

- 設定ファイルテンプレート: `references/config-template.md`
- テンプレート（節構成・一覧・決まり）: `../dev-manual-generate/templates/README.md`
- 校正ルール（デフォルト）: `../dev-manual-proofread/references/proofreading-rules.md`
