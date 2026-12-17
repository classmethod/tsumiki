---
name: adr-guide
description: このリポジトリのADR(docs/adr。アーキテクチャ上の判断=HOW)を読む・追加する・引き直す・承認するときに使う。front matter の書き方、索引の再生成、承認の責任分担を定める
---

## ADRの読み方

ADRは本数が多く、全部を読むと文脈を使い切る。そのため入口は索引にする。

- 索引(`docs/adr/index.md`)は**コミットされない生成物**である。無ければ、また main を取り込んだ後は必ず、
  読む前に `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts` で生成する(ADR・仕様・躓きの索引をまとめて作る)。
- まず `docs/adr/index.md` を読み、本文は索引で名指しできたものだけを開く。
  探し物は索引の主題別逆引きから引き、`grep -r docs/adr` の結果を片端から開くことはしない。
- ADR本文だけでは「今日どうなっているか」は判断できない
  (このリポジトリの「本文を1バイトも書き換えない」という作法の結果であって、書き漏らしではない)。
  各ADRの先頭にある front matter の `status` / `superseded_by` / `amended_by` が、置き換え・引き直しの有無を知る唯一の入口である。
- `status: amended` のADRを根拠にするときは、**`amended_by` のADRも必ず読む。** 本体は有効だが一部が今日の正ではない。
- `status: rejected` の行に「のち…が覆した」が付いていたら、**それを「できない」の根拠にしてはいけない。**
- `from:` はそのADRが誰の要求・決定から生まれたかを示す(`user` / `ai`)。`user` の場合はADRの打ち消し・引き直しに事前にユーザの決定が必要。`ai` の場合は整合性が取れていれば良い
- front matter は「どれを読むべきか」の案内であって、決定内容の正ではない。決定内容の正は本文と、引き直した側の本文。

## ADRを足すとき・引き直すとき

- ADRは該当プロジェクトのHOWの方針になる「アーキテクチャに関する判断」を記録する。要件・仕様については `tsumiki2:spec-guide` skill を利用する
- 新しいADRの ID は `YYYYMMDD-slug` にする(日付は作成日、slug は英小文字・数字をハイフンでつないだ40文字以内の短い名前。例 `20261031-cache-policy`)。
  ファイルは `docs/adr/<ID>.md`、front matter は `adr: 20261031-cache-policy`。**「次の番号」を取らない**(複数人が並行して足しても衝突しないため)。
  同じ日に同じ slug があれば slug を変える(ID の重複は検査で赤になる)。
- 旧形式(整数番号の `NNNN-題.md`、`adr: 12`)の既存ADRはそのまま有効で、参照もそのまま書いてよい。改番しない。
- 新しいADRには front matter を必ず書く(形は `sample/20261031-cache-policy.md` に倣う。`sample/0000-repo-layout.md` は旧形式の見本)。
- ユーザの要求で既存ADRを変えるときは、一部の変更でも新しいADR(`from: user`)で丸ごと置き換える。
  新しいADRの `supersedes` に旧 ID を入れ、旧ADRは `status: superseded` にして `superseded_by` に新 ID を入れる。
  関係リストには整数と ID を混ぜて書ける(例 `supersedes: [12, 20261030-old-cache]`)。
- `amended`(一部の引き直し)を使うのは、`from: ai` のADRが引き直すときだけである。引き直された側の front matter にも `amended_by` を入れる。
- どちらの場合も参照は双方向に書く(片側だけだと検査が赤くなる)。既存ADRの本文は書き換えず、front matter だけを更新する。
- 本文は `${CLAUDE_PLUGIN_ROOT}/skills/spec/writing-style.md`(ADR・仕様に共通の書き方)に従う。要点は次のとおり。
  - 見出し(H1)の直後、Status より前に `## 概要` を置く。概要だけを読んで「何を決めたか・なぜか・どこまでが対象か」がわかるように、3〜6文で書く
  - 置き換えや引き直しの理由は、概要のあとの `## 経緯` にまとめ、冒頭に置かない
  - です・ます調で、結論を先に、1文に1つの内容を書く(WEB+DB PRESS の記事のように、人が読んで理解しやすい文にする)
  - この決まりは 2026-11-09 以降に作るADRに当てる。既存ADRの本文は書き換えない
- 書いたら、`${CLAUDE_PLUGIN_ROOT}/skills/spec/consistency-check.md` の手順で、既存の ADR・仕様(前からある物も含む)と食い違っていないかを調べ、食い違いを解消してから承認を依頼する。
  結果(突き合わせた文書・判定・解消)は承認の依頼に添える。`from: user` の文書が関わる食い違いは AskUserQuestion でユーザに確認する
- 最後に `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts` で索引を再生成して読み直す。索引は手で編集しない・コミットしない。
- 検査は2つある。
  - `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` … 実 `docs/` の検査(front matter のキーと値域、ファイル名と ID の一致、ID の重複、参照の実在と双方向)。
    ADR の分は `adr/check.ts` が行い、結果を JSON で出す。
  - `mise exec -- bun test ${CLAUDE_PLUGIN_ROOT}/skills` … 道具そのもののテスト。見本(`sample/`)と合成データだけを使い、実 `docs/` は読まない。
- ADRの提案は全てのモデルが実施して良い
- AIが作成したADRに対する変更は必要に応じて実施して良い

## ADRの承認
- ADRの承認は承認のために起動したサブエージェントのFableの責任で実施する（情報の収集などはサブエージェントで他のモデルに任せる）
- ユーザの要件を変更するADRはユーザの明確な指示が必要
- ユーザ要望ではないaiが作成したADRはFableが承認する
- 承認する Fable は、書いた人の矛盾の確認を信じず、`${CLAUDE_PLUGIN_ROOT}/skills/spec/consistency-check.md` の手順で既存の ADR・仕様と自分で突き合わせ直す。
  未解消の食い違いが残っていれば承認しない。ユーザの判断が要る食い違いは「ユーザの判断が要る」と返し、メインのセッションが AskUserQuestion で確認してから、承認をやり直す
- 承認では内容に加えて書き方も確かめる。2026-11-09 以降のADRで、概要が単独で理解できない、または `writing-style.md` の文体に従っていないときは、直してから承認する
