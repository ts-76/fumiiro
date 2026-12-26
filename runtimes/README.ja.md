# Arkor を手元のマシンで動かす

このフォークでは TypeScript の学習設定と Hono の Studio を使い、Python で学習と推論を実行します。Arkor アカウントは不要です。履歴はプロジェクトごとに SQLite に保存します。同時に実行できるのは学習か推論のどちらか1件です。Studio は TypeScript のコードを実行するため、信頼できるプロジェクトで使ってください。

## CPU で試す

macOS または Linux で Node 24、pnpm 11、uv を用意し、リポジトリのルートから実行します。

```sh
pnpm install --frozen-lockfile
pnpm build
uv sync --project runtimes --locked --python 3.12
cd examples/local
../../runtimes/.venv/bin/python ../../runtimes/local.py dev
```

http://127.0.0.1:4000 を開き、**Run training** を押します。**Jobs** で Loss の確認と学習のキャンセルができます。完了したジョブは **Playground** から試せます。サンプルではランダムに初期化した小さな Llama を2件のデータで LoRA 学習します。動作確認用なので、意味のある文章は生成できません。

コマンドを切り替える前に Studio を停止してください。同じディレクトリで CLI からも学習できます。推論 API の起動時は環境変数 `ARKOR_INFERENCE_API_KEY` を設定し、学習完了時の ID を指定します。

```sh
../../runtimes/.venv/bin/python ../../runtimes/local.py train
../../runtimes/.venv/bin/python ../../runtimes/local.py serve --adapter JOB_ID --port 8080
```

`http://127.0.0.1:8080/v1/chat/completions` に `Authorization: Bearer <key>` を付け、`messages` と `max_tokens` を POST します。アダプターは起動時に指定したものに固定されます。リクエストごとにモデルを読み込み、各ステップで確率が最高のトークンを選びます。ストリーミング指定時も生成完了後にまとめて1回返します。外部には公開しないでください。

## 自分のプロジェクトで使う

ビルド済みの `packages/arkor` をプロジェクトの `arkor` 依存としてリンクし、プロジェクトのルートから上記のランチャーを実行します。[設定例](../examples/local/src/arkor/index.ts) を参考に、プロジェクト内の JSONL ファイルを指定してください。各行は user と assistant が1往復する形式です。先頭に system を追加できます。既定では回答部分だけを学習します。長すぎるデータや未対応の設定はエラーになります。バッチサイズは1、dry run は最大2ステップで、最後のアダプターだけを保存します。

`unsloth/gemma-4-E4B-it` を使う場合は、事前に Hugging Face のキャッシュにモデルを用意してください。ランチャーはオフラインで動きます。4bit 学習には対応する NVIDIA 環境で `uv sync --project runtimes --locked --python 3.12 --extra cuda` を実行します。Gemma の GPU 学習は実験段階です。以下はリポジトリのルートで実行してください。

```sh
runtimes/.venv/bin/python runtimes/validate.py --tokenizer /path/to/tokenizer train.jsonl eval.jsonl
runtimes/.venv/bin/python runtimes/test_local.py -v
```

検証コマンドは実際のチャットテンプレートを使い、回答開始位置とトークン数を確認します。テストはビルド後に実行してください。Studio の起動から CPU 学習、イベントの再取得、2つの推論経路でのアダプター読み込みまで確認します。

履歴とログは `.arkor/local/`、学習結果は `.arkor/local/JOB_ID/adapter/` に保存します。ランチャーを停止すると実行中の処理も止まります。異常終了で残ったジョブは次回起動時に失敗扱いになります。履歴やモデルは Git に含めず、非公開で管理してください。リモート GPU の手配、R2 連携、推論 API の外部公開にはまだ対応していません。

## Apple Silicon で学習する（MLX）

上の手順でビルドしてから、Metal が使える Mac で以下のコマンドをリポジトリのルートから実行します。テストにはランダムに初期化した小さなモデルを使います。環境構築後に通信するのはモデルのダウンロード時だけです。学習と推論で同じモデルディレクトリを指定してください。自分のプロジェクトの `src/arkor/index.ts` に以下の設定を書き、プロジェクトのルートからランチャーを `train` または `dev` で実行します。

```sh
uv sync --project runtimes --locked --python 3.12 --extra mlx
runtimes/.venv/bin/python runtimes/test_mlx.py -v
runtimes/.venv/bin/hf download mlx-community/gemma-4-E4B-it-4bit --revision 475b9088d29754a3379866cf5aeb6b41acd313c2 --local-dir .arkor/gemma-mlx
export ARKOR_MLX_MODEL_DIR="$PWD/.arkor/gemma-mlx"
```

