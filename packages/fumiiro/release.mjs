export const version = "0.1.1";
export const asset = "fumiiro-worker-" + version + ".json.gz";
export const digest =
  typeof __FUMIIRO_DIGEST__ === "string" ? __FUMIIRO_DIGEST__ : null;
export const allowed =
  /^(?:ssr\/(?:assets\/)?[a-zA-Z0-9_-]+\.js|client\/(?:index\.html|favicon\.svg|_headers|assets\/[a-zA-Z0-9_.-]+\.(?:woff2|js|css|svg))|migrations\/[0-9]+_[a-zA-Z0-9_-]+\.sql)$/;
