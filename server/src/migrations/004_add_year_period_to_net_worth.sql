-- ============================================================
-- 004_add_year_period_to_net_worth.sql
-- net_worth 테이블에 year, period_index 컬럼 추가
-- ============================================================

ALTER TABLE net_worth ADD COLUMN year INTEGER;
ALTER TABLE net_worth ADD COLUMN period_index INTEGER;
