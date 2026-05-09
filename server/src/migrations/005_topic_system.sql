-- ============================================================
-- 005_topic_system.sql
-- 주제 기반 목표 관리 시스템 (Topic System)
-- ============================================================

-- 1. topics (주제)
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
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_topics_user      ON topics(user_id);
CREATE INDEX IF NOT EXISTS idx_topics_household ON topics(household_id);
CREATE INDEX IF NOT EXISTS idx_topics_active    ON topics(household_id, is_active);

-- 2. topic_items (세부 항목)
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
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_topic_items_topic  ON topic_items(topic_id, is_active);

-- 3. topic_goals (주제·항목별 목표)
CREATE TABLE IF NOT EXISTS topic_goals (
  id           TEXT PRIMARY KEY,
  topic_id     TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  item_id      TEXT REFERENCES topic_items(id) ON DELETE CASCADE,
  year         INTEGER NOT NULL,
  month        INTEGER,
  target_value REAL NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
-- item_id IS NOT NULL 인 경우 유니크 인덱스 (SQLite 부분 인덱스)
CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_goals_item_ym
  ON topic_goals(item_id, year, month) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_topic_goals_topic ON topic_goals(topic_id, year);

-- 4. topic_logs (일간 기록)
CREATE TABLE IF NOT EXISTS topic_logs (
  id           TEXT PRIMARY KEY,
  topic_id     TEXT NOT NULL REFERENCES topics(id),
  item_id      TEXT REFERENCES topic_items(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  log_date     TEXT NOT NULL,
  value        REAL NOT NULL DEFAULT 0,
  memo         TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
-- 주제 직접 입력 (item_id IS NULL): topic_id + user_id + log_date 유니크
CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_logs_topic_unique
  ON topic_logs(topic_id, user_id, log_date) WHERE item_id IS NULL;
-- 세부 항목 입력 (item_id IS NOT NULL): item_id + user_id + log_date 유니크
CREATE UNIQUE INDEX IF NOT EXISTS idx_topic_logs_item_unique
  ON topic_logs(item_id, user_id, log_date) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_topic_logs_user_date  ON topic_logs(user_id, log_date);
CREATE INDEX IF NOT EXISTS idx_topic_logs_topic_date ON topic_logs(topic_id, log_date);

-- 5. topic_monthly_income (주제별 월간 수익)
CREATE TABLE IF NOT EXISTS topic_monthly_income (
  id           TEXT PRIMARY KEY,
  topic_id     TEXT NOT NULL REFERENCES topics(id),
  household_id TEXT NOT NULL REFERENCES households(id),
  year         INTEGER NOT NULL,
  month        INTEGER NOT NULL,
  amount       INTEGER NOT NULL DEFAULT 0,
  memo         TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE (topic_id, year, month)
);
CREATE INDEX IF NOT EXISTS idx_topic_income_household_ym ON topic_monthly_income(household_id, year, month);
CREATE INDEX IF NOT EXISTS idx_topic_income_topic_year   ON topic_monthly_income(topic_id, year);
