'use strict';

/**
 * 주제 세부 항목(Topic Items) 라우트
 *
 * GET    /api/topics/:id/items                  — 항목 목록 조회
 * POST   /api/topics/:id/items                  — 항목 생성
 * PATCH  /api/topics/:id/items/:item_id          — 항목 수정
 * DELETE /api/topics/:id/items/:item_id          — 항목 삭제
 * PATCH  /api/topics/:id/items/:item_id/complete — 일회성 항목 완료 처리
 *
 * 보안:
 *   - 모든 라우트 JWT authMiddleware 적용
 *   - 수정/삭제는 topic의 user_id 소유권 확인
 *   - household_id 기반 데이터 격리
 */

const express = require('express');
const { dbGet, dbAll, dbRun } = require('../db/connection');
const authMiddleware = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');

const router = express.Router({ mergeParams: true });
router.use(authMiddleware);

// ────────────────────────────────────────────────────────────
// 상수
// ────────────────────────────────────────────────────────────
const ITEM_TRACK_TYPES = ['count', 'time', 'check'];
const RECURRENCE_TYPES = ['recurring', 'one_time'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// ────────────────────────────────────────────────────────────
// GET /api/topics/:id/items
// ────────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  const { householdId } = req.user;
  const { id: topicId } = req.params;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topicId]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;

    const items = await dbAll(
      `SELECT * FROM topic_items WHERE topic_id = ? ORDER BY sort_order ASC, created_at ASC`,
      [topicId]
    );

    const result = [];
    for (const item of items) {
      // 이번 달 월간 목표
      const monthlyGoal = await dbGet(
        `SELECT target_value FROM topic_goals
         WHERE item_id = ? AND year = ? AND month = ?`,
        [item.id, year, month]
      );

      // 이번 달 누적 실적
      const monthlyActual = await dbGet(
        `SELECT COALESCE(SUM(value), 0) as total
         FROM topic_logs
         WHERE item_id = ? AND log_date LIKE ?`,
        [item.id, `${year}-${String(month).padStart(2, '0')}-%`]
      );

      result.push({
        ...item,
        monthly_goal: monthlyGoal ? monthlyGoal.target_value : null,
        monthly_actual: monthlyActual ? monthlyActual.total : 0,
      });
    }

    return sendSuccess(res, result);
  } catch (err) {
    console.error('[GET /api/topics/:id/items] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/topics/:id/items
// Body: { name, track_type, unit, recurrence_type, sort_order, monthly_goal }
// ────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const { id: topicId } = req.params;
  const { name, track_type, unit, recurrence_type, sort_order, monthly_goal } = req.body;

  if (!name || !track_type) {
    return sendError(res, 400, 'MISSING_FIELDS', 'name과 track_type은 필수 항목입니다.');
  }
  if (!ITEM_TRACK_TYPES.includes(track_type)) {
    return sendError(
      res,
      400,
      'INVALID_TRACK_TYPE',
      `track_type은 ${ITEM_TRACK_TYPES.join(', ')} 중 하나여야 합니다.`
    );
  }
  if (recurrence_type && !RECURRENCE_TYPES.includes(recurrence_type)) {
    return sendError(
      res,
      400,
      'INVALID_RECURRENCE_TYPE',
      `recurrence_type은 ${RECURRENCE_TYPES.join(', ')} 중 하나여야 합니다.`
    );
  }

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topicId]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }
    if (topic.user_id !== userId) {
      return sendError(res, 403, 'FORBIDDEN', '본인의 주제에만 항목을 추가할 수 있습니다.');
    }

    const itemId = crypto.randomUUID();
    const now = new Date().toISOString();
    const rt = recurrence_type || 'recurring';
    const so = sort_order !== undefined ? sort_order : 0;

    await dbRun(
      `INSERT INTO topic_items (id, topic_id, name, track_type, unit, recurrence_type, sort_order, is_active, is_completed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
      [itemId, topicId, name, track_type, unit || null, rt, so, now, now]
    );

    let goalData = null;
    if (monthly_goal && monthly_goal.year && monthly_goal.month && monthly_goal.target_value !== undefined) {
      const goalId = crypto.randomUUID();
      await dbRun(
        `INSERT INTO topic_goals (id, topic_id, item_id, year, month, target_value, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [goalId, topicId, itemId, monthly_goal.year, monthly_goal.month, monthly_goal.target_value, now, now]
      );
      goalData = { id: goalId, target_value: monthly_goal.target_value };
    }

    const item = await dbGet(`SELECT * FROM topic_items WHERE id = ?`, [itemId]);
    return sendSuccess(res, { ...item, monthly_goal: goalData }, 201);
  } catch (err) {
    console.error('[POST /api/topics/:id/items] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// PATCH /api/topics/:id/items/:item_id
// Body: { name?, track_type?, unit?, recurrence_type?, sort_order?, is_active? }
// ────────────────────────────────────────────────────────────
router.patch('/:item_id', async (req, res) => {
  const { userId, householdId } = req.user;
  const { id: topicId, item_id } = req.params;
  const { name, track_type, unit, recurrence_type, sort_order, is_active } = req.body;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topicId]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }
    if (topic.user_id !== userId) {
      return sendError(res, 403, 'FORBIDDEN', '본인의 주제 항목만 수정할 수 있습니다.');
    }

    const item = await dbGet(`SELECT * FROM topic_items WHERE id = ? AND topic_id = ?`, [item_id, topicId]);
    if (!item) {
      return sendError(res, 404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    }

    if (track_type && !ITEM_TRACK_TYPES.includes(track_type)) {
      return sendError(
        res,
        400,
        'INVALID_TRACK_TYPE',
        `track_type은 ${ITEM_TRACK_TYPES.join(', ')} 중 하나여야 합니다.`
      );
    }
    if (recurrence_type && !RECURRENCE_TYPES.includes(recurrence_type)) {
      return sendError(
        res,
        400,
        'INVALID_RECURRENCE_TYPE',
        `recurrence_type은 ${RECURRENCE_TYPES.join(', ')} 중 하나여야 합니다.`
      );
    }

    const now = new Date().toISOString();
    await dbRun(
      `UPDATE topic_items SET
        name            = COALESCE(?, name),
        track_type      = COALESCE(?, track_type),
        unit            = COALESCE(?, unit),
        recurrence_type = COALESCE(?, recurrence_type),
        sort_order      = COALESCE(?, sort_order),
        is_active       = COALESCE(?, is_active),
        updated_at      = ?
       WHERE id = ?`,
      [
        name || null,
        track_type || null,
        unit !== undefined ? unit : null,
        recurrence_type || null,
        sort_order !== undefined ? sort_order : null,
        is_active !== undefined ? (is_active ? 1 : 0) : null,
        now,
        item_id,
      ]
    );

    const updated = await dbGet(`SELECT * FROM topic_items WHERE id = ?`, [item_id]);
    return sendSuccess(res, updated);
  } catch (err) {
    console.error('[PATCH /api/topics/:id/items/:item_id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// DELETE /api/topics/:id/items/:item_id
// ────────────────────────────────────────────────────────────
router.delete('/:item_id', async (req, res) => {
  const { userId, householdId } = req.user;
  const { id: topicId, item_id } = req.params;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topicId]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }
    if (topic.user_id !== userId) {
      return sendError(res, 403, 'FORBIDDEN', '본인의 주제 항목만 삭제할 수 있습니다.');
    }

    const item = await dbGet(`SELECT * FROM topic_items WHERE id = ? AND topic_id = ?`, [item_id, topicId]);
    if (!item) {
      return sendError(res, 404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    }

    // 로그가 있으면 삭제 거부
    const logCount = await dbGet(
      `SELECT COUNT(*) as cnt FROM topic_logs WHERE item_id = ?`,
      [item_id]
    );
    if (logCount && logCount.cnt > 0) {
      return sendError(
        res,
        409,
        'ITEM_HAS_LOGS',
        '기록이 있는 항목은 삭제할 수 없습니다. is_active=0으로 비활성화하세요.'
      );
    }

    await dbRun(`DELETE FROM topic_items WHERE id = ?`, [item_id]);
    return sendSuccess(res, { deleted: true });
  } catch (err) {
    console.error('[DELETE /api/topics/:id/items/:item_id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// PATCH /api/topics/:id/items/:item_id/complete
// Body: { log_date, memo }
// ────────────────────────────────────────────────────────────
router.patch('/:item_id/complete', async (req, res) => {
  const { userId, householdId } = req.user;
  const { id: topicId, item_id } = req.params;
  const { log_date, memo } = req.body;

  if (!log_date) {
    return sendError(res, 400, 'MISSING_FIELDS', 'log_date는 필수 항목입니다.');
  }
  if (!DATE_REGEX.test(log_date)) {
    return sendError(res, 400, 'INVALID_DATE', 'log_date는 YYYY-MM-DD 형식이어야 합니다.');
  }

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topicId]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    const item = await dbGet(`SELECT * FROM topic_items WHERE id = ? AND topic_id = ?`, [item_id, topicId]);
    if (!item) {
      return sendError(res, 404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    }
    if (item.recurrence_type !== 'one_time') {
      return sendError(
        res,
        400,
        'NOT_ONE_TIME',
        '일회성(one_time) 항목만 완료 처리할 수 있습니다.'
      );
    }

    const now = new Date().toISOString();

    // topic_logs UPSERT (item_id + user_id + log_date 기준)
    const existing = await dbGet(
      `SELECT id FROM topic_logs WHERE item_id = ? AND user_id = ? AND log_date = ?`,
      [item_id, userId, log_date]
    );
    if (existing) {
      await dbRun(
        `UPDATE topic_logs SET value = 1, memo = ?, updated_at = ? WHERE id = ?`,
        [memo || '', now, existing.id]
      );
    } else {
      const logId = crypto.randomUUID();
      await dbRun(
        `INSERT INTO topic_logs (id, topic_id, item_id, user_id, log_date, value, memo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [logId, topicId, item_id, userId, log_date, memo || '', now, now]
      );
    }

    // topic_items 완료 처리
    await dbRun(
      `UPDATE topic_items SET is_completed = 1, completed_at = ?, updated_at = ? WHERE id = ?`,
      [log_date, now, item_id]
    );

    const updated = await dbGet(`SELECT * FROM topic_items WHERE id = ?`, [item_id]);
    return sendSuccess(res, updated);
  } catch (err) {
    console.error('[PATCH /api/topics/:id/items/:item_id/complete] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
