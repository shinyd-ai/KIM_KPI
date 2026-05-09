'use strict';

/**
 * 목표 관리 라우트
 *
 * GET    /api/goals        — 연도별 목표 목록 조회
 * POST   /api/goals        — 새 목표 생성
 * PATCH  /api/goals/:id    — 목표 수정
 * DELETE /api/goals/:id    — 목표 삭제
 *
 * 보안:
 *   - 모든 라우트에 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리 (다른 가구 접근 불가)
 *   - 민감 정보 응답 미포함
 *
 * Query (GET):
 *   ?year=YYYY             (필수)
 *   &period_type=annual    (선택: annual|halfyear|quarterly|monthly|weekly|daily)
 *   &track=job             (선택: job|lecture|dev|airbnb|invest)
 *
 * period_type: annual | halfyear | quarterly | monthly | weekly | daily
 * goal_type:   amount | action
 * track:       job | lecture | dev | airbnb | invest (null 허용)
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
const PERIOD_TYPES = ['annual', 'halfyear', 'quarterly', 'monthly', 'weekly', 'daily'];
const GOAL_TYPES = ['amount', 'action'];

// ────────────────────────────────────────────────────────────
// GET /api/goals
// ────────────────────────────────────────────────────────────
/**
 * 연도별 목표 목록 조회
 *
 * 인증: 필요 (JWT Bearer Token)
 * Query:
 *   ?year=YYYY            (필수)
 *   &period_type=annual   (선택)
 *   &track=job            (선택)
 *
 * 응답 200:
 * [
 *   {
 *     "id": "uuid",
 *     "period_type": "annual",
 *     "goal_type": "amount",
 *     "track": null,
 *     "year": 2026,
 *     "period_index": 1,
 *     "target_value": 10000000000,
 *     "target_action": null,
 *     "parent_goal_id": null,
 *     "created_at": "...",
 *     "updated_at": "..."
 *   }
 * ]
 *
 * 에러:
 *   400 MISSING_YEAR      — year 쿼리 파라미터 누락
 *   400 INVALID_YEAR      — year 범위 오류
 *   400 INVALID_PERIOD    — 허용되지 않는 period_type 값
 *   400 INVALID_TRACK     — 허용되지 않는 track 값
 *   401 UNAUTHORIZED      — 인증 실패
 */
