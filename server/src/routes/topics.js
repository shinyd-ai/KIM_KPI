'use strict';

/**
 * 주제(Topic) 라우트
 *
 * GET    /api/topics              — 주제 목록 조회 (scope=mine|all, is_active=1|0)
 * GET    /api/topics/:id          — 주제 상세 조회 (items 포함)
 * POST   /api/topics              — 주제 생성
 * PATCH  /api/topics/:id          — 주제 수정
 * PATCH  /api/topics/:id/deactivate — 주제 비활성화
 * PATCH  /api/topics/:id/reactivate — 주제 재활성화
 * DELETE /api/topics/:id          — 주제 삭제 (로그 있으면 거부)
 * GET    /api/topics/:id/goals    — 주제 목표 조회 (?year=YYYY)
 * POST   /api/topics/:id/goals    — 주제 목표 생성/수정
 *
 * 보안:
 *   - 모든 라우트 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리
 *   - 수정/삭제는 user_id 소유권 확인
 */

const express = require('express');
const { dbGet, dbAll, dbRun } = require('../db/connection');
const authMiddleware = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');
const topicItemsRouter = require('./topic-items');

const router = express.Router();
router.use(authMiddleware);

// 세부 항목 라우터 중첩 마운팅 (/api/topics/:id/items)
router.use('/:id/items', topicItemsRouter);

