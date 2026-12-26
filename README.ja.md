# Fumiiro（文色）

[English](README.md) · [導入と更新](docs/deployment.ja.md) · [使い方](docs/usage.ja.md)

Fumiiro は、自分の文章を参考に日本語の原稿をレビュー・校正するセルフホスト型のツールです。過去の記事や採用した修正例をプロジェクトごとに登録し、次の原稿に活かせます。

## Cloudflare にデプロイする

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ts-76/fumiiro)

ボタンからデプロイしたら、[初期設定](docs/deployment.ja.md#workers-builds-でデプロイする)に沿って Cloudflare Access と D1 を設定します。参考文検索と Studio には Vectorize も必要です。これらをまとめて設定するには [CLI からデプロイ](docs/deployment.ja.md#cli-からセルフホストする)します。

## 原稿をレビューする

Node.js 24 以上と `cloudflared` を用意し、接続先を自分の Worker の URL に置き換えてください。

```sh
npm install -g fumiiro
fumiiro login https://YOUR-WORKER
fumiiro review draft.md
fumiiro rewrite draft.md > revised.md
diff -u draft.md revised.md
```

`review` は改善案を表示し、`rewrite` は校正後の本文を出力します。原稿は自分の Worker に直接送信され、Cloudflare で処理されます。利用料が発生する場合があります。

## 目的別ガイド

- [参考文を登録する](docs/usage.ja.md#手元の文章を登録する) · [修正履歴から学ぶ](docs/usage.ja.md#git-の修正履歴から文体の学習候補を集める)
- [Studio で利用状況を確認する](docs/usage.ja.md#studio)
- [執筆スキルを使う](docs/usage.ja.md#執筆スキル) · [MCP で接続する](docs/usage.ja.md#remote-mcp)
- [開発に参加する](CONTRIBUTING.ja.md) · [MIT ライセンス](LICENSE.md)
