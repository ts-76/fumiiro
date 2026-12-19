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
