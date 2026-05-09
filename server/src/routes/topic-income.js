'use strict';

/**
 * 주제별 월간 수익(Topic Income) 라우트
 *
 * GET /api/topic-income?year=YYYY&month=MM
 *   - 해당 월 내 주제별 수익 + 배우자 합계 + 가구 합계
 *
 * GET /api/topic-income?topic_id=...&year=YYYY
 *   - 특정 주제 연간 월별 수익 이력
 *
 * POST /api/topic-income
 *   - 주제별 월간 수익 등록/수정 (UPSERT)
 *
 * 보안:
 *   - 모든 라우트 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리
 *   - 같은 가구(household)면 배우자 데이터 조회/수정 가능
 */

const express = require('express');
const { dbGet, dbAll, dbRun } = require('../db/connection');
const authMiddleware = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');

const router = express.Router();
router.use(authMiddleware);

// ────────────────────────────────────────────────────────────
// GET /api/topic-income
// ────────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const { topic_id, year: rawYear, month: rawMonth } = req.query;

  // 특정 주제 연간 이력 조회
  if (topic_id) {
    return handleTopicAnnual(res, { householdId, topic_id, rawYear });
  }

  // 월간 조회
  const now = new Date();
  const year = parseInt(rawYear, 10) || now.getFullYear();
  const month = parseInt(rawMonth, 10) || now.getMonth() + 1;

  try {
    // 배우자 조회
    const spouse = await dbGet(
      `SELECT id FROM users WHERE household_id = ? AND id != ?`,
      [householdId, userId]
    );

    // 내 주제 목록
    const myTopics = await dbAll(
      `SELECT id, name FROM topics WHERE user_id = ? AND track_type = 'income'`,
      [userId]
    );

    // 내 수익 데이터
    const myIncomeRows = await dbAll(
      `SELECT tmi.topic_id, tmi.amount, tmi.memo, t.name as topic_name
       FROM topic_monthly_income tmi
       JOIN topics t ON t.id = tmi.topic_id
       WHERE tmi.household_id = ? AND t.user_id = ? AND tmi.year = ? AND tmi.month = ?`,
      [householdId, userId, year, month]
    );

    // 배우자 수익 합계
    let spouseTotal = 0;
    if (spouse) {
      const spouseTotalRow = await dbGet(
        `SELECT COALESCE(SUM(tmi.amount), 0) as total
         FROM topic_monthly_income tmi
         JOIN topics t ON t.id = tmi.topic_id
         WHERE tmi.household_id = ? AND t.user_id = ? AND tmi.year = ? AND tmi.month = ?`,
        [householdId, spouse.id, year, month]
      );
      spouseTotal = spouseTotalRow ? spouseTotalRow.total : 0;
    }

    const myTotal = myIncomeRows.reduce((sum, r) => sum + r.amount, 0);
    const householdTotal = myTotal + spouseTotal;

    return sendSuccess(res, {
      year,
      month,
      my_total: myTotal,
      spouse_total: spouseTotal,
      household_total: householdTotal,
      by_topic: myIncomeRows.map((r) => ({
        topic_id: r.topic_id,
        topic_name: r.topic_name,
        amount: r.amount,
        memo: r.memo,
      })),
    });
  } catch (err) {
    console.error('[GET /api/topic-income] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// 헬퍼: 특정 주제 연간 월별 수익 이력
// ────────────────────────────────────────────────────────────
async function handleTopicAnnual(res, { householdId, topic_id, rawYear }) {
  const year = parseInt(rawYear, 10) || new Date().getFullYear();

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topic_id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    const rows = await dbAll(
      `SELECT month, amount, memo FROM topic_monthly_income
       WHERE topic_id = ? AND year = ? ORDER BY month ASC`,
      [topic_id, year]
    );

    const annual_total = rows.reduce((sum, r) => sum + r.amount, 0);

    return sendSuccess(res, {
      topic_id,
      topic_name: topic.name,
      year,
      annual_total,
      monthly: rows,
    });
  } catch (err) {
    console.error('[GET /api/topic-income (annual)] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
}

// ────────────────────────────────────────────────────────────
// POST /api/topic-income
// Body: { topic_id, year, month, amount, memo }
// ────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const { householdId } = req.user;
  const { topic_id, year, month, amount, memo } = req.body;

  if (!topic_id || !year || !month || amount === undefined) {
    return sendError(
      res,
      400,
      'MISSING_FIELDS',
      'topic_id, year, month, amount는 필수 항목입니다.'
    );
  }
  if (typeof amount !== 'number' || amount < 0) {
    return sendError(res, 400, 'INVALID_AMOUNT', 'amount는 0 이상의 숫자여야 합니다.');
  }
  if (month < 1 || month > 12) {
    return sendError(res, 400, 'INVALID_MONTH', 'month는 1~12 사이여야 합니다.');
  }

  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topic_id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '같은 가구의 주제에만 수익을 입력할 수 있습니다.');
    }

    const now = new Date().toISOString();

    // UPSERT: (topic_id, year, month) UNIQUE
    const existing = await dbGet(
      `SELECT id FROM topic_monthly_income WHERE topic_id = ? AND year = ? AND month = ?`,
      [topic_id, year, month]
    );

    if (existing) {
      await dbRun(
        `UPDATE topic_monthly_income SET amount = ?, memo = ?, updated_at = ? WHERE id = ?`,
        [amount, memo || null, now, existing.id]
      );
      const updated = await dbGet(`SELECT * FROM topic_monthly_income WHERE id = ?`, [existing.id]);
      return sendSuccess(res, updated);
    } else {
      const id = crypto.randomUUID();
      await dbRun(
        `INSERT INTO topic_monthly_income (id, topic_id, household_id, year, month, amount, memo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, topic_id, householdId, year, month, amount, memo || null, now, now]
      );
      const created = await dbGet(`SELECT * FROM topic_monthly_income WHERE id = ?`, [id]);
      return sendSuccess(res, created, 201);
    }
  } catch (err) {
    console.error('[POST /api/topic-income] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
