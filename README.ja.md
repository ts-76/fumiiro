# Fumiiro（文色）

プレーンテキストやMarkdownを自分のCloudflare Workerへ送り、文体のレビューや校正を依頼するツールです。ローカルにはNode.jsを用意します。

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

## プロジェクトごとに参考文を使う

メール、議事録、手順書、記事などのUTF-8テキストを利用できます。ファイルの公開状態やフロントマターは判定しません。明示したファイルの全文が保存されるため、送信してよい文書だけを選んでください。

### 初回設定

Cloudflareに非公開R2バケット（DOCUMENTS）、D1データベース（DB）、1024次元のcosine検索用Vectorizeインデックス（INDEX）を用意します。利用料が発生する場合があります。

`packages/fumiiro` で `wrangler.library.example.jsonc` を `wrangler.library.jsonc` にコピーし、各リソース名とD1のIDを設定します。対象DBと復元点を確認し、`migrations/0001_library.sql` で文書と検索対象を管理するテーブルを作成します。以後のデプロイとトークン設定では `wrangler.library.jsonc` を指定してください。

### 同期・検索・校正

```sh
cd packages/fumiiro
node cli.mjs sync --project team --dry-run guide.md memo.txt
node cli.mjs sync --project team --replace guide.md memo.txt
node cli.mjs search --project team "定例会の案内"
node cli.mjs review --project team draft.txt
node cli.mjs rewrite --project team draft.txt > revised.txt
```

- `--dry-run` は送信せずファイル名を列挙します。`--replace` はそのプロジェクトの検索対象全体を置き換えます。ファイル名は重複できません。1回1〜1,000件、各15万UTF-16コード単位・最大256分割です。
- R2に原文を保存し、コードフェンス内を除く本文を [BGE-M3](https://developers.cloudflare.com/workers-ai/models/bge-m3/) でベクトル化します。全件の登録受付後、D1で検索対象を切り替えます。Vectorizeへの反映には時間差があります。旧版はストレージに残ります。
- 検索では先頭4,000コード単位を使い、上位40件から現行の文書を最大3件選びます。過去版が多い場合など、候補が少なくなることがあります。
- `review` と `rewrite` は参照したファイル名を標準エラーに出力します。`--project` を省略すると参考文を検索しません。
- プロジェクトは検索範囲を分けます。同じトークンで全プロジェクトにアクセスできるため、アクセス権を分ける場合はWorkerと保存先を分けてください。

## 今後の構成

本人が採用した表現や修正履歴を使う選好学習は今後の実装予定です。旧環境については[従来の資料](LEGACY.ja.md)と[ローカル学習の手順](runtimes/README.ja.md)を参照してください。
