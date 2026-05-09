-- ============================================================
-- 000_pg_schema.sql
-- PostgreSQL 전체 스키마 (SQLite migrations 1~5 통합)
-- Render 배포 시 이 파일 하나로 DB 초기화
-- ============================================================

-- 1. households
CREATE TABLE IF NOT EXISTS households (
  id          TEXT PRIMARY KEY,
  name        TEXT,
  code        TEXT UNIQUE NOT NULL,
  created_at  TEXT NOT NULL DEFAULT ''
);

-- 2. users
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES households(id),
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'member',
  created_at    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_users_household ON users(household_id);

-- 3. goals
CREATE TABLE IF NOT EXISTS goals (
  id              TEXT PRIMARY KEY,
  household_id    TEXT NOT NULL REFERENCES households(id),
  period_type     TEXT NOT NULL,
  goal_type       TEXT NOT NULL,
  track           TEXT,
  year            INTEGER NOT NULL,
  period_index    INTEGER,
  target_value    INTEGER,
  target_action   TEXT,
  parent_goal_id  TEXT REFERENCES goals(id),
  created_at      TEXT NOT NULL DEFAULT '',
  updated_at      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_goals_household_period ON goals(household_id, period_type, year);

-- 4. daily_logs
CREATE TABLE IF NOT EXISTS daily_logs (
  id           TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  log_date     TEXT NOT NULL,
  track        TEXT NOT NULL,
  is_done      INTEGER NOT NULL DEFAULT 0,
  memo         TEXT,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT '',
  UNIQUE (user_id, log_date, track)
);
CREATE INDEX IF NOT EXISTS idx_daily_logs_household_date ON daily_logs(household_id, log_date);
CREATE INDEX IF NOT EXISTS idx_daily_logs_user_date ON daily_logs(user_id, log_date);

-- 5. monthly_income
CREATE TABLE IF NOT EXISTS monthly_income (
  id           TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  year         INTEGER NOT NULL,
  month        INTEGER NOT NULL,
  track        TEXT NOT NULL,
  amount       INTEGER NOT NULL DEFAULT 0,
  memo         TEXT,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT '',
  UNIQUE (household_id, year, month, track)
);
CREATE INDEX IF NOT EXISTS idx_monthly_income_household_ym ON monthly_income(household_id, year, month);

-- 6. net_worth
CREATE TABLE IF NOT EXISTS net_worth (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES households(id),
  snapshot_date TEXT NOT NULL,
  period_type   TEXT NOT NULL,
  total_assets  INTEGER NOT NULL,
  total_debts   INTEGER NOT NULL DEFAULT 0,
  net_worth     INTEGER NOT NULL,
  memo          TEXT,
  year          INTEGER,
  period_index  INTEGER,
  created_at    TEXT NOT NULL DEFAULT '',
  updated_at    TEXT NOT NULL DEFAULT '',
  UNIQUE (household_id, snapshot_date, period_type)
);
CREATE INDEX IF NOT EXISTS idx_net_worth_household_date ON net_worth(household_id, snapshot_date);

-- 7. weekly_reviews
CREATE TABLE IF NOT EXISTS weekly_reviews (
  id           TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  year         INTEGER NOT NULL,
  week         INTEGER NOT NULL,
  summary      TEXT,
  next_plan    TEXT,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT '',
  UNIQUE (user_id, year, week)
);
CREATE INDEX IF NOT EXISTS idx_weekly_reviews_household ON weekly_reviews(household_id, year, week);

-- 8. refresh_tokens
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT UNIQUE NOT NULL,
  expires_at  TEXT NOT NULL,
  revoked     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash ON refresh_tokens(token_hash);

-- 9. topics
CREATE TABLE IF NOT EXISTS topics (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id),
  household_id TEXT NOT NULL REFERENCES households(id),
  name         TEXT NOT NULL,
  track_type   TEXT NOT NULL CHECK (track_type IN ('count', 'time', 'check', 'income')),
  unit         TEXT,
  color        TEXT,
  start_date   TEXT,
  end_date     TEXT,
  is_active    INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_topics_user      ON topics(user_id);
CREATE INDEX IF NOT EXISTS idx_topics_household ON topics(household_id);
CREATE INDEX IF NOT EXISTS idx_topics_active    ON topics(household_id, is_active);

-- 10. topic_items
CREATE TABLE IF NOT EXISTS topic_items (
  id               TEXT PRIMARY KEY,
  topic_id         TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  track_type       TEXT NOT NULL CHECK (track_type IN ('count', 'time', 'check')),
  unit             TEXT,
  recurrence_type  TEXT NOT NULL DEFAULT 'recurring' CHECK (recurrence_type IN ('recurring', 'one_time')),
  sort_order       INTEGER NOT NULL DEFAULT 0,
  is_active        INTEGER NOT NULL DEFAULT 1,
  is_completed     INTEGER NOT NULL DEFAULT 0,
  completed_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT '',
  updated_at       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_topic_items_topic ON topic_items(topic_id, is_active);

-- 11. topic_goals
CREATE TABLE IF NOT EXISTS topic_goals (
  id           TEXT PRIMARY KEY,
  topic_id     TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  item_id      TEXT REFERENCES topic_items(id) ON DELETE CASCADE,
  year         INTEGER NOT NULL,
  month        INTEGER,
  target_value REAL NOT NULL,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT ''
);
-- PostgreSQL도 partial index 지원
CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_goals_item_ym
  ON topic_goals(item_id, year, month) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_topic_goals_topic ON topic_goals(topic_id, year);

-- 12. topic_logs
CREATE TABLE IF NOT EXISTS topic_logs (
  id           TEXT PRIMARY KEY,
  topic_id     TEXT NOT NULL REFERENCES topics(id),
  item_id      TEXT REFERENCES topic_items(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  log_date     TEXT NOT NULL,
  value        REAL NOT NULL DEFAULT 0,
  memo         TEXT,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_logs_topic_unique
  ON topic_logs(topic_id, user_id, log_date) WHERE item_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_logs_item_unique
  ON topic_logs(item_id, user_id, log_date) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_topic_logs_user_date  ON topic_logs(user_id, log_date);
CREATE INDEX IF NOT EXISTS idx_topic_logs_topic_date ON topic_logs(topic_id, log_date);

-- 13. topic_monthly_income
CREATE TABLE IF NOT EXISTS topic_monthly_income (
  id           TEXT PRIMARY KEY,
  topic_id     TEXT NOT NULL REFERENCES topics(id),
  household_id TEXT NOT NULL REFERENCES households(id),
  year         INTEGER NOT NULL,
  month        INTEGER NOT NULL,
  amount       INTEGER NOT NULL DEFAULT 0,
  memo         TEXT,
  created_at   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT '',
  UNIQUE (topic_id, year, month)
);
CREATE INDEX IF NOT EXISTS idx_topic_income_household_ym ON topic_monthly_income(household_id, year, month);
CREATE INDEX IF NOT EXISTS idx_topic_income_topic_year   ON topic_monthly_income(topic_id, year);