router.get('/', async (req, res) => {
  const { householdId } = req.user;
  const { year: rawYear, period_type, track } = req.query;

  if (!rawYear) {
    return sendError(res, 400, 'MISSING_YEAR', 'year 쿼리 파라미터는 필수입니다.');
  }

  const year = parseInt(rawYear, 10);
  if (isNaN(year) || year < 2000 || year > 2100) {
    return sendError(res, 400, 'INVALID_YEAR', 'year는 2000~2100 사이의 정수여야 합니다.');
  }

  if (period_type && !PERIOD_TYPES.includes(period_type)) {
    return sendError(
      res,
      400,
      'INVALID_PERIOD',
      `period_type 값이 올바르지 않습니다. 허용 값: ${PERIOD_TYPES.join(', ')}`
    );
  }

  if (track && !TRACKS.includes(track)) {
    return sendError(
      res,
      400,
      'INVALID_TRACK',
      `track 값이 올바르지 않습니다. 허용 값: ${TRACKS.join(', ')}`
    );
  }

  try {
    // 동적 WHERE 절 구성
    const conditions = ['household_id = ?', 'year = ?'];
    const params = [householdId, year];

    if (period_type) {
      conditions.push('period_type = ?');
      params.push(period_type);
    }

    if (track) {
      conditions.push('track = ?');
      params.push(track);
    }

    const sql = `
      SELECT id, period_type, goal_type, track, year, period_index,
             target_value, target_action, parent_goal_id, created_at, updated_at
      FROM goals
      WHERE ${conditions.join(' AND ')}
      ORDER BY period_type, period_index, track
    `;

    const goals = await dbAll(sql, params);

    // target_value를 숫자로 변환
    const result = goals.map((g) => ({
      ...g,
      target_value: g.target_value !== null && g.target_value !== undefined ? Number(g.target_value) : null,
    }));

    return sendSuccess(res, result);
  } catch (err) {
    console.error('[GET /api/goals] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/goals
// ────────────────────────────────────────────────────────────
/**
 * 새 목표 생성
 *
 * 인증: 필요 (JWT Bearer Token)
 * 요청 Body:
 * {
 *   "period_type": "monthly",
 *   "goal_type": "amount",
 *   "track": "lecture",         // 선택 (amount 유형 트랙별 목표 시 필요)
 *   "year": 2026,
 *   "period_index": 5,          // 선택 (monthly=월, weekly=주차, quarterly=분기, halfyear=반기)
 *   "target_value": 1000000,    // amount 유형 필수, 0 이상 정수
 *   "target_action": null,      // action 유형 필수
 *   "parent_goal_id": null      // 선택
 * }
 *
 * 응답 201:
 *   저장된 goal 객체
 *
 * 에러:
 *   400 MISSING_FIELDS    — period_type, goal_type, year 누락
 *   400 INVALID_PERIOD    — 허용되지 않는 period_type 값
 *   400 INVALID_GOAL_TYPE — 허용되지 않는 goal_type 값
 *   400 INVALID_TRACK     — 허용되지 않는 track 값
 *   400 INVALID_YEAR      — year 범위 오류
 *   400 MISSING_TARGET    — amount 유형에 target_value 누락, action 유형에 target_action 누락
 *   400 INVALID_AMOUNT    — target_value가 0 미만
 *   401 UNAUTHORIZED      — 인증 실패
 */
router.post('/', async (req, res) => {
  const { householdId } = req.user;
  const {
    period_type,
    goal_type,
    track,
    year,
    period_index,
    target_value,
    target_action,
    parent_goal_id,
  } = req.body;

  // 필수 필드 검증
  if (!period_type || !goal_type || year === undefined || year === null) {
    return sendError(res, 400, 'MISSING_FIELDS', 'period_type, goal_type, year는 필수 항목입니다.');
  }

  if (!PERIOD_TYPES.includes(period_type)) {
    return sendError(
      res,
      400,
      'INVALID_PERIOD',
      `period_type 값이 올바르지 않습니다. 허용 값: ${PERIOD_TYPES.join(', ')}`
    );
  }

  if (!GOAL_TYPES.includes(goal_type)) {
    return sendError(
      res,
      400,
      'INVALID_GOAL_TYPE',
      `goal_type 값이 올바르지 않습니다. 허용 값: ${GOAL_TYPES.join(', ')}`
    );
  }

  if (track !== undefined && track !== null && !TRACKS.includes(track)) {
    return sendError(
      res,
      400,
      'INVALID_TRACK',
      `track 값이 올바르지 않습니다. 허용 값: ${TRACKS.join(', ')}`
    );
  }

  const parsedYear = parseInt(year, 10);
  if (isNaN(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
    return sendError(res, 400, 'INVALID_YEAR', 'year는 2000~2100 사이의 정수여야 합니다.');
  }

  // goal_type 별 필수 필드 검증
  if (goal_type === 'amount') {
    if (target_value === undefined || target_value === null) {
      return sendError(res, 400, 'MISSING_TARGET', 'amount 유형 목표는 target_value가 필수입니다.');
    }
    const parsedValue = parseInt(target_value, 10);
    if (isNaN(parsedValue) || parsedValue < 0) {
      return sendError(res, 400, 'INVALID_AMOUNT', 'target_value는 0 이상의 정수여야 합니다.');
    }
  }

  if (goal_type === 'action') {
    if (!target_action) {
      return sendError(res, 400, 'MISSING_TARGET', 'action 유형 목표는 target_action이 필수입니다.');
    }
  }

  try {
    const id = uuidv4();
    const parsedPeriodIndex = period_index !== undefined && period_index !== null ? parseInt(period_index, 10) : null;
    const parsedTargetValue = goal_type === 'amount' ? parseInt(target_value, 10) : null;
    const parsedTargetAction = goal_type === 'action' ? target_action : null;
    const trackVal = track ?? null;
    const parentGoalId = parent_goal_id ?? null;

    await dbRun(
      `INSERT INTO goals (id, household_id, period_type, goal_type, track, year, period_index, target_value, target_action, parent_goal_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, householdId, period_type, goal_type, trackVal, parsedYear, parsedPeriodIndex, parsedTargetValue, parsedTargetAction, parentGoalId]
    );

    const saved = await dbGet(
      `SELECT id, period_type, goal_type, track, year, period_index, target_value, target_action, parent_goal_id, created_at, updated_at
       FROM goals WHERE id = ?`,
      [id]
    );

    return res.status(201).json({
      success: true,
      data: {
        ...saved,
        target_value: saved.target_value !== null && saved.target_value !== undefined ? Number(saved.target_value) : null,
      },
      error: null,
    });
  } catch (err) {
    console.error('[POST /api/goals] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// PATCH /api/goals/:id
// ────────────────────────────────────────────────────────────
/**
 * 목표 수정
 *
 * 인증: 필요 (JWT Bearer Token)
 * URL Param: :id — 목표 UUID
 * 요청 Body (부분 수정 가능):
 * {
 *   "target_value": 2000000,
 *   "target_action": null,
 *   "period_index": 6,
 *   "parent_goal_id": null
 * }
 *
 * 응답 200:
 *   수정된 goal 객체
 *
 * 에러:
 *   400 NO_FIELDS         — 수정할 필드 없음
 *   400 INVALID_AMOUNT    — target_value가 0 미만
 *   401 UNAUTHORIZED      — 인증 실패
 *   404 NOT_FOUND         — 해당 ID 목표 없음 또는 타 가구 목표
 */
router.patch('/:id', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;
  const { target_value, target_action, period_index, parent_goal_id } = req.body;

  // household_id 검증: 자기 가구 것만 수정 가능
  const existing = await dbGet(
    `SELECT id FROM goals WHERE id = ? AND household_id = ?`,
    [id, householdId]
  );

  if (!existing) {
    return sendError(res, 404, 'NOT_FOUND', '해당 목표를 찾을 수 없습니다.');
  }

  // 수정할 필드 구성
  const setClauses = [];
  const params = [];

  if (target_value !== undefined) {
    const parsedValue = parseInt(target_value, 10);
    if (isNaN(parsedValue) || parsedValue < 0) {
      return sendError(res, 400, 'INVALID_AMOUNT', 'target_value는 0 이상의 정수여야 합니다.');
    }
    setClauses.push('target_value = ?');
    params.push(parsedValue);
  }

  if (target_action !== undefined) {
    setClauses.push('target_action = ?');
    params.push(target_action);
  }

  if (period_index !== undefined) {
    const parsedIndex = period_index !== null ? parseInt(period_index, 10) : null;
    setClauses.push('period_index = ?');
    params.push(parsedIndex);
  }

  if (parent_goal_id !== undefined) {
    setClauses.push('parent_goal_id = ?');
    params.push(parent_goal_id);
  }

  if (setClauses.length === 0) {
    return sendError(res, 400, 'NO_FIELDS', '수정할 필드가 없습니다.');
  }

  setClauses.push("updated_at = datetime('now')");
  params.push(id);

  try {
    await dbRun(
      `UPDATE goals SET ${setClauses.join(', ')} WHERE id = ?`,
      params
    );

    const updated = await dbGet(
      `SELECT id, period_type, goal_type, track, year, period_index, target_value, target_action, parent_goal_id, created_at, updated_at
       FROM goals WHERE id = ?`,
      [id]
    );

    return sendSuccess(res, {
      ...updated,
      target_value: updated.target_value !== null && updated.target_value !== undefined ? Number(updated.target_value) : null,
    });
  } catch (err) {
    console.error('[PATCH /api/goals/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// DELETE /api/goals/:id
// ────────────────────────────────────────────────────────────
/**
 * 목표 삭제
 *
 * 인증: 필요 (JWT Bearer Token)
 * URL Param: :id — 목표 UUID
 *
 * 응답 200:
 *   { "message": "삭제되었습니다." }
 *
 * 에러:
 *   401 UNAUTHORIZED — 인증 실패
 *   404 NOT_FOUND    — 해당 ID 목표 없음 또는 타 가구 목표
 */
router.delete('/:id', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;

  // household_id 검증: 자기 가구 것만 삭제 가능
  const existing = await dbGet(
    `SELECT id FROM goals WHERE id = ? AND household_id = ?`,
    [id, householdId]
  );

  if (!existing) {
    return sendError(res, 404, 'NOT_FOUND', '해당 목표를 찾을 수 없습니다.');
  }

  try {
    await dbRun(`DELETE FROM goals WHERE id = ?`, [id]);

    return sendSuccess(res, { message: '삭제되었습니다.' });
  } catch (err) {
    console.error('[DELETE /api/goals/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
