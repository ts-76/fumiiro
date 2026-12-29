# Fumiiro の使い方

[README](../README.ja.md) · [導入と更新](deployment.ja.md) · [English](usage.md)

以下ではインストール済みの CLI を使います。開発版を試す場合はリポジトリのルートで `fumiiro` の代わりに `node packages/fumiiro/src/cli/index.ts` を実行してください。

## 原稿を確認する

```sh
fumiiro review draft.md
fumiiro rewrite draft.md > revised.md
diff -u draft.md revised.md
```

標準入力にも対応しています。原稿は1回あたりUTF-16で16,000コード単位までです。長い記事は見出しごとに分け、校正後の数値、否定、コード、URLを必ず原稿と照合してください。

送信した本文はWorkers AIで処理され、利用料が発生する場合があります。既定モデルは [Qwen 3.8 27B](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/) です。現時点ではプロンプトによる校正に対応します。

### 推論量を選ぶ

`review`、`rewrite`、`polish` は `--effort` でモデルの推論量をその回だけ変更できます。MCP では同じ値を `effort` に渡します。0.3.1 以降の CLI と Worker が必要です。0.3.0 の Worker はこの指定を無視します。

```sh
fumiiro review --effort medium draft.md
fumiiro rewrite --effort low draft.md > revised.md
```

- 省略時、`review` は `low`（既定モデルの場合のみ）、`rewrite` と `polish` はモデルの既定値を使います。Qwen 3.8 27B の既定値は最大の `xhigh` です。
- 値を下げると時間と費用を減らせることがありますが、文体の反映が弱まったり、指摘の精度が下がったりする場合があります。
- 指定できる値は `low`、`medium`、`high`、`xhigh` です。対応する値はモデルごとに異なり、Qwen 3.8 27B は `low`、`medium`、`xhigh` に対応します。
- 1節の処理に2〜3分かかることがあります。時間切れの案内が出た場合は、原稿を見出しごとに分けるか `--effort low` を試してください。

## 使うモデルを変える

0.6.0 以降の CLI では、校正と判定に使うモデルを `~/.config/fumiiro/models.jsonc` で選べます。設定がなければ Worker の設定に従います。

```sh
fumiiro models                                          # 今の設定と接続を確認
fumiiro models set generation ollama YOUR-MODEL         # Ollama で校正
fumiiro models set judge ollama clef-2                  # Ollama で判定
fumiiro models set generation omlx YOUR-MODEL           # oMLX で校正
fumiiro models set generation workers-ai @cf/qwen/qwen3.8-27b
fumiiro models reset                                    # Worker の設定に戻す
```

`generation` は `review`、`rewrite`、`polish` の文章生成、`judge` は `evaluate` と `polish` の判定に使います。`YOUR-MODEL` はサーバーに入っているモデル名に置き換えてください。名前が見つからないときは、`fumiiro models` が使えるモデルを表示します。

細かな設定はファイルを直接編集します。

```jsonc
{
  "generation": {
    "provider": "ollama",
    "model": "YOUR-MODEL",
    "contextLength": 32768, // Ollama だけ。省略時は 32768
    "effort": "low" // none、low、medium、high、xhigh。省略時はモデルの既定値
  },
  "judge": {
    "provider": "omlx",
    "model": "YOUR-CLEF-MODEL",
    "url": "http://127.0.0.1:8000/v1", // 既定と違う場合だけ
    "apiKeyEnv": "LOCAL_API_KEY" // キーを入れた環境変数の名前。不要なら省略
  }
}
```

| provider | 既定の接続先 | 生成 | 判定 |
| --- | --- | --- | --- |
| `workers-ai` | 自分の Worker | Workers AI | Workers AI |
| `ollama` | `http://127.0.0.1:11434` | `/api/chat` | `/v1/systemone` |
| `omlx` | `http://127.0.0.1:8000/v1` | `/chat/completions` | `/systemone` |
| `openai-compatible` | なし（`url` が必要） | `/chat/completions` | `/systemone`（対応するサーバーのみ） |

LM Studio、llama.cpp、mlx-lm など、OpenAI 互換の API を持つサーバーには `openai-compatible` を使います。例: `fumiiro models set generation openai-compatible YOUR-MODEL --url http://127.0.0.1:1234/v1`

