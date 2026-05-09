-- ============================================================
-- 002_add_next_plan_to_weekly_reviews.sql
-- weekly_reviews 테이블에 next_plan 컬럼 추가
-- ============================================================

ALTER TABLE weekly_reviews ADD COLUMN next_plan TEXT;
