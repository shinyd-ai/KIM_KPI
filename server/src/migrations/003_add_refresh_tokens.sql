-- ============================================================
-- 003_add_refresh_tokens.sql
-- refresh_tokens 테이블 생성
-- Access Token: 1시간, Refresh Token: 30일
-- ============================================================

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          TEXT PRIMARY KEY,                        -- UUID
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT UNIQUE NOT NULL,                   -- bcrypt 해시된 토큰 값
  expires_at  TEXT NOT NULL,                          -- ISO8601 만료 일시
  revoked     INTEGER NOT NULL DEFAULT 0,             -- 0=유효, 1=폐기
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash ON refresh_tokens(token_hash);
