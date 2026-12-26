CREATE TABLE IF NOT EXISTS profiles (
 project TEXT PRIMARY KEY, instructions TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS revisions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL,
 chosen TEXT NOT NULL, rejected TEXT NOT NULL, reason TEXT NOT NULL,
 features TEXT NOT NULL, recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(project,chosen,rejected)
);
CREATE INDEX IF NOT EXISTS revisions_recent ON revisions(project,id DESC);
CREATE TABLE IF NOT EXISTS models (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL,
 weights TEXT NOT NULL, pairs INTEGER NOT NULL, last_revision INTEGER NOT NULL,
 validation TEXT, trained_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(project,last_revision)
);
CREATE INDEX IF NOT EXISTS models_recent ON models(project,last_revision DESC);
