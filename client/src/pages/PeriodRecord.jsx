// pages/PeriodRecord.jsx
// 역할: 주간·월간 기록 화면 (주간 체크인 현황 + 회고, 월간 수입 입력)
// 탭: 주간 | 월간
// 상태:
//   activeTab        - 'weekly' | 'monthly'
//   weekStart        - YYYY-MM-DD (이번 주 월요일)
//   checkinData      - 트랙×요일 격자 데이터
//   reviewData       - 주간 회고 데이터
//   mySummary        - 내 회고 텍스트
//   myNextPlan       - 내 다음 주 계획
//   viewingUser      - 'me' | 'spouse'
//   weekLoading, weekSaving
//   selectedYear, selectedMonth
//   incomeData       - 월별 수입 데이터
//   amounts          - 트랙별 수입 입력 값
//   monthlyMemo      - 월간 메모
//   monthLoading, monthSaving
//   toast            - { message, type } | null
// API:
//   GET  /api/weekly-review/checkin
//   GET  /api/weekly-review
//   POST /api/weekly-review
//   GET  /api/monthly-income
//   POST /api/monthly-income

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  getWeeklyCheckin,
  getWeeklyReview,
  saveWeeklyReview,
  getMonthlyIncome,
  saveMonthlyIncome,
} from '../api/record.js'
import { getGoals } from '../api/goals.js'

// ===========================
// 상수
// ===========================
const TRACKS = [
  { id: 'job', label: '직장' },
  { id: 'lecture', label: '강의' },
  { id: 'dev', label: '프로그램 개발' },
  { id: 'airbnb', label: '에어비앤비' },
  { id: 'invest', label: '부동산·주식' },
]

const DAYS = ['월', '화', '수', '목', '금', '토', '일']

