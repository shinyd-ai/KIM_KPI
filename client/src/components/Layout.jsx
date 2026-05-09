// components/Layout.jsx
// 역할: 인증된 페이지의 공통 레이아웃 (상단 헤더 + 하단 네비게이션)
// Props: 없음 (react-router-dom Outlet으로 자식 페이지 렌더링)

import { Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../store/auth.jsx'
import BottomNav from './BottomNav.jsx'

export default function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  function handleLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="layout">
      {/* 상단 헤더 */}
      <header className="header">
        <span className="header__title">순자산 100억 KPI</span>
        <div className="header__user">
          <span className="header__user-name">{user?.name ?? '사용자'}</span>
          <button
            className="header__logout-btn"
            onClick={handleLogout}
            aria-label="로그아웃"
          >
            로그아웃
          </button>
        </div>
      </header>

      {/* 페이지 콘텐츠 */}
      <main className="main-content">
        <Outlet />
      </main>

      {/* 하단 네비게이션 */}
      <BottomNav />
    </div>
  )
}
