# Fumiiro（文色）

技術記事のMarkdownを自分のCloudflare Workerへ送り、文体のレビューや校正を依頼するツールです。ローカルにはNode.jsを用意します。

## Workerの準備

```sh
wrangler deploy --config packages/fumiiro/wrangler.jsonc
wrangler secret put FUMIIRO_TOKEN --config packages/fumiiro/wrangler.jsonc
```

十分な長さのランダムなトークンを設定してください。未設定のWorkerは原稿を受け付けません。手元では同じトークンをシークレット管理ツールから `FUMIIRO_TOKEN` に渡し、WorkerのHTTPS URLを `FUMIIRO_ENDPOINT` に設定します。

## 原稿を確認する

```sh
node packages/fumiiro/cli.mjs review draft.md
node packages/fumiiro/cli.mjs rewrite draft.md > revised.md
diff -u draft.md revised.md
```

標準入力にも対応しています。原稿は1回あたりUTF-16で16,000コード単位までです。長い記事は見出しごとに分け、校正後の数値、否定、コード、URLを必ず原稿と照合してください。

送信した本文はWorkers AIで処理され、利用料が発生する場合があります。既定モデルは [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/) です。現時点ではプロンプトによる校正に対応します。

## 今後の構成

このモノレポに、R2での原稿管理、Workers AIとVectorizeによる事例検索、D1への採否の記録、選好モデルの学習を集約する予定です。記事リポジトリからはCLIまたはAPIを利用します。

旧環境の再現には[従来の資料](LEGACY.ja.md)と[ローカル学習の手順](runtimes/README.ja.md)を参照してください。
