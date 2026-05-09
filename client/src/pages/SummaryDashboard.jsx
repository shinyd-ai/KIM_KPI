// pages/SummaryDashboard.jsx
// 역할: 순자산 추이, 월간 수입 비교, 연간 목표 달성률, 이달 행동 달성률을 보여주는 종합 대시보드
// URL: /summary
// 상태: year, month, netWorthHistory, currentMonth, prevMonth, topicsWithGoals, 섹션별 로딩/에러
// API:
//   GET /api/net-worth/history?limit=12
//   GET /api/summary/monthly?year&month  (이번달 / 지난달)
//   GET /api/topics?is_active=1
// 반응형: 섹션 카드 1열 (모바일 320px~), PC에서 여백 확대

import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import {
  LineChart, Line,
  BarChart, Bar,
  XAxis, YAxis, Tooltip, ReferenceLine, Legend, ResponsiveContainer,
} from 'recharts'
import { getMonthlySummary, getNetWorthHistory, getTopics, getYearlySummary } from '../api/topics.js'

// ─── 유틸 ────────────────────────────────────────────────────────

function 억(v) {
  if (v === null || v === undefined) return null
  return parseFloat((v / 100_000_000).toFixed(1))
}

function 만(v) {
  if (v === null || v === undefined) return null
  return Math.round(v / 10_000)
}

// snapshot_date(YYYY-MM-DD 또는 YYYY-MM)에서 레이블 생성
function xLabel(dateStr) {
  if (!dateStr) return ''
  // YYYY-MM-DD → MM/DD, YYYY-MM → YYYY-MM
  if (dateStr.length === 10) return dateStr.slice(5).replace('-', '/')
  return dateStr
}

// 달성률에 따른 진행바 색상 클래스
function barColorClass(rate) {
  if (rate === null || rate === undefined) return ''
  if (rate >= 80) return 'db-goal-bar--high'
  if (rate >= 50) return 'db-goal-bar--mid'
  return 'db-goal-bar--low'
}

// 이전 달 계산
function prevMonthOf(year, month) {
  if (month === 1) return { year: year - 1, month: 12 }
  return { year, month: month - 1 }
}

// 현재 달보다 미래인지 판단
function isFuture(year, month) {
  const now = new Date()
  const nowY = now.getFullYear()
  const nowM = now.getMonth() + 1
  return year > nowY || (year === nowY && month > nowM)
}

// ─── 스피너 ──────────────────────────────────────────────────────

function Spinner() {
  return (
    <div className="page-loading" style={{ padding: '2rem 0' }}>
      <div className="spinner" />
    </div>
  )
}

// ─── 섹션별 에러 메시지 ───────────────────────────────────────────

function SectionError({ message }) {
  return <p className="db-empty">{message || '데이터를 불러올 수 없습니다.'}</p>
}

// ─── 섹션 1: 순자산 추이 LineChart ───────────────────────────────

function NetWorthChart({ history, loading, error }) {
  if (loading) return <Spinner />
  if (error) return <SectionError message={error} />
  if (!history || history.length === 0) {
    return (
      <p className="db-empty">
        아직 순자산 데이터가 없습니다.{' '}
        <Link to="/asset-manage" style={{ color: 'var(--color-primary)' }}>
          입력하러 가기
        </Link>
      </p>
    )
  }

  const data = [...history]
    .sort((a, b) => (a.snapshot_date > b.snapshot_date ? 1 : -1))
    .map((row) => ({
      label: xLabel(row.snapshot_date),
      value: 억(row.net_worth),
    }))

  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
        <XAxis
          dataKey="label"
          tick={{ fontSize: 10, fill: 'var(--color-gray-500)' }}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          tick={{ fontSize: 10, fill: 'var(--color-gray-500)' }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v) => `${v}억`}
          width={40}
        />
        <Tooltip
          formatter={(v) => [`${v}억`, '순자산']}
          contentStyle={{ fontSize: 12 }}
        />
        <ReferenceLine
          y={100}
          stroke="var(--color-error)"
          strokeDasharray="4 3"
          label={{ value: '100억', position: 'insideTopRight', fontSize: 10, fill: 'var(--color-error)' }}
        />
        <Line
          type="monotone"
          dataKey="value"
          stroke="var(--color-primary)"
          strokeWidth={2}
          dot={{ r: 3, fill: 'var(--color-primary)' }}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

