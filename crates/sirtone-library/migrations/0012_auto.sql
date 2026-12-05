-- SIRTONE Auto (D-187): device route identifiers stay local to this library and never travel in
-- transfer packages. An ephemeral car profile exists only in the mobile process and is not put
-- into these tables.
CREATE TABLE IF NOT EXISTS auto_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS car_profile (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('personal', 'remembered', 'generic')),
  display_name TEXT,
  autostart_policy TEXT NOT NULL,
  ui_preset TEXT,
  audio_preset_id TEXT,
  wave_preferences_json TEXT NOT NULL DEFAULT '{}',
  allow_autotune_suggestion INTEGER NOT NULL DEFAULT 1 CHECK(allow_autotune_suggestion IN (0,1)),
  screen_policy TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS car_route_matcher (
  id INTEGER PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES car_profile(id) ON DELETE CASCADE,
  transport TEXT NOT NULL,
  port_id TEXT NOT NULL,
  port_name TEXT,
  confidence INTEGER NOT NULL CHECK(confidence BETWEEN 0 AND 100),
  created_at INTEGER NOT NULL,
  UNIQUE(transport, port_id)
);
CREATE INDEX IF NOT EXISTS idx_car_route_matcher_route ON car_route_matcher(transport, port_id);

-- Crash recovery only; no GPS/history and no full queue copy.
CREATE TABLE IF NOT EXISTS auto_session_state (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  state TEXT NOT NULL,
  profile_id TEXT REFERENCES car_profile(id) ON DELETE SET NULL,
  route_generation INTEGER NOT NULL,
  user_paused INTEGER NOT NULL CHECK(user_paused IN (0,1)),
  updated_at INTEGER NOT NULL
);

-- A device that ran the earlier Auto prototype had Auto tables at version 11.
CREATE TABLE IF NOT EXISTS search_history (
  query_norm TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  searched_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_search_history_recent ON search_history(searched_at DESC);
