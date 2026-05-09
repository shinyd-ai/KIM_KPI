// auth.js
// 역할: 인증 관련 API 함수 모음
// API: POST /api/auth/login, POST /api/auth/register, GET /api/auth/me, GET /api/auth/invite

import api from './axios.js'

/**
 * 로그인
 * @param {{ email: string, password: string }} credentials
 * @returns {{ user, token, refreshToken }}
 */
export async function login({ email, password }) {
  const response = await api.post('/api/auth/login', { email, password })
  return response.data.data
}

/**
 * 회원가입
 * @param {{ email: string, password: string, name: string, invite_code?: string }} payload
 * @returns {{ user, token, refreshToken }}
 */
export async function register({ email, password, name, invite_code }) {
  const payload = { email, password, name }
  if (invite_code) payload.inviteCode = invite_code
  const response = await api.post('/api/auth/register', payload)
  return response.data.data
}

/**
 * 현재 로그인 사용자 정보 조회
 * @returns {{ id, email, name, household_id, role }}
 */
export async function getMe() {
  const response = await api.get('/api/auth/me')
  return response.data.data
}

/**
 * 초대 코드 조회
 * @returns {{ invite_code: string }}
 */
export async function getInviteCode() {
  const response = await api.get('/api/auth/invite')
  return response.data.data
}
