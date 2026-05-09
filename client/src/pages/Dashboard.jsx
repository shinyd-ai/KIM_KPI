// pages/Dashboard.jsx
// 역할: 대시보드 화면 (순자산 추이, 오늘 실적 현황, 이번 달 수입)

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { getMe } from '../api/auth.js'
import { getDashboardSummary, getNetWorthHistory } from '../api/dashboard.js'
import { getDailyTopicLogs, getTopicIncome } from '../api/topics.js'
import NetWorthChart from '../components/NetWorthChart.jsx'
import CheckInStatus from '../components/CheckInStatus.jsx'

// ─── 유틸 ─────────────────────────────────────────────────────────

function toDateString(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// 금액 포맷: 320000000 → "3억 2,000만 원"
export function formatKRW(amount) {
  if (amount === null || amount === undefined) return '0원'
  const num = Math.abs(amount)
  const sign = amount < 0 ? '-' : ''
  const uk = Math.floor(num / 100000000)
  const man = Math.floor((num % 100000000) / 10000)
  if (uk > 0 && man > 0) return `${sign}${uk}억 ${man.toLocaleString('ko-KR')}만 원`
  if (uk > 0) return `${sign}${uk}억 원`
  if (man > 0) return `${sign}${man.toLocaleString('ko-KR')}만 원`
  return `${sign}${num.toLocaleString('ko-KR')}원`
}

// ─── 메인 컴포넌트 ────────────────────────────────────────────────

export default function Dashboard() {
  const navigate = useNavigate()

  const todayDate = new Date()
  const today = toDateString(todayDate)
  const thisYear = todayDate.getFullYear()
  const thisMonth = todayDate.getMonth() + 1

  const [user, setUser] = useState(null)
  const [summary, setSummary] = useState(null)
  const [netWorthHistory, setNetWorthHistory] = useState([])
  const [todayLogs, setTodayLogs] = useState(null)   // { my_logs, spouse_summary }
  const [topicIncome, setTopicIncome] = useState([]) // [{ topic_id, topic_name, amount }]
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copySuccess, setCopySuccess] = useState(false)

  useEffect(() => { fetchDashboard() }, [])

  async function fetchDashboard() {
    setLoading(true)
    setError('')
    try {
      const [userData, summaryData, historyData, logsData, incomeData] = await Promise.all([
        getMe(),
        getDashboardSummary(),
        getNetWorthHistory(8),
        getDailyTopicLogs(today),
        getTopicIncome({ year: thisYear, month: thisMonth }),
      ])
      setUser(userData.user)
      setSummary(summaryData)
      setNetWorthHistory(Array.isArray(historyData) ? historyData : historyData?.items ?? [])
      setTodayLogs(logsData)
      setTopicIncome(Array.isArray(incomeData) ? incomeData : [])
    } catch (err) {
      setError(err.response?.data?.error?.message || err.response?.data?.message || '대시보드 데이터를 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }

  function handleCopyInviteCode() {
    if (!user?.household?.inviteCode) return
    navigator.clipboard.writeText(user.household.inviteCode)
      .then(() => {
        setCopySuccess(true)
        setTimeout(() => setCopySuccess(false), 2000)
      })
      .catch(err => console.error('Copy failed:', err))
  }

  if (loading) {
    return (
      <div className="page-loading">
        <div className="spinner" />
        <p>불러오는 중...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="page-error">
        <p>{error}</p>
        <button className="btn btn--secondary" onClick={fetchDashboard}>다시 시도</button>
      </div>
    )
  }

  const netWorth = summary?.net_worth
  const totalIncome = topicIncome.reduce((sum, t) => sum + (t.amount ?? 0), 0)
  const isSpouseLinked = todayLogs?.spouse_summary && todayLogs.spouse_summary.length > 0

  return (
    <div className="page">
      {/* ── 상단 정보 & 초대 ── */}
      {!isSpouseLinked && user?.household?.inviteCode && (
        <section className="card invite-card" style={{ backgroundColor: 'var(--color-primary-light, #eff6ff)', border: '1px solid var(--color-primary, #2563eb)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ fontSize: 'var(--font-size-base)', fontWeight: 700, color: 'var(--color-primary, #2563eb)', marginBottom: '4px' }}>
                배우자를 초대하세요!
              </h3>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-600)' }}>
                함께 100억 자산을 만들어가세요.
              </p>
            </div>
            <button 
              className="btn btn--primary btn--sm" 
              onClick={handleCopyInviteCode}
              style={{ fontSize: 'var(--font-size-xs)' }}
            >
              {copySuccess ? '복사 완료!' : '초대코드 복사'}
            </button>
          </div>
          {copySuccess && (
            <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-success)', marginTop: '8px', fontWeight: 600 }}>
              초대코드가 복사되었습니다. 배우자 가입 시 입력해주세요!
            </p>
          )}
        </section>
      )}

      {/* ── 섹션 1: 순자산 추이 ── */}
      <section className="card">
        <h2 className="card__title">순자산 추이</h2>

        {netWorth?.current == null ? (
          <div className="empty-state">
            <p>아직 자산 정보가 없습니다.</p>
            <button className="btn btn--secondary" onClick={() => navigate('/assets')}>
              자산 관리에서 입력하기
            </button>
          </div>
        ) : (
          <>
            <div className="net-worth-summary">
              <div className="net-worth-summary__row">
                <span className="net-worth-summary__label">현재 순자산</span>
                <span className="net-worth-summary__value net-worth-summary__value--main">
                  {formatKRW(netWorth.current)}
                </span>
              </div>
              {netWorth.annual_target ? (
                <>
                  <div className="net-worth-summary__row">
                    <span className="net-worth-summary__label">연간 목표</span>
                    <span className="net-worth-summary__value">{formatKRW(netWorth.annual_target)}</span>
                  </div>
                  <div className="net-worth-summary__row">
                    <span className="net-worth-summary__label">달성률</span>
                    <span className="net-worth-summary__value">{netWorth.achievement_rate?.toFixed(1)}%</span>
                  </div>
                  <div className="progress-bar">
                    <div
                      className="progress-bar__fill"
                      style={{ width: `${Math.min(netWorth.achievement_rate ?? 0, 100)}%` }}
                      role="progressbar"
                      aria-valuenow={netWorth.achievement_rate ?? 0}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    />
                  </div>
                </>
              ) : (
                <div className="empty-state empty-state--inline">
                  <button className="btn btn--text" onClick={() => navigate('/goals')}>
                    목표를 먼저 설정하세요
                  </button>
                </div>
              )}
            </div>
            <div style={{ marginTop: '1rem' }}>
              <NetWorthChart data={netWorthHistory} annualTarget={netWorth.annual_target} />
            </div>
            {netWorth.latest_snapshot_date && (
              <p className="card__note">최신 스냅샷: {netWorth.latest_snapshot_date}</p>
            )}
          </>
        )}
      </section>

      {/* ── 섹션 2: 오늘 실적 현황 ── */}
      <CheckInStatus
        myLogs={todayLogs?.my_logs ?? []}
        spouseSummary={todayLogs?.spouse_summary ?? []}
        date={today}
      />

      {/* ── 섹션 3: 이번 달 수입 현황 ── */}
      <section className="card">
        <div className="card__header">
          <h2 className="card__title">이번 달 수입 현황</h2>
          <span className="card__subtitle">{thisYear}년 {thisMonth}월</span>
        </div>

        {topicIncome.length === 0 ? (
          <p className="empty-text">이번 달 수입 기록이 없습니다.</p>
        ) : (
          <div className="income-list">
            {topicIncome.map((item) => (
              <div key={item.topic_id} className="income-list__row">
                <span className="income-list__label">{item.topic_name}</span>
                <span className={`income-list__amount${!item.amount ? ' income-list__amount--zero' : ''}`}>
                  {formatKRW(item.amount ?? 0)}
                </span>
              </div>
            ))}
            <div className="income-list__row income-list__row--total">
              <span className="income-list__label">합계</span>
              <span className="income-list__amount income-list__amount--total">
                {formatKRW(totalIncome)}
              </span>
            </div>
          </div>
        )}

        <button
          className="btn btn--secondary btn--full"
          onClick={() => navigate('/monthly')}
          style={{ marginTop: '0.75rem' }}
        >
          월간 기록 입력하기 &rarr;
        </button>
      </section>

    </div>
  )
}
