# Fumiiro の導入と更新

[README](../README.ja.md) · [使い方](usage.ja.md) · [English](deployment.md)

Git で更新する場合は Workers Builds、Access やストレージの作成も自動化する場合は CLI を使います。既存のリソースを指定する場合は[手動ビルド](#手動ビルド)に進んでください。

## Workers Builds でデプロイする

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ts-76/fumiiro)

ボタンから自分の Git アカウントへリポジトリをコピーし、Workers Builds と連携します。セットアップではリポジトリのルートを指定し、Node.js 24、ビルドコマンド `npx cf build`、デプロイコマンド `npx cf deploy --prebuilt` を使います。D1 と R2 は初回デプロイ時の自動作成を利用します。Workers AI の利用やストレージに料金がかかる場合があります。

1. Worker のホスト全体を Cloudflare Access で保護し、本人だけに許可します。Workers Builds の**ビルド変数**に `CF_ACCESS_TEAM_DOMAIN` と `CF_ACCESS_AUD` を設定します。未設定の間、API は認証を拒否します。
2. 参考文検索と Studio を使う場合は、Vectorize で専用のインデックス（1024 次元、cosine）を作成し、ビルド変数 `FUMIIRO_VECTORIZE_INDEX` に名前を設定します。変数を変更したら再ビルドします。
3. 作成された D1 の UUID と復元点を確認します。コピー先のルートで `pnpm install --frozen-lockfile`、`pnpm exec cf auth login` を実行し、対象の `CLOUDFLARE_ACCOUNT_ID` を指定して `pnpm exec cf d1 migrations apply "$D1_DATABASE_ID" --dir packages/fumiiro/migrations` を実行します。`D1_DATABASE_ID` に UUID を設定してください。新しいマイグレーションを取り込んだときも同じコマンドを使います。
4. 未ログインのブラウザで Access への転送を確認してから `fumiiro login https://YOUR-WORKER` で接続します。更新はコピー先の Git と Workers Builds で管理します。`fumiiro upgrade` は CLI で作成した環境専用です。