// ===========================
// 유틸리티 함수
// ===========================
function toDateStr(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function getCurrentWeekMonday() {
  const now = new Date()
  const day = (now.getDay() + 6) % 7 // 0=월요일
  const monday = new Date(now)
  monday.setDate(now.getDate() - day)
  return toDateStr(monday)
}

function getWeekInfo(weekStartStr) {
  const monday = new Date(weekStartStr + 'T00:00:00')
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)

  // ISO 주차 계산
  const d = new Date(monday)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7))
  const week1 = new Date(d.getFullYear(), 0, 4)
  const week =
    1 +
    Math.round(
      ((d.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7
    )

  return {
    year: monday.getFullYear(),
    week,
    weekStart: weekStartStr,
    weekEnd: toDateStr(sunday),
  }
}

function formatDateMD(dateStr) {
  const [, m, d] = dateStr.split('-')
  return `${parseInt(m)}/${parseInt(d)}`
}

function formatAmount(n) {
  return Number(n || 0).toLocaleString('ko-KR')
}

function calcRate(actual, target) {
  if (!target || target === 0) return null
  return Math.round((actual / target) * 100)
}

// ===========================
// 토스트 컴포넌트
// ===========================
function Toast({ message, type, onClose }) {
  return (
    <div className={`toast toast--${type}`} role="alert" aria-live="polite">
      <span>{message}</span>
      <div className="toast__actions">
        <button className="toast__close" onClick={onClose} aria-label="닫기">
          x
        </button>
      </div>
    </div>
  )
}

// ===========================
// 주간 체크인 격자 컴포넌트
// ===========================
function CheckinGrid({ checkinData, viewingUser }) {
  if (!checkinData) {
    return (
      <div className="empty-state">
        <p>체크인 데이터가 없습니다.</p>
      </div>
    )
  }

  const logs =
    viewingUser === 'me' ? checkinData.my_logs ?? [] : checkinData.spouse_logs ?? []

  // track × date 맵 구성
  const cellMap = {}
  logs.forEach((log) => {
    const key = `${log.track}__${log.date}`
    cellMap[key] = log.is_done
  })

  // weekStart 기준 7개 날짜 생성
  const dates = []
  if (checkinData.week_start) {
    const start = new Date(checkinData.week_start + 'T00:00:00')
    for (let i = 0; i < 7; i++) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      dates.push(toDateStr(d))
    }
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="checkin-grid-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--font-size-sm)' }}>
        <thead>
          <tr>
            <th style={{ padding: '6px 8px', textAlign: 'left', whiteSpace: 'nowrap', background: 'var(--color-gray-50, #f9fafb)' }}>
              트랙
            </th>
            {DAYS.map((day, i) => (
              <th key={day} style={{ padding: '6px 8px', textAlign: 'center', background: 'var(--color-gray-50, #f9fafb)', whiteSpace: 'nowrap' }}>
                {day}
                {dates[i] && (
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--color-gray-400, #9ca3af)', fontWeight: 400 }}>
                    {formatDateMD(dates[i])}
                  </span>
                )}
              </th>
            ))}
            <th style={{ padding: '6px 8px', textAlign: 'center', background: 'var(--color-gray-50, #f9fafb)', whiteSpace: 'nowrap' }}>
              합계
            </th>
          </tr>
        </thead>
        <tbody>
          {TRACKS.map((track) => {
            let doneCount = 0
            return (
              <tr key={track.id} style={{ borderTop: '1px solid var(--color-gray-100, #f3f4f6)' }}>
                <td style={{ padding: '6px 8px', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  {track.label}
                </td>
                {dates.map((date) => {
                  const key = `${track.id}__${date}`
                  const isDone = cellMap[key] === true
                  if (isDone) doneCount++
                  return (
                    <td key={date} style={{ padding: '6px 8px', textAlign: 'center' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          width: '24px',
                          height: '24px',
                          lineHeight: '24px',
                          borderRadius: '50%',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          background: isDone ? 'var(--color-primary, #2563eb)' : 'transparent',
                          color: isDone ? '#fff' : 'var(--color-gray-300, #d1d5db)',
                          border: isDone ? 'none' : '1px solid var(--color-gray-200, #e5e7eb)',
                        }}
                      >
                        {isDone ? 'V' : '-'}
                      </span>
                    </td>
                  )
                })}
                {/* 합계 — doneCount가 dates 루프 이후에 확정되어야 하므로 별도 계산 */}
                <DoneCountCell track={track} dates={dates} cellMap={cellMap} />
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function DoneCountCell({ track, dates, cellMap }) {
  const count = dates.filter((date) => cellMap[`${track.id}__${date}`] === true).length
  return (
    <td style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600, color: count > 0 ? 'var(--color-primary, #2563eb)' : 'var(--color-gray-400, #9ca3af)' }}>
      {count}
    </td>
  )
}

// ===========================
// 주간 탭 컴포넌트
// ===========================
function WeeklyTab({ showToast }) {
  const todayMonday = getCurrentWeekMonday()

  const [weekStart, setWeekStart] = useState(todayMonday)
  const [checkinData, setCheckinData] = useState(null)
  const [reviewData, setReviewData] = useState(null)
  const [mySummary, setMySummary] = useState('')
  const [myNextPlan, setMyNextPlan] = useState('')
  const [viewingUser, setViewingUser] = useState('me')
  const [weekLoading, setWeekLoading] = useState(false)
  const [weekSaving, setWeekSaving] = useState(false)

  const weekInfo = getWeekInfo(weekStart)

  const fetchWeeklyData = useCallback(async (ws) => {
    setWeekLoading(true)
    try {
      const info = getWeekInfo(ws)
      const [checkin, review] = await Promise.all([
        getWeeklyCheckin(ws),
        getWeeklyReview(info.year, info.week),
      ])
      setCheckinData(checkin)
      setReviewData(review)
      setMySummary(review?.summary ?? '')
      setMyNextPlan(review?.next_plan ?? '')
    } catch (err) {
      showToast(err.response?.data?.message || '주간 데이터를 불러오지 못했습니다.', 'error')
    } finally {
      setWeekLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    fetchWeeklyData(weekStart)
  }, [weekStart, fetchWeeklyData])

  function moveWeek(delta) {
    const d = new Date(weekStart + 'T00:00:00')
    d.setDate(d.getDate() + delta * 7)
    const newStr = toDateStr(d)
    if (newStr > todayMonday) return
    setWeekStart(newStr)
  }

  async function handleWeeklySave() {
    setWeekSaving(true)
    try {
      await saveWeeklyReview({
        year: weekInfo.year,
        week: weekInfo.week,
        summary: mySummary,
        next_plan: myNextPlan,
      })
      showToast('저장되었습니다.', 'success')
      // 저장 후 재조회로 배우자 데이터 포함 갱신
      const updated = await getWeeklyReview(weekInfo.year, weekInfo.week)
      setReviewData(updated)
    } catch (err) {
      showToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      setWeekSaving(false)
    }
  }

  const isCurrentWeek = weekStart === todayMonday

  return (
    <div>
      {/* 주 선택기 */}
      <div className="date-picker" style={{ marginBottom: 'var(--spacing-4, 1rem)' }}>
        <button
          className="date-picker__btn"
          onClick={() => moveWeek(-1)}
          aria-label="이전 주"
        >
          &lt;
        </button>
        <span className="date-picker__date">
          {weekInfo.year}년 {weekInfo.week}주차 ({formatDateMD(weekInfo.weekStart)} ~ {formatDateMD(weekInfo.weekEnd)})
        </span>
        <button
          className="date-picker__btn"
          onClick={() => moveWeek(1)}
          disabled={isCurrentWeek}
          aria-label="다음 주"
        >
          &gt;
        </button>
      </div>

      {weekLoading ? (
        <div className="page-loading">
          <div className="spinner" />
          <p>불러오는 중...</p>
        </div>
      ) : (
        <>
          {/* 섹션1: 체크인 현황 */}
          <section className="card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: 'var(--spacing-3, 0.75rem)' }}>
              <h2 className="card__title" style={{ marginBottom: 0 }}>이번 주 체크인 현황</h2>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  className={`btn ${viewingUser === 'me' ? 'btn--primary' : 'btn--secondary'}`}
                  style={{ padding: '4px 12px', fontSize: 'var(--font-size-sm)' }}
                  onClick={() => setViewingUser('me')}
                >
                  내 기록
                </button>
                <button
                  className={`btn ${viewingUser === 'spouse' ? 'btn--primary' : 'btn--secondary'}`}
                  style={{ padding: '4px 12px', fontSize: 'var(--font-size-sm)' }}
                  onClick={() => setViewingUser('spouse')}
                >
                  배우자 기록
                </button>
              </div>
            </div>
            <CheckinGrid checkinData={checkinData} viewingUser={viewingUser} />
          </section>

          {/* 섹션2: 주간 회고 */}
          <section className="card">
            <h2 className="card__title">이번 주 회고</h2>

            {/* 내 회고 */}
            <div className="form-group">
              <label className="form-label">내 회고</label>
              <textarea
                className="form-input"
                rows={4}
                maxLength={500}
                placeholder="이번 주를 돌아보며..."
                value={mySummary}
                onChange={(e) => setMySummary(e.target.value)}
                disabled={weekSaving}
                style={{ resize: 'vertical', minHeight: '80px' }}
              />
              <p style={{ fontSize: 'var(--font-size-xs, 0.75rem)', color: 'var(--color-gray-400, #9ca3af)', textAlign: 'right', marginTop: '2px' }}>
                {mySummary.length}/500
              </p>
            </div>

            <div className="form-group">
              <label className="form-label">다음 주 계획</label>
              <input
                type="text"
                className="form-input"
                placeholder="다음 주 계획..."
                value={myNextPlan}
                onChange={(e) => setMyNextPlan(e.target.value)}
                disabled={weekSaving}
                maxLength={200}
              />
            </div>

            {/* 배우자 회고 (읽기 전용) */}
            <div className="form-group" style={{ marginTop: 'var(--spacing-4, 1rem)' }}>
              <label className="form-label" style={{ color: 'var(--color-gray-500, #6b7280)' }}>
                배우자 회고 (읽기 전용)
              </label>
              {reviewData?.spouse_summary ? (
                <div
                  style={{
                    background: 'var(--color-gray-50, #f9fafb)',
                    border: '1px solid var(--color-gray-200, #e5e7eb)',
                    borderRadius: '6px',
                    padding: '10px 12px',
                    fontSize: 'var(--font-size-sm)',
                    color: 'var(--color-gray-700, #374151)',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {reviewData.spouse_summary}
                </div>
              ) : (
                <p className="empty-text" style={{ color: 'var(--color-gray-400, #9ca3af)', fontSize: 'var(--font-size-sm)' }}>
                  아직 작성하지 않았습니다
                </p>
              )}
              {reviewData?.spouse_next_plan && (
                <div style={{ marginTop: '0.5rem' }}>
                  <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-500, #6b7280)', fontWeight: 500 }}>
                    배우자 다음 주 계획:
                  </span>
                  <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-600, #4b5563)', marginTop: '2px' }}>
                    {reviewData.spouse_next_plan}
                  </p>
                </div>
              )}
            </div>

            <div className="save-area">
              <button
                className="btn btn--primary btn--full"
                onClick={handleWeeklySave}
                disabled={weekSaving || weekLoading}
              >
                {weekSaving ? '저장 중...' : '저장하기'}
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

// ===========================
// 월간 탭 컴포넌트
// ===========================
function MonthlyTab({ showToast }) {
  const now = new Date()
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1)
  const [incomeData, setIncomeData] = useState(null)
  const [amounts, setAmounts] = useState({ job: 0, lecture: 0, dev: 0, airbnb: 0, invest: 0 })
  const [monthlyMemo, setMonthlyMemo] = useState('')
  const [goalAmount, setGoalAmount] = useState(null)
  const [monthLoading, setMonthLoading] = useState(false)
  const [monthSaving, setMonthSaving] = useState(false)

  const fetchMonthlyData = useCallback(async (year, month) => {
    setMonthLoading(true)
    try {
      const [income, goals] = await Promise.all([
        getMonthlyIncome(year, month),
        getGoals(year, 'monthly').catch(() => []),
      ])
      setIncomeData(income)

      // 트랙별 금액 초기화
      const newAmounts = { job: 0, lecture: 0, dev: 0, airbnb: 0, invest: 0 }
      if (income?.entries) {
        income.entries.forEach((entry) => {
          if (entry.track in newAmounts) {
            newAmounts[entry.track] = entry.amount ?? 0
          }
        })
      }
      setAmounts(newAmounts)
      setMonthlyMemo(income?.memo ?? '')

      // 해당 월 목표 수입 찾기 (goal_type: 'amount', period_index: month)
      const monthGoal = Array.isArray(goals)
        ? goals.find(
            (g) =>
              g.period_type === 'monthly' &&
              g.period_index === month &&
              g.goal_type === 'amount' &&
              g.track == null
          )
        : null
      setGoalAmount(monthGoal?.target_value ?? income?.goal_amount ?? null)
    } catch (err) {
      showToast(err.response?.data?.message || '월간 데이터를 불러오지 못했습니다.', 'error')
    } finally {
      setMonthLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    fetchMonthlyData(selectedYear, selectedMonth)
  }, [selectedYear, selectedMonth, fetchMonthlyData])

  function moveMonth(delta) {
    let y = selectedYear
    let m = selectedMonth + delta
    if (m > 12) { y += 1; m = 1 }
    if (m < 1) { y -= 1; m = 12 }
    setSelectedYear(y)
    setSelectedMonth(m)
  }

  function handleAmountChange(trackId, value) {
    const num = Math.max(0, Number(value) || 0)
    setAmounts((prev) => ({ ...prev, [trackId]: num }))
  }

  async function handleMonthlySave() {
    setMonthSaving(true)
    try {
      const entries = TRACKS.map((t) => ({ track: t.id, amount: amounts[t.id] || 0 }))
      await saveMonthlyIncome({
        year: selectedYear,
        month: selectedMonth,
        entries,
        memo: monthlyMemo,
      })
      showToast('저장되었습니다.', 'success')
    } catch (err) {
      showToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      setMonthSaving(false)
    }
  }

  const totalAmount = Object.values(amounts).reduce((sum, v) => sum + (v || 0), 0)
  const rate = calcRate(totalAmount, goalAmount)

  return (
    <div>
      {/* 월 선택기 */}
      <div className="date-picker" style={{ marginBottom: 'var(--spacing-4, 1rem)' }}>
        <button
          className="date-picker__btn"
          onClick={() => moveMonth(-1)}
          aria-label="이전 달"
        >
          &lt;
        </button>
        <span className="date-picker__date">
          {selectedYear}년 {selectedMonth}월
        </span>
        <button
          className="date-picker__btn"
          onClick={() => moveMonth(1)}
          aria-label="다음 달"
        >
          &gt;
        </button>
      </div>

      {monthLoading ? (
        <div className="page-loading">
          <div className="spinner" />
          <p>불러오는 중...</p>
        </div>
      ) : (
        <section className="card">
          <h2 className="card__title">
            {selectedYear}년 {selectedMonth}월 트랙별 수입
          </h2>

          {/* 트랙별 수입 입력 */}
          {TRACKS.map((track) => (
            <div key={track.id} className="form-group">
              <label className="form-label">{track.label}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="number"
                  className="form-input"
                  min="0"
                  value={amounts[track.id] || 0}
                  onChange={(e) => handleAmountChange(track.id, e.target.value)}
                  disabled={monthSaving}
                  style={{ flex: 1 }}
                />
                <span style={{ whiteSpace: 'nowrap', color: 'var(--color-gray-500, #6b7280)' }}>원</span>
              </div>
            </div>
          ))}

          {/* 합계 */}
          <div
            style={{
              borderTop: '1px solid var(--color-gray-200, #e5e7eb)',
              paddingTop: 'var(--spacing-3, 0.75rem)',
              marginTop: 'var(--spacing-2, 0.5rem)',
              marginBottom: 'var(--spacing-3, 0.75rem)',
            }}
          >
            <p style={{ fontWeight: 600, fontSize: 'var(--font-size-base, 1rem)' }}>
              이번 달 합계:{' '}
              <span style={{ color: 'var(--color-primary, #2563eb)' }}>
                {formatAmount(totalAmount)} 원
              </span>
            </p>

            {/* 목표 대비 달성률 */}
            {goalAmount != null && goalAmount > 0 && (
              <div style={{ marginTop: 'var(--spacing-2, 0.5rem)' }}>
                <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-600, #4b5563)' }}>
                  목표 수입: {formatAmount(goalAmount)} 원
                </p>
                <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-600, #4b5563)', marginTop: '2px' }}>
                  달성률: <strong style={{ color: rate >= 100 ? 'var(--color-success, #16a34a)' : 'var(--color-primary, #2563eb)' }}>{rate}%</strong>
                </p>
                <div className="progress-bar" style={{ marginTop: 'var(--spacing-2, 0.5rem)' }}>
                  <div
                    className="progress-bar__fill"
                    style={{ width: `${Math.min(rate ?? 0, 100)}%` }}
                    role="progressbar"
                    aria-valuenow={rate ?? 0}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  />
                </div>
              </div>
            )}
          </div>

          {/* 메모 */}
          <div className="form-group">
            <label className="form-label">
              메모 <span className="form-label--optional">(선택)</span>
            </label>
            <input
              type="text"
              className="form-input"
              placeholder="간단한 메모..."
              value={monthlyMemo}
              onChange={(e) => setMonthlyMemo(e.target.value)}
              maxLength={200}
              disabled={monthSaving}
            />
          </div>

          <div className="save-area">
            <button
              className="btn btn--primary btn--full"
              onClick={handleMonthlySave}
              disabled={monthSaving || monthLoading}
            >
              {monthSaving ? '저장 중...' : '저장하기'}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

// ===========================
// 메인 컴포넌트
// ===========================
export default function PeriodRecord() {
  const [activeTab, setActiveTab] = useState('weekly')
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ message, type })
    toastTimerRef.current = setTimeout(() => setToast(null), 3500)
  }, [])

  const TABS = [
    { id: 'weekly', label: '주간' },
    { id: 'monthly', label: '월간' },
  ]

  return (
    <div className="page">
      {/* 탭 헤더 */}
      <div className="tab-bar" style={{ display: 'flex', gap: '0.5rem', marginBottom: 'var(--spacing-4, 1rem)' }}>
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`btn ${activeTab === tab.id ? 'btn--primary' : 'btn--secondary'}`}
            onClick={() => setActiveTab(tab.id)}
            style={{ flex: 1 }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 탭 콘텐츠 */}
      {activeTab === 'weekly' ? (
        <WeeklyTab showToast={showToast} />
      ) : (
        <MonthlyTab showToast={showToast} />
      )}

      {/* 토스트 */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  )
}
