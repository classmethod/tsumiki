---
name: spec-guide
description: このリポジトリの要件・仕様(docs/spec。WHY/WHAT = request/model/state/function/screen/role/rule)を読む・追加する・変更する・承認するときに使う。ファイル構成、front matter、承認のルールを定める
---

# 要件全体

アプリケーションはこれらの構成の組み合わせで成り立つ
プロジェクトのWHYとWHATはここで管理する

- ユーザ要求 (request) WHY はここに書く
- データモデル (model)
- 状態遷移 (state)
- 機能 (function)
- 画面 (screen)
- 権限 (role)
- 業務ルール (rule)

# ディレクトリ

docs/spec に以下のディレクトリを作成する
- request
- model
- state
- function
- screen
- role
- rule

各構成要素は全て ID を付けた個別のファイルに記述する 例： `docs/spec/rule/rule-20261031-order-cancel.md`
- 新しい仕様の ID は `YYYYMMDD-slug`(日付は作成日、slug は英小文字・数字をハイフンでつないだ40文字以内の短い名前)。ファイルは `docs/spec/<種別>/<種別>-<ID>.md`。**「次の番号」を取らない**
- 旧形式(`docs/spec/model/model-0001.md`、整数番号)の既存の仕様はそのまま有効で、参照もそのまま書いてよい。改番しない
各構成要素から他の情報を参照するときは個別ファイルへのリンクを記述する

索引は front matter から生成する。`docs/spec/index.md` が種別ごとの索引への入口で、各ディレクトリの index.md には有効な仕様(accepted / amended)へのリンクと summary が1行ずつ載る 例： `- [ユーザ](docs/spec/model/model-0001.md) 利用者の管理をするモデル。権限管理も含む`
索引は**コミットされない生成物**であり、手で編集しない。無ければ、また main を取り込んだ後や仕様を足したり front matter を変えたりした後は、`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts` で生成する

# ファイル構造

必ずfrontmatterを付与する。形は `sample/rule/rule-20261031-order-cancel.md` に倣う(`sample/model/model-0001.md` は旧形式の見本)
- ID のキーは種別名にする(`rule: 20261031-order-cancel`、旧形式なら `model: 1`)。関係リスト(`superseded_by` / `amended_by` / `supersedes`)の ID は同じ種別の中を指し、整数と ID を混ぜて書ける
- `status` は accepted / amended(一部が引き直された)/ superseded(丸ごと置き換えられた)/ rejected(否認)
- `from` はその仕様が誰の要求・決定から生まれたかを示す(`user` / `ai`)
- `topic` は0〜3個の語、`summary` は80文字以内の1行

本文は markdown 形式で、対象の内容を十分に網羅しつつ、`writing-style.md`(ADR・仕様に共通の書き方)に従って書く。要点は次のとおり。

- 見出し(H1)の直後、本文のほかの節より前に `## 概要` を置く。概要だけを読んで「何を定めたか・なぜか・どこまでが対象か」がわかるように、3〜6文で書く
- 置き換えや引き直しの理由、取り込んだ決定は、概要のあとの `## 経緯` にまとめ、冒頭に置かない
- です・ます調で、結論を先に、1文に1つの内容を書く(WEB+DB PRESS の記事のように、人が読んで理解しやすい文にする)
- この決まりは 2026-11-09 以降に作る仕様に当てる。既存の仕様の本文は書き換えない

# 読み方

索引が無ければ(main を取り込んだ後は必ず)先に `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts` で生成する。
全体から探す場合は対象を絞りつつ、index.mdをgrepして範囲を特定してから各定義内容を確認する

# 検査

- `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` … 実 `docs/` の検査。仕様の分は `spec/check.ts` が、ファイル名と ID の一致、同じ種別の中での ID の重複、キーと値域、参照の実在と双方向を見て、結果を JSON で出す
- `mise exec -- bun test ${CLAUDE_PLUGIN_ROOT}/skills` … 道具そのもののテスト。見本(`sample/`)と合成データだけを使い、実 `docs/` は読まない

# 仕様の決定

- 新たな仕様の作成はどのタイミングで実施しても良い
- 書いたら、`consistency-check.md` の手順で、既存の ADR・仕様(前からある物も含む)と食い違っていないかを調べ、食い違いを解消してから承認を依頼する。結果(突き合わせた文書・判定・解消)は承認の依頼に添える。`from: user` の文書が関わる食い違いは AskUserQuestion でユーザに確認する
- ただし承認は独立したサブエージェントのFableが 仕様のルール に基づいた判断をして承認する
- 承認する Fable は、書いた人の矛盾の確認を信じず、`consistency-check.md` の手順で既存の ADR・仕様と自分で突き合わせ直す。未解消の食い違いが残っていれば承認しない。ユーザの判断が要る食い違いは「ユーザの判断が要る」と返し、メインのセッションが AskUserQuestion で確認してから、承認をやり直す
- 否認された仕様は無効なものとして扱う(`status: rejected`)
- ユーザの要求で既存の仕様を変えるときは、一部の変更でも新しい仕様(`from: user`)で丸ごと置き換える。新しい仕様の `supersedes` に旧 ID を入れ、旧仕様は `status: superseded` にして `superseded_by` に新 ID を入れる
- `amended`(一部の引き直し)を使うのは、`from: ai` の仕様が引き直すときだけである。引き直された側に `amended_by` を入れる
- どちらの場合も参照は双方向に書き、既存の仕様の本文は書き換えず front matter だけを更新する
- 仕様を追加・承認・変更したら索引を再生成する

## 仕様のルール

- ユーザからの新たな要件は既存の要件・仕様より優先とする
- AIが決めた仕様はFableが判断して承認する
- 承認では内容に加えて書き方も確かめる。2026-11-09 以降の仕様で、概要が単独で理解できない、または `writing-style.md` の文体に従っていないときは、直してから承認する
- ユーザの指示で作られた仕様(`from: user`)はAIが変更できない。ユーザの指示によらずAIが変更しようとした場合、その変更は否認される
- 矛盾する仕様は矛盾の解消が先行して必要、その場合に既存の仕様を変更や無効化することも出来る。ただし `from: user` の仕様が関わるときはユーザに確認する
- 変更の動作に与える影響を把握して、既存機能への影響が重大な場合は先にユーザに許可を得る

