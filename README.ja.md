# Fumiiro（文色）

プレーンテキストやMarkdownを自分のCloudflare Workerへ送り、文体のレビューや校正を依頼するツールです。ローカルにはNode.jsを用意します。

## Cloudflare にデプロイする

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ts-76/fumiiro)

ボタンから自分の Git アカウントへリポジトリをコピーし、Workers Builds と連携します。セットアップではリポジトリのルートを指定し、Node.js 24、ビルドコマンド `npx cf build`、デプロイコマンド `npx cf deploy --prebuilt` を使います。D1 と R2 は初回デプロイ時の自動作成を利用します。Workers AI の利用やストレージに料金がかかる場合があります。

1. Worker のホスト全体を Cloudflare Access で保護し、本人だけに許可します。Workers Builds の**ビルド変数**に `CF_ACCESS_TEAM_DOMAIN` と `CF_ACCESS_AUD` を設定します。未設定の間、API は認証を拒否します。
2. 参考文検索と Studio を使う場合は、Vectorize で専用のインデックス（1024 次元、cosine）を作成し、ビルド変数 `FUMIIRO_VECTORIZE_INDEX` に名前を設定します。変数を変更したら再ビルドします。
3. 作成された D1 の UUID と復元点を確認します。コピー先のルートで `pnpm install --frozen-lockfile`、`pnpm exec cf auth login` を実行し、対象の `CLOUDFLARE_ACCOUNT_ID` を指定して `pnpm exec cf d1 migrations apply "$D1_DATABASE_ID" --dir packages/fumiiro/migrations` を実行します。`D1_DATABASE_ID` に UUID を設定してください。新しいマイグレーションを取り込んだときも同じコマンドを使います。
4. 未ログインのブラウザで Access への転送を確認してから `fumiiro login https://YOUR-WORKER` で接続します。更新はコピー先の Git と Workers Builds で管理します。`fumiiro upgrade` は CLI で作成した環境専用です。

