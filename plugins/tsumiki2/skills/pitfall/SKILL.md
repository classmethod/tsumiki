---
name: pitfall-guide
description: このリポジトリで踏みやすい躓き(docs/pitfalls)を読む・記録する・解消済みにする・置き換えるときに使う。詰まったときの最初の入口。ファイル構成、front matter、索引の再生成を定める
---

# 躓きの記録

このリポジトリで一度踏んだ躓きを、次に踏む人(と AI)が数分で引き当てられるように残す。
記録は `docs/pitfalls/pitfall-<ID>.md` に **1件1ファイル**で置く。ADR や仕様と違い、**承認は要らない**。形はテストが守る。

# 読み方(詰まったとき)

0. 索引(`docs/pitfalls/index.md`)は**コミットされない生成物**である。無ければ、また main を取り込んだ後は必ず、`mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts` で生成する
1. まず `docs/pitfalls/index.md` を開く。先頭の「有効」の表と「主題からの逆引き」だけで、今も踏みうる躓きが分かる
2. 症状や主題で当たりを付け、表で名指しできた記録だけを開く
3. 「解消済み」「置換済み」は別枠にある。読む必要はない(同じ症状なら新しい記録を探す)

# 記録の足し方

躓きを対処できたら、**その場で**書く。

1. `docs/pitfalls/pitfall-<ID>.md` を作る。ID は `YYYYMMDD-slug`(日付は作成日、slug は英小文字・数字をハイフンでつないだ40文字以内の短い名前。例 `pitfall-20261031-retry-storm.md`)。
   **「次の番号」を取らない。** 形は `sample/pitfall-20261031-retry-storm.md` に倣う(`sample/pitfall-0001.md` は旧形式の見本)。
   旧形式(`pitfall-NNNN.md`、`pitfall: 12`)の既存の記録はそのまま有効で、参照もそのまま書いてよい
2. front matter を書く。キーは次の9個で、この順に、全部書く(空でも省かない)

   | キー | 内容 |
   |---|---|
   | `pitfall` | ID(`20261031-retry-storm`。ファイル名の ID と一致させる。旧形式の記録は整数) |
   | `title` | 題。症状が分かる言い方にする |
   | `status` | `active`(今も踏みうる)/ `resolved`(根本から解消済み)/ `superseded`(別の記録に置き換わった) |
   | `superseded_by` | 置き換えた記録の ID の配列。`superseded` のときだけ1個以上、それ以外は `[]` |
   | `supersedes` | この記録が置き換えた記録の ID の配列。無ければ `[]`。整数と ID を混ぜて書ける |
   | `topic` | 主題の語を0〜3個の配列。語彙は自由(`[bun, mise]`)。逆引きに使われる |
   | `summary` | 80文字以内の1行。索引の「概要」になる |
   | `found` | 見つけた日 `YYYY-MM-DD` |
   | `resolved_by` | `resolved` のときだけ必須の、解消した手段の1行。それ以外は空文字 `""` |

3. 本文は `# 題` の下に次の見出しを置く
   - `## 症状` … 何が起きるか(エラーメッセージがあればそのまま)
   - `## 原因` … なぜ起きるか
   - `## 対処` … どうすれば抜けられるか
   - `## 教訓` … (任意)次から何に気を付けるか
   - `## 出典` … (任意)確認に使った資料のリンクなど
   - 「こう書く/こう動く」という知見メモ型の記録は、症状・原因を持たず `## 対処` に箇条書きで収めてよい
4. 索引を再生成する(下記)

# 解消・置き換え

- **根本から解消した**(例: 設定ファイルを足して二度と起きなくなった)ときは、`status: resolved` にして `resolved_by` に手段を1行で書く
- **別の記録に置き換える**ときは、新しい記録を作り、`supersedes` に旧 ID を入れる。旧記録は `status: superseded` にして `superseded_by` に新 ID を入れる。**参照は双方向に書く**
- **古い記録の本文は書き換えず、front matter だけを更新する**

# 索引

`docs/pitfalls/index.md` は front matter から生成する。**手で編集しない・コミットしない**(`.gitignore` されている)。
記録を足したり front matter を変えたり、main を取り込んだりしたら次を実行する。

```
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts
```

# 検査

- `mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts` … 実 `docs/` の検査。躓きの分は `pitfall/check.ts` が、ファイル名と ID の一致、ID の重複、キーと値域、`resolved` と `resolved_by` の整合、参照の実在と双方向を見て、結果を JSON で出す
- `mise exec -- bun test ${CLAUDE_PLUGIN_ROOT}/skills` … 道具そのもののテスト。見本(`sample/`)と合成データだけを使い、実 `docs/` は読まない(`bun test` を引数無しで走らせると 0 件になる)

本文の見出しの型までは見ていない。
