'use strict';

/**
 * 주제 일간 기록(Topic Logs) 라우트
 *
 * GET /api/topic-logs?date=YYYY-MM-DD
 *   - 해당 날짜의 내 주제별 로그 + 배우자 요약 조회
 *
 * GET /api/topic-logs?topic_id=...&date_from=...&date_to=...
 *   - 주제 상세 이력 조회 (페이지네이션)
 *
 * POST /api/topic-logs
 *   - 날짜 기준 일간 로그 일괄 저장 (UPSERT)
 *
 * 보안:
 *   - 모든 라우트 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리
 *   - 배우자 로그는 값·주제명·항목명만 반환 (메모 제외)
 */

const express = require('express');
const { dbGet, dbAll, dbRun } = require('../db/connection');
const authMiddleware = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');

const router = express.Router();
router.use(authMiddleware);

// ────────────────────────────────────────────────────────────
// 상수
// ────────────────────────────────────────────────────────────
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
// 헬퍼: 특정 날짜 기준 월간 누적·목표 계산
// ────────────────────────────────────────────────────────────
async function getMonthlyStats(topicId, itemId, userId, year, month) {
  const ymPrefix = `${year}-${String(month).padStart(2, '0')}-%`;

  let actualRow;
  if (itemId) {
    actualRow = await dbGet(
      `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
       WHERE item_id = ? AND user_id = ? AND log_date LIKE ?`,
      [itemId, userId, ymPrefix]
    );
  } else {
    actualRow = await dbGet(
      `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
       WHERE topic_id = ? AND item_id IS NULL AND user_id = ? AND log_date LIKE ?`,
      [topicId, userId, ymPrefix]
    );
  }

  let goalRow;
  if (itemId) {
    goalRow = await dbGet(
      `SELECT target_value FROM topic_goals WHERE item_id = ? AND year = ? AND month = ?`,
      [itemId, year, month]
    );
  } else {
    goalRow = await dbGet(
      `SELECT target_value FROM topic_goals
       WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month = ?`,
      [topicId, year, month]
    );
  }

  return {
    monthly_actual: actualRow ? actualRow.total : 0,
    monthly_goal: goalRow ? goalRow.target_value : null,
  };
}

