CREATE TABLE IF NOT EXISTS revision_decisions (
  revision_id INTEGER PRIMARY KEY REFERENCES revisions(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  probabilities TEXT NOT NULL CHECK(json_valid(probabilities)),
  disposition TEXT NOT NULL CHECK(disposition IN ('style','review','exclude')),
  analyzed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Do not serve a previously trained model after its eligible pairs change.
-- Retain the snapshot for history until the next explicit training run.
ALTER TABLE models ADD COLUMN stale INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER decisions_insert AFTER INSERT ON revision_decisions
WHEN NEW.disposition <> 'style'
BEGIN
  UPDATE models SET stale=1
  WHERE project=(SELECT project FROM revisions WHERE id=NEW.revision_id)
    AND last_revision>=NEW.revision_id AND stale=0;
END;

CREATE TRIGGER decisions_update AFTER UPDATE OF disposition ON revision_decisions
WHEN (OLD.disposition='style') <> (NEW.disposition='style')
BEGIN
  UPDATE models SET stale=1
  WHERE project=(SELECT project FROM revisions WHERE id=NEW.revision_id)
    AND last_revision>=NEW.revision_id AND stale=0;
END;
