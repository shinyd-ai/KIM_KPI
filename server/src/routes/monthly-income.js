'use strict';

/**
 * 월별 수입 라우트
 *
 * GET  /api/monthly-income  — 특정 월의 트랙별 수입 + 목표 수입 조회
 * POST /api/monthly-income  — 트랙별 수입 일괄 저장 (UPSERT)
 *
 * 보안:
 *   - 모든 라우트에 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리 (다른 가구 접근 불가)
 *   - 민감 정보 응답 미포함
 *
 * Query (GET):
 *   ?year=YYYY&month=MM   (생략 시 현재 월 사용)
 *
 * 트랙 목록: job | lecture | dev | airbnb | invest
 */

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { dbGet, dbAll, dbRun } = require('../db/connection');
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
// GET /api/monthly-income
// ────────────────────────────────────────────────────────────
/**
 * 특정 월의 트랙별 수입 + 목표 수입 조회
 *
 * 인증: 필요 (JWT Bearer Token)
 * Query: ?year=YYYY&month=MM (생략 시 현재 월)
 *
 * 응답 200:
 * {
 *   "year": 2026,
 *   "month": 5,
 *   "records": [
 *     { "id": "uuid", "track": "job",     "amount": 4000000, "memo": "" },
 *     { "id": null,   "track": "lecture", "amount": 0,       "memo": "" }
 *   ],
 *   "total": 4000000,
 *   "monthly_goals": {
 *     "job": null,
 *     "lecture": 1000000,
 *     "dev": null,
 *     "airbnb": null,
 *     "invest": null,
 *     "total": 1000000
 *   }
 * }
 *
 * - records: 5개 트랙 전부 포함 (DB에 없으면 id: null, amount: 0)
 * - monthly_goals: goals 테이블에서 period_type='monthly', period_index=month, year=year 조회
 *
 * 에러:
 *   400 INVALID_YEAR  — year 범위 오류
 *   400 INVALID_MONTH — month 범위 오류 (1~12)
 *   401 UNAUTHORIZED  — 인증 실패
 */
