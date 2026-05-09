// App.jsx
// 역할: 라우터 설정 및 전체 앱 구조 정의
// - 인증 여부에 따라 공개/보호 라우트 분기
// - Layout은 인증된 라우트에만 적용

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './store/auth.jsx'
import PrivateRoute from './components/PrivateRoute.jsx'
import Layout from './components/Layout.jsx'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import Dashboard from './pages/Dashboard.jsx'
import AssetManage from './pages/AssetManage.jsx'
import GoalManage from './pages/GoalManage.jsx'
import TopicManage from './pages/TopicManage.jsx'
import DailyDashboard from './pages/DailyDashboard.jsx'
import WeeklyDashboard from './pages/WeeklyDashboard.jsx'
import MonthlyDashboard from './pages/MonthlyDashboard.jsx'
import SummaryDashboard from './pages/SummaryDashboard.jsx'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* 공개 라우트 */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* 인증 필요 라우트 (Layout 포함) */}
          <Route element={<PrivateRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/assets" element={<AssetManage />} />
              <Route path="/goals" element={<GoalManage />} />
              {/* 구 라우트 → 신규 라우트로 redirect */}
              <Route path="/checkin" element={<Navigate to="/daily" replace />} />
              <Route path="/record" element={<Navigate to="/monthly" replace />} />

              {/* 주제 기반 신규 라우트 */}
              <Route path="/topics" element={<TopicManage />} />
              <Route path="/daily" element={<DailyDashboard />} />
              <Route path="/weekly" element={<WeeklyDashboard />} />
              <Route path="/monthly" element={<MonthlyDashboard />} />
              <Route path="/summary" element={<SummaryDashboard />} />
            </Route>
          </Route>

          {/* 알 수 없는 경로는 대시보드로 */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
