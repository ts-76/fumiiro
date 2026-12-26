// Public metadata only. No external code or instructions are loaded by the Worker.
export const catalog = [
  {
    name: "yomiyasu",
    repository: "https://github.com/nanaism/yomiyasu",
    description: "文意や語調を保ちながら読みやすさを改善",
    recommended: true,
  },
  {
    name: "suiko",
    repository: "https://github.com/nwiizo/suiko",
    description: "日本語の表現や構造を機械的に診断",
    recommended: true,
    cli: "suiko",
    releases: "https://github.com/nwiizo/suiko/releases",
    note: "診断 CLI はビルド済みバイナリを選べます。Rust 環境は不要です。",
  },
  {
    name: "nihongo",
    repository: "https://github.com/AnIT012/nihongo",
    description: "媒体や読者に合わせて表現を調整",
    recommended: false,
  },
].map((item) => ({ ...item, license: "MIT", optional: true }));
export const skillNames = catalog.map((s) => s.name);
