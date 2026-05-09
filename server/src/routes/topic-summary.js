'use strict';

/**
 * 주제 요약(Topic Summary) 라우트
 *
 * GET /api/summary/daily?date=YYYY-MM-DD
 *   - topic-logs의 일간 구조와 동일하게 반환
 *
 * GET /api/summary/monthly?year=YYYY&month=MM
 *   - 내 주제별 월간 누적 실적 + 월 목표 + 달성률
 *   - 수익 합계 (내 + 배우자 + 가구)
 *
 * GET /api/summary/period?type=halfyear|quarterly|annual&year=YYYY&index=N
 *   - 해당 기간의 주제별 누적 실적, 수익 합산, 순자산 최신값
 *
 * 보안:
 *   - 모든 라우트 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리
 */

const express = require('express');
const { dbGet, dbAll } = require('../db/connection');
const authMiddleware = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');

const router = express.Router();
router.use(authMiddleware);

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

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// ────────────────────────────────────────────────────────────
// 헬퍼: 기간 범위 계산 (year, month 배열 반환)
// ────────────────────────────────────────────────────────────
function getPeriodMonths(type, year, index) {
  if (type === 'annual') {
    return Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1 }));
  }
  if (type === 'halfyear') {
    const start = index === 1 ? 1 : 7;
    return Array.from({ length: 6 }, (_, i) => ({ year, month: start + i }));
  }
  if (type === 'quarterly') {
    const start = (index - 1) * 3 + 1;
    return Array.from({ length: 3 }, (_, i) => ({ year, month: start + i }));
  }
  return [];
}

