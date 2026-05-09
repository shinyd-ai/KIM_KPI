// store/auth.jsx
// 역할: 인증 상태 전역 관리 (Context + useReducer)
// 상태: user, token, loading, isAuthenticated

import { createContext, useContext, useReducer, useEffect, useCallback } from 'react'
import { getMe } from '../api/auth.js'

// --- 초기 상태 ---
const initialState = {
  user: null,
  token: localStorage.getItem('token') || null,
  isAuthenticated: false,
  loading: true, // 앱 시작 시 토큰 검증 중
}

// --- 액션 타입 ---
const AUTH_ACTIONS = {
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGOUT: 'LOGOUT',
  SET_USER: 'SET_USER',
  SET_LOADING: 'SET_LOADING',
}

// --- 리듀서 ---
function authReducer(state, action) {
  switch (action.type) {
    case AUTH_ACTIONS.LOGIN_SUCCESS:
      return {
        ...state,
        user: action.payload.user,
        token: action.payload.token,
        isAuthenticated: true,
        loading: false,
      }
    case AUTH_ACTIONS.LOGOUT:
      return {
        ...state,
        user: null,
        token: null,
        isAuthenticated: false,
        loading: false,
      }
    case AUTH_ACTIONS.SET_USER:
      return {
        ...state,
        user: action.payload,
        isAuthenticated: true,
        loading: false,
      }
    case AUTH_ACTIONS.SET_LOADING:
      return {
        ...state,
        loading: action.payload,
      }
    default:
      return state
  }
}

// --- Context ---
const AuthContext = createContext(null)

// --- Provider ---
export function AuthProvider({ children }) {
  const [state, dispatch] = useReducer(authReducer, initialState)

  // 앱 시작 시 저장된 token으로 사용자 정보 복원
  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token) {
      dispatch({ type: AUTH_ACTIONS.SET_LOADING, payload: false })
      return
    }

    getMe()
      .then((user) => {
        dispatch({ type: AUTH_ACTIONS.SET_USER, payload: user })
      })
      .catch(() => {
        // 토큰이 유효하지 않으면 제거
        localStorage.removeItem('token')
        localStorage.removeItem('refreshToken')
        dispatch({ type: AUTH_ACTIONS.LOGOUT })
      })
  }, [])

  // 로그인 성공 처리
  const loginSuccess = useCallback(({ user, accessToken, refreshToken }) => {
    localStorage.setItem('token', accessToken)
    if (refreshToken) {
      localStorage.setItem('refreshToken', refreshToken)
    }
    dispatch({
      type: AUTH_ACTIONS.LOGIN_SUCCESS,
      payload: { user, token: accessToken },
    })
  }, [])

  // 로그아웃 처리
  const logout = useCallback(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('refreshToken')
    dispatch({ type: AUTH_ACTIONS.LOGOUT })
  }, [])

  const value = {
    user: state.user,
    token: state.token,
    isAuthenticated: state.isAuthenticated,
    loading: state.loading,
    loginSuccess,
    logout,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// --- Hook ---
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth는 AuthProvider 안에서만 사용할 수 있습니다.')
  }
  return context
}
