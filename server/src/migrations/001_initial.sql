-- ============================================================
-- 001_initial.sql
-- 순자산 100억 KPI 웹앱 초기 테이블 생성
-- SQLite 호환 SQL (UUID는 TEXT로 저장, 서버에서 생성)
-- ============================================================

-- 1. households (가구)
CREATE TABLE IF NOT EXISTS households (
  id          TEXT PRIMARY KEY,                        -- UUID (서버에서 생성)
  name        TEXT,                                    -- 가구 이름 (예: "김씨 가족")
  code        TEXT UNIQUE NOT NULL,                    -- 초대 코드 (6자리 대문자 영숫자)
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))  -- ISO8601 문자열
);

-- 2. users (사용자)
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,                        -- UUID
  household_id  TEXT NOT NULL REFERENCES households(id),
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,                           -- 표시 이름 (예: "남편", "아내")
  role          TEXT NOT NULL DEFAULT 'member',          -- 'admin' | 'member'
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_household ON users(household_id);

-- 3. goals (목표)
CREATE TABLE IF NOT EXISTS goals (
  id              TEXT PRIMARY KEY,
  household_id    TEXT NOT NULL REFERENCES households(id),
  period_type     TEXT NOT NULL,
    -- 'annual' | 'halfyear' | 'quarterly' | 'monthly' | 'weekly' | 'daily'
  goal_type       TEXT NOT NULL,
    -- 'amount' | 'action'
  track           TEXT,
    -- 'job' | 'lecture' | 'dev' | 'airbnb' | 'invest' | NULL (전체 목표)
  year            INTEGER NOT NULL,
  period_index    INTEGER,
    -- halfyear: 1~2, quarterly: 1~4, monthly: 1~12, weekly: 1~53, daily: 1~366
  target_value    INTEGER,                               -- amount 유형 목표 금액 (원)
  target_action   TEXT,                                  -- action 유형 목표 행동 설명
  parent_goal_id  TEXT REFERENCES goals(id),             -- 상위 목표 (계층 구조)
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_goals_household_period ON goals(household_id, period_type, year);

-- 4. daily_logs (일간 체크인)
CREATE TABLE IF NOT EXISTS daily_logs (
  id           TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  log_date     TEXT NOT NULL,                            -- 'YYYY-MM-DD' 형식
  track        TEXT NOT NULL,
    -- 'job' | 'lecture' | 'dev' | 'airbnb' | 'invest'
  is_done      INTEGER NOT NULL DEFAULT 0,               -- SQLite BOOLEAN: 0=false, 1=true
  memo         TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, log_date, track)
);

CREATE INDEX IF NOT EXISTS idx_daily_logs_household_date ON daily_logs(household_id, log_date);
CREATE INDEX IF NOT EXISTS idx_daily_logs_user_date ON daily_logs(user_id, log_date);

-- 5. monthly_income (월별 수입)
CREATE TABLE IF NOT EXISTS monthly_income (
  id           TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  year         INTEGER NOT NULL,
  month        INTEGER NOT NULL,                         -- 1~12
  track        TEXT NOT NULL,
    -- 'job' | 'lecture' | 'dev' | 'airbnb' | 'invest'
  amount       INTEGER NOT NULL DEFAULT 0,               -- 원 단위 정수
  memo         TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (household_id, year, month, track)
);

CREATE INDEX IF NOT EXISTS idx_monthly_income_household_ym ON monthly_income(household_id, year, month);

-- 6. net_worth (순자산 스냅샷)
--    SQLite는 GENERATED COLUMN을 지원하지 않으므로
--    net_worth(순자산)는 서버에서 계산하여 저장한다.
CREATE TABLE IF NOT EXISTS net_worth (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES households(id),
  snapshot_date TEXT NOT NULL,                           -- 'YYYY-MM-DD'
  period_type   TEXT NOT NULL,
    -- 'quarterly' | 'halfyear' | 'annual'
  total_assets  INTEGER NOT NULL,                        -- 자산 총액 (원)
  total_debts   INTEGER NOT NULL DEFAULT 0,              -- 부채 총액 (원)
  net_worth     INTEGER NOT NULL,                        -- 순자산 = total_assets - total_debts (서버 계산)
  memo          TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (household_id, snapshot_date, period_type)
);

CREATE INDEX IF NOT EXISTS idx_net_worth_household_date ON net_worth(household_id, snapshot_date);

-- 7. weekly_reviews (주간 행동 요약)
CREATE TABLE IF NOT EXISTS weekly_reviews (
  id           TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  year         INTEGER NOT NULL,
  week         INTEGER NOT NULL,                         -- ISO 주차 번호 (1~53)
  summary      TEXT,                                     -- 주간 행동 요약 텍스트
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, year, week)
);

CREATE INDEX IF NOT EXISTS idx_weekly_reviews_household ON weekly_reviews(household_id, year, week);

-- 8. refresh_tokens (리프레시 토큰)
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT UNIQUE NOT NULL,
  expires_at  TEXT NOT NULL,
  revoked     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash ON refresh_tokens(token_hash);
