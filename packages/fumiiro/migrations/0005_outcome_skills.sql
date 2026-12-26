-- Sorted, comma-separated optional skill identifiers. Empty for prior outcomes.
ALTER TABLE writing_outcomes ADD COLUMN skills TEXT NOT NULL DEFAULT '';
