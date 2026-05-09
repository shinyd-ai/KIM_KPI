'use strict';

/**
 * 자산 관리 라우트
 *
 * GET    /api/net-worth/summary      — 최신 스냅샷 + 연간 목표 대비 달성률 요약
 * GET    /api/net-worth/history      — 그래프용 최근 N개 스냅샷 (오름차순)
 * GET    /api/net-worth              — 스냅샷 목록 조회 (내림차순, 이전 대비 증감 포함)
 * GET    /api/net-worth/:id          — 단건 조회
 * POST   /api/net-worth              — 새 스냅샷 저장
 * PATCH  /api/net-worth/:id          — 스냅샷 수정
 * DELETE /api/net-worth/:id          — 스냅샷 삭제
 *
 * 보안:
 *   - 모든 라우트에 JWT authMiddleware 적용
 *   - household_id 기반 데이터 격리 (다른 가구 접근 불가)
 *   - 음수 자산/부채 입력 차단
 *   - 민감 정보(password 등) 응답에 미포함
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
const VALID_PERIOD_TYPES = ['quarterly', 'halfyear', 'annual'];

// ────────────────────────────────────────────────────────────
// 유틸: label 생성
// ────────────────────────────────────────────────────────────
/**
 * 스냅샷의 period_type, year, period_index로 그래프용 레이블을 생성한다.
 * @param {string} period_type  - 'quarterly' | 'halfyear' | 'annual'
 * @param {number} year
 * @param {number|null} period_index
 * @returns {string}
 */
function buildLabel(period_type, year, period_index) {
  const shortYear = String(year).slice(-2);
  if (period_type === 'quarterly') {
    return `Q${period_index}'${shortYear}`;
  }
  if (period_type === 'halfyear') {
    return `H${period_index}'${shortYear}`;
  }
  // annual
  return `${year}년`;
}

// ────────────────────────────────────────────────────────────
// GET /api/net-worth/summary
// ────────────────────────────────────────────────────────────
/**
 * 최신 스냅샷 + 연간 목표 대비 달성률 요약
 *
 * 인증: 필요 (JWT Bearer Token)
 *
 * 응답 200:
 * {
 *   "latest": { id, snapshot_date, period_type, year, period_index,
 *               total_assets, total_debts, net_worth, memo } | null,
 *   "annual_target": number | null,
 *   "achievement_rate": number | null,   // 소수점 1자리
 *   "on_track_value": number | null,
 *   "on_track_diff":  number | null,
 *   "on_track_status": "ahead" | "behind" | "on_track" | null
 * }
 *
 * 에러:
 *   401 UNAUTHORIZED — 인증 실패
 */
