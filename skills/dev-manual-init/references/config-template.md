# プロジェクト設定ファイル（config.md）テンプレート

`docs/manuals/.conf/config.md` として生成される、マニュアル生成スキル群のプロジェクト固有設定。

## 完全版テンプレート

```markdown
---
# マニュアル出力設定
output_dir: docs/manuals/

# 掲載モデル（🔴 無いと動かない）。ページごとに変えない＝ここで 1 回だけ決める。
#   one-operation: 1 ページ ＝ 1 操作（例: orders-search.md / orders-update.md）
#   one-screen:    1 画面 ＝ 1 ページ（例: orders.md に 検索・確認・キャンセル… の操作を小節で並べる）
# ⚠️ あとから変えると全ページの構造が変わる（全ページ再生成）。
# init の Q1 で選んだ値が入る（下の one-operation は例）。
page_model: one-operation

# コード分析対象のパス
code_paths:
  - name: [frontend|backend|admin|mobile など任意の識別子]
    path: [リポジトリルートからの相対パス]
    language: [typescript|kotlin|python|go|java|...]
    framework: [react|nextjs|vue|spring|...]  # 任意

# 操作種別（省略可）。`英語識別子: 表示名` のマップで、使うものだけを書く。省略時は既定の 10 種全部。
# ⚠️ マニュアルの frontmatter の operation に入るのは左の英語識別子（配列）。表示名は選択肢と見出しに使う。
# ⚠️ 識別子は既定の 10 種（register / search / view / update / settings / delete /
#    status-change / file-import / file-export / other）から選ぶ。表示名はプロジェクトの語彙に合わせて変えてよい。
#    既定に無い識別子は、templates_dir/operations/<識別子>.md を置いたものだけ書ける。
operation_types:
  register: 登録
  search: 検索
  view: 閲覧
  update: 更新
  settings: 設定
  delete: 削除
  status-change: 状態変更
  file-import: ファイル取り込み
  file-export: ファイル出力
  other: その他

# テンプレートの差し替え（省略可）。既定テンプレート（dev-manual-generate/templates/）と同じ相対パスに
# ファイルを置くと、そのファイルだけ丸ごと置き換わる（skeleton.md / operations/<識別子>.md / pages/<識別子>.md）。
# 一覧と決まりは dev-manual-generate/templates/README.md。
# templates_dir: docs/manuals/.conf/templates/

# ページ種別ページの出力先（省略可）。無いと、その種別は生成せずキー名を 1 行報告して終わる。
# faq_dir: docs/manuals/faq/          # --page-type faq（機能ごとに 1 ファイル）
# glossary_page: docs/manuals/glossary.md   # --page-type glossary（プロジェクトで 1 ページ・csv の「公開説明」がある行だけ）

# screen-spec 活用
use_screen_spec: true  # docs/dev/screen-specs/ があれば優先参照

# スクリーンショット設定
screenshot_mode: none  # webtest | manual | none（init で選ぶ。webtest は dev-webtest の初期化が必要）
screenshot_dir: docs/manuals/images/
screenshot_auto_update: false  # webtest計画更新時の自動再撮影

# 分析結果の記録（省略可・⚠️ 既定 OFF）。指定したときだけ、Phase 3 のコード分析結果を
# [analysis_dir]/[本体マニュアルと同じステム]-analysis.md に記録する（ステムの決め方は SKILL.md Phase 3-4）。
# 未指定なら何も出力しない（従来どおり）。記録の形は code-analysis.md §10。
# ⚠️ output_dir / screenshot_dir と同一のパスは指定できません（記録は出力されません）。
# 出力先ディレクトリは無ければ生成時に作成されるので、事前に作る必要はありません。
# 記録はマニュアル本体ではないので、プロジェクトのビルドや文章 lint の対象に入らない位置を
# 選ぶことを推奨する（何がビルド対象かは生成側では判定しないので、プロジェクト側で決める）。
# analysis_dir: docs/analysis/

# エラー出典ヒント（省略可）。code-analysis.md §7 の「実際に発生する保存・通信・サーバエラー」
# 抽出で、確認すべきファイル/ディレクトリの当たり先をプロジェクト固有に補足する自由記述。
error_source_hints:
  - [保存/送信ハンドラ・メッセージ定数ファイル・API クライアント・サーバ例外などの当たり先]

# 設定値の伝播ヒント（省略可）。code-analysis.md §8 の「設定値の消費と伝播」分析で、
# 設定キーの消費箇所・保存先・反映の速さ（即時か・キャッシュ/リロード経由か）の
# 当たり先をプロジェクト固有に補足する自由記述（error_source_hints と同型）。
propagation_hints:
  - [設定ストアの実装・リロード設定・クライアントの取得経路・キャッシュ/CDN 方針などの当たり先]

# 一覧・検索ヒント（省略可）。code-analysis.md §9 の「一覧・検索・フィルタの分析」で、
# 検索条件の一致方式（部分/完全一致・範囲境界・AND/OR）の当たり先＝一覧/検索の API・
# フィルタ組み立て箇所・比較オペレータの所在・ソート/ページングの既定などを
# プロジェクト固有に補足する自由記述（error_source_hints／propagation_hints と同型）。
list_api_hints:
  - [一覧/検索の API ルート・フィルタ組み立て箇所・比較オペレータ・ソート/ページング既定などの当たり先]

# 用語集・校正ルール
glossary_path: docs/manuals/.conf/glossary.csv
proofreading_rules_path: docs/manuals/.conf/proofreading-rules.md  # 未指定時はデフォルトを使用

# 外部表示先（項目一覧の注意書き「⚠️ この項目は[表示先]に表示されます。」に使う。省略可＝無ければ注意書きを出さない）
external_display_targets:
  - [利用者向けアプリ・公開サイト など]

# 権限の語彙（「操作する前に」の前提文に使う）
roles:
  - 管理者
  - 編集者
  - 閲覧者
---

# [プロジェクト名] マニュアル設定

このファイルは `dev-manual-*` スキル群のプロジェクト固有設定です。
`dev-manual-init` で生成されます。変更時はすべてのマニュアル生成で即時反映されます。

## システムの概要

[このプロジェクトがどういうシステムかを1〜3段落で記述]

## マニュアルの想定読者

[マニュアルを読む人のロール・知識レベル]

## 特記事項

[プロジェクト固有の命名規則・注意点など]
```

