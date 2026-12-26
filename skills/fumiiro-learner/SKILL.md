---
name: fumiiro-learner
description: 本人が明示した原稿の採否や修正ペアを Fumiiro に記録する依頼、または選好モデルの再学習依頼に使う。
---

# 選択を記録する

保存・学習はそれぞれ依頼された範囲で行う。オフライン指定時や採否が不明なときは送信しない。AI の推薦や点数を本人の選択として保存しない。

- 採否の記録は MCP の feedback を使う。project、purpose、eventId、variant、outcome と実際に併用した skills を渡す。本文を含めない。再送時は同じ ID と内容を使い、競合時は止める。
- 比較した両方の原稿を保存する許可がある場合のみ prefer に project、採用文 chosen、不採用文 rejected を渡す。両方の本文が D1 に残る。
- 再学習には train と project を使う。feedback は集計用で学習ペアにはならない。集計結果は report で確認する。
- MCP が使えない場合や採否の値は [記録例](references/feedback.md) を参照する。