// ────────────────────────────────────────────────────────────
// 상수
// ────────────────────────────────────────────────────────────
const TRACK_TYPES = ['count', 'time', 'check', 'income'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// ────────────────────────────────────────────────────────────
// 유틸
// ────────────────────────────────────────────────────────────
function getTodayString() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// ────────────────────────────────────────────────────────────
// GET /api/topics
// ────────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const scope = req.query.scope || 'mine';
  const isActive = req.query.is_active !== undefined ? parseInt(req.query.is_active, 10) : 1;
  const year = new Date().getFullYear();

  try {
    let topics;
    if (scope === 'all') {
      topics = await dbAll(
        `SELECT * FROM topics WHERE household_id = ? AND is_active = ? ORDER BY created_at ASC`,
        [householdId, isActive]
      );
    } else {
      topics = await dbAll(
        `SELECT * FROM topics WHERE user_id = ? AND is_active = ? ORDER BY created_at ASC`,
        [userId, isActive]
      );
    }

    const result = [];
    for (const topic of topics) {
      // has_items: 세부 항목 수 > 0 여부
      const itemCount = await dbGet(
        `SELECT COUNT(*) as cnt FROM topic_items WHERE topic_id = ? AND is_active = 1`,
        [topic.id]
      );
      const hasItems = itemCount && itemCount.cnt > 0;

      // annual_goal: 연간 목표 (item_id IS NULL, month IS NULL)
      const annualGoal = await dbGet(
        `SELECT id, target_value FROM topic_goals
         WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month IS NULL`,
        [topic.id, year]
      );

      // ytd_actual: 올해 누적 실적
      const ytdRow = await dbGet(
        `SELECT COALESCE(SUM(value), 0) as total
         FROM topic_logs
         WHERE topic_id = ? AND log_date LIKE ?`,
        [topic.id, `${year}-%`]
      );
      const ytdActual = ytdRow ? ytdRow.total : 0;

      result.push({
        ...topic,
        is_active: topic.is_active === 1 || topic.is_active === true ? 1 : 0,
        has_items: hasItems,
        annual_goal: annualGoal || null,
        ytd_actual: ytdActual,
      });
    }

    return sendSuccess(res, result);
  } catch (err) {
    console.error('[GET /api/topics] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/topics/:id
// ────────────────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    const items = await dbAll(
      `SELECT * FROM topic_items WHERE topic_id = ? ORDER BY sort_order ASC, created_at ASC`,
      [id]
    );

    return sendSuccess(res, {
      ...topic,
      items,
    });
  } catch (err) {
    console.error('[GET /api/topics/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/topics
// ────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const { name, track_type, unit, color, start_date, annual_goal } = req.body;

  if (!name || !track_type) {
    return sendError(res, 400, 'MISSING_FIELDS', 'name과 track_type은 필수 항목입니다.');
  }
  if (!TRACK_TYPES.includes(track_type)) {
    return sendError(
      res,
      400,
      'INVALID_TRACK_TYPE',
      `track_type은 ${TRACK_TYPES.join(', ')} 중 하나여야 합니다.`
    );
  }
  if (start_date && !DATE_REGEX.test(start_date)) {
    return sendError(res, 400, 'INVALID_DATE', 'start_date는 YYYY-MM-DD 형식이어야 합니다.');
  }

  try {
    const topicId = crypto.randomUUID();
    const now = new Date().toISOString();

    await dbRun(
      `INSERT INTO topics (id, user_id, household_id, name, track_type, unit, color, start_date, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [topicId, userId, householdId, name, track_type, unit || null, color || null, start_date || null, now, now]
    );

    let goalData = null;
    if (annual_goal && annual_goal.year && annual_goal.target_value !== undefined) {
      const goalId = crypto.randomUUID();
      await dbRun(
        `INSERT INTO topic_goals (id, topic_id, item_id, year, month, target_value, created_at, updated_at)
         VALUES (?, ?, NULL, ?, NULL, ?, ?, ?)`,
        [goalId, topicId, annual_goal.year, annual_goal.target_value, now, now]
      );
      goalData = { id: goalId, target_value: annual_goal.target_value };
    }

    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topicId]);
    return sendSuccess(res, { ...topic, annual_goal: goalData }, 201);
  } catch (err) {
    console.error('[POST /api/topics] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// PATCH /api/topics/:id
// ────────────────────────────────────────────────────────────
router.patch('/:id', async (req, res) => {
  const { userId } = req.user;
  const { id } = req.params;
  const { name, track_type, unit, color, start_date, end_date } = req.body;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.user_id !== userId) {
      return sendError(res, 403, 'FORBIDDEN', '본인의 주제만 수정할 수 있습니다.');
    }
    if (track_type && !TRACK_TYPES.includes(track_type)) {
      return sendError(
        res,
        400,
        'INVALID_TRACK_TYPE',
        `track_type은 ${TRACK_TYPES.join(', ')} 중 하나여야 합니다.`
      );
    }
    if (start_date && !DATE_REGEX.test(start_date)) {
      return sendError(res, 400, 'INVALID_DATE', 'start_date는 YYYY-MM-DD 형식이어야 합니다.');
    }
    if (end_date && !DATE_REGEX.test(end_date)) {
      return sendError(res, 400, 'INVALID_DATE', 'end_date는 YYYY-MM-DD 형식이어야 합니다.');
    }

    const now = new Date().toISOString();
    await dbRun(
      `UPDATE topics SET
        name       = COALESCE(?, name),
        track_type = COALESCE(?, track_type),
        unit       = COALESCE(?, unit),
        color      = COALESCE(?, color),
        start_date = COALESCE(?, start_date),
        end_date   = COALESCE(?, end_date),
        updated_at = ?
       WHERE id = ?`,
      [
        name || null,
        track_type || null,
        unit !== undefined ? unit : null,
        color !== undefined ? color : null,
        start_date || null,
        end_date !== undefined ? end_date : null,
        now,
        id,
      ]
    );

    const updated = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    return sendSuccess(res, updated);
  } catch (err) {
    console.error('[PATCH /api/topics/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// PATCH /api/topics/:id/deactivate
// ────────────────────────────────────────────────────────────
router.patch('/:id/deactivate', async (req, res) => {
  const { userId } = req.user;
  const { id } = req.params;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.user_id !== userId) {
      return sendError(res, 403, 'FORBIDDEN', '본인의 주제만 비활성화할 수 있습니다.');
    }

    const today = getTodayString();
    const now = new Date().toISOString();
    await dbRun(
      `UPDATE topics SET is_active = 0, end_date = ?, updated_at = ? WHERE id = ?`,
      [today, now, id]
    );

    const updated = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    return sendSuccess(res, updated);
  } catch (err) {
    console.error('[PATCH /api/topics/:id/deactivate] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// PATCH /api/topics/:id/reactivate
// ────────────────────────────────────────────────────────────
router.patch('/:id/reactivate', async (req, res) => {
  const { userId } = req.user;
  const { id } = req.params;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.user_id !== userId) {
      return sendError(res, 403, 'FORBIDDEN', '본인의 주제만 재활성화할 수 있습니다.');
    }

    const now = new Date().toISOString();
    await dbRun(
      `UPDATE topics SET is_active = 1, end_date = NULL, updated_at = ? WHERE id = ?`,
      [now, id]
    );

    const updated = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    return sendSuccess(res, updated);
  } catch (err) {
    console.error('[PATCH /api/topics/:id/reactivate] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// DELETE /api/topics/:id
// ────────────────────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  const { userId } = req.user;
  const { id } = req.params;

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.user_id !== userId) {
      return sendError(res, 403, 'FORBIDDEN', '본인의 주제만 삭제할 수 있습니다.');
    }

    // 로그가 있으면 삭제 거부
    const logCount = await dbGet(
      `SELECT COUNT(*) as cnt FROM topic_logs WHERE topic_id = ?`,
      [id]
    );
    if (logCount && logCount.cnt > 0) {
      return sendError(
        res,
        409,
        'TOPIC_HAS_LOGS',
        '기록이 있는 주제는 삭제할 수 없습니다. 비활성화를 사용하세요.'
      );
    }

    await dbRun(`DELETE FROM topics WHERE id = ?`, [id]);
    return sendSuccess(res, { deleted: true });
  } catch (err) {
    console.error('[DELETE /api/topics/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/topics/:id/goals?year=YYYY
// ────────────────────────────────────────────────────────────
router.get('/:id/goals', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    // 주제 레벨 연간 목표 (item_id IS NULL, month IS NULL)
    const topicAnnualGoal = await dbGet(
      `SELECT id, target_value FROM topic_goals
       WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month IS NULL`,
      [id, year]
    );

    // 주제 레벨 월간 목표 (item_id IS NULL, month IS NOT NULL)
    const topicMonthlyGoals = await dbAll(
      `SELECT id, month, target_value FROM topic_goals
       WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month IS NOT NULL
       ORDER BY month ASC`,
      [id, year]
    );

    // 항목 레벨 목표
    const items = await dbAll(
      `SELECT id, name FROM topic_items WHERE topic_id = ? AND is_active = 1`,
      [id]
    );

    const itemGoals = [];
    for (const item of items) {
      const annualGoal = await dbGet(
        `SELECT id, target_value FROM topic_goals
         WHERE item_id = ? AND year = ? AND month IS NULL`,
        [item.id, year]
      );
      const monthlyGoals = await dbAll(
        `SELECT id, month, target_value FROM topic_goals
         WHERE item_id = ? AND year = ? AND month IS NOT NULL
         ORDER BY month ASC`,
        [item.id, year]
      );
      itemGoals.push({
        item_id: item.id,
        item_name: item.name,
        annual_goal: annualGoal || null,
        monthly_goals: monthlyGoals,
      });
    }

    return sendSuccess(res, {
      topic_id: id,
      year,
      topic_annual_goal: topicAnnualGoal || null,
      topic_monthly_goals: topicMonthlyGoals,
      item_goals: itemGoals,
    });
  } catch (err) {
    console.error('[GET /api/topics/:id/goals] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/topics/:id/goals
// Body: { item_id, year, month, target_value }
// ────────────────────────────────────────────────────────────
router.post('/:id/goals', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;
  const { item_id, year, month, target_value } = req.body;

  if (!year || target_value === undefined) {
    return sendError(res, 400, 'MISSING_FIELDS', 'year와 target_value는 필수 항목입니다.');
  }

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    const now = new Date().toISOString();
    let goalRow;

    if (!item_id) {
      // 주제 레벨 목표: DELETE 후 INSERT로 UPSERT
      await dbRun(
        `DELETE FROM topic_goals
         WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month IS ?`,
        [id, year, month === undefined ? null : month]
      );
      const goalId = crypto.randomUUID();
      await dbRun(
        `INSERT INTO topic_goals (id, topic_id, item_id, year, month, target_value, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`,
        [goalId, id, year, month !== undefined ? month : null, target_value, now, now]
      );
      goalRow = await dbGet(`SELECT * FROM topic_goals WHERE id = ?`, [goalId]);
    } else {
      // 항목 레벨 목표: 수동 SELECT → UPDATE or INSERT
      const existing = await dbGet(
        `SELECT id FROM topic_goals WHERE item_id = ? AND year = ? AND month IS ?`,
        [item_id, year, month === undefined ? null : month]
      );
      if (existing) {
        await dbRun(
          `UPDATE topic_goals SET target_value = ?, updated_at = ? WHERE id = ?`,
          [target_value, now, existing.id]
        );
        goalRow = await dbGet(`SELECT * FROM topic_goals WHERE id = ?`, [existing.id]);
      } else {
        const goalId = crypto.randomUUID();
        await dbRun(
          `INSERT INTO topic_goals (id, topic_id, item_id, year, month, target_value, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [goalId, id, item_id, year, month !== undefined ? month : null, target_value, now, now]
        );
        goalRow = await dbGet(`SELECT * FROM topic_goals WHERE id = ?`, [goalId]);
      }
    }

    return sendSuccess(res, goalRow, 201);
  } catch (err) {
    console.error('[POST /api/topics/:id/goals] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
