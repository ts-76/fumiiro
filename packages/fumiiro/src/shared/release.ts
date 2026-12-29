declare const __FUMIIRO_DIGEST__: string | undefined;
export const version = "0.6.1"; // x-release-please-version
export const asset = "fumiiro-worker-" + version + ".json.gz";
export const digest =
  typeof __FUMIIRO_DIGEST__ === "string" ? __FUMIIRO_DIGEST__ : null;
export const allowed =
  /^(?:config\.json|workers\/default\/(?:worker\.config\.json|bundle\/(?:assets\/)?[a-zA-Z0-9_-]+\.js|assets\/(?:index\.html|favicon\.svg|_headers|assets\/[a-zA-Z0-9_.-]+\.(?:woff2|js|css|svg)))|migrations\/[0-9]+_[a-zA-Z0-9_-]+\.sql)$/;
export const required = [
  "config.json",
  "workers/default/worker.config.json",
  "workers/default/bundle/index.js",
  "workers/default/assets/index.html",
  "workers/default/assets/_headers",
  "migrations/0001_library.sql",
  "migrations/0002_feedback.sql",
  "migrations/0003_decisions.sql",
  "migrations/0004_writing.sql",
  "migrations/0005_outcome_skills.sql",
];