router.get('/summary', async (req, res) => {
  const { householdId } = req.user;

  try {
    // 1. 최신 스냅샷 조회 (snapshot_date 내림차순 첫 번째)
    const latest = await dbGet(
      `SELECT id, snapshot_date, period_type, year, period_index,
              total_assets, total_debts, net_worth, memo
       FROM net_worth
       WHERE household_id = ?
       ORDER BY snapshot_date DESC
       LIMIT 1`,
      [householdId]
    );

    if (!latest) {
      return sendSuccess(res, {
        latest: null,
        annual_target: null,
        achievement_rate: null,
        on_track_value: null,
        on_track_diff: null,
        on_track_status: null,
      });
    }

    // 2. 현재 연도의 연간 목표 조회 (goals 테이블)
    const currentYear = new Date().getFullYear();
    const goalRow = await dbGet(
      `SELECT target_value
       FROM goals
       WHERE household_id = ?
         AND period_type = 'annual'
         AND year = ?
         AND goal_type = 'amount'
       LIMIT 1`,
      [householdId, currentYear]
    );

    const annualTarget = goalRow ? Number(goalRow.target_value) : null;

    if (annualTarget === null) {
      // 연간 목표 미설정
      return sendSuccess(res, {
        latest: {
          id: latest.id,
          snapshot_date: latest.snapshot_date,
          period_type: latest.period_type,
          year: latest.year,
          period_index: latest.period_index,
          total_assets: Number(latest.total_assets),
          total_debts: Number(latest.total_debts),
          net_worth: Number(latest.net_worth),
          memo: latest.memo ?? '',
        },
        annual_target: null,
        achievement_rate: null,
        on_track_value: null,
        on_track_diff: null,
        on_track_status: null,
      });
    }

    const netWorth = Number(latest.net_worth);
    const achievementRate = parseFloat(((netWorth / annualTarget) * 100).toFixed(1));

    // 3. 목표 궤도 계산: 현재 날짜 기준 경과 분기 수 / 4 * annual_target
    const now = new Date();
    const currentMonth = now.getMonth(); // 0-indexed
    // 현재 분기 (1~4)
    const currentQuarter = Math.floor(currentMonth / 3) + 1;
    // 경과 분기 수: 현재 분기까지 포함 (진행 중인 분기도 경과로 간주)
    const elapsedQuarters = currentQuarter;
    const onTrackValue = Math.round((elapsedQuarters / 4) * annualTarget);
    const onTrackDiff = netWorth - onTrackValue;

    let onTrackStatus;
    if (onTrackDiff > 0) {
      onTrackStatus = 'ahead';
    } else if (onTrackDiff < 0) {
      onTrackStatus = 'behind';
    } else {
      onTrackStatus = 'on_track';
    }

    return sendSuccess(res, {
      latest: {
        id: latest.id,
        snapshot_date: latest.snapshot_date,
        period_type: latest.period_type,
        year: latest.year,
        period_index: latest.period_index,
        total_assets: Number(latest.total_assets),
        total_debts: Number(latest.total_debts),
        net_worth: Number(latest.net_worth),
        memo: latest.memo ?? '',
      },
      annual_target: annualTarget,
      achievement_rate: achievementRate,
      on_track_value: onTrackValue,
      on_track_diff: onTrackDiff,
      on_track_status: onTrackStatus,
    });
  } catch (err) {
    console.error('[GET /api/net-worth/summary] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/net-worth/history
// ────────────────────────────────────────────────────────────
/**
 * 그래프용 최근 N개 스냅샷 (snapshot_date 오름차순)
 *
 * 인증: 필요 (JWT Bearer Token)
 * Query: ?limit=8 (기본값 8, 최대 50)
 *
 * 응답 200:
 * [
 *   { snapshot_date, period_type, net_worth, label }
 * ]
 *
 * 에러:
 *   401 UNAUTHORIZED — 인증 실패
 */
router.get('/history', async (req, res) => {
  const { householdId } = req.user;
  const rawLimit = parseInt(req.query.limit, 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 8;

  try {
    // 최근 N개를 DESC로 가져온 뒤 ASC로 뒤집어 반환 (오름차순 보장)
    const rows = await dbAll(
      `SELECT snapshot_date, period_type, year, period_index, net_worth
       FROM net_worth
       WHERE household_id = ?
       ORDER BY snapshot_date DESC
       LIMIT ?`,
      [householdId, limit]
    );

    const data = rows.reverse().map((row) => ({
      snapshot_date: row.snapshot_date,
      period_type: row.period_type,
      net_worth: Number(row.net_worth),
      label: buildLabel(row.period_type, row.year, row.period_index),
    }));

    return sendSuccess(res, data);
  } catch (err) {
    console.error('[GET /api/net-worth/history] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/net-worth
// ────────────────────────────────────────────────────────────
/**
 * 스냅샷 목록 조회 (내림차순, 이전 스냅샷 대비 증감 포함)
 *
 * 인증: 필요 (JWT Bearer Token)
 * Query:
 *   ?period_type=quarterly   (선택)
 *   &year=2026               (선택)
 *   &limit=20                (기본값 20, 최대 100)
 *   &offset=0                (기본값 0)
 *
 * 응답 200:
 * {
 *   "data": [ { id, snapshot_date, period_type, year, period_index,
 *               total_assets, total_debts, net_worth, memo, change } ],
 *   "total": number
 * }
 *
 * 에러:
 *   401 UNAUTHORIZED — 인증 실패
 */
router.get('/', async (req, res) => {
  const { householdId } = req.user;
  const { period_type, year } = req.query;

  const rawLimit = parseInt(req.query.limit, 10);
  const rawOffset = parseInt(req.query.offset, 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 20;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

  try {
    // WHERE 절 조건 동적 구성
    const conditions = ['household_id = ?'];
    const params = [householdId];

    if (period_type && VALID_PERIOD_TYPES.includes(period_type)) {
      conditions.push('period_type = ?');
      params.push(period_type);
    }

    if (year) {
      const parsedYear = parseInt(year, 10);
      if (Number.isFinite(parsedYear)) {
        conditions.push('year = ?');
        params.push(parsedYear);
      }
    }

    const whereClause = conditions.join(' AND ');

    // 전체 카운트
    const countRow = await dbGet(
      `SELECT COUNT(*) AS cnt FROM net_worth WHERE ${whereClause}`,
      params
    );
    const total = Number(countRow?.cnt ?? 0);

    // 페이지 데이터 (내림차순)
    const listParams = [...params, limit, offset];
    const rows = await dbAll(
      `SELECT id, snapshot_date, period_type, year, period_index,
              total_assets, total_debts, net_worth, memo
       FROM net_worth
       WHERE ${whereClause}
       ORDER BY snapshot_date DESC
       LIMIT ? OFFSET ?`,
      listParams
    );

    // 이전 스냅샷 대비 증감(change) 계산
    // snapshot_date 오름차순으로 전체 조회한 뒤 현재 페이지 항목에 매핑
    const allRows = await dbAll(
      `SELECT id, net_worth
       FROM net_worth
       WHERE ${whereClause}
       ORDER BY snapshot_date ASC`,
      params
    );

    // id → net_worth 맵 및 순서 배열 생성
    const sortedIds = allRows.map((r) => r.id);
    const netWorthById = {};
    allRows.forEach((r) => {
      netWorthById[r.id] = Number(r.net_worth);
    });

    const data = rows.map((row) => {
      const idx = sortedIds.indexOf(row.id);
      const prevNetWorth = idx > 0 ? netWorthById[sortedIds[idx - 1]] : null;
      const change = prevNetWorth !== null ? Number(row.net_worth) - prevNetWorth : null;

      return {
        id: row.id,
        snapshot_date: row.snapshot_date,
        period_type: row.period_type,
        year: row.year,
        period_index: row.period_index,
        total_assets: Number(row.total_assets),
        total_debts: Number(row.total_debts),
        net_worth: Number(row.net_worth),
        memo: row.memo ?? '',
        change,
      };
    });

    return sendSuccess(res, { data, total });
  } catch (err) {
    console.error('[GET /api/net-worth] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/net-worth/:id
// ────────────────────────────────────────────────────────────
/**
 * 스냅샷 단건 조회
 *
 * 인증: 필요 (JWT Bearer Token)
 *
 * 응답 200:
 *   { id, snapshot_date, period_type, year, period_index,
 *     total_assets, total_debts, net_worth, memo }
 *
 * 에러:
 *   401 UNAUTHORIZED  — 인증 실패
 *   403 FORBIDDEN     — 다른 가구의 스냅샷
 *   404 NOT_FOUND     — 존재하지 않는 ID
 */
router.get('/:id', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;

  try {
    const row = await dbGet(
      `SELECT id, household_id, snapshot_date, period_type, year, period_index,
              total_assets, total_debts, net_worth, memo
       FROM net_worth
       WHERE id = ?`,
      [id]
    );

    if (!row) {
      return sendError(res, 404, 'NOT_FOUND', '해당 스냅샷을 찾을 수 없습니다.');
    }

    if (row.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    return sendSuccess(res, {
      id: row.id,
      snapshot_date: row.snapshot_date,
      period_type: row.period_type,
      year: row.year,
      period_index: row.period_index,
      total_assets: Number(row.total_assets),
      total_debts: Number(row.total_debts),
      net_worth: Number(row.net_worth),
      memo: row.memo ?? '',
    });
  } catch (err) {
    console.error('[GET /api/net-worth/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/net-worth
// ────────────────────────────────────────────────────────────
/**
 * 새 스냅샷 저장
 *
 * 인증: 필요 (JWT Bearer Token)
 * 요청 Body:
 * {
 *   "snapshot_date": "2026-03-31",       필수
 *   "period_type":   "quarterly",        필수 (quarterly|halfyear|annual)
 *   "year":          2026,               선택
 *   "period_index":  1,                  선택
 *   "total_assets":  450000000,          필수 (>= 0)
 *   "total_debts":   130000000,          선택 (>= 0, 기본 0)
 *   "memo":          "1분기 마무리"       선택
 * }
 *
 * 응답 201: { id, snapshot_date, period_type, year, period_index,
 *             total_assets, total_debts, net_worth, memo }
 *
 * 에러:
 *   400 MISSING_FIELDS       — snapshot_date, period_type, total_assets 누락
 *   400 INVALID_FIELD        — 음수 자산/부채 또는 유효하지 않은 period_type
 *   401 UNAUTHORIZED         — 인증 실패
 *   409 DUPLICATE_SNAPSHOT   — 동일 household + snapshot_date + period_type 중복
 */
router.post('/', async (req, res) => {
  const { householdId } = req.user;
  const {
    snapshot_date,
    period_type,
    year,
    period_index,
    total_assets,
    total_debts = 0,
    memo = '',
  } = req.body;

  // 1. 필수 필드 검증
  if (!snapshot_date || !period_type || total_assets === undefined || total_assets === null) {
    return sendError(
      res,
      400,
      'MISSING_FIELDS',
      'snapshot_date, period_type, total_assets는 필수 항목입니다.'
    );
  }

  // 2. period_type 유효성 검증
  if (!VALID_PERIOD_TYPES.includes(period_type)) {
    return sendError(
      res,
      400,
      'INVALID_FIELD',
      `period_type은 ${VALID_PERIOD_TYPES.join(', ')} 중 하나여야 합니다.`
    );
  }

  // 3. 음수 검증
  const assetsNum = Number(total_assets);
  const debtsNum = Number(total_debts);

  if (!Number.isFinite(assetsNum) || assetsNum < 0) {
    return sendError(res, 400, 'INVALID_FIELD', 'total_assets는 0 이상의 숫자여야 합니다.');
  }
  if (!Number.isFinite(debtsNum) || debtsNum < 0) {
    return sendError(res, 400, 'INVALID_FIELD', 'total_debts는 0 이상의 숫자여야 합니다.');
  }

  // 4. snapshot_date 형식 검증 (YYYY-MM-DD)
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(snapshot_date)) {
    return sendError(res, 400, 'INVALID_FIELD', 'snapshot_date는 YYYY-MM-DD 형식이어야 합니다.');
  }

  const netWorthCalc = assetsNum - debtsNum;

  try {
    // 5. 중복 확인
    const existing = await dbGet(
      `SELECT id FROM net_worth
       WHERE household_id = ? AND snapshot_date = ? AND period_type = ?`,
      [householdId, snapshot_date, period_type]
    );

    if (existing) {
      return sendError(
        res,
        409,
        'DUPLICATE_SNAPSHOT',
        '동일한 날짜와 기간 유형의 스냅샷이 이미 존재합니다. PATCH로 수정하세요.'
      );
    }

    // 6. 삽입
    const id = uuidv4();
    const yearVal = year !== undefined && year !== null ? Number(year) : null;
    const periodIndexVal =
      period_index !== undefined && period_index !== null ? Number(period_index) : null;
    const memoVal = memo ?? '';

    await dbRun(
      `INSERT INTO net_worth
         (id, household_id, snapshot_date, period_type, year, period_index,
          total_assets, total_debts, net_worth, memo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        householdId,
        snapshot_date,
        period_type,
        yearVal,
        periodIndexVal,
        assetsNum,
        debtsNum,
        netWorthCalc,
        memoVal,
      ]
    );

    return sendSuccess(
      res,
      {
        id,
        snapshot_date,
        period_type,
        year: yearVal,
        period_index: periodIndexVal,
        total_assets: assetsNum,
        total_debts: debtsNum,
        net_worth: netWorthCalc,
        memo: memoVal,
      },
      201
    );
  } catch (err) {
    console.error('[POST /api/net-worth] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// PATCH /api/net-worth/:id
// ────────────────────────────────────────────────────────────
/**
 * 스냅샷 수정
 *
 * 인증: 필요 (JWT Bearer Token)
 * 요청 Body: { total_assets?, total_debts?, memo?, snapshot_date? }
 *
 * - household_id 검증 (자기 가구 것만 수정 가능)
 * - net_worth_calc 재계산 후 저장
 *
 * 응답 200: 수정된 스냅샷 전체 필드
 *
 * 에러:
 *   400 MISSING_FIELDS  — 수정 가능한 필드가 하나도 없음
 *   400 INVALID_FIELD   — 음수 값 또는 날짜 형식 오류
 *   401 UNAUTHORIZED    — 인증 실패
 *   403 FORBIDDEN       — 다른 가구의 스냅샷
 *   404 NOT_FOUND       — 존재하지 않는 ID
 */
router.patch('/:id', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;
  const { total_assets, total_debts, memo, snapshot_date } = req.body;

  // 1. 수정할 필드가 최소 하나 있어야 함
  if (
    total_assets === undefined &&
    total_debts === undefined &&
    memo === undefined &&
    snapshot_date === undefined
  ) {
    return sendError(
      res,
      400,
      'MISSING_FIELDS',
      'total_assets, total_debts, memo, snapshot_date 중 하나 이상을 입력하세요.'
    );
  }

  // 2. 음수/날짜 형식 검증
  if (total_assets !== undefined) {
    const v = Number(total_assets);
    if (!Number.isFinite(v) || v < 0) {
      return sendError(res, 400, 'INVALID_FIELD', 'total_assets는 0 이상의 숫자여야 합니다.');
    }
  }
  if (total_debts !== undefined) {
    const v = Number(total_debts);
    if (!Number.isFinite(v) || v < 0) {
      return sendError(res, 400, 'INVALID_FIELD', 'total_debts는 0 이상의 숫자여야 합니다.');
    }
  }
  if (snapshot_date !== undefined) {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(snapshot_date)) {
      return sendError(res, 400, 'INVALID_FIELD', 'snapshot_date는 YYYY-MM-DD 형식이어야 합니다.');
    }
  }

  try {
    // 3. 기존 레코드 조회
    const existing = await dbGet(
      `SELECT id, household_id, snapshot_date, period_type, year, period_index,
              total_assets, total_debts, net_worth, memo
       FROM net_worth WHERE id = ?`,
      [id]
    );

    if (!existing) {
      return sendError(res, 404, 'NOT_FOUND', '해당 스냅샷을 찾을 수 없습니다.');
    }

    if (existing.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    // 4. 변경값 병합
    const newAssets =
      total_assets !== undefined ? Number(total_assets) : Number(existing.total_assets);
    const newDebts =
      total_debts !== undefined ? Number(total_debts) : Number(existing.total_debts);
    const newMemo = memo !== undefined ? memo : existing.memo ?? '';
    const newSnapshotDate = snapshot_date !== undefined ? snapshot_date : existing.snapshot_date;
    const newNetWorth = newAssets - newDebts;

    // 5. 업데이트
    await dbRun(
      `UPDATE net_worth
       SET total_assets  = ?,
           total_debts   = ?,
           net_worth     = ?,
           memo          = ?,
           snapshot_date = ?,
           updated_at    = datetime('now')
       WHERE id = ?`,
      [newAssets, newDebts, newNetWorth, newMemo, newSnapshotDate, id]
    );

    return sendSuccess(res, {
      id,
      snapshot_date: newSnapshotDate,
      period_type: existing.period_type,
      year: existing.year,
      period_index: existing.period_index,
      total_assets: newAssets,
      total_debts: newDebts,
      net_worth: newNetWorth,
      memo: newMemo,
    });
  } catch (err) {
    console.error('[PATCH /api/net-worth/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// DELETE /api/net-worth/:id
// ────────────────────────────────────────────────────────────
/**
 * 스냅샷 삭제
 *
 * 인증: 필요 (JWT Bearer Token)
 *
 * 응답 200: { message: "삭제되었습니다." }
 *
 * 에러:
 *   401 UNAUTHORIZED  — 인증 실패
 *   403 FORBIDDEN     — 다른 가구의 스냅샷
 *   404 NOT_FOUND     — 존재하지 않는 ID
 */
router.delete('/:id', async (req, res) => {
  const { householdId } = req.user;
  const { id } = req.params;

  try {
    // household_id 검증을 위해 먼저 조회
    const existing = await dbGet('SELECT id, household_id FROM net_worth WHERE id = ?', [id]);

    if (!existing) {
      return sendError(res, 404, 'NOT_FOUND', '해당 스냅샷을 찾을 수 없습니다.');
    }

    if (existing.household_id !== householdId) {
      return sendError(res, 403, 'FORBIDDEN', '접근 권한이 없습니다.');
    }

    await dbRun('DELETE FROM net_worth WHERE id = ?', [id]);

    return sendSuccess(res, { message: '삭제되었습니다.' });
  } catch (err) {
    console.error('[DELETE /api/net-worth/:id] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