```ts
import { createArkor, createTrainer } from "arkor";

export const arkor = createArkor({
  trainer: createTrainer({
    name: "gemma-mlx",
    runtime: "mlx",
    model: "mlx-community/gemma-4-E4B-it-4bit",
    dataset: { type: "local", path: "train.jsonl" },
    datasetFormat: { type: "chatml" },
    lora: { r: 4, alpha: 8, numLayers: 4, maxLength: 4096, loadIn4bit: true },
    gradientCheckpointing: true,
    batchSize: 1,
    maxSteps: 2,
    learningRate: 0.0001,
  }),
});
```

テキスト専用です。4bit のベースモデルを固定し、末尾の `numLayers` 層（既定は4層）に LoRA を適用します。勾配チェックポイントは既定で有効です。1ステップにつきファイル順に1件を使い、末尾まで進むと先頭に戻ります。`maxSteps` を省くと1周します。まず短いデータで試し、全件を学習する前に最長の1件でも確認してください。学習ログのイベントには回答トークン数、秒数、勾配ノルム、MLX のピークメモリ使用量（バイト）が残ります。保存した MLX アダプター（`adapters.safetensors` と `adapter_config.json`）は同じランタイムで読み込みます。

### 日本語の軽量モデル

日本語向けの軽量モデルを試す場合は、上の Gemma のダウンロードコマンドの代わりに、以下から使うモデルを選んで実行します。TypeScript の `model` にも同じモデル ID を指定してください。複数モデルを切り替える場合は `ARKOR_MLX_MODEL_DIR` を解除し、モデルごとの Hugging Face キャッシュを使います。

```sh
runtimes/.venv/bin/hf download LiquidAI/LFM2.5-1.2B-JP-202606-MLX-4bit --revision 90aac12667f814fb003a2ced67572af1c2a3c8f4 --local-dir .arkor/lfm
export ARKOR_MLX_MODEL_DIR="$PWD/.arkor/lfm"

runtimes/.venv/bin/hf download mlx-community/TinySwallow-1.5B-Instruct-4bit --revision b5198bc1d0eb53c9fe932b9a1b617e800af0e705 --local-dir .arkor/tinyswallow
export ARKOR_MLX_MODEL_DIR="$PWD/.arkor/tinyswallow"
```

LFM2.5 は16層、TinySwallow は28層です。LFM2.5 では注意層の `q_proj` と `out_proj`、畳み込み層の `in_proj` と `out_proj` を学習します。TinySwallow と Gemma では `q_proj` と `o_proj` を学習します。モデルごとにトークン数が変わるため、それぞれのトークナイザーでデータを検証してください。

### 学習前後の損失を比べる

学習時と同じモデルを指定し、完了したジョブのディレクトリと評価用のファイルを渡します。以下はフォークのルートで実行する例です。

```sh
runtimes/.venv/bin/python runtimes/evaluate_mlx.py /path/to/project/.arkor/local/JOB_ID /path/to/eval.jsonl
```

学習時のマスクを使い、対象トークンあたりの平均損失を学習前（`base`）と学習後（`adapter`）で出力します。トークナイザーの違うモデル間では値を直接比較できません。文体や事実関係は生成結果でも確認してください。

## MLX で複数周学習し、検証損失で選ぶ

フォークのルートから実行します。`data/` に学習用の `train.jsonl` と検証用の `eval.jsonl` を ChatML 形式で置きます。出力先には新しいディレクトリを指定してください。

```sh
ARKOR_MLX_MODEL_DIR="$PWD/.arkor/tinyswallow" \
  runtimes/.venv/bin/python runtimes/retrain_mlx.py data .arkor/run-01 \
  --model mlx-community/TinySwallow-1.5B-Instruct-4bit --epochs 3 --layers 8
```

入力を出力先へコピーし、各周で学習順を固定シードでシャッフルします。任意の `manifest.json` に `model`、`trainRows`、`evalRows` がある場合は、指定したモデルとファイルの行数に一致するか確認します。

学習前の評価は `eval-0.json`、各周の結果は `eval-N.json` と `epoch-N/` に保存します。学習後の検証損失が最も低い周を `adapter/` にコピーします。これは Studio のジョブ履歴には登録されません。オプションは `retrain_mlx.py --help` で確認できます。