// ─── 섹션 2: 이달 수입 비교 BarChart ────────────────────────────

function IncomeCompare({ currentMonth, prevMonth, loading, error }) {
  if (loading) return <Spinner />
  if (error) return <SectionError message={error} />

  const curIncome = currentMonth?.income
  const prvIncome = prevMonth?.income

  const curTotal = curIncome?.household_total ?? 0
  const prvTotal = prvIncome?.household_total ?? 0

  // by_topic 맵
  const curMap = {}
  ;(curIncome?.by_topic ?? []).forEach((t) => { curMap[t.topic_name] = t.amount })
  const prvMap = {}
  ;(prvIncome?.by_topic ?? []).forEach((t) => { prvMap[t.topic_name] = t.amount })

  const allNames = Array.from(
    new Set([
      ...(curIncome?.by_topic ?? []).map((t) => t.topic_name),
      ...(prvIncome?.by_topic ?? []).map((t) => t.topic_name),
    ])
  )

  const barData = allNames.map((name) => ({
    name,
    이번달: 만(curMap[name] ?? 0),
    지난달: 만(prvMap[name] ?? 0),
  }))

  if (curTotal === 0 && prvTotal === 0) {
    return <p className="db-empty">이번달 수입 데이터가 없습니다.</p>
  }

  const diffPct = prvTotal === 0
    ? null
    : Math.round(((curTotal - prvTotal) / prvTotal) * 100)

  return (
    <>
      <div className="db-income-header">
        <span className="db-income-header__total">
          이번달 총 수입 <strong>{만(curTotal).toLocaleString()}만원</strong>
        </span>
        {diffPct !== null && (
          <span
            className="db-income-header__diff"
            style={{ color: diffPct >= 0 ? 'var(--color-success)' : 'var(--color-error)' }}
          >
            {diffPct >= 0 ? '+' : ''}{diffPct}% (지난달 대비)
          </span>
        )}
      </div>

      {barData.length > 0 && (
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={barData} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
            <XAxis
              dataKey="name"
              tick={{ fontSize: 10, fill: 'var(--color-gray-500)' }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              tick={{ fontSize: 10, fill: 'var(--color-gray-500)' }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) => `${v}만`}
              width={40}
            />
            <Tooltip
              formatter={(v, name) => [`${Number(v).toLocaleString()}만원`, name]}
              contentStyle={{ fontSize: 12 }}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="이번달" fill="var(--color-primary)" radius={[3, 3, 0, 0]} />
            <Bar dataKey="지난달" fill="var(--color-gray-400)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </>
  )
}

// ─── 섹션 3: 연간 목표 달성률 ────────────────────────────────────

function AnnualGoals({ topics, loading, error }) {
  if (loading) return <Spinner />
  if (error) return <SectionError message={error} />
  if (!topics || topics.length === 0) {
    return <p className="db-empty">활성 주제가 없습니다.</p>
  }

  const withGoal = topics.filter((t) => t.annual_goal)
  const withoutGoal = topics.filter((t) => !t.annual_goal)

  if (withGoal.length === 0) {
    return (
      <p className="db-empty">
        연간 목표가 설정된 주제가 없습니다.{' '}
        <Link to="/goals" style={{ color: 'var(--color-primary)' }}>
          /goals 에서 연간 목표를 설정하세요
        </Link>
      </p>
    )
  }

  return (
    <div className="db-goal-list">
      {withGoal.map((topic) => {
        const target = topic.annual_goal?.target_value ?? 0
        const actual = topic.ytd_actual ?? 0
        const rate = target > 0 ? Math.min(Math.round((actual / target) * 100), 100) : null
        const colorClass = barColorClass(rate)

        return (
          <div key={topic.id} className="db-goal-row">
            <div className="db-goal-row__header">
              <span
                className="db-dot"
                style={{ background: topic.color || '#95A5A6' }}
              />
              <span className="db-goal-row__name">{topic.name}</span>
              <span className="db-goal-row__rate">
                {rate !== null ? `${rate}%` : '-'}
              </span>
            </div>
            <div className="db-goal-bar-wrap">
              <div
                className={`db-goal-bar ${colorClass}`}
                style={{ width: `${rate ?? 0}%` }}
              />
            </div>
            <div className="db-goal-row__sub">
              {actual.toLocaleString()}{topic.unit ? ` ${topic.unit}` : ''}{' '}
              / {target.toLocaleString()}{topic.unit ? ` ${topic.unit}` : ''}
            </div>
          </div>
        )
      })}

      {withoutGoal.length > 0 && (
        <div className="db-goal-row db-goal-row--no-goal">
          {withoutGoal.map((topic) => (
            <span key={topic.id} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <span className="db-dot" style={{ background: topic.color || '#95A5A6' }} />
              <span className="db-goal-row__name" style={{ color: 'var(--color-gray-400)' }}>
                {topic.name}
              </span>
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)' }}>
                목표 미설정
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── 섹션 4: 이달 행동 달성률 ────────────────────────────────────

function MonthlyActivity({ currentMonth, loading, error }) {
  if (loading) return <Spinner />
  if (error) return <SectionError message={error} />

  const topics = (currentMonth?.topics ?? []).filter((t) => t.track_type !== 'income')

  if (topics.length === 0) {
    return <p className="db-empty">이달 행동 데이터가 없습니다.</p>
  }

  return (
    <div className="db-goal-list">
      {topics.map((topic) => {
        if (topic.has_items && topic.items && topic.items.length > 0) {
          // 세부 항목별 표시
          return (
            <div key={topic.topic_id} className="db-goal-row">
              <div className="db-goal-row__header">
                <span className="db-dot" style={{ background: topic.color || '#95A5A6' }} />
                <span className="db-goal-row__name" style={{ fontWeight: 700 }}>{topic.topic_name}</span>
              </div>
              {topic.items.map((item) => {
                const rate = item.monthly_goal > 0
                  ? Math.min(Math.round((item.monthly_actual / item.monthly_goal) * 100), 100)
                  : null
                const colorClass = barColorClass(rate)
                return (
                  <div key={item.item_id} style={{ paddingLeft: '1rem' }}>
                    <div className="db-goal-row__header" style={{ marginTop: '0.25rem' }}>
                      <span className="db-goal-row__name" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-500)' }}>
                        {item.item_name}
                      </span>
                      <span className="db-goal-row__rate" style={{ fontSize: 'var(--font-size-xs)' }}>
                        {rate !== null ? `${rate}%` : (item.monthly_goal ? '-' : '목표 없음')}
                      </span>
                    </div>
                    {rate !== null && (
                      <div className="db-goal-bar-wrap">
                        <div className={`db-goal-bar ${colorClass}`} style={{ width: `${rate}%` }} />
                      </div>
                    )}
                    <div className="db-goal-row__sub">
                      {(item.monthly_actual ?? 0).toLocaleString()}
                      {item.monthly_goal ? ` / ${item.monthly_goal.toLocaleString()}` : ''}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        }

        // 주제 레벨
        const rate = topic.monthly_goal > 0
          ? Math.min(Math.round((topic.monthly_actual / topic.monthly_goal) * 100), 100)
          : null
        const colorClass = barColorClass(rate)

        return (
          <div key={topic.topic_id} className="db-goal-row">
            <div className="db-goal-row__header">
              <span className="db-dot" style={{ background: topic.color || '#95A5A6' }} />
              <span className="db-goal-row__name">{topic.topic_name}</span>
              <span className="db-goal-row__rate">
                {rate !== null ? `${rate}%` : '목표 없음'}
              </span>
            </div>
            {rate !== null && (
              <div className="db-goal-bar-wrap">
                <div className={`db-goal-bar ${colorClass}`} style={{ width: `${rate}%` }} />
              </div>
            )}
            <div className="db-goal-row__sub">
              {(topic.monthly_actual ?? 0).toLocaleString()}
              {topic.unit ? ` ${topic.unit}` : ''}
              {topic.monthly_goal ? ` / ${topic.monthly_goal.toLocaleString()}${topic.unit ? ` ${topic.unit}` : ''}` : ''}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── 월 이동 컨트롤 ──────────────────────────────────────────────

function MonthNav({ year, month, onChange }) {
  const prev = prevMonthOf(year, month)
  const nextY = month === 12 ? year + 1 : year
  const nextM = month === 12 ? 1 : month + 1
  const nextDisabled = isFuture(nextY, nextM)

  return (
    <div className="db-month-nav">
      <button
        className="db-month-nav__btn"
        onClick={() => onChange(prev.year, prev.month)}
        aria-label="이전 달"
      >
        &lt;
      </button>
      <span className="db-month-nav__label">
        {year}-{String(month).padStart(2, '0')}
      </span>
      <button
        className="db-month-nav__btn"
        onClick={() => onChange(nextY, nextM)}
        disabled={nextDisabled}
        aria-label="다음 달"
      >
        &gt;
      </button>
    </div>
  )
}

// ─── 연간 월별 비교 ───────────────────────────────────────────────

const MONTH_LABELS = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월']

function fmtVal(v, trackType) {
  if (v === null || v === undefined || v === 0) return <span className="yc-zero">—</span>
  if (trackType === 'income') return <span>{Math.round(v / 10000).toLocaleString()}만</span>
  return <span>{typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(1) : v}</span>
}

function rowColor(actual, goal) {
  if (!goal || goal === 0) return ''
  const r = actual / goal
  if (r >= 0.8) return 'yc-cell--high'
  if (r >= 0.5) return 'yc-cell--mid'
  if (actual > 0) return 'yc-cell--low'
  return ''
}

function YearlyCompare({ yearlyData, loading, error }) {
  const [tab, setTab] = useState('activity') // 'activity' | 'income'

  if (loading) return <div className="page-loading"><div className="spinner" /></div>
  if (error)   return <p className="db-empty">{error}</p>
  if (!yearlyData) return <p className="db-empty">데이터를 불러오는 중...</p>

  const { activity_topics = [], income_monthly = [] } = yearlyData

  // 수입 주제 목록 수집
  const incomeTopicMap = {}
  income_monthly.forEach(({ by_topic }) => {
    by_topic.forEach(({ topic_id, topic_name, color }) => {
      if (!incomeTopicMap[topic_id]) incomeTopicMap[topic_id] = { topic_name, color }
    })
  })
  const incomeTopicIds = Object.keys(incomeTopicMap)

  return (
    <div className="yc-wrap">
      {/* 탭 */}
      <div className="yc-tabs">
        <button className={`yc-tab${tab === 'activity' ? ' yc-tab--active' : ''}`} onClick={() => setTab('activity')}>
          행동 실적
        </button>
        <button className={`yc-tab${tab === 'income' ? ' yc-tab--active' : ''}`} onClick={() => setTab('income')}>
          수입
        </button>
      </div>

      <div className="yc-table-wrap">
        <table className="yc-table">
          <thead>
            <tr>
              <th className="yc-th yc-th--name">주제 / 항목</th>
              {MONTH_LABELS.map((l) => <th key={l} className="yc-th">{l}</th>)}
              <th className="yc-th yc-th--sum">합계</th>
            </tr>
          </thead>
          <tbody>
            {tab === 'activity' && (
              activity_topics.length === 0
                ? <tr><td colSpan={14} className="yc-empty-cell">행동 주제가 없습니다.</td></tr>
                : activity_topics.map((topic) => (
                  <>
                    <tr key={topic.topic_id} className="yc-row yc-row--topic">
                      <td className="yc-td yc-td--name">
                        <span className="yc-dot" style={{ background: topic.color || '#9ca3af' }} />
                        {topic.topic_name}
                        {topic.unit && <span className="yc-unit">({topic.unit})</span>}
                      </td>
                      {topic.monthly.map((m) => (
                        <td key={m.month} className={`yc-td ${rowColor(m.actual, m.goal)}`}>
                          {fmtVal(m.actual, topic.track_type)}
                        </td>
                      ))}
                      <td className="yc-td yc-td--sum">
                        {fmtVal(topic.monthly.reduce((s, m) => s + (m.actual || 0), 0), topic.track_type)}
                      </td>
                    </tr>
                    {topic.has_items && topic.items.map((item) => (
                      <tr key={item.item_id} className="yc-row yc-row--item">
                        <td className="yc-td yc-td--name yc-td--indent">
                          └ {item.item_name}
                          {item.unit && <span className="yc-unit">({item.unit})</span>}
                        </td>
                        {item.monthly.map((m) => (
                          <td key={m.month} className={`yc-td ${rowColor(m.actual, m.goal)}`}>
                            {fmtVal(m.actual, item.track_type)}
                          </td>
                        ))}
                        <td className="yc-td yc-td--sum">
                          {fmtVal(item.monthly.reduce((s, m) => s + (m.actual || 0), 0), item.track_type)}
                        </td>
                      </tr>
                    ))}
                  </>
                ))
            )}
            {tab === 'income' && (
              incomeTopicIds.length === 0
                ? <tr><td colSpan={14} className="yc-empty-cell">수입 데이터가 없습니다.</td></tr>
                : <>
                  {incomeTopicIds.map((tid) => {
                    const info = incomeTopicMap[tid]
                    const rowData = income_monthly.map((m) => {
                      const found = m.by_topic.find((t) => t.topic_id === tid)
                      return { month: m.month, actual: found ? found.amount : 0 }
                    })
                    const total = rowData.reduce((s, m) => s + m.actual, 0)
                    return (
                      <tr key={tid} className="yc-row yc-row--topic">
                        <td className="yc-td yc-td--name">
                          <span className="yc-dot" style={{ background: info.color || '#9ca3af' }} />
                          {info.topic_name}
                        </td>
                        {rowData.map((m) => (
                          <td key={m.month} className="yc-td">
                            {fmtVal(m.actual, 'income')}
                          </td>
                        ))}
                        <td className="yc-td yc-td--sum">{fmtVal(total, 'income')}</td>
                      </tr>
                    )
                  })}
                  {/* 합계 행 */}
                  <tr className="yc-row yc-row--total">
                    <td className="yc-td yc-td--name">합계</td>
                    {income_monthly.map((m) => (
                      <td key={m.month} className="yc-td yc-td--sum">
                        {fmtVal(m.total, 'income')}
                      </td>
                    ))}
                    <td className="yc-td yc-td--sum">
                      {fmtVal(income_monthly.reduce((s, m) => s + m.total, 0), 'income')}
                    </td>
                  </tr>
                </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── 메인 페이지 ──────────────────────────────────────────────────

export default function SummaryDashboard() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)

  // 섹션 1: 순자산 이력
  const [netWorthHistory, setNetWorthHistory] = useState([])
  const [nwLoading, setNwLoading] = useState(true)
  const [nwError, setNwError] = useState(null)

  // 섹션 2: 이달 / 지난달 수입
  const [currentMonth, setCurrentMonth] = useState(null)
  const [prevMonth, setPrevMonth] = useState(null)
  const [incLoading, setIncLoading] = useState(true)
  const [incError, setIncError] = useState(null)

  // 섹션 3: 연간 목표
  const [topicsWithGoals, setTopicsWithGoals] = useState([])
  const [goalLoading, setGoalLoading] = useState(true)
  const [goalError, setGoalError] = useState(null)

  // 섹션 4: 이달 행동 달성률 (currentMonth 공유, 별도 로딩 없음)

  // 섹션 5: 연간 월별 비교
  const [yearlyYear, setYearlyYear] = useState(now.getFullYear())
  const [yearlyData, setYearlyData] = useState(null)
  const [yearlyLoading, setYearlyLoading] = useState(true)
  const [yearlyError, setYearlyError] = useState(null)

  // 섹션 1: 순자산 이력 — 마운트 1회만
  useEffect(() => {
    setNwLoading(true)
    setNwError(null)
    getNetWorthHistory(12)
      .then((data) => setNetWorthHistory(Array.isArray(data) ? data : []))
      .catch(() => setNwError('순자산 이력을 불러올 수 없습니다.'))
      .finally(() => setNwLoading(false))
  }, [])

  // 섹션 2 + 4: 월 변경 시 currentMonth, prevMonth 재로딩
  const fetchMonthly = useCallback(async (y, m) => {
    setIncLoading(true)
    setIncError(null)
    const prev = prevMonthOf(y, m)
    try {
      const [cur, prv] = await Promise.all([
        getMonthlySummary(y, m),
        getMonthlySummary(prev.year, prev.month),
      ])
      setCurrentMonth(cur)
      setPrevMonth(prv)
    } catch {
      setIncError('월간 데이터를 불러올 수 없습니다.')
      setCurrentMonth(null)
      setPrevMonth(null)
    } finally {
      setIncLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchMonthly(year, month)
  }, [year, month, fetchMonthly])

  // 섹션 3: 활성 주제 + 연간 목표 — 마운트 1회만
  useEffect(() => {
    setGoalLoading(true)
    setGoalError(null)
    getTopics({ is_active: 1 })
      .then((data) => setTopicsWithGoals(Array.isArray(data) ? data : []))
      .catch(() => setGoalError('주제 목표 데이터를 불러올 수 없습니다.'))
      .finally(() => setGoalLoading(false))
  }, [])

  useEffect(() => {
    setYearlyLoading(true)
    setYearlyError(null)
    getYearlySummary(yearlyYear)
      .then((data) => setYearlyData(data))
      .catch(() => setYearlyError('연간 데이터를 불러올 수 없습니다.'))
      .finally(() => setYearlyLoading(false))
  }, [yearlyYear])

  function handleMonthChange(y, m) {
    setYear(y)
    setMonth(m)
  }

  return (
    <div className="page">
      <h1 className="page__title" style={{ fontSize: 'var(--font-size-xl)', fontWeight: 700, marginBottom: '1rem' }}>
        종합 대시보드
      </h1>

      {/* 월 이동 컨트롤 */}
      <MonthNav year={year} month={month} onChange={handleMonthChange} />

      {/* 섹션 1: 순자산 추이 */}
      <section className="db-section">
        <h2 className="db-section__title">순자산 추이 (억원)</h2>
        <NetWorthChart history={netWorthHistory} loading={nwLoading} error={nwError} />
      </section>

      {/* 섹션 2: 이달 수입 비교 */}
      <section className="db-section">
        <h2 className="db-section__title">
          이달 수입 비교
          <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)', marginLeft: '0.5rem', fontWeight: 400 }}>
            (단위: 만원)
          </span>
        </h2>
        <IncomeCompare
          currentMonth={currentMonth}
          prevMonth={prevMonth}
          loading={incLoading}
          error={incError}
        />
      </section>

      {/* 섹션 3: 연간 목표 달성률 */}
      <section className="db-section">
        <h2 className="db-section__title">연간 목표 달성률</h2>
        <AnnualGoals topics={topicsWithGoals} loading={goalLoading} error={goalError} />
      </section>

      {/* 섹션 4: 이달 행동 달성률 */}
      <section className="db-section">
        <h2 className="db-section__title">이달 행동 달성률</h2>
        <MonthlyActivity currentMonth={currentMonth} loading={incLoading} error={incError} />
      </section>

      {/* 섹션 5: 연간 월별 비교 */}
      <section className="db-section">
        <div className="yc-header">
          <h2 className="db-section__title" style={{ margin: 0 }}>연간 월별 비교</h2>
          <div className="yc-year-nav">
            <button className="db-month-nav__btn" onClick={() => setYearlyYear((y) => y - 1)}>
              &lt;
            </button>
            <span className="db-month-nav__label">{yearlyYear}년</span>
            <button
              className="db-month-nav__btn"
              onClick={() => setYearlyYear((y) => y + 1)}
              disabled={yearlyYear >= now.getFullYear()}
            >
              &gt;
            </button>
          </div>
        </div>
        <YearlyCompare yearlyData={yearlyData} loading={yearlyLoading} error={yearlyError} />
      </section>
    </div>
  )
}