### プロジェクトごとに変える

`--project` を付けると、そのプロジェクトだけの設定になります。

```sh
fumiiro models set generation ollama YOUR-MODEL --project my-writing
fumiiro models --project my-writing        # このプロジェクトで使われる設定を確認
fumiiro models reset --project my-writing  # 共通の設定に戻す
```

同じ `models.jsonc` の `projects` に保存されます。`generation` と `judge` は別々に扱い、プロジェクトに設定がない方は共通の設定を使います。

```jsonc
{
  "generation": { "provider": "ollama", "model": "YOUR-MODEL" },
  "projects": {
    "my-writing": {
      "generation": { "provider": "workers-ai", "model": "@cf/qwen/qwen3.8-27b" }
    }
  }
}
```

`fumiiro.jsonc` のあるフォルダでは、`--project` を省略してもそのプロジェクトの設定で校正します。引数なしの `fumiiro models` も同じです。`set` と `reset` は、`--project` を付けない限り共通の設定を変更します。

### ローカルモデルを使うときの注意

- 0.6.0 の時点では、公式の仕様に沿った模擬サーバーで動作を確認しています。実際の Ollama と oMLX での確認はこれからです。
- **Cloudflare に送る内容**: ローカルで生成しても、プロジェクトを指定した場合は参考文と修正例を探すため、原稿の先頭 4,000 文字を Worker に送ります。`--project` を付けず、`fumiiro.jsonc` のない場所で `review` か `rewrite` を実行すれば、Worker には接続しません。その場合、過去の記事や文体方針は反映されません。
- `judge` を設定しない場合、`evaluate` は従来どおり原稿の全文を Worker に送ります。`polish` は `generation` と `judge` の両方をローカルにするか、両方を Workers AI にしてください。片方だけでは実行しません。
- `evaluate` と `polish` をローカルで使うには、Worker も 0.6.0 以降が必要です。`analyze` と `suggest`、参考文の検索は Worker で処理します。
- 判定には、Clef のように `/v1/systemone` に対応したモデルを使います。合格の基準は Clef に合わせた固定値なので、別の判定モデルでは結果が変わります。
- 接続設定は CLI だけに効きます。MCP からの校正は Worker のモデルを使います。
- ローカルのサーバーには1件ずつ順番に送ります。3案を作る `polish` は時間がかかります。
- 原稿が長くて `contextLength` に収まらない場合は、途中を削らずエラーにするよう Ollama に指示します。値を大きくすると必要なメモリも増えます。oMLX などではサーバー側で文脈の長さを設定してください。
- 接続先はリポジトリの `fumiiro.jsonc` には書けません。他人のリポジトリの設定で、原稿が知らない宛先に送られるのを防ぐためです。別のコンピューターに `http://` で接続すると、原稿は暗号化されずに送られます。

### Worker の既定モデルを変える

MCP を含む全員の既定値は、Worker の変数で変更します。Workers AI のモデルだけを指定できます。

| 変数 | 用途 | 既定値 |
| --- | --- | --- |
| `FUMIIRO_MODEL` | 校正 | `@cf/qwen/qwen3.8-27b` |
| `FUMIIRO_JUDGE_MODEL` | 判定 | `@cf/cloudflare/clef-2` |
| `FUMIIRO_CLASSIFIER_MODEL` | 修正例の分類 | `@cf/cloudflare/clef-flash` |

`fumiiro deploy` で作った Worker は、Cloudflare の管理画面で変数を変えます。`fumiiro upgrade` をしても値は残ります。リポジトリからデプロイする場合は `cloudflare.*.local.json` の `vars`、「Deploy to Cloudflare」で作った場合は `cloudflare.config.ts` を編集して再デプロイしてください。分類済みの修正例は、モデルを変えても再分類されません。

## 手元の文章を登録する

対象リポジトリのルートで実行します。初期設定はローカルだけで完結し、Studio 側には最初の同期後にプロジェクトが表示されます。

```sh
fumiiro init --project my-writing --folder articles --published-only  # 複数なら --folder を繰り返す
fumiiro sync --dry-run
fumiiro sync
fumiiro status
fumiiro review draft.md
fumiiro rewrite draft.md
fumiiro train
```

