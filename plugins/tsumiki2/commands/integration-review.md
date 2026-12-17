---
description: 他の作業で main に入った内容と今回のブランチの内容が、衝突・番号の重複・意味の矛盾なく整合しているかを精査する
argument-hint: [--base ref] [--head ref] [--merge sha] [--no-fetch]
---

統合の精査を実行する。引数: `$ARGUMENTS`

1. 引数から `--base <ref>`・`--head <ref>`・`--merge <sha>` を読む。どれも無ければ既定(base はリモートがあれば `origin/main`、無ければ `main`。head は `HEAD`)で行う。`--merge` は取り込み後の確認で、`--base` / `--head` と併用しない。base は既定で fetch してから比べる。`--no-fetch` は利用者が引数で明示したときだけ渡す。
2. Skill ツールで `tsumiki2:integration-review-guide` skill を読み込み、その手順(索引の生成、scan、機械的な問題の表、サブエージェントによる意味の判定、レポートと保存先の確認)に最初から最後まで従う。手順はこのファイルに書き写さず、skill を正とする。
3. テキスト衝突の解消や文書・コードの修正は行わない。PR への投稿は利用者が選んだときだけ行う。
