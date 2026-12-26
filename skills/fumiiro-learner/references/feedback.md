# 記録例

outcome はそのまま採用なら accepted、修正して採用なら edited、不採用なら rejected。variant は比較する作成方法の短い識別子。併用した外部スキルだけを列挙する。未使用なら --skills は省略する。

```sh
fumiiro feedback --project writing --purpose blog --skills yomiyasu,suiko draft-42 codex edited
fumiiro report --project writing
fumiiro prefer --project writing chosen.md rejected.md
fumiiro train --project writing
```

各コマンドは独立した操作。採否の記録だけを依頼された場合に prefer や train を実行しない。