- `fumiiro.jsonc` にプロジェクト名と `sources` を保存します。`include` と `exclude` は相対パターンです。対象拡張子は .md、.markdown、.txt です。`frontmatter` は項目ごとの完全一致です。全件対象にする場合はフィルターを削除してください。
- `--published-only` は YAML の `published: true` を確認し、`published_at` がある原稿を除外します。実際の公開状態は照会しません。ファイルを直接指定すると設定のフィルターは適用されません。
- 0.5.0 以降の `init` で作る設定には `"paths": true` が入り、文書を `articles/index.md` のようなパスで区別します。設定がない場合や `false` の場合はファイル名だけで区別し、別フォルダに同名のファイルがあると中止します。複数のリポジトリから同じプロジェクトに入れる場合、パスまで同じ文書は後から同期した方に置き換わります。
- 以前の設定に `"paths": true` を加えると、次の同期で文書をパスの名前で登録し直します。ファイル名だけで登録した以前の文書は、内容が同じ場合だけ検索対象から外します。内容が変わった文書の以前の登録は残るので、下の `--replace` で入れ替えてください。
- 通常の同期では同じ名前の文書の追加・更新だけを行います。送信前に宛先と差分を確認してください。`--yes` で確認を省略できます。ファイルを直接指定した `--replace` は従来どおり即時に実行します。ローカルで非公開に変更した場合も以前の登録は残るので、対象を確認してから `fumiiro sync --replace --dry-run` と `fumiiro sync --replace` で検索対象を入れ替えてください。保存済みの旧版は残ります。
- Git フックは明示的に導入した場合だけ動きます。修正候補はローカルに保存し、承認後に `revisions send` を実行したものだけ送信します。

## プロジェクトごとに参考文を使う

メール、議事録、手順書、記事などのUTF-8テキストを利用できます。ファイルの公開状態やフロントマターは判定しません。明示したファイルの全文が保存されるため、送信してよい文書だけを選んでください。

### 同期・検索・校正

```sh
fumiiro sync --project team --dry-run guide.md memo.txt
fumiiro sync --project team --replace guide.md memo.txt
fumiiro search --project team "定例会の案内"
fumiiro review --project team draft.txt
fumiiro rewrite --project team draft.txt > revised.txt
```

