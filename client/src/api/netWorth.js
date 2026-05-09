// api/netWorth.js
// 역할: 순자산 스냅샷 관련 API 함수 모음
// API:
//   GET  /api/net-worth/summary        - 최신 스냅샷 + 달성률 요약
//   GET  /api/net-worth/history        - 그래프용 이력 (limit)
//   GET  /api/net-worth                - 스냅샷 목록 (period_type, year, limit, offset)
//   GET  /api/net-worth/:id            - 단건 조회
//   POST /api/net-worth                - 신규 저장
//   PATCH /api/net-worth/:id           - 수정
//   DELETE /api/net-worth/:id          - 삭제

import api from './axios.js'

/**
 * 순자산 요약 조회 (최신 스냅샷 + 목표 달성률)
 * @returns {{
 *   latest: { id, snapshot_date, period_type, period_year, period_index,
 *             total_assets, total_liabilities, net_worth, memo },
 *   annual_target: number | null,
 *   achievement_rate: number | null,
 *   on_track_status: 'ahead' | 'behind' | null,
 *   on_track_diff: number | null
 * }}
 */
export async function getNetWorthSummary() {
  const response = await api.get('/api/net-worth/summary')
  return response.data.data
}

/**
 * 그래프용 순자산 이력 조회
 * @param {number} limit - 최근 N개 스냅샷 (기본 8)
 * @returns {Array<{ id, snapshot_date, period_type, period_year, period_index,
 *                   net_worth, label }>}
 */
export async function getNetWorthHistory(limit = 8) {
  const response = await api.get('/api/net-worth/history', { params: { limit } })
  return response.data.data
}

/**
 * 순자산 스냅샷 목록 조회 (필터링 + 페이지네이션)
 * @param {{ period_type?: string, year?: number, limit?: number, offset?: number }} params
 * @returns {{ items: Array, total: number, limit: number, offset: number }}
 */
export async function getNetWorthList(params = {}) {
  const response = await api.get('/api/net-worth', { params })
  return response.data.data
}

/**
 * 순자산 스냅샷 단건 조회
 * @param {number|string} id
 * @returns {{ id, snapshot_date, period_type, period_year, period_index,
 *             total_assets, total_liabilities, net_worth, memo }}
 */
export async function getNetWorthById(id) {
  const response = await api.get(`/api/net-worth/${id}`)
  return response.data.data
}

/**
 * 순자산 스냅샷 신규 저장
 * @param {{
 *   snapshot_date: string,
 *   period_type: 'quarterly' | 'halfyear' | 'annual',
 *   period_year: number,
 *   period_index: number,
 *   total_assets: number,
 *   total_liabilities: number,
 *   memo?: string
 * }} data
 * @returns {{ id, snapshot_date, net_worth, ... }}
 */
export async function createNetWorth(data) {
  const response = await api.post('/api/net-worth', data)
  return response.data.data
}

/**
 * 순자산 스냅샷 수정
 * @param {number|string} id
 * @param {{
 *   snapshot_date?: string,
 *   total_assets?: number,
 *   total_liabilities?: number,
 *   memo?: string
 * }} data
 * @returns {{ id, snapshot_date, net_worth, ... }}
 */
export async function updateNetWorth(id, data) {
  const response = await api.patch(`/api/net-worth/${id}`, data)
  return response.data.data
}

/**
 * 순자산 스냅샷 삭제
 * @param {number|string} id
 * @returns {void}
 */
export async function deleteNetWorth(id) {
  const response = await api.delete(`/api/net-worth/${id}`)
  return response.data
}