[Deploy to Cloudflare の仕様](https://developers.cloudflare.com/workers/platform/deploy-buttons/)により、ボタン経由では package.json のデプロイスクリプトが実行されません。Access、Vectorize、D1 のテーブル作成もまとめて自動化する場合は、CLI からのセルフホストを選んでください。

## 開発環境

Node.js 24 と pnpm 11 を使います。ルートで `pnpm install --frozen-lockfile` を実行し、`pnpm dev` で起動します。`pnpm check` で型チェック、単体テスト、ビルドを実行できます。[開発ガイド](CONTRIBUTING.ja.md) にディレクトリの役割と配布前の確認手順をまとめています。

## CLI からセルフホストする

Node.js 24 以降、[Cloudflare CLI](https://developers.cloudflare.com/cf/)（単体でデプロイする場合は `npm install -g cf@1.4.0`）、cloudflared を使用します。CLI のみを npm 用にパッケージ化します。公開前はリポジトリのルートで次のコマンドを実行し、生成物をローカルにインストールできます。

```sh
pnpm install --frozen-lockfile
pnpm --filter fumiiro package:cli
npm install -g ./packages/fumiiro/dist/fumiiro-0.3.0.tgz
```

Cloudflare で workers.dev、R2、Zero Trust のログイン方法を設定します。`fumiiro deploy` と `fumiiro upgrade` では、対象アカウントの Workers、D1、R2、Vectorize、Workers AI、Access アプリとポリシーの管理、Zero Trust 組織の読み取りに必要な権限を持つ `CLOUDFLARE_API_TOKEN` をシークレット管理ツールから渡してください。`--account` または `CLOUDFLARE_ACCOUNT_ID` でアカウントを指定できます。指定しなければ一覧から選びます。

```sh
fumiiro deploy --dry-run
fumiiro deploy --bundle ./packages/fumiiro/dist/fumiiro-worker-0.3.0.json.gz
fumiiro login https://YOUR-WORKER
fumiiro studio
```

デプロイ時に本人のメールを指定します。Access、D1、R2、Vectorize、Workers AI のバインディングと Worker を構成します。Cloudflare の利用料金が発生する場合があります。新規環境用です。手動管理している既存の Worker は上書きしません。既存の環境を使う場合は `login` から始めてください。

### 手元の文章を登録する

対象リポジトリのルートで実行します。初期設定はローカルだけで完結し、Studio 側には最初の同期後にプロジェクトが表示されます。

```sh
fumiiro init --project my-writing --folder articles --published-only
fumiiro sync --dry-run
fumiiro sync
fumiiro status
fumiiro review draft.md
fumiiro rewrite draft.md
fumiiro train
```

- `fumiiro.jsonc` にプロジェクト名と `sources` を保存します。`include` と `exclude` は相対パターンです。対象拡張子は .md、.markdown、.txt です。`frontmatter` は項目ごとの完全一致です。全件対象にする場合はフィルターを削除してください。
- `--published-only` は YAML の `published: true` を確認し、`published_at` がある原稿を除外します。実際の公開状態は照会しません。ファイルを直接指定すると設定のフィルターは適用されません。
- 通常の同期では同名ファイルの追加・更新だけを行います。送信前に宛先と差分を確認してください。`--yes` で確認を省略できます。ファイルを直接指定した `--replace` は従来どおり即時に実行します。ローカルで非公開に変更した場合も以前の登録は残るので、対象を確認してから `fumiiro sync --replace --dry-run` と `fumiiro sync --replace` で検索対象を入れ替えてください。保存済みの旧版は残ります。
- Git フックは明示的に導入した場合だけ動きます。修正候補はローカルに保存し、承認後に `revisions send` を実行したものだけ送信します。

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

Studio、選好学習、検索を利用する場合は「プロジェクトごとに参考文を使う」の設定を使用します。Cloudflare Accessで許可した全員が全プロジェクトを読み書きできるため、個人または同一の信頼範囲内で使用してください。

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

## 原稿を確認する

```sh
node packages/fumiiro/src/cli/index.ts review draft.md
node packages/fumiiro/src/cli/index.ts rewrite draft.md > revised.md
diff -u draft.md revised.md
```

標準入力にも対応しています。原稿は1回あたりUTF-16で16,000コード単位までです。長い記事は見出しごとに分け、校正後の数値、否定、コード、URLを必ず原稿と照合してください。

送信した本文はWorkers AIで処理され、利用料が発生する場合があります。既定モデルは [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/) です。現時点ではプロンプトによる校正に対応します。

## プロジェクトごとに参考文を使う

メール、議事録、手順書、記事などのUTF-8テキストを利用できます。ファイルの公開状態やフロントマターは判定しません。明示したファイルの全文が保存されるため、送信してよい文書だけを選んでください。

### 初回設定

Cloudflareに非公開R2バケット（DOCUMENTS）、D1データベース（DB）、1024次元のcosine検索用Vectorizeインデックス（INDEX）を用意します。利用料が発生する場合があります。

`packages/fumiiro` で `cloudflare.library.example.json` を `cloudflare.library.local.json` にコピーし、各リソース名とD1のIDを設定します。対象DBと復元点を確認し、`migrations/0001_library.sql`、`0002_feedback.sql`、`0003_decisions.sql`、`0004_writing.sql`、`0005_outcome_skills.sql` で文書・検索対象・文体・選好を管理するテーブルを作成します。Access設定も `cloudflare.library.local.json` に保存します。ビルド後、リポジトリのルートから次のコマンドで設定と配信用ファイルをまとめてデプロイします。

```sh
# D1_DATABASE_ID には設定ファイルの database.id と同じ UUID を指定します
pnpm --filter fumiiro exec cf d1 migrations apply "$D1_DATABASE_ID" --dir migrations
pnpm --filter fumiiro deploy:library
```

### 同期・検索・校正

```sh
cd packages/fumiiro
node src/cli/index.ts sync --project team --dry-run guide.md memo.txt
node src/cli/index.ts sync --project team --replace guide.md memo.txt
node src/cli/index.ts search --project team "定例会の案内"
node src/cli/index.ts review --project team draft.txt
node src/cli/index.ts rewrite --project team draft.txt > revised.txt
```

- `--dry-run` は送信せずファイル名を列挙します。`--replace` はそのプロジェクトの検索対象全体を置き換えます。ファイル名は重複できません。1回1〜1,000件、各15万UTF-16コード単位・最大256分割です。
- R2に原文を保存し、コードフェンス内を除く本文を [BGE-M3](https://developers.cloudflare.com/workers-ai/models/bge-m3/) でベクトル化します。全件の登録受付後、D1で検索対象を切り替えます。Vectorizeへの反映には時間差があります。旧版はストレージに残ります。
- 検索では先頭4,000コード単位を使い、上位40件から現行の文書を最大3件選びます。過去版が多い場合など、候補が少なくなることがあります。
- `review` と `rewrite` は参照したファイル名を標準エラーに出力します。`--project` を省略すると参考文を検索しません。
- プロジェクトは検索範囲を分けます。Accessの許可ユーザーは全プロジェクトにアクセスできるため、アクセス権を分ける場合はWorkerと保存先を分けてください。

## Clef で修正例を活用する

0.3.0 では新しい Worker と D1 の `0005_outcome_skills.sql` までの適用 が必要です。CLI 管理の環境では対応する配布物で `fumiiro upgrade` を実行します。手動管理の環境では先に D1 のマイグレーションを適用します。既存の採用履歴は自動送信・一括分類されません。Workers AI の推論と Vectorize の読み書きには料金が発生する場合があります。

### 原稿の評価と校正

プロジェクトのルートで実行します。別の場所では `--project NAME` でプロジェクトを指定してください。

```sh
fumiiro evaluate draft.md
fumiiro cases draft.md
fumiiro polish draft.md
```

- `evaluate` は Clef 2 で明瞭さ、簡潔さ、自然さを評価します。参考文・方針・修正例・学習済みの傾向のいずれかがある場合だけ文体の一致度も含めます。各判定確率の平均を100段階に換算するため、正答率や本人の採用確率を表すものではありません。`preference` は8特徴の相対スコアです。
- `cases` は近い修正例を最大3件返します。修正前の文を BGE-M3 でベクトル化し、プロジェクト別の名前空間で検索します。`review` と `rewrite` も参考文書に加えてこれらの修正例を使います。
- `polish` は生成モデルに最小修正、簡潔さ、筆者の語り口を重視した3案を依頼します。重複と、数値・URL・コード・見出し・フロントマターの変更を検出した案は除きます。Clef 2 で意味の保持が0.9以上、余計な強調の抑制が0.8以上の案に限り、選好モデルとの差分で最大±5点を加減して比較します。原文を上回る案がなければ `selected: 0` で原文を返します。判定も保護対象の検出も完全ではないため、採用前に確認してください。原稿ファイルと採用履歴は変更しません。

### 既存の採用記録を分類する

```sh
fumiiro analyze --dry-run
fumiiro analyze --yes 12 15
fumiiro decision 12
fumiiro decision 12 style
fumiiro decision 15 exclude
fumiiro train
fumiiro suggest
```

1. `analyze --dry-run` で Worker の未分類数と対象 ID、要確認の ID を取得します。推論や書き込みは行いません。上記の 12 と 15 は実際の ID に置き換えてください。
2. `--yes` で採用・不採用の文章と理由を Clef-flash に渡します。ID を省略すると、その時点で未分類の新しい順に最大25件を処理します。途中で失敗した場合は同じ ID を指定すると完了分を再利用します。
3. 誤字・事実訂正や意味変更の判定が0.8以上なら対象外にします。両方が0.2以下で文体の判定が0.8以上なら見本にします。それ以外と片方が3,000文字を超える場合は要確認です。判定の閾値は暫定値です。`decision ID` で本文と判定を確認し、必要に応じて `style` または `exclude` を指定します。
4. 分類結果と確率は D1 に保存します。検索には見本だけを使います。除外後も過去のベクトルは残り得ますが、D1 で照合して検索結果から除きます。統計モデルには未分類の採用記録と見本が使われます。学習済みの範囲で対象が変わると旧モデルの使用を停止します。確認後に `train` を実行してください。
5. `suggest` は直近の見本2〜12件から文体方針を提案し、Clef 2 で根拠を確認します。設定は書き換えません。採用する場合だけ `fumiiro configure --project NAME '新しい方針の全文'` で保存します。

## Studio

Studio は閲覧専用のダッシュボードです。Cloudflare Access でログインしてプロジェクトを選ぶと、使用モデル、参考文書、採用履歴、未学習のペア数を確認できます。文書別のグラフは検索対象の文書を分割した件数です。Vectorize のインデックス全体の件数には他プロジェクトや旧版も含まれます。利用料金は Cloudflare の請求画面で確認します。

「CLIで追加」に表示される手順でプロジェクトを同期し、一覧を更新してください。文体方針の設定、校正、採用の記録、学習も CLI から実行します。API の書き込み権限は変わりません。

### CLIでの操作例

```sh
cd packages/fumiiro
node src/cli/index.ts projects
node src/cli/index.ts configure --project team '結論から書き、文末は丁寧にする'
node src/cli/index.ts prefer --project team chosen.txt rejected.txt '説明が簡潔'
node src/cli/index.ts train --project team
node src/cli/index.ts rank --project team a.txt b.txt
node src/cli/index.ts profile --project team
node src/cli/index.ts history --project team
node src/cli/index.ts documents-list --project team
```

学習対象はD1に保存された直近1,000件の選択です。文・段落の長さ、敬体、感嘆符、読点、箇条書き、一人称、疑問文の8特徴の差から、Worker内でペア比較のロジスティック回帰を学習します。特徴差のないペアは除き、同一の選択は重複登録しません。モデルはプロジェクトごとに保存し、最新版を候補の順位付けと校正・レビュー時の文体指示に使います。Workers AIの基盤モデルの重みは変更しません。

スコアは候補間の相対値です。10件以上の有効なペアがあると直近2割を取り分けて一致数と同点数を測り、最後に全件で学習します。少数例から得た重みは参考程度にしてください。事実関係や原稿の意味が保たれたかは別途確認が必要です。

## 執筆スキル

[執筆](skills/fumiiro-writer/SKILL.md)、[レビュー](skills/fumiiro-reviewer/SKILL.md)、[採否の記録と学習](skills/fumiiro-learner/SKILL.md) の手順をリポジトリ直下の `skills/` で管理します。次のうち利用環境に合う方法を一つ選びます。

- [Skills over MCP（ベータ）](https://skills.extensions.modelcontextprotocol.io/specification/beta/skills) 対応クライアントでは、下記の Remote MCP に接続すると必要なときにスキルを取得できます。ローカルへの導入は不要です。
- 通常の MCP ツールだけを使う場合は `writing_guide` の `skill` に `fumiiro-writer`、`fumiiro-reviewer`、`fumiiro-learner` のいずれかを渡します。本文と参照資料がまとめて返ります。
- ローカルで管理する場合はチェックアウトした Fumiiro のルートで `npx skills add . --skill fumiiro-writer` のように追加できます。接続済みの MCP を優先し、利用できなければ CLI で同じ操作を行います。

Worker はビルド時に `packages/fumiiro/scripts/skill-source.ts` で指定したファイルだけを取り込みます。更新時は再ビルドしてデプロイしてください。開発中に Markdown を編集した場合は開発サーバーを再起動します。配信内容にプロジェクトの文書は含まれません。

### 外部スキルの案内

```sh
fumiiro skills
fumiiro skills info suiko
```

MCP の `recommend_skills` でも同じ導入先を確認できます。すべて任意です。CLI は実行ディレクトリとホームの .agents、.claude、.codex 配下などで SKILL.md を探し、suiko は PATH 上の実行ファイルも別に確認します。検出結果はローカルに留まり、動作の保証はしません。外部スキルの同梱・自動導入・実行は行いません。

### 執筆前の参照と採否の集計

```sh
fumiiro configure --project writing --purpose blog "冒頭の問いかけを残す"
fumiiro context --project writing --purpose blog --markdown "初めて使う人向けの導入記事"
fumiiro profile --project writing --markdown
fumiiro feedback --project writing --purpose blog --skills yomiyasu,suiko draft-42 codex edited
fumiiro report --project writing
```

`context` はテーマを Worker に送信し、文体方針、関連文書、修正例を取得します。埋め込みによる検索には費用がかかる場合があります。文体方針と傾向だけなら `profile` を使います。どちらも標準は JSON です。

`feedback` は本人が判断したときだけ記録します。末尾の3項目は原稿ごとのイベント ID、作成方法、採否（そのまま採用は accepted、修正して採用は edited、不採用は rejected）です。実際に使った外部スキルだけを指定し、使っていない場合は --skills を省略します。同一プロジェクトで同じ ID と内容を再送しても二重計上されません。本文は保存しません。学習用の文章ペアは別途 `prefer` で記録します。

`report` と Studio で月別・用途別・作成方法別・併用スキル別に確認できます。モデル比較は直近最大1,000件の対象ペアから特徴差のある手動登録・Git承認済みが10件以上あり、評価期間より前の合成例がある場合に表示します。本人の直近5分の1を評価に残し、合成例だけで学習した場合と本人の過去の選択を加えた場合の一致数を比較します。稼働中のモデルは変更しません。

## Remote MCP

接続先はWorkerのオリジンに `/mcp` を付けたURLです。Streamable HTTPのステートレスなJSON応答に対応します。Cloudflare Accessの認証ヘッダーに対応するクライアントを使用します。個人用のセッションを使う場合は、`cloudflared access token --app "$FUMIIRO_ENDPOINT"` の出力を秘密情報として扱い、`cf-access-token` ヘッダーに渡します。サービス用にはService Authポリシーを設定した上で、`CF-Access-Client-Id` と `CF-Access-Client-Secret` を使用できます。

参照・推論用ツールは `writing_guide`、`recommend_skills`、`context`、`report`、`evaluate`、`polish`、`cases`、`suggest`、`analysis-plan`、`decision`、 `projects`、`profile`、`search`、`review`、`rewrite`、`history`、`rank` です。`classify` は指定した1件の分類結果と必要なベクトルを保存します。手動での分類変更はCLIで行います。`prefer` は本人が選んだ2つの文章を記録し、`train` は学習を実行します。外部処理を許可した文章だけを渡してください。採用・不採用の本文と理由はD1に保存されます。

## Git の修正履歴から文体の学習候補を集める

対象リポジトリのルートで実行します。以下は隣に Fumiiro がある場合の例です。通常の Markdown・MDX・テキストも扱えます。

```sh
node ../fumiiro/packages/fumiiro/src/cli/index.ts revisions --project team --folder docs --branch main install
```

公開フラグを持つ文書に限定する場合は、すべての操作に `--published-only` を追加します。変更前後と現在の3版で YAML の先頭ブロックに独立した `published: true` 行がある文書だけが対象です。公開日時指定のある文書は除外します。配信サイトの状態は照合しません。

`install` は履歴を遡り、現在のクローンの post-commit、post-merge、post-rewrite に自動収集を登録します。別のフックや独自の hooksPath を検出したら上書きしません。その場合は既存フックから同じ引数で `collect` を呼んでください。ローカルのフックはクローンごとに設定します。Node.js や CLI の配置を変えた場合は再インストールしてください。

指定ブランチの第一親をたどり、同じパスに残る文書の本文を行単位で比較します。類似度と長さ、数字、英単語、否定表現、コードなどを使って絞り込み、修正後の文が現行版に残るペアを候補にします。改名・改行をまたぐ修正や大幅な書き直しは取りこぼすことがあります。自動生成と本人の変更は Git から確実には区別できません。

候補は Git 共通ディレクトリの `fumiiro/<project>/candidates.jsonl` に保存し、対象から外れた本文は次回収集時に取り除きます。判断結果は本文を含まない `decisions.json` に保存します。フックは外部送信や再学習を行いません。

## Studioの開発とテスト

`pnpm --filter fumiiro typecheck` で型を確認し、`pnpm --filter fumiiro test` でAPIとCLIを検証できます。`pnpm --filter fumiiro test:studio` はビルド後にCloudflare CLI、ViteプラグインとChromeを使い、テスト用のD1と模擬データで統計表示、採用履歴、CLIの案内、プロジェクト切り替えを検証します。Chromeのインストールが必要です。テスト用のWorkerには本番のストレージやWorkers AIを接続しません。