- `--dry-run` は送信せずファイル名を列挙します。`--replace` はそのプロジェクトの検索対象全体を置き換えます。ファイル名は重複できません。1回1〜1,000件、各15万UTF-16コード単位・最大256分割です。
- R2に原文を保存し、コードフェンス内を除く本文を [BGE-M3](https://developers.cloudflare.com/workers-ai/models/bge-m3/) でベクトル化します。全件の登録受付後、D1で検索対象を切り替えます。Vectorizeへの反映には時間差があります。旧版はストレージに残ります。
- 検索では先頭4,000コード単位を使い、上位40件から現行の文書を最大3件選びます。過去版が多い場合など、候補が少なくなることがあります。
- `review` と `rewrite` は参照したファイル名を標準エラーに出力します。`--project` を省略すると参考文を検索しません。
- プロジェクトは検索範囲を分けます。Accessの許可ユーザーは全プロジェクトにアクセスできるため、アクセス権を分ける場合はWorkerと保存先を分けてください。

## Clef で修正例を活用する

0.3.0 以降では新しい Worker と D1 の `0005_outcome_skills.sql` までの適用 が必要です。CLI 管理の環境では対応する配布物で `fumiiro upgrade` を実行します。手動管理の環境では先に D1 のマイグレーションを適用します。既存の採用履歴は自動送信・一括分類されません。Workers AI の推論と Vectorize の読み書きには料金が発生する場合があります。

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

Cloudflare Access でログインしてプロジェクトを選ぶと、使用モデル、参考文書、採用履歴、未学習のペア数を確認し、文体方針を編集できます。文書別のグラフは検索対象の文書を分割した件数です。Vectorize のインデックス全体の件数には他プロジェクトや旧版も含まれます。利用料金は Cloudflare の請求画面で確認します。

「CLIで追加」に表示される手順でプロジェクトを同期し、一覧を更新してください。校正、採用の記録、学習も CLI から実行します。API の書き込み権限は変わりません。

### 文体方針を決める

「文体方針」では、プロジェクト全体の方針と、お知らせやブログなど用途別の方針を編集できます。それぞれ2,000文字までで、CLI の `configure` と同じ設定です。ほかの場所で先に変更されていた場合は、上書きせずに知らせます。

文体方針は、学習した傾向や参考文、修正例より優先します。学習した傾向が合わないときは、画面の「打ち消す」で一文を加えるか、自分の言葉で書いてください。

```sh
fumiiro profile --project writing --markdown
fumiiro configure --project writing --append "「自分」という一人称は減らさない"
fumiiro configure --project writing --purpose notice "構成も過去のお知らせに合わせる"
```

`--append` は今の方針の末尾に加えます（CLI と Worker の 0.4.0 以降）。途中でほかの場所から変更された場合は保存しません。付けない場合は全文を置き換え、前の方針は残りません。空文字を指定すると方針を消せます。

方針はモデルへの指示なので、必ず従うとは限りません。`rewrite` と `polish` は見出しと順序を変えないため、構成の方針は新しく書くときに使われます。

### CLIでの操作例

```sh
fumiiro projects
fumiiro configure --project team '結論から書き、文末は丁寧にする'
fumiiro prefer --project team chosen.txt rejected.txt '説明が簡潔'
fumiiro train --project team
fumiiro rank --project team a.txt b.txt
fumiiro profile --project team
fumiiro history --project team
fumiiro documents-list --project team
```

学習対象はD1に保存された直近1,000件の選択です。文・段落の長さ、敬体、感嘆符、読点、箇条書き、一人称、疑問文の8特徴の差から、Worker内でペア比較のロジスティック回帰を学習します。特徴差のないペアは除き、同一の選択は重複登録しません。モデルはプロジェクトごとに保存し、最新版を候補の順位付けと校正・レビュー時の文体指示に使います。Workers AIの基盤モデルの重みは変更しません。

スコアは候補間の相対値です。10件以上の有効なペアがあると直近2割を取り分けて一致数と同点数を測り、最後に全件で学習します。少数例から得た重みは参考程度にしてください。事実関係や原稿の意味が保たれたかは別途確認が必要です。

## 執筆スキル

[執筆](../skills/fumiiro-writer/SKILL.md)、[レビュー](../skills/fumiiro-reviewer/SKILL.md)、[採否の記録と学習](../skills/fumiiro-learner/SKILL.md) の手順をリポジトリ直下の `skills/` で管理します。次のうち利用環境に合う方法を一つ選びます。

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

対象リポジトリのルートで実行します。通常の Markdown・MDX・テキストも扱えます。

```sh
fumiiro revisions --project team --folder docs --branch main install
```

公開フラグを持つ文書に限定する場合は、すべての操作に `--published-only` を追加します。変更前後と現在の3版で YAML の先頭ブロックに独立した `published: true` 行がある文書だけが対象です。公開日時指定のある文書は除外します。配信サイトの状態は照合しません。

`install` は履歴を遡り、現在のクローンの post-commit、post-merge、post-rewrite に自動収集を登録します。別のフックや独自の hooksPath を検出したら上書きしません。その場合は既存フックから同じ引数で `collect` を呼んでください。ローカルのフックはクローンごとに設定します。Node.js や CLI の配置を変えた場合は再インストールしてください。

指定ブランチの第一親をたどり、同じパスに残る文書の本文を行単位で比較します。類似度と長さ、数字、英単語、否定表現、コードなどを使って絞り込み、修正後の文が現行版に残るペアを候補にします。改名・改行をまたぐ修正や大幅な書き直しは取りこぼすことがあります。自動生成と本人の変更は Git から確実には区別できません。

候補は Git 共通ディレクトリの `fumiiro/<project>/candidates.jsonl` に保存し、対象から外れた本文は次回収集時に取り除きます。判断結果は本文を含まない `decisions.json` に保存します。フックは外部送信や再学習を行いません。

同じオプションで末尾の `install` を `list` に替えて候補を確認し、`approve ID` または `skip ID` で選別します。`send` で承認したペアだけを送信します。学習は `fumiiro train --project team`、フックの解除は `install` を `uninstall` に替えて実行します。