## 必須フィールド

| フィールド | 必須 | 初期値 |
|----------|-----|--------|
| output_dir | ○ | `docs/manuals/`（init で聞く。設定ファイルの置き場所 `docs/manuals/.conf/` はこの値に関係なく固定） |
| code_paths | ○ | 空配列（ヒアリングで埋める） |
| page_model | ○ | 無し（init が 2 択で聞く。`one-operation` か `one-screen`。⚠️ 無いと generate が動かない。後から変えると全ページ再生成） |
| operation_types | - | 既定 10 種（`識別子: 表示名` のマップ。書けば置換＝書いたものだけ使う。`templates_dir/operations/` にある識別子は既定外でも書ける） |
| templates_dir | - | 未指定（同梱の既定テンプレートを使う） |
| faq_dir | - | 未指定（FAQ ページを作らない） |
| glossary_page | - | 未指定（用語集ページを作らない） |
| use_screen_spec | - | `true` |
| screenshot_mode | ○ | `none`（init で選択式。`webtest` を選ぶと dev-webtest の初期化が必要） |
| screenshot_dir | - | `docs/manuals/images/` |
| analysis_dir | - | 未指定（⚠️ **既定 OFF**＝指定時のみ code-analysis.md §10 の記録を出力。`output_dir` / `screenshot_dir` と同一のパスは不可） |
| glossary_path | ○ | `docs/manuals/.conf/glossary.csv` |
| error_source_hints | - | 空（§7 の当たり先補足。未指定なら汎用手順のみで抽出） |
| propagation_hints | - | 空（§8 の当たり先補足。未指定なら汎用手順のみで確認） |
| list_api_hints | - | 空（§9 の当たり先補足。未指定なら汎用手順のみで確認） |
| external_display_targets | - | 空（無ければ注意書きを出さない） |
| roles | - | `["管理者", "編集者", "閲覧者"]` |

## 用語集ファイルの初期化

`glossary_path` が存在しない場合、`dev-manual-init` が CSV の雛形を作成する:

```csv
用語,タグ,説明,読み,誤用例,公開説明,概念ページ
管理者,権限,全機能を閲覧・編集できる権限を持つユーザー,かんりしゃ,アドミン;admin;管理人,,
編集者,権限,一部の設定以外の各種データを登録・編集・参照できる権限を持つユーザー,へんしゅうしゃ,エディタ;編集権限者;編集権限ユーザー,,
閲覧者,権限,データを閲覧のみできる権限を持つユーザー,えつらんしゃ,ビューア;閲覧権限者;閲覧のみユーザー,,
```

プロジェクト固有の用語はヒアリングで追加する。あとから `dev-manual-glossary` で収集・育成することもできる。

### CSV カラム仕様

| カラム | 必須 | 内容 |
|-------|-----|------|
| 用語 | ○ | 正式用語 |
| タグ | ○ | 分類（権限 / 画面 / 機能 など） |
| 説明 | ○ | **内部向け**の説明（執筆者・機械のため）。内部情報（裁定日・issue 番号・クラス名・表記ルール）を含んでよい |
| 読み | - | ひらがな読み（用語集ページの並び順に使う） |
| 誤用例 | - | 表記ゆれ・誤用例。校正/レビューで検出対象にする。複数はセミコロン `;` 区切り |
| 公開説明 | - | **顧客向け**の説明（です・ます調・内部情報なし）。**空なら用語集ページに出さない。⛔ `説明` で代替しない** |
| 概念ページ | - | 詳細を説明する概念ページへのリンク（用語集ページの説明に添える）。自動では埋めない |

⚠️ これ以外の列（プロジェクトが校正の拡張のために足した列など）は、知らない列として**無視して保持する**（消さない・並べ替えない）。
