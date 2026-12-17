# tools/integration-review

`tsumiki2:integration-review-guide` skill(`${CLAUDE_PLUGIN_ROOT}/skills/integration-review/SKILL.md`、入口は `/tsumiki2:integration-review`)の機械処理を行う TypeScript CLI。bun で直接動かし、外部依存と package.json は持たない。

base 側(他の作業で main に入った側)と head 側(今回のブランチ)を merge-base から比べ、テキスト衝突・文書の検査エラー・二重の置き換え・意味の精査候補・コードの重なりを JSON で返す。**元のリポジトリの作業ツリー・ブランチ・index は変えない**。既定で base のリモート追跡ブランチ(`refs/remotes/<remote>/<branch>`)だけを `git fetch` で更新してから比べ、fetch に失敗したら古い base のまま進めずに止まる(`--no-fetch` で省ける)(木の中身は `git archive` で一時ディレクトリへ書き出して読み、試しマージは一時 worktree で行い、終われば `git worktree remove --force` と `git worktree prune` で消す。hooks は動かさない)。

## CLI

```
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/integration-review/cli.ts scan [--base <ref>] [--head <ref>] [--merge <sha>] [--repo <path>] [--no-fetch]
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/integration-review/cli.ts context --out <dir> [--base <ref>] [--head <ref>] [--merge <sha>] [--repo <path>] [--no-fetch] [--max-diff-bytes N]
```

結果は JSON で stdout、失敗は `{ok:false,error}` と exit 1。

| フラグ | 意味 |
|---|---|
| `--base <ref>` | 既定は `git remote` が空でなければ `origin/main`、空なら `main` |
| `--head <ref>` | 既定は `HEAD` |
| `--merge <sha>` | マージコミットの第 1 親を base、第 2 親を head とみなす。文書の検査はマージコミットの木に対して行う(`docCheck: "merge-commit"`)。`--base` / `--head` と併用不可 |
| `--repo <path>` | 対象のリポジトリ(既定はカレントディレクトリ) |
| `--no-fetch` | base を fetch しない(既定は fetch する)。結果の `warnings` に古いかもしれない旨が付く |
| `--out <dir>` | `context` の出力先(必須。空でないディレクトリは拒否) |
| `--max-diff-bytes N` | `context` で docs 以外の diff 本体を書く上限(既定 200000)。超えたら stat のみ |

### scan の出力

| キー | 中身 |
|---|---|
| `base` / `head` / `baseSha` / `headSha` / `mergeBase` / `merge` | 比べた ref と SHA |
| `fetch` | base の取得状況。`{remote, branch, before, after}` / `no-remote` / `not-needed`(`--merge`)/ `not-applicable`(SHA・タグ・追跡の無いブランチ)/ `skipped`(`--no-fetch`) |
| `warnings` | `--no-fetch` で比べた、ローカルの base がリモート追跡ブランチより遅れている、作業ツリーに未コミットの変更がある |
| `textConflicts` | 試しマージ(`git merge --no-commit --no-ff`)で衝突したファイル |
| `docCheck` | `trial-merge` / `merge-commit` / `skipped-conflicts`(衝突があるので文書の検査をしていない) |
| `docErrors` | `{dir, error, alsoInBase}`。ADR・仕様・躓きの検査(各 skill の `check.ts` の関数)のエラー。`alsoInBase` は base の木にも同じエラーがあるか |
| `bothModified` | 両側が変更した `docs/` のパス |
| `doubleSupersede` | 両側が同じ文書を superseded / amended にした(`{kind, id, file, mergeBase, base, head}`、各側は `{status, superseded_by, amended_by}`) |
| `reviewPairs` | 意味の精査候補 `{reason, detail, topics, head, base}`。各側は `{kind, id, file, title, status, summary, topic}`。reason は `topic-overlap` / `ref-retired-by-base` / `ref-retired-by-head` |
| `codeOverlap` | docs 以外の重なり。`{type:"same-file", path}` と `{type:"same-dir", dir, base, head}`(dir は上 2 階層。ルート直下のファイルは同じファイルのときだけ) |
| `changes` | `{base, head}`。merge-base からの `git diff --name-status -M` |
| `summary` | 各件数 |
| `clean` | `textConflicts`・`docErrors`・`doubleSupersede` が空なら true |

精査候補の組は、head 側と base 側で追加・変更された文書のうち、同じ系統(ADR / 仕様 / 躓き)か ADR⇔仕様で topic が 1 語以上重なるもの、または一方が参照(関係リスト、本文の `docs/...md` や相対リンク)する文書を他方が superseded / rejected / amended にしたもの。

### context の出力

`<dir>/README.md`(サブエージェント向けの入口)、`scan.json`、`pairs/NN-<reason>/{head.md,base.md,pair.json}`、`diff/{base,head}.stat` と `diff/{base,head}.diff`(上限以下のとき)。返す JSON は scan の結果に `out` と `diff`(`full` / `stat-only`)を足したもの。

## モジュール

| ファイル | 役割 |
|---|---|
| `git.ts` | git の呼び出し(ref の解決、変更の一覧、木の書き出し、一時 worktree での試しマージ) |
| `docs.ts` | 3 種の文書の読み込みと検査(各 skill の `check.ts` を使う)、本文のリンクの抽出 |
| `scan.ts` | scan の本体(二重の置き換え、精査候補、コードの重なり) |
| `context.ts` | 材料の書き出し |
| `cli.ts` | 入口(`SUBCOMMANDS`、`FLAGS`) |
| `testkit.ts` | テスト用の一時 git リポジトリ(合成データのみ) |

## テスト

```
mise exec -- bun test ${CLAUDE_PLUGIN_ROOT}/tools/integration-review
```

一時ディレクトリに合成データだけの git リポジトリを作って検査する。実 `docs/` は読まない。
