# tsumiki2

Claude Code 用のプラグインです。計画→TDD 実装→統合精査の開発フロー、ADR・仕様・躓きの記録、UI デザインの 3 フェーズ設計を支援します。コマンド 3 つ、スキル 5 つ、検査用の CLI 3 つを含みます。

## 前提

- [mise](https://mise.jdx.dev/)
- bun 1.4.0。利用側のリポジトリで `mise exec -- bun` が使えること(例: `mise use -g bun@1.4.0`)
- git

## インストール

marketplace(リポジトリ `classmethod/tsumiki`)から入れる場合:

```
/plugin marketplace add classmethod/tsumiki
/plugin install tsumiki2@tsumiki
```

ローカルのチェックアウトを試す場合:

```sh
claude --plugin-dir <path>/plugins/tsumiki2
```

## コマンド

| コマンド | 引数 | 説明 |
|---|---|---|
| `/tsumiki2:develop` | `[-auto] 実施したいことを可能な限り詳細に`。`-auto` を付けると計画前・実装前の OK の確認を省く | ソフトウェア開発のための汎用スキル。作業は git worktree 上で、タスクごとのブランチで行う |
| `/tsumiki2:integration-review` | `[--base ref] [--head ref] [--merge sha] [--no-fetch]` | 他の作業で main に入った内容と今回のブランチの内容が、衝突・番号の重複・意味の矛盾なく整合しているかを精査する |
| `/tsumiki2:ui-design` | デザインしたい画面やシステムの要件(世界観・ターゲット・作る画面)、または `docs/design/<ID>`(続きから) | UI を「スタイル定義 → スタイルブック → 画面適用」の 3 フェーズで、フェーズごとに承認を取りながら設計・試作する |

## スキル

| スキル | 使う場面 |
|---|---|
| `tsumiki2:adr-guide` | ADR(`docs/adr`。アーキテクチャ上の判断)を読む・追加する・引き直す・承認する |
| `tsumiki2:spec-guide` | 要件・仕様(`docs/spec`。WHY/WHAT)を読む・追加する・変更する・承認する |
| `tsumiki2:pitfall-guide` | 躓き(`docs/pitfalls`)を読む・記録する・解消済みにする・置き換える |
| `tsumiki2:integration-review-guide` | PR 作成後やマージ直前に、main 側との整合を精査する(`/tsumiki2:integration-review` の手順) |
| `tsumiki2:ui-design-guide` | `/tsumiki2:ui-design` の実行、または UI を 3 フェーズで設計・試作する |

## 利用側リポジトリに作られる・読まれるもの

スキルの記述から読み取れる範囲です。

| パス | 内容 |
|---|---|
| `docs/adr/` | ADR。1 件 1 ファイル `docs/adr/<ID>.md`。ID は `YYYYMMDD-slug` |
| `docs/spec/` | 仕様。種別ごとのディレクトリ(`docs/spec/<種別>/<種別>-<ID>.md`)。種別ごとの `index.md` と、入口の `docs/spec/index.md` |
| `docs/pitfalls/` | 躓き。1 件 1 ファイル `docs/pitfalls/pitfall-<ID>.md`。ID は `YYYYMMDD-slug` |
| `docs/design/<ID>/` | `/tsumiki2:ui-design` の成果物。`README.md`、`tokens.css` など。ID は `YYYYMMDD-slug` |
| `docs/plan/` | 計画(`/tsumiki2:develop` の記述による) |
| `.claude/worktrees/` | `/tsumiki2:develop` と `/tsumiki2:ui-design` が作業用の git worktree を置く場所 |

`docs/adr/index.md`、`docs/spec/` 配下の各 `index.md`、`docs/pitfalls/index.md` は front matter から生成する索引です。手で編集せず、コミットしません。利用側リポジトリの `.gitignore` に次を追加してください(プラグインは追加しません)。

```gitignore
docs/adr/index.md
docs/spec/**/index.md
docs/pitfalls/index.md
```

索引の再生成は次のコマンドで行います。`${CLAUDE_PLUGIN_ROOT}` はプラグインのインストール先を指します。

```sh
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/index.ts
```

実データの整合(front matter のキーと値域、ファイル名と ID の一致、ID の重複、参照の実在と双方向)の検査は次のコマンドです。

```sh
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/docs/check.ts
```

main を取り込んだ後は索引を作り直してください。

## ui-design の画面写し(shot)の準備

`/tsumiki2:ui-design` の `shot` は Playwright を使います。`playwright` を読めないときは、次の 2 つで依存とブラウザを入れます。利用側のリポジトリには何も入らず、プラグインのディレクトリに入ります。

```sh
mise exec -- bun install --cwd ${CLAUDE_PLUGIN_ROOT}/tools/design-lint
mise exec -- bun ${CLAUDE_PLUGIN_ROOT}/tools/design-lint/node_modules/playwright/cli.js install chromium
```

プラグインを更新すると `${CLAUDE_PLUGIN_ROOT}` が別のキャッシュに変わるため、更新のたびに入れ直してください。

## 開発者向け

プラグインのルートで次を実行すると、プラグイン自身のテスト(skills と tools)が走ります。

```sh
mise run test
```

これは `mise.toml` の `bun test ./skills ./tools` を実行します。

## ライセンス

MIT
