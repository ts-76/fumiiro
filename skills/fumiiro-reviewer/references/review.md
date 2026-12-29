# CLI で比較する

```sh
fumiiro review --project writing draft.md
fumiiro evaluate --project writing draft.md
fumiiro rewrite --project writing draft.md > revised.md
diff -u draft.md revised.md
```

時間切れの案内が出たら原稿を見出しごとに分けるか、`--effort low`（MCP では `effort`）を指定する。同じ条件で繰り返し再送しない。

`fumiiro models` でローカルモデル（workers-ai 以外）が設定されている場合、review と rewrite は MCP ではなく CLI で実行する。MCP は Worker のモデルを使うため、本人の設定が反映されない。設定は無断で変更しない。

出力先は原稿と別の未使用ファイルにする。学習済みの選好モデルがある場合、MCP の rank に project と candidates を渡すか、fumiiro rank --project writing draft.md revised.md を使える。
