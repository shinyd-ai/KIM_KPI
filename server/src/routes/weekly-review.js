'use strict';

/**
 * 주간 회고 라우트
 *
 * GET  /api/weekly-review             — 특정 주의 가구 전체 회고 조회
 * POST /api/weekly-review             — 내 주간 회고 저장 (UPSERT)
 * GET  /api/weekly-review/checkin     — 특정 주의 일별 체크인 집계 조회
 *
 * 보안:
 *   - 모든 라우트에 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리 (다른 가구 접근 불가)
 *   - 민감 정보 응답 미포함
 *
 * Query (GET /api/weekly-review):
 *   ?year=YYYY&week=WW   (생략 시 현재 ISO 주차 사용)
 *
 * Query (GET /api/weekly-review/checkin):
 *   ?week_start=YYYY-MM-DD  (필수)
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
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// ────────────────────────────────────────────────────────────
// 유틸: ISO 주차 계산 헬퍼 (목요일 기준)
// ────────────────────────────────────────────────────────────
function getISOWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  const week1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);
}

function getWeekMonday(year, week) {
  const jan4 = new Date(year, 0, 4);
  const dayOfWeek = (jan4.getDay() + 6) % 7;
  const monday = new Date(jan4.getTime() - dayOfWeek * 86400000 + (week - 1) * 7 * 86400000);
  return monday;
}

function toDateStr(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getCurrentISOYear() {
  const now = new Date();
  // ISO year: 목요일이 포함된 연도
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  return d.getFullYear();
}

// ────────────────────────────────────────────────────────────
// GET /api/weekly-review/checkin
// (반드시 GET /api/weekly-review 보다 먼저 등록해야 라우트 충돌 없음)
// ────────────────────────────────────────────────────────────
/**
 * 특정 주의 가구 전체 일별 체크인 집계 조회
 *
 * 인증: 필요 (JWT Bearer Token)
 * Query: ?week_start=YYYY-MM-DD (필수, 월요일 날짜)
 *
 * 응답 200:
 * {
 *   "week_start": "2026-05-04",
 *   "users": [
 *     {
 *       "user_id": "...",
 *       "user_name": "남편",
 *       "is_me": true,
 *       "daily": {
 *         "2026-05-04": { "job": true, "lecture": false, "dev": false, "airbnb": true, "invest": false },
 *         "2026-05-05": { ... }
 *       },
 *       "totals": { "job": 1, "lecture": 1, "dev": 0, "airbnb": 1, "invest": 0 }
 *     }
 *   ]
 * }
 *
 * 에러:
 *   400 MISSING_WEEK_START — week_start 쿼리 파라미터 누락
 *   400 INVALID_DATE       — week_start 형식 오류
 *   401 UNAUTHORIZED       — 인증 실패
 */