// ────────────────────────────────────────────────────────────
// GET /api/topic-logs
// ────────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const { date, topic_id, date_from, date_to, limit: rawLimit, offset: rawOffset } = req.query;

  // 주제 이력 조회 모드
  if (topic_id) {
    return handleTopicHistory(req, res, { userId, householdId, topic_id, date_from, date_to, rawLimit, rawOffset });
  }

  // 날짜 기준 일간 조회 모드
  const targetDate = date || getTodayString();
  if (!DATE_REGEX.test(targetDate)) {
    return sendError(res, 400, 'INVALID_DATE', 'date는 YYYY-MM-DD 형식이어야 합니다.');
  }

  try {
    const [yearStr, monthStr] = targetDate.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);

    // 배우자 조회
    const spouse = await dbGet(
      `SELECT id FROM users WHERE household_id = ? AND id != ?`,
      [householdId, userId]
    );

    // 내 활성 주제 목록
    const myTopics = await dbAll(
      `SELECT * FROM topics WHERE user_id = ? AND is_active = 1 ORDER BY created_at ASC`,
      [userId]
    );

    const myLogs = [];
    for (const topic of myTopics) {
      const items = await dbAll(
        `SELECT * FROM topic_items WHERE topic_id = ? AND is_active = 1 ORDER BY sort_order ASC, created_at ASC`,
        [topic.id]
      );
      const hasItems = items.length > 0;

      if (hasItems) {
        const itemsWithLogs = [];
        for (const item of items) {
          const logRow = await dbGet(
            `SELECT id, value, memo FROM topic_logs
             WHERE item_id = ? AND user_id = ? AND log_date = ?`,
            [item.id, userId, targetDate]
          );
          const stats = await getMonthlyStats(topic.id, item.id, userId, year, month);
          itemsWithLogs.push({
            log_id: logRow ? logRow.id : null,
            item_id: item.id,
            item_name: item.name,
            track_type: item.track_type,
            unit: item.unit,
            recurrence_type: item.recurrence_type,
            is_completed: item.is_completed,
            value: logRow ? logRow.value : 0,
            memo: logRow ? (logRow.memo ?? '') : '',
            monthly_actual: stats.monthly_actual,
            monthly_goal: stats.monthly_goal,
          });
        }
        myLogs.push({
          topic_id: topic.id,
          topic_name: topic.name,
          topic_track_type: topic.track_type,
          color: topic.color ?? null,
          has_items: true,
          items: itemsWithLogs,
        });
      } else {
        const logRow = await dbGet(
          `SELECT id, value, memo FROM topic_logs
           WHERE topic_id = ? AND item_id IS NULL AND user_id = ? AND log_date = ?`,
          [topic.id, userId, targetDate]
        );
        const stats = await getMonthlyStats(topic.id, null, userId, year, month);
        myLogs.push({
          topic_id: topic.id,
          topic_name: topic.name,
          topic_track_type: topic.track_type,
          color: topic.color ?? null,
          has_items: false,
          log_id: logRow ? logRow.id : null,
          value: logRow ? logRow.value : 0,
          memo: logRow ? (logRow.memo ?? '') : '',
          monthly_actual: stats.monthly_actual,
          monthly_goal: stats.monthly_goal,
        });
      }
    }

    // 배우자 요약 (값·주제명만, 메모 제외)
    const spouseSummary = [];
    if (spouse) {
      const spouseLogs = await dbAll(
        `SELECT tl.topic_id, tl.item_id, tl.value,
                t.name as topic_name, t.track_type, t.unit,
                ti.name as item_name
         FROM topic_logs tl
         JOIN topics t ON t.id = tl.topic_id
         LEFT JOIN topic_items ti ON ti.id = tl.item_id
         WHERE tl.user_id = ? AND tl.log_date = ?`,
        [spouse.id, targetDate]
      );
      spouseLogs.forEach((log) => {
        spouseSummary.push({
          topic_name: log.item_name ? `${log.topic_name} - ${log.item_name}` : log.topic_name,
          track_type: log.track_type,
          value: log.value,
          unit: log.unit,
        });
      });
    }

    return sendSuccess(res, {
      date: targetDate,
      my_logs: myLogs,
      spouse_summary: spouseSummary,
    });
  } catch (err) {
    console.error('[GET /api/topic-logs] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// 헬퍼: 주제 이력 조회 모드
// ────────────────────────────────────────────────────────────
async function handleTopicHistory(req, res, { userId, householdId, topic_id, date_from, date_to, rawLimit, rawOffset }) {
  try {
    const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topic_id]);
    if (!topic) {
      return sendError(res, 404, 'NOT_FOUND', '주제를 찾을 수 없습니다.');
    }
    if (topic.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    const limit = parseInt(rawLimit, 10) || 30;
    const offset = parseInt(rawOffset, 10) || 0;

    let sql = `
      SELECT tl.id, tl.topic_id, tl.item_id, tl.user_id, tl.log_date, tl.value, tl.memo,
             tl.created_at, tl.updated_at,
             ti.name as item_name
      FROM topic_logs tl
      LEFT JOIN topic_items ti ON ti.id = tl.item_id
      WHERE tl.topic_id = ? AND tl.user_id = ?
    `;
    const params = [topic_id, userId];

    if (date_from && DATE_REGEX.test(date_from)) {
      sql += ` AND tl.log_date >= ?`;
      params.push(date_from);
    }
    if (date_to && DATE_REGEX.test(date_to)) {
      sql += ` AND tl.log_date <= ?`;
      params.push(date_to);
    }

    sql += ` ORDER BY tl.log_date DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    const logs = await dbAll(sql, params);

    // 총 건수
    let countSql = `SELECT COUNT(*) as cnt FROM topic_logs WHERE topic_id = ? AND user_id = ?`;
    const countParams = [topic_id, userId];
    if (date_from && DATE_REGEX.test(date_from)) {
      countSql += ` AND log_date >= ?`;
      countParams.push(date_from);
    }
    if (date_to && DATE_REGEX.test(date_to)) {
      countSql += ` AND log_date <= ?`;
      countParams.push(date_to);
    }
    const countRow = await dbGet(countSql, countParams);
    const total = countRow ? countRow.cnt : 0;

    return sendSuccess(res, { logs, total, limit, offset });
  } catch (err) {
    console.error('[GET /api/topic-logs (history)] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
}

// ────────────────────────────────────────────────────────────
// POST /api/topic-logs
// Body: { date, logs: [{ topic_id, item_id, value, memo }] }
// ────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const { userId, householdId } = req.user;
  const { date, logs } = req.body;

  if (!date || !logs) {
    return sendError(res, 400, 'MISSING_FIELDS', 'date와 logs는 필수 항목입니다.');
  }
  if (!DATE_REGEX.test(date)) {
    return sendError(res, 400, 'INVALID_DATE', 'date는 YYYY-MM-DD 형식이어야 합니다.');
  }
  if (!Array.isArray(logs) || logs.length === 0) {
    return sendError(res, 400, 'INVALID_LOGS', 'logs는 비어있지 않은 배열이어야 합니다.');
  }

  try {
    const now = new Date().toISOString();
    const savedIds = [];

    for (const log of logs) {
      const { topic_id, item_id, value, memo } = log;
      if (!topic_id) {
        return sendError(res, 400, 'MISSING_FIELDS', '각 로그에 topic_id는 필수입니다.');
      }

      // 주제 접근 권한 확인
      const topic = await dbGet(`SELECT * FROM topics WHERE id = ?`, [topic_id]);
      if (!topic || topic.household_id !== householdId) {
        return sendError(res, 403, 'FORBIDDEN', `topic_id=${topic_id}에 대한 접근 권한이 없습니다.`);
      }

      const logValue = value !== undefined ? value : 0;
      const logMemo = memo || '';

      if (item_id) {
        // 세부 항목 로그: item_id + user_id + log_date 기준 SELECT → UPDATE or INSERT
        const existing = await dbGet(
          `SELECT id FROM topic_logs WHERE item_id = ? AND user_id = ? AND log_date = ?`,
          [item_id, userId, date]
        );
        if (existing) {
          await dbRun(
            `UPDATE topic_logs SET value = ?, memo = ?, updated_at = ? WHERE id = ?`,
            [logValue, logMemo, now, existing.id]
          );
          savedIds.push(existing.id);
        } else {
          const logId = crypto.randomUUID();
          await dbRun(
            `INSERT INTO topic_logs (id, topic_id, item_id, user_id, log_date, value, memo, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [logId, topic_id, item_id, userId, date, logValue, logMemo, now, now]
          );
          savedIds.push(logId);
        }
      } else {
        // 주제 직접 로그 (item_id IS NULL): topic_id + user_id + log_date 기준
        const existing = await dbGet(
          `SELECT id FROM topic_logs WHERE topic_id = ? AND item_id IS NULL AND user_id = ? AND log_date = ?`,
          [topic_id, userId, date]
        );
        if (existing) {
          await dbRun(
            `UPDATE topic_logs SET value = ?, memo = ?, updated_at = ? WHERE id = ?`,
            [logValue, logMemo, now, existing.id]
          );
          savedIds.push(existing.id);
        } else {
          const logId = crypto.randomUUID();
          await dbRun(
            `INSERT INTO topic_logs (id, topic_id, item_id, user_id, log_date, value, memo, created_at, updated_at)
             VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
            [logId, topic_id, userId, date, logValue, logMemo, now, now]
          );
          savedIds.push(logId);
        }
      }
    }

    return sendSuccess(res, { date, saved: savedIds.length, ids: savedIds });
  } catch (err) {
    console.error('[POST /api/topic-logs] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
