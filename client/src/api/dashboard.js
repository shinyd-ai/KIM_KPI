// dashboard.js
// 역할: 대시보드 및 체크인 관련 API 함수 모음
// API:
//   GET  /api/dashboard/summary
//   GET  /api/net-worth?limit=N
//   GET  /api/daily-logs?date=YYYY-MM-DD
//   POST /api/daily-logs

import api from './axios.js'

/**
 * 대시보드 전체 요약 데이터 조회
 * @returns {{ today, net_worth, today_checkin, this_month_income }}
 */
export async function getDashboardSummary() {
  const response = await api.get('/api/dashboard/summary')
  return response.data.data
}

/**
 * 최근 N개 순자산 스냅샷 조회 (그래프용)
 * @param {number} limit - 조회할 스냅샷 수 (기본 8)
 * @returns {Array<{ id, snapshot_date, total_assets, total_liabilities, net_worth }>}
 */
export async function getNetWorthHistory(limit = 8) {
  const response = await api.get('/api/net-worth', { params: { limit } })
  return response.data.data
}

/**
 * 특정 날짜 체크인 데이터 조회 (본인 + 배우자)
 * @param {string} date - YYYY-MM-DD 형식
 * @returns {{ date, my_logs, spouse_summary }}
 */
export async function getDailyLogs(date) {
  const response = await api.get('/api/daily-logs', { params: { date } })
  return response.data.data
}

/**
 * 체크인 저장 (날짜 + 5개 트랙 일괄 UPSERT)
 * @param {{ date: string, logs: Array<{ track, is_done, memo }> }} payload
 * @returns {void}
 */
export async function saveDailyLogs({ date, logs }) {
  const response = await api.post('/api/daily-logs', { date, logs })
  return response.data
}

/**
 * 이번 주 일별 체크인 현황 조회
 * @param {string} weekStart - YYYY-MM-DD 형식 (월요일 날짜)
 * @returns {{ week_start, days: Array<{ date, husband_done, wife_done }> }}
 */
export async function getWeeklyStreak(weekStart) {
  const response = await api.get('/api/dashboard/weekly-streak', {
    params: { week_start: weekStart },
  })
  return response.data.data
}
