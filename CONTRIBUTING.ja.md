# Fumiiro の開発

現行の製品は [packages/fumiiro](packages/fumiiro/) にあります。Node.js 24 で直接実行できる TypeScript を使い、型だけの依存は `import type` で読み込みます。

| 場所 | 役割 |
| --- | --- |
| [src/cli](packages/fumiiro/src/cli/) | コマンド、プロジェクト設定、Git 連携、セルフデプロイ |
| [src/worker](packages/fumiiro/src/worker/) | Access、REST、MCP、検索、推論、選好学習 |
| [src/shared](packages/fumiiro/src/shared/) | CLI と Worker が共有する文書 ID、文体の特徴量、配布情報、外部スキル一覧 |
| [src/studio](packages/fumiiro/src/studio/) | React と Astryx のダッシュボード |
| [routes](packages/fumiiro/routes/) | Void の HTTP ルート |
| [migrations](packages/fumiiro/migrations/) | D1 の変更履歴 |
| [scripts](packages/fumiiro/scripts/) | スキルの取り込み、ビルド、配布物の検証 |
| [tests](packages/fumiiro/tests/) | Node の単体テスト、Playwright、ローカル用の代替実装 |
| [skills](skills/) | ローカル導入と MCP 配信で共有する公式スキル |

ルートで `pnpm check` を実行します。画面や MCP の変更時は Chrome を用意し、`pnpm --filter fumiiro test:studio` で確認します。配布前は `pnpm --filter fumiiro package:cli` を実行します。[配布手順](packages/fumiiro/RELEASE.md) と [CLI ガイド](packages/fumiiro/CLI.md) も参照してください。テストには架空のデータを使い、認証情報や本番の原稿を含めないでください。

旧 Git フック向けに `cli.mjs` を残しています。新しい機能は TypeScript 側に追加します。生成されたスキル一覧と dist は直接編集しません。
