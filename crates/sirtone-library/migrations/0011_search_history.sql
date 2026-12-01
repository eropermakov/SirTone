-- Explicit search history only (FR-SRCH-007). The 10-row cap is enforced by the repository so
-- a migration never deletes a user's existing data unexpectedly.
CREATE TABLE search_history (
  query_norm TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  searched_at INTEGER NOT NULL
);
CREATE INDEX ix_search_history_recent ON search_history(searched_at DESC);