router.get('/', async (req, res) => {
  const { householdId } = req.user;

  // year, month 파라미터 처리 (없으면 현재 월)
  const now = new Date();
  const rawYear = req.query.year;
  const rawMonth = req.query.month;

  const year = rawYear ? parseInt(rawYear, 10) : now.getFullYear();
  const month = rawMonth ? parseInt(rawMonth, 10) : now.getMonth() + 1;

  if (isNaN(year) || year < 2000 || year > 2100) {
    return sendError(res, 400, 'INVALID_YEAR', 'year는 2000~2100 사이의 정수여야 합니다.');
  }

  if (isNaN(month) || month < 1 || month > 12) {
    return sendError(res, 400, 'INVALID_MONTH', 'month는 1~12 사이의 정수여야 합니다.');
  }

  try {
    // 해당 월 수입 조회
    const incomeRows = await dbAll(
      `SELECT id, track, amount, memo
       FROM monthly_income
       WHERE household_id = ? AND year = ? AND month = ?`,
      [householdId, year, month]
    );

    // track 기준 맵 구성
    const incomeByTrack = {};
    incomeRows.forEach((row) => {
      incomeByTrack[row.track] = row;
    });

    // 5개 트랙 전부 포함 (DB에 없으면 기본값)
    let total = 0;
    const records = TRACKS.map((track) => {
      const row = incomeByTrack[track];
      const amount = row ? Number(row.amount) : 0;
      total += amount;
      return {
        id: row ? row.id : null,
        track,
        amount,
        memo: row ? (row.memo ?? '') : '',
      };
    });

    // 월별 목표 조회 (period_type='monthly', period_index=month, year=year)
    const goalRows = await dbAll(
      `SELECT track, target_value
       FROM goals
       WHERE household_id = ?
         AND period_type = 'monthly'
         AND goal_type = 'amount'
         AND year = ?
         AND period_index = ?`,
      [householdId, year, month]
    );

    const goalByTrack = {};
    goalRows.forEach((row) => {
      goalByTrack[row.track] = Number(row.target_value);
    });

    let goalTotal = 0;
    const monthlyGoals = {};
    TRACKS.forEach((track) => {
      const goalValue = goalByTrack.hasOwnProperty(track) ? goalByTrack[track] : null;
      monthlyGoals[track] = goalValue;
      if (goalValue !== null) {
        goalTotal += goalValue;
      }
    });
    // 목표가 하나도 없으면 total도 null
    const hasAnyGoal = Object.values(monthlyGoals).some((v) => v !== null);
    monthlyGoals.total = hasAnyGoal ? goalTotal : null;

    return sendSuccess(res, {
      year,
      month,
      records,
      total,
      monthly_goals: monthlyGoals,
    });
  } catch (err) {
    console.error('[GET /api/monthly-income] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/monthly-income
// ────────────────────────────────────────────────────────────
/**
 * 트랙별 수입 일괄 저장 (UPSERT)
 *
 * 인증: 필요 (JWT Bearer Token)
 * 요청 Body:
 * {
 *   "year": 2026,
 *   "month": 5,
 *   "entries": [
 *     { "track": "job",     "amount": 4000000, "memo": "기본급" },
 *     { "track": "lecture", "amount": 500000,  "memo": "" }
 *   ]
 * }
 *
 * 응답 200:
 *   { "year": 2026, "month": 5, "saved": 2 }
 *
 * 에러:
 *   400 MISSING_FIELDS    — year, month, entries 누락
 *   400 INVALID_YEAR      — year 범위 오류
 *   400 INVALID_MONTH     — month 범위 오류 (1~12)
 *   400 INVALID_ENTRIES   — entries가 배열이 아니거나 비어있음
 *   400 INVALID_TRACK     — 허용되지 않는 track 값
 *   400 INVALID_AMOUNT    — amount가 0 미만 정수
 *   401 UNAUTHORIZED      — 인증 실패
 */
router.post('/', async (req, res) => {
  const { householdId } = req.user;
  const { year, month, entries } = req.body;

  // 필수 필드 검증
  if (year === undefined || year === null || month === undefined || month === null || entries === undefined || entries === null) {
    return sendError(res, 400, 'MISSING_FIELDS', 'year, month, entries는 필수 항목입니다.');
  }

  const parsedYear = parseInt(year, 10);
  const parsedMonth = parseInt(month, 10);

  if (isNaN(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
    return sendError(res, 400, 'INVALID_YEAR', 'year는 2000~2100 사이의 정수여야 합니다.');
  }

  if (isNaN(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
    return sendError(res, 400, 'INVALID_MONTH', 'month는 1~12 사이의 정수여야 합니다.');
  }

  if (!Array.isArray(entries) || entries.length === 0) {
    return sendError(res, 400, 'INVALID_ENTRIES', 'entries는 비어있지 않은 배열이어야 합니다.');
  }

  // 각 entry 유효성 검증
  for (const entry of entries) {
    if (!TRACKS.includes(entry.track)) {
      return sendError(
        res,
        400,
        'INVALID_TRACK',
        `track 값이 올바르지 않습니다. 허용 값: ${TRACKS.join(', ')}`
      );
    }

    const parsedAmount = parseInt(entry.amount, 10);
    if (isNaN(parsedAmount) || parsedAmount < 0) {
      return sendError(res, 400, 'INVALID_AMOUNT', 'amount는 0 이상의 정수여야 합니다.');
    }
  }

  try {
    for (const entry of entries) {
      const id = uuidv4();
      const amount = parseInt(entry.amount, 10);
      const memo = entry.memo ?? '';
      await dbRun(
        `INSERT INTO monthly_income (id, household_id, year, month, track, amount, memo)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (household_id, year, month, track)
         DO UPDATE SET amount = excluded.amount, memo = excluded.memo, updated_at = datetime('now')`,
        [id, householdId, parsedYear, parsedMonth, entry.track, amount, memo]
      );
    }

    return sendSuccess(res, {
      year: parsedYear,
      month: parsedMonth,
      saved: entries.length,
    });
  } catch (err) {
    console.error('[POST /api/monthly-income] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
