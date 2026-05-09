// components/PrivateRoute.jsx
// 역할: 인증된 사용자만 접근할 수 있는 라우트 보호
// - 로딩 중이면 스피너 표시
// - 미인증이면 /login으로 리디렉션

import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../store/auth.jsx'

export default function PrivateRoute() {
  const { isAuthenticated, loading } = useAuth()

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        fontSize: '1rem',
        color: '#6b7280',
      }}>
        <div className="spinner" />
        <span style={{ marginLeft: '0.75rem' }}>로딩 중...</span>
      </div>
    )
  }

  return isAuthenticated ? <Outlet /> : <Navigate to="/login" replace />
}
