---
pitfall: 1
title: 日付が1日ずれて表示される
status: active
superseded_by: []
supersedes: []
topic: [date, timezone]
summary: 日付だけの文字列を Date に渡すと UTC として読まれ、時差のある環境で前日になる
found: 2026-10-18
resolved_by: ""
---
# 日付が1日ずれて表示される

旧形式(整数番号・`pitfall-NNNN.md`)の見本。新しい記録は `pitfall-20261031-retry-storm.md` の形で作る。

## 症状

`2026-10-18` と保存した日付が、画面では `2026-10-17` と表示される。

## 原因

`new Date("2026-10-18")` は日付だけの文字列を UTC の 0 時として読む。時差がマイナスの環境で現地時刻に直すと前日になる。

## 対処

日付は文字列のまま扱うか、年・月・日を分けて現地時刻で組み立てる。

## 教訓

「日付」と「時刻」を同じ型で扱わない。

## 出典

- https://developer.mozilla.org/docs/Web/JavaScript/Reference/Global_Objects/Date/Date
