// api/topics.js
// 역할: 주제(Topic) 시스템 관련 API 함수 모음
// API 기반 경로: /api/topics, /api/topic-logs, /api/topic-income, /api/summary

import api from './axios.js'

// ─── 주제(Topic) CRUD ─────────────────────────────────────────────

/**
 * 주제 목록 조회
 * @param {{ scope?: 'mine'|'all', is_active?: 0|1 }} params
 * @returns {Array}
 */
export async function getTopics(params = {}) {
  const response = await api.get('/api/topics', { params })
  return response.data.data
}

/**
 * 주제 상세 조회 (세부 항목 포함)
 * @param {string} id
 * @returns {object}
 */
export async function getTopic(id) {
  const response = await api.get(`/api/topics/${id}`)
  return response.data.data
}

/**
 * 주제 생성
 * @param {{ name: string, track_type: string, unit?: string, color?: string, start_date?: string, annual_goal?: number }} data
 * @returns {object}
 */
export async function createTopic(data) {
  const response = await api.post('/api/topics', data)
  return response.data.data
}

/**
 * 주제 수정
 * @param {string} id
 * @param {object} data
 * @returns {object}
 */
export async function updateTopic(id, data) {
  const response = await api.patch(`/api/topics/${id}`, data)
  return response.data.data
}

/**
 * 주제 비활성화 (종료)
 * @param {string} id
 * @returns {void}
 */
export async function deactivateTopic(id) {
  const response = await api.patch(`/api/topics/${id}/deactivate`)
  return response.data
}

/**
 * 주제 재활성화
 * @param {string} id
 * @returns {void}
 */
export async function reactivateTopic(id) {
  const response = await api.patch(`/api/topics/${id}/reactivate`)
  return response.data
}

/**
 * 주제 삭제 (기록이 있으면 TOPIC_HAS_LOGS 에러)
 * @param {string} id
 * @returns {void}
 */
export async function deleteTopic(id) {
  const response = await api.delete(`/api/topics/${id}`)
  return response.data
}

// ─── 주제 목표(Goal) ──────────────────────────────────────────────

/**
 * 주제 목표 조회
 * @param {string} id - topic_id
 * @param {number} year
 * @returns {Array}
 */
export async function getTopicGoals(id, year) {
  const response = await api.get(`/api/topics/${id}/goals`, { params: { year } })
  return response.data.data
}

/**
 * 주제/항목 목표 저장 (UPSERT)
 * @param {string} id - topic_id
 * @param {{ item_id?: string, year: number, month?: number, target_value: number }} data
 * @returns {object}
 */
export async function saveTopicGoal(id, data) {
  const response = await api.post(`/api/topics/${id}/goals`, data)
  return response.data.data
}

// ─── 세부 항목(Item) CRUD ─────────────────────────────────────────

/**
 * 세부 항목 목록 조회
 * @param {string} topicId
 * @returns {Array}
 */
export async function getTopicItems(topicId) {
  const response = await api.get(`/api/topics/${topicId}/items`)
  return response.data.data
}

/**
 * 세부 항목 생성
 * @param {string} topicId
 * @param {{ name: string, track_type: string, unit?: string, recurrence_type: 'recurring'|'one_time', sort_order?: number, monthly_goal?: number }} data
 * @returns {object}
 */
export async function createTopicItem(topicId, data) {
  const response = await api.post(`/api/topics/${topicId}/items`, data)
  return response.data.data
}

/**
 * 세부 항목 수정
 * @param {string} topicId
 * @param {string} itemId
 * @param {object} data
 * @returns {object}
 */
export async function updateTopicItem(topicId, itemId, data) {
  const response = await api.patch(`/api/topics/${topicId}/items/${itemId}`, data)
  return response.data.data
}

/**
 * 세부 항목 삭제
 * @param {string} topicId
 * @param {string} itemId
 * @returns {void}
 */
export async function deleteTopicItem(topicId, itemId) {
  const response = await api.delete(`/api/topics/${topicId}/items/${itemId}`)
  return response.data
}

/**
 * 일회성 항목 완료 처리
 * @param {string} topicId
 * @param {string} itemId
 * @param {{ log_date: string, memo?: string }} data
 * @returns {object}
 */
export async function completeTopicItem(topicId, itemId, data) {
  const response = await api.post(`/api/topics/${topicId}/items/${itemId}/complete`, data)
  return response.data.data
}

// ─── 일간 로그(Topic Logs) ────────────────────────────────────────

/**
 * 일간 로그 조회
 * @param {string} date - YYYY-MM-DD
 * @returns {{ my_logs: Array, spouse_summary: Array }}
 */
export async function getDailyTopicLogs(date) {
  const response = await api.get('/api/topic-logs', { params: { date } })
  return response.data.data
}

/**
 * 일간 로그 저장 (배치 UPSERT)
 * @param {{ date: string, logs: Array<{ topic_id: string, item_id?: string, value: number, memo?: string }> }} data
 * @returns {void}
 */
export async function saveDailyTopicLogs(data) {
  const response = await api.post('/api/topic-logs', data)
  return response.data
}

// ─── 월간 수익(Income) ────────────────────────────────────────────

/**
 * 월간 수익 조회
 * @param {{ year: number, month?: number, topic_id?: string }} params
 * @returns {Array}
 */
export async function getTopicIncome(params) {
  const response = await api.get('/api/topic-income', { params })
  return response.data.data
}

/**
 * 월간 수익 저장
 * @param {{ topic_id: string, year: number, month: number, amount: number, memo?: string }} data
 * @returns {object}
 */
export async function saveTopicIncome(data) {
  const response = await api.post('/api/topic-income', data)
  return response.data.data
}

// ─── 종합 요약(Summary) ───────────────────────────────────────────

/**
 * 월간 종합 요약
 * @param {number} year
 * @param {number} month
 * @returns {object}
 */
export async function getMonthlySummary(year, month) {
  const response = await api.get('/api/summary/monthly', { params: { year, month } })
  return response.data.data
}

/**
 * 기간 종합 요약
 * @param {'halfyear'|'quarterly'|'annual'} type
 * @param {number} year
 * @param {number} index - 반기: 1~2, 분기: 1~4, 연간: 1
 * @returns {object}
 */
export async function getPeriodSummary(type, year, index) {
  const response = await api.get('/api/summary/period', { params: { type, year, index } })
  return response.data.data
}

/**
 * 순자산 이력 조회
 * @param {number} limit - 최대 건수 (기본 12)
 * @returns {Array<{ id, snapshot_date, total_assets, total_debts, net_worth, period_type }>}
 */
export async function getNetWorthHistory(limit = 12) {
  const res = await api.get('/api/net-worth/history', { params: { limit } })
  return res.data.data
}

/**
 * 연간 월별 비교 데이터
 * @param {number} year
 * @returns {{ year, activity_topics, income_monthly }}
 */
export async function getYearlySummary(year) {
  const res = await api.get('/api/summary/yearly', { params: { year } })
  return res.data.data
}
