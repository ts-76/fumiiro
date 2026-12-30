# Changelog

## 0.6.2 (2026-12-30)

Update the Worker runtime to Void 1.21.1 and normalize gzip metadata so builds on macOS and Linux produce the same checksum. No database migration is required.

Worker を Void 1.21.1 に更新し、macOS と Linux のビルドでチェックサムが一致するよう gzip のメタデータを統一しました。データベース移行は不要です。

## 0.6.1 (2026-12-30)

Refresh the build dependencies and verify the CLI against its matching Worker bundle before publication. No new database migration is required.

ビルド依存を更新し、公開前にCLIと対応するWorkerの配布ファイルを照合します。追加のデータベース移行は不要です。