router.get('/checkin', async (req, res) => {
  const { userId, householdId } = req.user;
  const { week_start } = req.query;

  if (!week_start) {
    return sendError(res, 400, 'MISSING_WEEK_START', 'week_start 쿼리 파라미터는 필수입니다.');
  }

  if (!DATE_REGEX.test(week_start)) {
    return sendError(res, 400, 'INVALID_DATE', 'week_start는 YYYY-MM-DD 형식이어야 합니다.');
  }

  try {
    // 7일 날짜 목록 생성 (월~일)
    const dates = [];
    const startDate = new Date(week_start);
    for (let i = 0; i < 7; i++) {
      const d = new Date(startDate.getTime() + i * 86400000);
      dates.push(toDateStr(d));
    }

    // 가구 내 전체 사용자 조회
    const householdUsers = await dbAll(
      `SELECT id, name FROM users WHERE household_id = ?`,
      [householdId]
    );

    // 해당 주의 가구 전체 체크인 기록 조회
    const logRows = await dbAll(
      `SELECT user_id, log_date, track, is_done
       FROM daily_logs
       WHERE household_id = ?
         AND log_date >= ?
         AND log_date <= ?`,
      [householdId, dates[0], dates[6]]
    );

    // user_id + log_date + track 기준으로 맵 구성
    const logMap = {};
    logRows.forEach((row) => {
      const key = `${row.user_id}::${row.log_date}::${row.track}`;
      logMap[key] = row.is_done === 1 || row.is_done === true;
    });

    // 사용자별 집계
    const users = householdUsers.map((u) => {
      const daily = {};
      const totals = {};

      TRACKS.forEach((track) => {
        totals[track] = 0;
      });

      dates.forEach((dateStr) => {
        daily[dateStr] = {};
        TRACKS.forEach((track) => {
          const isDone = logMap[`${u.id}::${dateStr}::${track}`] ?? false;
          daily[dateStr][track] = isDone;
          if (isDone) {
            totals[track] += 1;
          }
        });
      });

      return {
        user_id: u.id,
        user_name: u.name,
        is_me: u.id === userId,
        daily,
        totals,
      };
    });

    return sendSuccess(res, {
      week_start,
      users,
    });
  } catch (err) {
    console.error('[GET /api/weekly-review/checkin] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/weekly-review
// ────────────────────────────────────────────────────────────
/**
 * 특정 주의 가구 전체 회고 조회
 *
 * 인증: 필요 (JWT Bearer Token)
 * Query: ?year=YYYY&week=WW (생략 시 현재 ISO 주차)
 *
 * 응답 200:
 * {
 *   "year": 2026,
 *   "week": 19,
 *   "week_start": "2026-05-04",
 *   "week_end": "2026-05-10",
 *   "reviews": [
 *     { "id": "uuid", "user_id": "...", "user_name": "남편", "is_me": true, "summary": "...", "next_plan": "...", "updated_at": "..." },
 *     { "id": null,   "user_id": "...", "user_name": "아내", "is_me": false, "summary": "", "next_plan": "", "updated_at": null }
 *   ]
 * }
 *
 * - weekly_reviews 없는 user도 reviews에 포함 (id: null, summary: '', next_plan: '')
 *
 * 에러:
 *   400 INVALID_YEAR — year 형식 오류
 *   400 INVALID_WEEK — week 범위 오류 (1~53)
 *   401 UNAUTHORIZED — 인증 실패
 */
router.get('/', async (req, res) => {
  const { userId, householdId } = req.user;

  // year, week 파라미터 처리 (없으면 현재 ISO 주차)
  const now = new Date();
  const defaultYear = getCurrentISOYear();
  const defaultWeek = getISOWeek(now);

  const rawYear = req.query.year;
  const rawWeek = req.query.week;

  const year = rawYear ? parseInt(rawYear, 10) : defaultYear;
  const week = rawWeek ? parseInt(rawWeek, 10) : defaultWeek;

  if (isNaN(year) || year < 2000 || year > 2100) {
    return sendError(res, 400, 'INVALID_YEAR', 'year는 2000~2100 사이의 정수여야 합니다.');
  }

  if (isNaN(week) || week < 1 || week > 53) {
    return sendError(res, 400, 'INVALID_WEEK', 'week는 1~53 사이의 정수여야 합니다.');
  }

  try {
    // 주 시작(월요일)과 종료(일요일) 날짜 계산
    const monday = getWeekMonday(year, week);
    const sunday = new Date(monday.getTime() + 6 * 86400000);
    const weekStart = toDateStr(monday);
    const weekEnd = toDateStr(sunday);

    // 가구 내 전체 사용자 조회
    const householdUsers = await dbAll(
      `SELECT id, name FROM users WHERE household_id = ?`,
      [householdId]
    );

    // 해당 연도/주차의 회고 조회
    const reviewRows = await dbAll(
      `SELECT id, user_id, summary, next_plan, updated_at
       FROM weekly_reviews
       WHERE household_id = ? AND year = ? AND week = ?`,
      [householdId, year, week]
    );

    // user_id 기준 회고 맵
    const reviewByUserId = {};
    reviewRows.forEach((row) => {
      reviewByUserId[row.user_id] = row;
    });

    // 모든 가구 사용자에 대해 회고 포함 (없으면 기본값)
    const reviews = householdUsers.map((u) => {
      const review = reviewByUserId[u.id];
      return {
        id: review ? review.id : null,
        user_id: u.id,
        user_name: u.name,
        is_me: u.id === userId,
        summary: review ? (review.summary ?? '') : '',
        next_plan: review ? (review.next_plan ?? '') : '',
        updated_at: review ? review.updated_at : null,
      };
    });

    return sendSuccess(res, {
      year,
      week,
      week_start: weekStart,
      week_end: weekEnd,
      reviews,
    });
  } catch (err) {
    console.error('[GET /api/weekly-review] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/weekly-review
// ────────────────────────────────────────────────────────────
/**
 * 내 주간 회고 저장 (UPSERT)
 *
 * 인증: 필요 (JWT Bearer Token)
 * 요청 Body:
 * {
 *   "year": 2026,
 *   "week": 19,
 *   "summary": "이번 주 잘한 점...",
 *   "next_plan": "다음 주 계획..."  // 선택
 * }
 *
 * 응답 200:
 * { "id": "uuid", "user_id": "...", "year": 2026, "week": 19, "summary": "...", "next_plan": "...", "updated_at": "..." }
 *
 * 에러:
 *   400 MISSING_FIELDS — year, week, summary 누락
 *   400 INVALID_YEAR   — year 범위 오류
 *   400 INVALID_WEEK   — week 범위 오류 (1~53)
 *   401 UNAUTHORIZED   — 인증 실패
 */
router.post('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const { year, week, summary, next_plan } = req.body;

  // 필수 필드 검증
  if (year === undefined || year === null || week === undefined || week === null || summary === undefined || summary === null) {
    return sendError(res, 400, 'MISSING_FIELDS', 'year, week, summary는 필수 항목입니다.');
  }

  const parsedYear = parseInt(year, 10);
  const parsedWeek = parseInt(week, 10);

  if (isNaN(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
    return sendError(res, 400, 'INVALID_YEAR', 'year는 2000~2100 사이의 정수여야 합니다.');
  }

  if (isNaN(parsedWeek) || parsedWeek < 1 || parsedWeek > 53) {
    return sendError(res, 400, 'INVALID_WEEK', 'week는 1~53 사이의 정수여야 합니다.');
  }

  try {
    const id = uuidv4();
    const nextPlan = next_plan ?? '';

    await dbRun(
      `INSERT INTO weekly_reviews (id, household_id, user_id, year, week, summary, next_plan)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, year, week)
       DO UPDATE SET summary = excluded.summary, next_plan = excluded.next_plan, updated_at = datetime('now')`,
      [id, householdId, userId, parsedYear, parsedWeek, summary, nextPlan]
    );

    // UPSERT 후 저장된 레코드 조회
    const saved = await dbGet(
      `SELECT id, user_id, year, week, summary, next_plan, updated_at
       FROM weekly_reviews
       WHERE user_id = ? AND year = ? AND week = ?`,
      [userId, parsedYear, parsedWeek]
    );

    return sendSuccess(res, saved);
  } catch (err) {
    console.error('[POST /api/weekly-review] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
