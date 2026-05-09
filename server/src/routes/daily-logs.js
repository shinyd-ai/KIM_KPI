'use strict';

/**
 * 일간 체크인 라우트
 *
 * GET  /api/daily-logs        — 특정 날짜의 내 로그 + 배우자 요약 조회
 * POST /api/daily-logs        — 트랙별 체크인 일괄 저장 (UPSERT)
 *
 * 보안:
 *   - 모든 라우트에 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리 (다른 가구 접근 불가)
 *   - 배우자는 같은 household_id를 가진 다른 user_id로만 조회 (is_done 요약만 노출)
 *   - 민감 정보 응답 미포함
 *
 * Query:
 *   ?date=YYYY-MM-DD   (생략 시 오늘 날짜 사용)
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
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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
// GET /api/daily-logs
// ────────────────────────────────────────────────────────────
/**
 * 특정 날짜의 내 로그 + 배우자 요약 조회
 *
 * 인증: 필요 (JWT Bearer Token)
 * Query: ?date=YYYY-MM-DD (생략 시 오늘)
 *
 * 응답 200:
 * {
 *   "date": "2026-05-06",
 *   "my_logs": [
 *     { "id": "uuid", "track": "job", "is_done": true, "memo": "..." },
 *     ...5개
 *   ],
 *   "spouse_summary": {
 *     "job": true, "lecture": false, "dev": false, "airbnb": true, "invest": false
 *   }
 * }
 *
 * - my_logs는 기록이 없어도 5개 트랙 전부 반환 (is_done: false, memo: '')
 * - spouse_summary는 배우자 없으면 모든 트랙 false
 *
 * 에러:
 *   400 INVALID_DATE — date 형식이 YYYY-MM-DD가 아님
 *   401 UNAUTHORIZED — 인증 실패
 */
router.get('/', async (req, res) => {
  const { userId, householdId } = req.user;

  // 날짜 파라미터 처리
  const rawDate = req.query.date;
  const date = rawDate || getTodayString();

  if (!DATE_REGEX.test(date)) {
    return sendError(res, 400, 'INVALID_DATE', 'date는 YYYY-MM-DD 형식이어야 합니다.');
  }

  try {
    // 1. 내 로그 조회
    const myRows = await dbAll(
      `SELECT id, track, is_done, memo
       FROM daily_logs
       WHERE user_id = ? AND log_date = ?`,
      [userId, date]
    );

    // track → 행 매핑
    const myRowByTrack = {};
    myRows.forEach((row) => {
      myRowByTrack[row.track] = row;
    });

    // 5개 트랙 전부 포함 (기록 없으면 기본값)
    const myLogs = TRACKS.map((track) => {
      const row = myRowByTrack[track];
      return {
        id: row ? row.id : null,
        track,
        is_done: row ? row.is_done === 1 || row.is_done === true : false,
        memo: row ? (row.memo ?? '') : '',
      };
    });

    // 2. 배우자 user_id 조회 (같은 household, 다른 user)
    const spouse = await dbGet(
      `SELECT id FROM users WHERE household_id = ? AND id != ?`,
      [householdId, userId]
    );

    // 3. 배우자 요약 (is_done 여부만)
    const spouseSummary = {};
    TRACKS.forEach((track) => {
      spouseSummary[track] = false;
    });

    if (spouse) {
      const spouseRows = await dbAll(
        `SELECT track, is_done
         FROM daily_logs
         WHERE user_id = ? AND log_date = ?`,
        [spouse.id, date]
      );
      spouseRows.forEach((row) => {
        spouseSummary[row.track] = row.is_done === 1 || row.is_done === true;
      });
    }

    return sendSuccess(res, {
      date,
      my_logs: myLogs,
      spouse_summary: spouseSummary,
    });
  } catch (err) {
    console.error('[GET /api/daily-logs] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/daily-logs
// ────────────────────────────────────────────────────────────
/**
 * 트랙별 체크인 일괄 저장 (UPSERT)
 *
 * 인증: 필요 (JWT Bearer Token)
 * 요청 Body:
 * {
 *   "date": "2026-05-06",
 *   "logs": [
 *     { "track": "job",     "is_done": true,  "memo": "..." },
 *     { "track": "lecture", "is_done": false, "memo": "" },
 *     ...
 *   ]
 * }
 *
 * 응답 200:
 *   { "date": "2026-05-06", "saved": 5 }
 *
 * 에러:
 *   400 MISSING_FIELDS — date 또는 logs 누락
 *   400 INVALID_DATE   — date 형식 오류
 *   400 INVALID_TRACK  — 허용되지 않는 track 값
 *   400 INVALID_LOGS   — logs가 배열이 아니거나 비어있음
 *   401 UNAUTHORIZED   — 인증 실패
 */
router.post('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const { date, logs } = req.body;

  // 1. 필수 필드 검증
  if (!date || !logs) {
    return sendError(res, 400, 'MISSING_FIELDS', 'date와 logs는 필수 항목입니다.');
  }

  // 2. 날짜 형식 검증
  if (!DATE_REGEX.test(date)) {
    return sendError(res, 400, 'INVALID_DATE', 'date는 YYYY-MM-DD 형식이어야 합니다.');
  }

  // 3. logs 배열 검증
  if (!Array.isArray(logs) || logs.length === 0) {
    return sendError(res, 400, 'INVALID_LOGS', 'logs는 비어있지 않은 배열이어야 합니다.');
  }

  // 4. 각 log 항목의 track 유효성 검증
  for (const log of logs) {
    if (!TRACKS.includes(log.track)) {
      return sendError(
        res,
        400,
        'INVALID_TRACK',
        `track 값이 올바르지 않습니다. 허용 값: ${TRACKS.join(', ')}`
      );
    }
  }

  try {
    // 5. UPSERT: 각 log를 INSERT OR REPLACE
    //    UNIQUE (user_id, log_date, track) 충돌 시 is_done, memo, updated_at 갱신
    for (const log of logs) {
      const id = uuidv4();
      const isDone = log.is_done ? 1 : 0;
      const memo = log.memo ?? '';
      await dbRun(
        `INSERT INTO daily_logs (id, household_id, user_id, log_date, track, is_done, memo)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, log_date, track)
         DO UPDATE SET
           is_done    = excluded.is_done,
           memo       = excluded.memo,
           updated_at = datetime('now')`,
        [id, householdId, userId, date, log.track, isDone, memo]
      );
    }

    return sendSuccess(res, {
      date,
      saved: logs.length,
    });
  } catch (err) {
    console.error('[POST /api/daily-logs] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
