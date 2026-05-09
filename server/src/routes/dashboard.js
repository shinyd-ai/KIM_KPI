'use strict';

/**
 * 대시보드 요약 라우트
 *
 * GET /api/dashboard/summary — 대시보드 전체 요약 데이터
 *
 * 반환 데이터:
 *   - 오늘 날짜
 *   - 최신 순자산 스냅샷 + 연간 목표 달성률
 *   - 오늘 체크인 현황 (내 기록 + 배우자 기록)
 *   - 이번 달 트랙별 수입 합계
 *
 * 보안:
 *   - JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리
 *   - 배우자 is_done 요약만 노출 (메모 미포함)
 */

const express = require('express');
const { dbGet, dbAll } = require('../db/connection');
const authMiddleware = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');

const router = express.Router();

// 모든 라우트에 JWT 인증 미들웨어 적용
router.use(authMiddleware);

// ────────────────────────────────────────────────────────────
// 상수
// ────────────────────────────────────────────────────────────
const TRACKS = ['job', 'lecture', 'dev', 'airbnb', 'invest'];

// ────────────────────────────────────────────────────────────
// 유틸: 오늘 날짜를 YYYY-MM-DD 형식으로 반환
// ────────────────────────────────────────────────────────────
function getTodayString() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// ────────────────────────────────────────────────────────────
// GET /api/dashboard/summary
// ────────────────────────────────────────────────────────────
/**
 * 대시보드 전체 요약 데이터 조회
 *
 * 인증: 필요 (JWT Bearer Token)
 *
 * 응답 200:
 * {
 *   "today": "2026-05-06",
 *   "net_worth": {
 *     "current": 320000000,
 *     "annual_target": 1000000000,
 *     "achievement_rate": 32.0,
 *     "latest_snapshot_date": "2026-03-31"
 *   },
 *   "today_checkin": {
 *     "my":   { "job": true, "lecture": false, "dev": true, "airbnb": false, "invest": false },
 *     "spouse": { "job": false, "lecture": true, "dev": false, "airbnb": false, "invest": false },
 *     "my_done_count": 2,
 *     "spouse_done_count": 1
 *   },
 *   "this_month_income": {
 *     "year": 2026,
 *     "month": 5,
 *     "by_track": { "job": 5000000, "lecture": 0, "dev": 0, "airbnb": 0, "invest": 0 },
 *     "total": 5000000
 *   }
 * }
 *
 * - net_worth: 스냅샷 없으면 null, 목표 없으면 annual_target/achievement_rate null
 * - today_checkin: 기록 없는 트랙은 false, 배우자 없으면 모든 트랙 false
 * - this_month_income: 기록 없는 트랙은 0
 *
 * 에러:
 *   401 UNAUTHORIZED — 인증 실패
 */
router.get('/summary', async (req, res) => {
  const { userId, householdId } = req.user;

  try {
    const today = getTodayString();
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1; // 1-indexed

    // ── 1. 최신 순자산 스냅샷 조회 ──────────────────────────
    const latestSnapshot = await dbGet(
      `SELECT net_worth, snapshot_date
       FROM net_worth
       WHERE household_id = ?
       ORDER BY snapshot_date DESC
       LIMIT 1`,
      [householdId]
    );

    // ── 2. 연간 목표 조회 ────────────────────────────────────
    const goalRow = await dbGet(
      `SELECT target_value
       FROM goals
       WHERE household_id = ?
         AND period_type = 'annual'
         AND goal_type   = 'amount'
         AND year        = ?
       LIMIT 1`,
      [householdId, currentYear]
    );

    // net_worth 블록 구성
    let netWorthBlock = null;
    if (latestSnapshot) {
      const current = Number(latestSnapshot.net_worth);
      const annualTarget = goalRow ? Number(goalRow.target_value) : null;
      const achievementRate =
        annualTarget !== null && annualTarget > 0
          ? parseFloat(((current / annualTarget) * 100).toFixed(1))
          : null;

      netWorthBlock = {
        current,
        annual_target: annualTarget,
        achievement_rate: achievementRate,
        latest_snapshot_date: latestSnapshot.snapshot_date,
      };
    }

    // ── 3. 오늘 내 체크인 조회 ───────────────────────────────
    const myCheckinRows = await dbAll(
      `SELECT track, is_done
       FROM daily_logs
       WHERE user_id = ? AND log_date = ?`,
      [userId, today]
    );

    const myCheckin = {};
    TRACKS.forEach((track) => {
      myCheckin[track] = false;
    });
    myCheckinRows.forEach((row) => {
      myCheckin[row.track] = row.is_done === 1 || row.is_done === true;
    });

    const myDoneCount = Object.values(myCheckin).filter(Boolean).length;

    // ── 4. 배우자 조회 ───────────────────────────────────────
    const spouse = await dbGet(
      `SELECT id FROM users WHERE household_id = ? AND id != ?`,
      [householdId, userId]
    );

    const spouseCheckin = {};
    TRACKS.forEach((track) => {
      spouseCheckin[track] = false;
    });

    if (spouse) {
      const spouseRows = await dbAll(
        `SELECT track, is_done
         FROM daily_logs
         WHERE user_id = ? AND log_date = ?`,
        [spouse.id, today]
      );
      spouseRows.forEach((row) => {
        spouseCheckin[row.track] = row.is_done === 1 || row.is_done === true;
      });
    }

    const spouseDoneCount = Object.values(spouseCheckin).filter(Boolean).length;

    // ── 5. 이번 달 트랙별 수입 조회 ─────────────────────────
    //    monthly_income는 household_id 기준 전체 합산 (UNIQUE: household_id, year, month, track)
    const incomeRows = await dbAll(
      `SELECT track, amount
       FROM monthly_income
       WHERE household_id = ? AND year = ? AND month = ?`,
      [householdId, currentYear, currentMonth]
    );

    const byTrack = {};
    TRACKS.forEach((track) => {
      byTrack[track] = 0;
    });
    incomeRows.forEach((row) => {
      if (byTrack.hasOwnProperty(row.track)) {
        byTrack[row.track] = Number(row.amount);
      }
    });

    const totalIncome = Object.values(byTrack).reduce((sum, v) => sum + v, 0);

    return sendSuccess(res, {
      today,
      net_worth: netWorthBlock,
      today_checkin: {
        my: myCheckin,
        spouse: spouseCheckin,
        my_done_count: myDoneCount,
        spouse_done_count: spouseDoneCount,
      },
      this_month_income: {
        year: currentYear,
        month: currentMonth,
        by_track: byTrack,
        total: totalIncome,
      },
    });
  } catch (err) {
    console.error('[GET /api/dashboard/summary] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
