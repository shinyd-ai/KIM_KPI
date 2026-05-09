// record.js
// 역할: 주간 회고 및 월별 수입 관련 API 함수 모음
// API:
//   GET  /api/weekly-review/checkin?week_start=YYYY-MM-DD
//   GET  /api/weekly-review?year=&week=
//   POST /api/weekly-review
//   GET  /api/monthly-income?year=&month=
//   POST /api/monthly-income

import api from './axios.js'

/**
 * 주간 체크인 집계 조회 (트랙×요일 격자용)
 * @param {string} weekStart - YYYY-MM-DD (월요일 날짜)
 * @returns {{ week_start, my_logs, spouse_logs }}
 */
export async function getWeeklyCheckin(weekStart) {
  const response = await api.get('/api/weekly-review/checkin', { params: { week_start: weekStart } })
  return response.data.data
}

/**
 * 주간 회고 조회
 * @param {number} year
 * @param {number} week - ISO 주차
 * @returns {{ id, year, week, summary, next_plan, spouse_summary, spouse_next_plan } | null}
 */
export async function getWeeklyReview(year, week) {
  const response = await api.get('/api/weekly-review', { params: { year, week } })
  return response.data.data
}

/**
 * 주간 회고 저장 (UPSERT)
 * @param {{ year: number, week: number, summary: string, next_plan: string }} payload
 * @returns {{ id, year, week, summary, next_plan }}
 */
export async function saveWeeklyReview({ year, week, summary, next_plan }) {
  const response = await api.post('/api/weekly-review', { year, week, summary, next_plan })
  return response.data.data
}

/**
 * 월별 수입 조회
 * @param {number} year
 * @param {number} month
 * @returns {{ year, month, entries: Array<{ track, amount, memo }>, goal_amount } | null}
 */
export async function getMonthlyIncome(year, month) {
  const response = await api.get('/api/monthly-income', { params: { year, month } })
  return response.data.data
}

/**
 * 월별 수입 저장 (UPSERT)
 * @param {{ year: number, month: number, entries: Array<{ track, amount }>, memo?: string }} payload
 * @returns {{ year, month, entries }}
 */
export async function saveMonthlyIncome({ year, month, entries }) {
  const response = await api.post('/api/monthly-income', { year, month, entries })
  return response.data.data
}