function getDateRange(months) {
  if (months.length === 0) return { from: null, to: null };
  const first = months[0];
  const last = months[months.length - 1];
  const from = `${first.year}-${String(first.month).padStart(2, '0')}-01`;
  // 마지막 달의 마지막 날 계산
  const lastDay = new Date(last.year, last.month, 0).getDate();
  const to = `${last.year}-${String(last.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from, to };
}

// ────────────────────────────────────────────────────────────
// GET /api/summary/daily?date=YYYY-MM-DD
// topic-logs GET과 동일한 구조 반환 (내부 로직 재사용)
// ────────────────────────────────────────────────────────────
router.get('/daily', async (req, res) => {
  const { userId, householdId } = req.user;
  const targetDate = req.query.date || getTodayString();

  if (!DATE_REGEX.test(targetDate)) {
    return sendError(res, 400, 'INVALID_DATE', 'date는 YYYY-MM-DD 형식이어야 합니다.');
  }

  try {
    const [yearStr, monthStr] = targetDate.split('-');
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const ymPrefix = `${year}-${String(month).padStart(2, '0')}-%`;

    const spouse = await dbGet(
      `SELECT id FROM users WHERE household_id = ? AND id != ?`,
      [householdId, userId]
    );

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
          const actualRow = await dbGet(
            `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
             WHERE item_id = ? AND user_id = ? AND log_date LIKE ?`,
            [item.id, userId, ymPrefix]
          );
          const goalRow = await dbGet(
            `SELECT target_value FROM topic_goals WHERE item_id = ? AND year = ? AND month = ?`,
            [item.id, year, month]
          );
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
            monthly_actual: actualRow ? actualRow.total : 0,
            monthly_goal: goalRow ? goalRow.target_value : null,
          });
        }
        myLogs.push({
          topic_id: topic.id,
          topic_name: topic.name,
          topic_track_type: topic.track_type,
          has_items: true,
          items: itemsWithLogs,
        });
      } else {
        const logRow = await dbGet(
          `SELECT id, value, memo FROM topic_logs
           WHERE topic_id = ? AND item_id IS NULL AND user_id = ? AND log_date = ?`,
          [topic.id, userId, targetDate]
        );
        const actualRow = await dbGet(
          `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
           WHERE topic_id = ? AND item_id IS NULL AND user_id = ? AND log_date LIKE ?`,
          [topic.id, userId, ymPrefix]
        );
        const goalRow = await dbGet(
          `SELECT target_value FROM topic_goals
           WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month = ?`,
          [topic.id, year, month]
        );
        myLogs.push({
          topic_id: topic.id,
          topic_name: topic.name,
          topic_track_type: topic.track_type,
          has_items: false,
          log_id: logRow ? logRow.id : null,
          value: logRow ? logRow.value : 0,
          memo: logRow ? (logRow.memo ?? '') : '',
          monthly_actual: actualRow ? actualRow.total : 0,
          monthly_goal: goalRow ? goalRow.target_value : null,
        });
      }
    }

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
    console.error('[GET /api/summary/daily] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/summary/monthly?year=YYYY&month=MM
// ────────────────────────────────────────────────────────────
router.get('/monthly', async (req, res) => {
  const { userId, householdId } = req.user;
  const now = new Date();
  const year = parseInt(req.query.year, 10) || now.getFullYear();
  const month = parseInt(req.query.month, 10) || now.getMonth() + 1;
  const ymPrefix = `${year}-${String(month).padStart(2, '0')}-%`;

  try {
    const spouse = await dbGet(
      `SELECT id FROM users WHERE household_id = ? AND id != ?`,
      [householdId, userId]
    );

    const myTopics = await dbAll(
      `SELECT * FROM topics WHERE user_id = ? ORDER BY created_at ASC`,
      [userId]
    );

    const topics = [];
    for (const topic of myTopics) {
      const items = await dbAll(
        `SELECT * FROM topic_items WHERE topic_id = ? AND is_active = 1`,
        [topic.id]
      );
      const hasItems = items.length > 0;

      // 주제 레벨 월간 목표
      const topicGoalRow = await dbGet(
        `SELECT target_value FROM topic_goals
         WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month = ?`,
        [topic.id, year, month]
      );
      const topicMonthlyGoal = topicGoalRow ? topicGoalRow.target_value : null;

      // 주제 레벨 월간 실적 (항목 없을 때)
      let monthlyActual = 0;
      if (!hasItems) {
        const actualRow = await dbGet(
          `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
           WHERE topic_id = ? AND item_id IS NULL AND user_id = ? AND log_date LIKE ?`,
          [topic.id, userId, ymPrefix]
        );
        monthlyActual = actualRow ? actualRow.total : 0;
      }

      const itemsResult = [];
      for (const item of items) {
        const actualRow = await dbGet(
          `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
           WHERE item_id = ? AND user_id = ? AND log_date LIKE ?`,
          [item.id, userId, ymPrefix]
        );
        const goalRow = await dbGet(
          `SELECT target_value FROM topic_goals WHERE item_id = ? AND year = ? AND month = ?`,
          [item.id, year, month]
        );
        const itemActual = actualRow ? actualRow.total : 0;
        monthlyActual += itemActual;
        itemsResult.push({
          item_id: item.id,
          item_name: item.name,
          monthly_actual: itemActual,
          monthly_goal: goalRow ? goalRow.target_value : null,
        });
      }

      const achievementRate =
        topicMonthlyGoal && topicMonthlyGoal > 0
          ? Math.round((monthlyActual / topicMonthlyGoal) * 1000) / 10
          : null;

      topics.push({
        topic_id: topic.id,
        topic_name: topic.name,
        track_type: topic.track_type,
        color: topic.color ?? null,
        unit: topic.unit,
        has_items: hasItems,
        monthly_actual: monthlyActual,
        monthly_goal: topicMonthlyGoal,
        achievement_rate: achievementRate,
        items: hasItems ? itemsResult : [],
      });
    }

    // 수익 합계
    const myIncomeRow = await dbGet(
      `SELECT COALESCE(SUM(tmi.amount), 0) as total
       FROM topic_monthly_income tmi
       JOIN topics t ON t.id = tmi.topic_id
       WHERE tmi.household_id = ? AND t.user_id = ? AND tmi.year = ? AND tmi.month = ?`,
      [householdId, userId, year, month]
    );
    const myIncomeTotal = myIncomeRow ? myIncomeRow.total : 0;

    let spouseIncomeTotal = 0;
    if (spouse) {
      const spouseRow = await dbGet(
        `SELECT COALESCE(SUM(tmi.amount), 0) as total
         FROM topic_monthly_income tmi
         JOIN topics t ON t.id = tmi.topic_id
         WHERE tmi.household_id = ? AND t.user_id = ? AND tmi.year = ? AND tmi.month = ?`,
        [householdId, spouse.id, year, month]
      );
      spouseIncomeTotal = spouseRow ? spouseRow.total : 0;
    }

    const byTopic = await dbAll(
      `SELECT tmi.topic_id, t.name as topic_name, tmi.amount
       FROM topic_monthly_income tmi
       JOIN topics t ON t.id = tmi.topic_id
       WHERE tmi.household_id = ? AND t.user_id = ? AND tmi.year = ? AND tmi.month = ?`,
      [householdId, userId, year, month]
    );

    return sendSuccess(res, {
      year,
      month,
      topics,
      income: {
        my_total: myIncomeTotal,
        spouse_total: spouseIncomeTotal,
        household_total: myIncomeTotal + spouseIncomeTotal,
        by_topic: byTopic.map((r) => ({
          topic_id: r.topic_id,
          topic_name: r.topic_name,
          amount: r.amount,
        })),
      },
    });
  } catch (err) {
    console.error('[GET /api/summary/monthly] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/summary/period?type=halfyear|quarterly|annual&year=YYYY&index=N
// ────────────────────────────────────────────────────────────
router.get('/period', async (req, res) => {
  const { userId, householdId } = req.user;
  const { type, index: rawIndex } = req.query;
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();
  const index = parseInt(rawIndex, 10) || 1;

  const VALID_TYPES = ['annual', 'halfyear', 'quarterly'];
  if (!VALID_TYPES.includes(type)) {
    return sendError(
      res,
      400,
      'INVALID_TYPE',
      `type은 ${VALID_TYPES.join(', ')} 중 하나여야 합니다.`
    );
  }

  try {
    const months = getPeriodMonths(type, year, index);
    const { from, to } = getDateRange(months);

    if (!from || !to) {
      return sendError(res, 400, 'INVALID_PERIOD', '기간 계산에 실패했습니다.');
    }

    const spouse = await dbGet(
      `SELECT id FROM users WHERE household_id = ? AND id != ?`,
      [householdId, userId]
    );

    // 내 주제별 누적 실적
    const myTopics = await dbAll(
      `SELECT * FROM topics WHERE user_id = ? ORDER BY created_at ASC`,
      [userId]
    );

    const topicsResult = [];
    for (const topic of myTopics) {
      const actualRow = await dbGet(
        `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
         WHERE topic_id = ? AND user_id = ? AND log_date >= ? AND log_date <= ?`,
        [topic.id, userId, from, to]
      );
      topicsResult.push({
        topic_id: topic.id,
        topic_name: topic.name,
        track_type: topic.track_type,
        unit: topic.unit,
        period_actual: actualRow ? actualRow.total : 0,
      });
    }

    // 수익 합산 (기간 내 월들)
    const monthList = months.map((m) => m.month);
    const placeholders = monthList.map(() => '?').join(', ');

    const myIncomeRow = await dbGet(
      `SELECT COALESCE(SUM(tmi.amount), 0) as total
       FROM topic_monthly_income tmi
       JOIN topics t ON t.id = tmi.topic_id
       WHERE tmi.household_id = ? AND t.user_id = ? AND tmi.year = ? AND tmi.month IN (${placeholders})`,
      [householdId, userId, year, ...monthList]
    );
    const myIncomeTotal = myIncomeRow ? myIncomeRow.total : 0;

    let spouseIncomeTotal = 0;
    if (spouse) {
      const spouseRow = await dbGet(
        `SELECT COALESCE(SUM(tmi.amount), 0) as total
         FROM topic_monthly_income tmi
         JOIN topics t ON t.id = tmi.topic_id
         WHERE tmi.household_id = ? AND t.user_id = ? AND tmi.year = ? AND tmi.month IN (${placeholders})`,
        [householdId, spouse.id, year, ...monthList]
      );
      spouseIncomeTotal = spouseRow ? spouseRow.total : 0;
    }

    // 순자산 최신값 (기간 내)
    const netWorthRow = await dbGet(
      `SELECT net_worth, snapshot_date FROM net_worth
       WHERE household_id = ? AND snapshot_date >= ? AND snapshot_date <= ?
       ORDER BY snapshot_date DESC LIMIT 1`,
      [householdId, from, to]
    );

    return sendSuccess(res, {
      type,
      year,
      index,
      period_from: from,
      period_to: to,
      topics: topicsResult,
      income: {
        my_total: myIncomeTotal,
        spouse_total: spouseIncomeTotal,
        household_total: myIncomeTotal + spouseIncomeTotal,
      },
      net_worth: netWorthRow
        ? { value: netWorthRow.net_worth, snapshot_date: netWorthRow.snapshot_date }
        : null,
    });
  } catch (err) {
    console.error('[GET /api/summary/period] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/summary/yearly?year=YYYY
// 연간 월별 비교 — 주제/항목별 1~12월 실적 + 수입
// ────────────────────────────────────────────────────────────
router.get('/yearly', async (req, res) => {
  const { userId, householdId } = req.user;
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();

  try {
    const myTopics = await dbAll(
      `SELECT * FROM topics WHERE user_id = ? ORDER BY created_at ASC`,
      [userId]
    );

    const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

    // 주제별 월간 행동 실적
    const activityTopics = [];
    for (const topic of myTopics) {
      if (topic.track_type === 'income') continue;

      const items = await dbAll(
        `SELECT * FROM topic_items WHERE topic_id = ? AND is_active = 1 ORDER BY sort_order ASC`,
        [topic.id]
      );
      const hasItems = items.length > 0;

      // 월별 데이터 수집
      const monthly = [];
      for (const m of MONTHS) {
        const ymPrefix = `${year}-${String(m).padStart(2, '0')}-%`;
        let actual = 0;
        let goal = null;

        if (hasItems) {
          // 항목 합산
          const row = await dbGet(
            `SELECT COALESCE(SUM(tl.value), 0) as total
             FROM topic_logs tl
             JOIN topic_items ti ON ti.id = tl.item_id
             WHERE tl.topic_id = ? AND tl.user_id = ? AND tl.log_date LIKE ?`,
            [topic.id, userId, ymPrefix]
          );
          actual = row ? row.total : 0;
          const goalRow = await dbGet(
            `SELECT target_value FROM topic_goals
             WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month = ?`,
            [topic.id, year, m]
          );
          goal = goalRow ? goalRow.target_value : null;
        } else {
          const row = await dbGet(
            `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
             WHERE topic_id = ? AND item_id IS NULL AND user_id = ? AND log_date LIKE ?`,
            [topic.id, userId, ymPrefix]
          );
          actual = row ? row.total : 0;
          const goalRow = await dbGet(
            `SELECT target_value FROM topic_goals
             WHERE topic_id = ? AND item_id IS NULL AND year = ? AND month = ?`,
            [topic.id, year, m]
          );
          goal = goalRow ? goalRow.target_value : null;
        }
        monthly.push({ month: m, actual, goal });
      }

      // 항목별 월별 데이터
      const itemRows = [];
      if (hasItems) {
        for (const item of items) {
          const itemMonthly = [];
          for (const m of MONTHS) {
            const ymPrefix = `${year}-${String(m).padStart(2, '0')}-%`;
            const row = await dbGet(
              `SELECT COALESCE(SUM(value), 0) as total FROM topic_logs
               WHERE item_id = ? AND user_id = ? AND log_date LIKE ?`,
              [item.id, userId, ymPrefix]
            );
            const goalRow = await dbGet(
              `SELECT target_value FROM topic_goals
               WHERE item_id = ? AND year = ? AND month = ?`,
              [item.id, year, m]
            );
            itemMonthly.push({
              month: m,
              actual: row ? row.total : 0,
              goal: goalRow ? goalRow.target_value : null,
            });
          }
          itemRows.push({
            item_id: item.id,
            item_name: item.name,
            track_type: item.track_type,
            unit: item.unit,
            monthly: itemMonthly,
          });
        }
      }

      activityTopics.push({
        topic_id: topic.id,
        topic_name: topic.name,
        track_type: topic.track_type,
        unit: topic.unit,
        color: topic.color ?? null,
        has_items: hasItems,
        monthly,
        items: itemRows,
      });
    }

    // 수입 월별 데이터 (가구 전체)
    const incomeMonthly = [];
    for (const m of MONTHS) {
      const byTopic = await dbAll(
        `SELECT tmi.topic_id, t.name as topic_name, t.color,
                COALESCE(SUM(tmi.amount), 0) as amount
         FROM topic_monthly_income tmi
         JOIN topics t ON t.id = tmi.topic_id
         WHERE tmi.household_id = ? AND tmi.year = ? AND tmi.month = ?
         GROUP BY tmi.topic_id, t.name, t.color`,
        [householdId, year, m]
      );
      const total = byTopic.reduce((s, r) => s + r.amount, 0);
      incomeMonthly.push({ month: m, total, by_topic: byTopic });
    }

    return sendSuccess(res, {
      year,
      activity_topics: activityTopics,
      income_monthly: incomeMonthly,
    });
  } catch (err) {
    console.error('[GET /api/summary/yearly] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
