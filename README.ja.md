![Fumiiro — 過去の自分が、赤を入れる。自分の記事を手本に、日本語の原稿を校正する](docs/assets/header.ja.png)

# Fumiiro（文色）

[English](README.md) · [導入と更新](docs/deployment.ja.md) · [使い方](docs/usage.ja.md)

Fumiiro は、自分の過去の記事を手本に日本語の原稿をレビュー・校正するツールです。自分の Cloudflare アカウントで動かします。

[![50秒の紹介動画を再生する](docs/assets/fumiiro-intro.ja.png)](docs/assets/fumiiro-intro.ja.mp4)

## Fumiiro を使う理由

AI に校正を頼むと、文は整っても自分の語り口が残らないことがあります。次の2つは、同じ原稿を同じモデルで校正した[実際の出力](packages/fumiiro/media/README.md#動画に使った実出力)です。

| 参考文なし | 自分の記事を手本にした場合 |
|---|---|
| 興味のある方は、ぜひ試して**ほしい。** | 興味のある方は、ぜひ試して**みてください！** |

- **自分の記事が手本になる** — 登録した記事から原稿に近いものを最大3件選び、過去の修正例と合わせて校正に使います。どの記事を参照したかも表示します。
- **直さないほうがいい文は残す** — `polish` は3つの案を作って原文と比べ、上回る案がなければ原文を返します。数値、URL、コード、見出しの変更を検出した案は除きます。
- **直した跡が次の手本になる** — Git の修正履歴から候補を集めます。学習に送るのは、自分で承認した修正だけです。
- **原稿の送り先は自分の Worker** — 記事も修正例も自分の Cloudflare アカウントに保存します。Fumiiro の運営者を経由するサーバーはありません。
- **エージェントからも使える** — CLI に加えて MCP と執筆用の Skills を用意しています。書く前に自分の文体を参照させることもできます。

判定は完全ではありません。校正後の文章は、採用する前に原稿と見比べてください。

## Cloudflare にデプロイする

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ts-76/fumiiro)

ボタンからデプロイしたら、[初期設定](docs/deployment.ja.md#workers-builds-でデプロイする)に沿って Cloudflare Access と D1 を設定します。自分の記事を手本にするには Vectorize も必要です。これらをまとめて設定するには [CLI からデプロイ](docs/deployment.ja.md#cli-からセルフホストする)します。

## 自分の記事を手本に校正する

Node.js 24 以上と `cloudflared` を用意し、記事のあるリポジトリで実行します。接続先は自分の Worker の URL に置き換えてください。

```sh
npm install -g fumiiro
fumiiro login https://YOUR-WORKER
fumiiro init --project my-writing --folder articles --published-only
fumiiro sync                          # 送信する記事を確認して登録
fumiiro review draft.md               # 改善案を表示
fumiiro rewrite draft.md > revised.md # 校正後の本文を出力
diff -u draft.md revised.md
```

`--published-only` はフロントマターに `published: true` がある記事だけを対象にします。処理は Cloudflare で行われ、利用料が発生する場合があります。

## 目的別ガイド

- [参考文を登録する](docs/usage.ja.md#手元の文章を登録する) · [修正履歴から学ぶ](docs/usage.ja.md#git-の修正履歴から文体の学習候補を集める)
- [Studio で利用状況を確認する](docs/usage.ja.md#studio)
- [執筆スキルを使う](docs/usage.ja.md#執筆スキル) · [MCP で接続する](docs/usage.ja.md#remote-mcp)
- [開発に参加する](CONTRIBUTING.ja.md) · [MIT ライセンス](LICENSE.md)
