# マニュアル frontmatter 仕様

生成するマニュアルファイル（md）の先頭に付与する YAML frontmatter の仕様。
差分書き込み・手作業保護・レビューの精度向上のために必須。

## 基本 frontmatter

```yaml
---
feature: [機能名（英数字・ケバブケース推奨）]
operation: [register, update]   # 英語識別子の配列。並び順＝操作小節の並び順
page_type: manual  # manual | readme | concept | faq | quickstart | pre-setup | usecase | glossary（テンプレート識別子と対応）
concept: [概念の識別子]  # page_type: concept のときだけ・必須
tags: [機能カテゴリ]
last_synced_commit: [マニュアル生成時のHEADコミットハッシュ]
source_files:
  - [コード分析で読み込んだ主要ファイルのパス]
screen_spec: [参照したscreen-specのパス（あれば）]
preserve_sections: []  # 差分書き込みで上書きしないセクション名の配列
generated_at: [生成日時 ISO8601]
skill_version: [dev-manual-generate のバージョン]
---
```

## フィールド説明

「必須」の意味＝**○ は生成時に必ず書く（write-time）**。読む側は欠落を前提に分岐する（`SKILL.md` 2-2 ③・2-4）＝既存ファイルに無いことを理由に処理を止めない。

| フィールド | 必須 | 説明 |
|----------|-----|------|
| feature | ○ | 機能識別子。英数字のケバブケースを推奨（coupon, campaign-code 等）。⚠️ **`page_type: glossary` だけは持たない**（プロジェクトで 1 ページ） |
| operation | ○（manual のみ） | **その本が受け持つ操作種別の英語識別子の配列**（`config.md` の `operation_types` のキー。既定 10 種＝`register` `search` `view` `update` `settings` `delete` `status-change` `file-import` `file-export` `other`）。**並び順＝「操作方法」節の操作小節の並び順**（業務の流れを担当者が決める）。⚠️ 表示名（「登録」など）は書かない。⚠️ 古い本の単一の文字列は 1 要素の配列として読み、表示名で書かれていれば `operation_types` のマップで識別子に解決して扱う（移行期の救済）。次の生成で識別子だけの配列に直す |
| page_type | ○ | manual / readme / concept / faq / quickstart / pre-setup / usecase / glossary / analysis のいずれか。**`analysis` 以外はテンプレート識別子と対応**（`manual` ＝骨格＋操作テンプレート、他は `templates/pages/<識別子>.md`）。`manual` が操作ページ、`analysis` は**マニュアル本体ではない**コード分析の記録（`references/code-analysis.md` §10）に付く値＝校正・レビュー・用語集収集の対象外。⚠️ **この表に無い値のファイルは校正・レビュー・用語集収集の対象外にし、1 行報告する** |
| concept | ○（concept のみ） | 概念の識別子（ハイフン区切りの英小文字）。1 機能に概念ページは複数あり得るので、これで見分ける。`SKILL.md` 4-3 |
| tags | ○ | 機能カテゴリのタグ |
| last_synced_commit | ○ | 差分更新の基準となるコミットハッシュ。**生成時に HEAD を付与する**＝既存ファイルに無ければ、その回は全文再生成モードで動き、書き込み時に付与される（`SKILL.md` 2-4） |
| source_files | - | コード分析で主に参照したファイルパスの一覧 |
| screen_spec | - | 参照した screen-spec のパス（存在時） |
| preserve_sections | - | 差分書き込みで上書きしない節名の配列（デフォルト: []）。節名は**骨格テンプレート（`templates/skeleton.md`、差し替えていればそれ）の `##` 見出し**の綴りで書く |
| generated_at | - | 生成日時（ISO8601） |
| skill_version | - | 生成に使用した dev-manual-generate のバージョン |

> ⚠️ **本表と上の基本 frontmatter は `analysis` 以外の `page_type`（マニュアル本体とページ種別ページ）の仕様。** `operation` を持つのは `manual` だけ、`concept` を持つのは `concept` だけ。
> `page_type: analysis` の記録はキー構成が異なる（`last_analyzed_at` / `worktree_dirty` を持ち、`tags` /
> `preserve_sections` を持たない）＝**その仕様の正本は `references/code-analysis.md` §10-1**。本表を analysis に当てない。

## preserve_sections の使い方

手作業で加筆・修正したセクションを差分更新で上書きしないために指定する。

例:
```yaml
preserve_sections:
  - よくある質問（FAQ）
  - 画面の説明
```

上記の場合、`## 画面の説明` の節は、モードによらず既存内容を維持する。節名は骨格テンプレートの `##` 見出しと完全に同じ綴りで書く（略記では一致しない。番号・装飾・アンカーは剥がして比べる）。⚠️ 例の 1 行目「よくある質問（FAQ）」は骨格に無い節＝**所有外なので指定しなくても残る**（テンプレートに無い節は差分書き込みが触らない）。テンプレートを差し替えたら節名も直す。

## 新しく作るファイルの名前

| ページ | ステム | 置き場 | 例 |
|---|---|---|---|
| 本体マニュアル（`page_model: one-screen`） | `<feature>` のみ | `output_dir` | `orders.md` |
| 本体マニュアル（`page_model: one-operation`） | `<feature>-<operation の英語識別子>` | `output_dir` | `orders-search.md`（1 機能に操作ごとのページができるため、`<feature>` だけでは 2 本目が衝突する） |
| ページ種別ページ（`readme` `quickstart` `pre-setup` `usecase`） | `<feature>-<page_type>` | `output_dir` | `orders-readme.md` `orders-quickstart.md` |
| FAQ（`faq`） | `<feature>-faq` | `faq_dir` | `orders-faq.md` |
| 概念ページ（`concept`） | `<feature>-concept-<concept>` | `output_dir` | `orders-concept-publish-state.md` |
| 用語集ページ（`glossary`） | 名前の規則は無い | `glossary_page` のパスそのもの | `glossary.md` |

⚠️ 名前は**新しく作るときだけ**使う。既存ファイルを探すのは frontmatter（`SKILL.md` Phase 2）＝ファイル名では探さない。既存ファイルの名前がそのまま正になる。

## 差分書き込みの流れ

1. 既存 md ファイルから frontmatter を読み取り、`last_synced_commit` と `source_files` を取得。`last_synced_commit` が無ければ全文再生成モードへ、`source_files` が無ければ 2 の diff をパス限定なしで実行（`SKILL.md` 2-4）
2. 差分更新モードでは `git diff <last_synced_commit>..HEAD -- <source_files>` で変更有無を確認し、変更が無ければ終了
3. **ページ全体を生成**する（モードによらない）
4. 既存ファイルと箱ごとに突き合わせる＝節は骨格テンプレートの節名、操作小節は `operation` 配列の順（同じ識別子は出現順）、区分は親の中の出現順、表の行は 1 列目（`SKILL.md` 4-4）
5. 差分の 4 規則で書き換える箱を決める＝生成物に無い節・小節は残す／表外の段落は残す／表の行は 1 列目で同定／制約値が変わった行だけ書き換える。`preserve_sections` の節は節全体を維持
6. 差分プレビューをユーザーに提示し、承認された箱だけを書く
7. 1 箱でも書いたら frontmatter を書き直す＝`last_synced_commit` を現在の HEAD に、`operation` に今回の識別子が無ければ末尾に足す、`source_files`・`generated_at`・`skill_version` を今回の値に。`tags`・`preserve_sections` は残す
