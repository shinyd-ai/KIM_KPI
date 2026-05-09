// goals.js
// 역할: 목표 설정 관련 API 함수 모음
// API:
//   GET    /api/goals?year=&period_type=
//   POST   /api/goals
//   PATCH  /api/goals/:id
//   DELETE /api/goals/:id

import api from './axios.js'

/**
 * 연도별 전체 목표 조회
 * @param {number} year
 * @param {string} [periodType] - 'annual' | 'halfyear' | 'quarterly' | 'monthly' | 'weekly' | 'daily'
 * @returns {Array<{ id, period_type, goal_type, track, year, period_index, target_value, target_action }>}
 */
export async function getGoals(year, periodType) {
  const params = { year }
  if (periodType) params.period_type = periodType
  const response = await api.get('/api/goals', { params })
  return response.data.data
}

/**
 * 목표 저장 (신규 생성)
 * @param {{ period_type, goal_type, track, year, period_index, target_value, target_action }} payload
 * @returns {{ id, period_type, goal_type, track, year, period_index, target_value, target_action }}
 */
export async function createGoal(payload) {
  const response = await api.post('/api/goals', payload)
  return response.data.data
}

/**
 * 목표 수정
 * @param {number|string} id
 * @param {{ target_value?, target_action?, period_index? }} payload
 * @returns {{ id, period_type, goal_type, track, year, period_index, target_value, target_action }}
 */
export async function updateGoal(id, payload) {
  const response = await api.patch(`/api/goals/${id}`, payload)
  return response.data.data
}

/**
 * 목표 삭제
 * @param {number|string} id
 * @returns {void}
 */
export async function deleteGoal(id) {
  const response = await api.delete(`/api/goals/${id}`)
  return response.data.data
}