[Deploy to Cloudflare の仕様](https://developers.cloudflare.com/workers/platform/deploy-buttons/)により、ボタン経由では package.json のデプロイスクリプトが実行されません。Access、Vectorize、D1 のテーブル作成もまとめて自動化する場合は、CLI からのセルフホストを選んでください。

## CLI からセルフホストする

Node.js 24 以降、[Cloudflare CLI](https://developers.cloudflare.com/cf/)（単体でデプロイする場合は `npm install -g cf@1.4.0`）、cloudflared を使用します。CLI のみを npm 用にパッケージ化します。公開前はリポジトリのルートで次のコマンドを実行し、生成物をローカルにインストールできます。

```sh
pnpm install --frozen-lockfile
pnpm --filter fumiiro package:cli
npm install -g ./packages/fumiiro/dist/fumiiro-0.5.0.tgz
```

Cloudflare で workers.dev、R2、Zero Trust のログイン方法を設定します。`fumiiro deploy` と `fumiiro upgrade` では、対象アカウントの Workers、D1、R2、Vectorize、Workers AI、Access アプリとポリシーの管理、Zero Trust 組織の読み取りに必要な権限を持つ `CLOUDFLARE_API_TOKEN` をシークレット管理ツールから渡してください。`--account` または `CLOUDFLARE_ACCOUNT_ID` でアカウントを指定できます。指定しなければ一覧から選びます。

```sh
fumiiro deploy --dry-run
fumiiro deploy --bundle ./packages/fumiiro/dist/fumiiro-worker-0.5.0.json.gz
fumiiro login https://YOUR-WORKER
fumiiro studio
```

デプロイ時に本人のメールを指定します。Access、D1、R2、Vectorize、Workers AI のバインディングと Worker を構成します。Cloudflare の利用料金が発生する場合があります。新規環境用です。手動管理している既存の Worker は上書きしません。既存の環境を使う場合は `login` から始めてください。

### データの扱いと更新

CLI に提供者のサーバーへの中継、テレメトリー、利用状況の収集はありません。原稿・参考文・採用記録は利用者が指定した Worker で処理します。Cloudflare のサービスで処理・保管されるので、送信できる文書だけを指定してください。接続先は `FUMIIRO_ENDPOINT` が優先され、未設定時はログイン時の保存先を使います。リポジトリの設定ファイルでは変更できません。接続先とデプロイの管理情報（アカウントやリソースの識別子、本人メールを含む）は `~/.config/fumiiro/` に保存します。校正やレビューの認証には cloudflared を使用します。管理用のAPIトークンは不要です。

CLI 管理の環境は現在の OS ユーザーごとに1つです。管理情報を保管し、新版の CLI をインストールしてから `fumiiro upgrade` を実行します。既存のバインディングを照合し、未適用のマイグレーションと Worker 更新を行います。デプロイ・更新で `--bundle` を省略すると、同じバージョンの GitHub Releases から配布物を取得します。npm、GitHub、Cloudflare には通信時に通常のネットワーク情報が伝わります。

## 手動ビルド

StudioはReact 19とAstryxのNeutralテーマで構築しています。VoidでRESTとMCPのリクエストを受け、Valibotで入力を検証し、DrizzleでD1を読み書きします。

リポジトリのルートで以下を実行します。VoidでAPIとStudioをまとめてビルドします。どちらの構成でもデプロイ前にビルドが必要です。

```sh
pnpm install --frozen-lockfile
pnpm --filter fumiiro build
```

## 構成を選ぶ

Studio、選好学習、検索を利用する場合は[Studio と参考文検索を使う場合](#studio-と参考文検索を使う場合)の設定を使用します。Cloudflare Accessで許可した全員が全プロジェクトを読み書きできるため、個人または同一の信頼範囲内で使用してください。

## Cloudflare Access の設定

1. Zero Trust のAccessでセルフホスト型アプリケーションを作り、Workerのホスト全体を保護します。パスは指定せず、Studio、静的ファイル、`/v1/*`、`/mcp` を対象にします。利用者本人のメールとログイン方法をAllowポリシーで指定します。
2. 手動デプロイは `pnpm --filter fumiiro exec cf auth login` または `CLOUDFLARE_API_TOKEN` で認証し、`CLOUDFLARE_ACCOUNT_ID` で対象アカウントを指定します。構成ごとのローカル設定の `CF_ACCESS_TEAM_DOMAIN` にチームドメイン（例 `example.cloudflareaccess.com`）、`CF_ACCESS_AUD` にそのアプリケーションのAUDを設定します。Workerは署名・発行者・AUD・有効期限を検証します。別ホストを有効にする場合もAccessで保護してください。
3. デプロイ後、未ログインのブラウザでルートがAccessに転送されることを確認します。以前の共有トークンは使用できません。移行後は旧シークレットを廃止してください。

## 校正APIだけを使う場合

`packages/fumiiro` で `cloudflare.basic.example.json` を `cloudflare.basic.local.json` にコピーし、Worker名とAccessの設定を記入します。

```sh
pnpm --filter fumiiro deploy:basic
```

CLIは `FUMIIRO_ENDPOINT` にWorkerのHTTPSオリジンを設定し、`cloudflared access login "$FUMIIRO_ENDPOINT"` でログインします。セッションの期限が切れたら再ログインします。自動処理用にはAccessで対象を限定したService Authポリシーを別途作り、`CF_ACCESS_CLIENT_ID` と `CF_ACCESS_CLIENT_SECRET` をシークレット管理ツールから渡せます。

## Studio と参考文検索を使う場合

Cloudflareに非公開R2バケット（DOCUMENTS）、D1データベース（DB）、1024次元のcosine検索用Vectorizeインデックス（INDEX）を用意します。利用料が発生する場合があります。

`packages/fumiiro` で `cloudflare.library.example.json` を `cloudflare.library.local.json` にコピーし、各リソース名とD1のIDを設定します。対象DBと復元点を確認し、`migrations/0001_library.sql`、`0002_feedback.sql`、`0003_decisions.sql`、`0004_writing.sql`、`0005_outcome_skills.sql` で文書・検索対象・文体・選好を管理するテーブルを作成します。Access設定も `cloudflare.library.local.json` に保存します。ビルド後、リポジトリのルートから次のコマンドで設定と配信用ファイルをまとめてデプロイします。

```sh
# D1_DATABASE_ID には設定ファイルの database.id と同じ UUID を指定します
pnpm --filter fumiiro exec cf d1 migrations apply "$D1_DATABASE_ID" --dir migrations
pnpm --filter fumiiro deploy:library
```
