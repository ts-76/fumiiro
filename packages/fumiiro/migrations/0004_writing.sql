ALTER TABLE revisions ADD COLUMN origin TEXT NOT NULL DEFAULT 'unknown'
 CHECK(origin IN ('synthetic','git','manual','unknown'));
UPDATE revisions SET origin=CASE
 WHEN reason LIKE '[synthetic:%' THEN 'synthetic'
 WHEN reason LIKE '[git-reviewed] %' THEN 'git'
 ELSE 'unknown' END;

-- Only explicit feedback, never draft text. A retry cannot double count.
CREATE TABLE writing_outcomes (
 project TEXT NOT NULL, event_id TEXT NOT NULL, purpose TEXT NOT NULL,
 variant TEXT NOT NULL, outcome TEXT NOT NULL,
 recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(project,event_id),
 CHECK(outcome IN ('accepted','edited','rejected'))
);

CREATE TABLE writing_purposes (
 project TEXT NOT NULL, purpose TEXT NOT NULL, instructions TEXT NOT NULL,
 PRIMARY KEY(project,purpose)
);
