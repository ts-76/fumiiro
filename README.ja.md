# Fumiiro（文色）

プレーンテキストやMarkdownを自分のCloudflare Workerへ送り、文体のレビューや校正を依頼するツールです。ローカルにはNode.jsを用意します。

## 構成を選ぶ

Studio、選好学習、検索を利用する場合は「プロジェクトごとに参考文を使う」の設定を使用します。認証トークンは共有者全員が全プロジェクトを読み書きできるため、個人または同一の信頼範囲内で使用してください。

## 校正APIだけを使う場合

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

`packages/fumiiro` で `wrangler.library.example.jsonc` を `wrangler.library.jsonc` にコピーし、各リソース名とD1のIDを設定します。対象DBと復元点を確認し、`migrations/0001_library.sql` と `migrations/0002_feedback.sql` で文書・検索対象・文体・選好を管理するテーブルを作成します。以後のデプロイとトークン設定では `wrangler.library.jsonc` を指定してください。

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

## Studio

WorkerのルートURLを開き、FUMIIRO_TOKENを入力します。トークンはブラウザのメモリに保持します。切断またはページの再読み込みで接続を終了します。

1. 上部のプロジェクト欄に英数字、ハイフン、下線で名前を入力し、フォーカスを外します。新規の場合は「文体と学習」で方針を保存します。
2. 「参考文」で参照を許可したファイルを選び、検索対象を入れ替えます。反映後、検索で確認します。
3. 「推敲」でレビューや校正を実行します。どちらを残すか本人が決めたときだけ、採用ボタンでペアを記録します。誤字や事実の訂正を文体の好みとして記録しないようにしてください。
4. 「文体と学習」で学習を実行します。「推敲」で候補の順位を確認し、「履歴」で直近25件の選択と10回の学習結果を確認できます。

### CLIでの操作例

```sh
cd packages/fumiiro
node cli.mjs projects
node cli.mjs configure --project team '結論から書き、文末は丁寧にする'
node cli.mjs prefer --project team chosen.txt rejected.txt '説明が簡潔'
node cli.mjs train --project team
node cli.mjs rank --project team a.txt b.txt
node cli.mjs profile --project team
node cli.mjs history --project team
node cli.mjs documents-list --project team
```

学習対象はD1に保存された直近1,000件の選択です。文・段落の長さ、敬体、感嘆符、読点、箇条書き、一人称、疑問文の8特徴の差から、Worker内でペア比較のロジスティック回帰を学習します。特徴差のないペアは除き、同一の選択は重複登録しません。モデルはプロジェクトごとに保存し、最新版を候補の順位付けと校正・レビュー時の文体指示に使います。Workers AIの基盤モデルの重みは変更しません。

スコアは候補間の相対値です。10件以上の有効なペアがあると直近2割を取り分けて一致数と同点数を測り、最後に全件で学習します。少数例から得た重みは参考程度にしてください。事実関係や原稿の意味が保たれたかは別途確認が必要です。

## Remote MCP

接続先はWorkerのオリジンに `/mcp` を付けたURLです。Streamable HTTPのステートレスなJSON応答に対応します。認証はBearerトークンです。Codexの設定例は以下です。

```toml
[mcp_servers.fumiiro]
url = "https://your-worker.example.org/mcp"
bearer_token_env_var = "FUMIIRO_TOKEN"
```

参照・推論用ツールは `projects`、`profile`、`search`、`review`、`rewrite`、`history`、`rank` です。`prefer` は本人が選んだ2つの文章を記録し、`train` は学習を実行します。外部処理を許可した文章だけを渡してください。採用・不採用の本文と理由はD1に保存されます。

旧環境については[従来の資料](LEGACY.ja.md)と[ローカル学習の手順](runtimes/README.ja.md)を参照してください。
