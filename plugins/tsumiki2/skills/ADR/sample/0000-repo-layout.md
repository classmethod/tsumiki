---
adr: 0
title: リポジトリ構成
status: accepted
superseded_by: []
amended_by: []
supersedes: []
topic: [meta]
summary: リポジトリを単一パッケージにし、ソース・文書・道具の置き場をトップレベルのディレクトリで分ける
from: user
---
# ADR-0000: リポジトリ構成

## 概要

リポジトリを1つのパッケージとして管理し、ソース・文書・道具をトップレベルのディレクトリで分けることにします。
パッケージを分けると、依存関係の管理と配布の手間が増えます。いまの規模では、その手間に見合う利点がありません。
対象はリポジトリ直下のディレクトリの分け方です。各ディレクトリの中の構成は、それぞれの ADR で決めます。

(このファイルは旧形式 = 整数番号・`NNNN-題.md` の見本です。新しい ADR は `20261031-cache-policy.md` の形で作ります。)

## Status

Accepted (2026-07-18)

## Context


## Decision


## Consequences

