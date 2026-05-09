// pages/MonthlyDashboard.jsx
// 역할: 월간 실적 집계 및 수익 입력 화면
// URL: /monthly
// 상태: year, month, summary, incomeInputs, weeklyData, loadingWeekly, loading, saving, toast
// API:
//   GET  /api/summary/monthly?year=YYYY&month=MM
//   GET  /api/topic-logs?date=YYYY-MM-DD  (월 내 각 날짜별 병렬 호출)
//   POST /api/topic-income (주제별 수익 저장)

import { useState, useEffect, useCallback } from 'react'
import { getMonthlySummary, saveTopicIncome, getTopicGoals, saveTopicGoal } from '../api/topics.js'
import api from '../api/axios.js'

// ─── 유틸 ────────────────────────────────────────────────────────

function formatAmount(n) {
  if (n === null || n === undefined) return '-'
  return Number(n).toLocaleString() + '원'
}

function formatComma(val) {
  if (val === '' || val == null) return ''
  const digits = String(val).replace(/,/g, '')
  return digits === '' ? '' : Number(digits).toLocaleString()
}

function parseComma(str) {
  return str.replace(/,/g, '')
}

function pctColor(p) {
  if (p === null || p === undefined) return 'var(--color-gray-400)'
  if (p >= 100) return 'var(--color-success)'
  if (p >= 70) return 'var(--color-warning)'
  return 'var(--color-error)'
}

// ─── 날짜 유틸 ───────────────────────────────────────────────────

function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function getISOWeekAndYear(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const isoYear = d.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7)
  return { year: isoYear, week }
}

function getMonthDays(year, month) {
  const lastDay = new Date(year, month, 0).getDate()
  return Array.from({ length: lastDay }, (_, i) => {
    const d = i + 1
    return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  })
}

function groupDaysByWeek(days) {
  const weeks = []
  const weekMap = {}
  for (const day of days) {
    const { year: iy, week: iw } = getISOWeekAndYear(parseLocalDate(day))
    const key = `${iy}-W${iw}`
    if (!weekMap[key]) {
      weekMap[key] = { key, isoWeek: iw, days: [] }
      weeks.push(weekMap[key])
    }
    weekMap[key].days.push(day)
  }
  return weeks
}

// ─── 집계 유틸 (주간별 요약용) ────────────────────────────────────

function summarizeWeek(weekDates, weekLogs) {
  const topicOrder = []
  const topicMap = {}

  for (const date of weekDates) {
    const dayLogs = weekLogs[date]?.my_logs ?? []
    for (const topicLog of dayLogs) {
      const tid = topicLog.topic_id
      if (!topicMap[tid]) {
        topicOrder.push(tid)
        topicMap[tid] = {
          topic_id: tid,
          topic_name: topicLog.topic_name,
          color: topicLog.color,
          has_items: topicLog.has_items,
          track_type: topicLog.topic_track_type,
          itemOrder: [],
          itemMap: {},
          values: [],
        }
      }
      const t = topicMap[tid]
      if (topicLog.has_items) {
        for (const item of topicLog.items ?? []) {
          const iid = item.item_id
          if (!t.itemMap[iid]) {
            t.itemOrder.push(iid)
            t.itemMap[iid] = {
              item_id: iid,
              item_name: item.item_name,
              track_type: item.track_type,
              values: [],
            }
          }
          t.itemMap[iid].values.push(item.value)
        }
      } else {
        t.values.push(topicLog.value)
      }
    }
  }

  return topicOrder.map((tid) => {
    const t = topicMap[tid]
    return { ...t, items: t.itemOrder.map((iid) => t.itemMap[iid]) }
  })
}

function getAggregate(trackType, values, daysCount) {
  const nonNull = values.filter((v) => v != null)
  if (nonNull.length === 0) return null
  if (trackType === 'check') {
    const done = nonNull.filter((v) => v > 0).length
    return { type: 'check', done, total: daysCount }
  }
  const total = nonNull.reduce((sum, v) => sum + Number(v), 0)
  return { type: trackType, total }
}

function formatAggregate(agg) {
  if (!agg) return null
  if (agg.type === 'check') return `${agg.done}/${agg.total}일`
  const val = agg.total % 1 === 0 ? agg.total : Number(agg.total).toFixed(1)
  if (agg.type === 'time') return `${val}시간`
  return `${val}회`
}

// ─── 토스트 ──────────────────────────────────────────────────────

function Toast({ message, type, onClose }) {
  return (
    <div className={`toast toast--${type}`} role="alert">
      <span>{message}</span>
      <button className="toast__close" onClick={onClose} aria-label="닫기">x</button>
    </div>
  )
}

// ─── 블록 바 (█░) ─────────────────────────────────────────────────

function BlockBar({ actual, goal, unit }) {
  const val = actual != null ? Number(actual) : 0
  const displayVal = val % 1 === 0 ? val.toLocaleString() : val.toFixed(1)
  const suffix = unit ? ` ${unit}` : '회'

  if (goal == null || goal === 0) {
    return (
      <span className="mb-bar-wrap">
        <span className="mb-bar-blocks mb-bar-blocks--empty">──────────</span>
        <span className="mb-pct mb-pct--empty">-</span>
        <span className="mb-count">{displayVal}{suffix}</span>
      </span>
    )
  }

  const ratio = Math.min(val / goal, 1)
  const filled = Math.round(ratio * 10)
  const empty = 10 - filled
  const pctVal = Math.round(ratio * 100)
  const color = pctColor(pctVal)
  const goalDisplay = Number(goal) % 1 === 0 ? Number(goal).toLocaleString() : Number(goal).toFixed(1)

  return (
    <span className="mb-bar-wrap">
      <span className="mb-bar-blocks">
        <span style={{ color }}>{'█'.repeat(filled)}</span>
        <span className="mb-bar-empty">{'░'.repeat(empty)}</span>
      </span>
      <span className="mb-pct" style={{ color }}>{pctVal}%</span>
      <span className="mb-count">{displayVal}/{goalDisplay}{suffix}</span>
    </span>
  )
}

// ─── 행동 달성률 섹션 ─────────────────────────────────────────────

function ActivitySection({ topics, editMode, goalInputs, onGoalChange, annualGoals }) {
  if (!topics || topics.length === 0) {
    return <p className="empty-text">이달 집계할 주제가 없습니다.</p>
  }

  return (
    <div className="mb-topics">
      {topics.map((topic) => {
        const annualData = annualGoals?.[topic.topic_id]
        return (
          <div key={topic.topic_id} className="mb-topic">
            {/* 토픽 행: dot + 이름 + 블록바 or 입력 */}
            <div className="mb-topic-row">
              <span className="mb-dot" style={{ background: topic.color || '#95A5A6' }} />
              <span className="mb-name">{topic.topic_name}</span>
              {editMode && !topic.has_items ? (
                <div className="mb-goal-wrap">
                  <input
                    type="number"
                    className="mb-goal-input"
                    value={goalInputs[`t-${topic.topic_id}`] ?? ''}
                    onChange={(e) => onGoalChange(`t-${topic.topic_id}`, e.target.value)}
                    placeholder="목표"
                    min={0}
                  />
                  {topic.unit && <span className="mb-goal-unit">{topic.unit}</span>}
                  {annualData?.topic_annual_goal?.target_value && !topic.monthly_goal && (
                    <span className="mb-goal-hint">연 {annualData.topic_annual_goal.target_value}÷12</span>
                  )}
                </div>
              ) : (
                <BlockBar
                  actual={topic.monthly_actual}
                  goal={topic.monthly_goal}
                  unit={topic.unit}
                />
              )}
            </div>
            {/* 항목별 행 (has_items인 경우) */}
            {topic.has_items && (topic.items ?? []).map((item) => {
              const itemAnnual = annualData?.item_goals?.find((ig) => ig.item_id === item.item_id)
              return (
                <div key={item.item_id} className="mb-item-row">
                  <span className="mb-item-indent" />
                  <span className="mb-item-name">└ {item.item_name}</span>
                  {editMode ? (
                    <div className="mb-goal-wrap">
                      <input
                        type="number"
                        className="mb-goal-input"
                        value={goalInputs[`i-${item.item_id}`] ?? ''}
                        onChange={(e) => onGoalChange(`i-${item.item_id}`, e.target.value)}
                        placeholder="목표"
                        min={0}
                      />
                      {itemAnnual?.annual_goal?.target_value && !item.monthly_goal && (
                        <span className="mb-goal-hint">연 {itemAnnual.annual_goal.target_value}÷12</span>
                      )}
                    </div>
                  ) : (
                    <BlockBar
                      actual={item.monthly_actual}
                      goal={item.monthly_goal}
                      unit={topic.unit}
                    />
                  )}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

// ─── 미니 바 (check 타입용) ──────────────────────────────────────

function MiniBar({ done, total }) {
  return (
    <span className="mwb-minibar">
      <span className="mwb-minibar__filled">{'●'.repeat(Math.max(0, done))}</span>
      <span className="mwb-minibar__empty">{'○'.repeat(Math.max(0, total - done))}</span>
    </span>
  )
}

// ─── 주간별 요약 섹션 ─────────────────────────────────────────────

function WeeklyBreakdown({ year, month, weeklyData, loading }) {
  const days = getMonthDays(year, month)
  const weeks = groupDaysByWeek(days)

  if (loading) {
    return (
      <div className="page-loading" style={{ minHeight: 80 }}>
        <div className="spinner" />
        <p>불러오는 중...</p>
      </div>
    )
  }

  const activeWeeks = weeks.filter((week) => {
    const topics = summarizeWeek(week.days, weeklyData)
    return topics.some((t) => {
      if (t.has_items) return t.items.some((i) => i.values.some((v) => v > 0))
      return t.values.some((v) => v > 0)
    })
  })

  if (activeWeeks.length === 0) {
    return <p className="empty-text">이달 기록이 없습니다.</p>
  }

  return (
    <div className="mwb-weeks">
      {activeWeeks.map((week) => {
        const allTopics = summarizeWeek(week.days, weeklyData)
        const activeTopics = allTopics.filter((t) => {
          if (t.has_items) return t.items.some((i) => i.values.some((v) => v > 0))
          return t.values.some((v) => v > 0)
        })
        const daysCount = week.days.length
        const first = week.days[0]
        const last = week.days[week.days.length - 1]
        const [, fm, fd] = first.split('-')
        const [, lm, ld] = last.split('-')

        return (
          <div key={week.key} className="mwb-week">
            <div className="mwb-week__header">
              <span className="mwb-week__num">{week.isoWeek}주차</span>
              <span className="mwb-week__range">
                {Number(fm)}/{Number(fd)} ~ {Number(lm)}/{Number(ld)}
              </span>
            </div>
            <div className="mwb-topics">
              {activeTopics.map((topic) => (
                <div key={topic.topic_id} className="mwb-topic">
                  {/* 토픽 행 */}
                  <div className="mwb-topic-row">
                    <span className="mwb-dot" style={{ background: topic.color || '#95A5A6' }} />
                    <span className="mwb-name">{topic.topic_name}</span>
                    {!topic.has_items && (() => {
                      const agg = getAggregate(topic.track_type, topic.values, daysCount)
                      const label = formatAggregate(agg)
                      return label ? (
                        <>
                          <span className="mwb-value">{label}</span>
                          {agg?.type === 'check' && <MiniBar done={agg.done} total={agg.total} />}
                        </>
                      ) : null
                    })()}
                  </div>
                  {/* 항목별 행 */}
                  {topic.has_items && (topic.items ?? []).map((item) => {
                    const agg = getAggregate(item.track_type, item.values, daysCount)
                    const label = formatAggregate(agg)
                    if (!label) return null
                    return (
                      <div key={item.item_id} className="mwb-item-row">
                        <span className="mwb-item-indent" />
                        <span className="mwb-item-name">└ {item.item_name}</span>
                        <span className="mwb-value">{label}</span>
                        {agg?.type === 'check' && <MiniBar done={agg.done} total={agg.total} />}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── 수익 입력 섹션 ───────────────────────────────────────────────

function IncomeSection({ incomeTopics, incomeInputs, onIncomeChange, saving }) {
  if (!incomeTopics || incomeTopics.length === 0) {
    return <p className="empty-text">수익 입력 가능한 주제가 없습니다.</p>
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {incomeTopics.map((topic) => (
        <div key={topic.topic_id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600, minWidth: 100, flex: '0 0 auto' }}>
            <span
              style={{
                display: 'inline-block',
                width: 8, height: 8,
                borderRadius: '50%',
                background: topic.color || '#95A5A6',
                marginRight: '0.4rem',
              }}
            />
            {topic.topic_name}
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 200 }}>
            <input
              type="text"
              inputMode="numeric"
              className="form-input"
              style={{ maxWidth: 160, textAlign: 'right' }}
              value={formatComma(incomeInputs[topic.topic_id]?.amount ?? '')}
              onChange={(e) => {
                const raw = parseComma(e.target.value)
                if (/^\d*$/.test(raw)) onIncomeChange(topic.topic_id, 'amount', raw)
              }}
              placeholder="0"
              disabled={saving}
            />
            <span style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-500)' }}>원</span>
            <input
              className="form-input"
              style={{ flex: 1, minWidth: 0 }}
              value={incomeInputs[topic.topic_id]?.memo ?? ''}
              onChange={(e) => onIncomeChange(topic.topic_id, 'memo', e.target.value)}
              placeholder="메모 (선택)"
              disabled={saving}
              maxLength={200}
            />
          </div>
          {topic.current_amount != null && (
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)', flex: '0 0 auto' }}>
              현재: {formatAmount(topic.current_amount)}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── 가구 합산 ────────────────────────────────────────────────────

function HouseholdIncome({ my, spouse, total }) {
  return (
    <div className="income-list">
      <div className="income-list__row">
        <span className="income-list__label">내 수익 합계</span>
        <span className="income-list__amount">{formatAmount(my)}</span>
      </div>
      <div className="income-list__row">
        <span className="income-list__label">배우자 수익 합계</span>
        <span className={`income-list__amount${!spouse ? ' income-list__amount--zero' : ''}`}>
          {spouse != null ? formatAmount(spouse) : '-'}
        </span>
      </div>
      <div className="income-list__row income-list__row--total">
        <span className="income-list__label">가구 합계</span>
        <span className="income-list__amount income-list__amount--total">{formatAmount(total)}</span>
      </div>
    </div>
  )
}

// ─── 메인 페이지 ──────────────────────────────────────────────────

export default function MonthlyDashboard() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [summary, setSummary] = useState(null)
  const [incomeInputs, setIncomeInputs] = useState({})
  const [weeklyData, setWeeklyData] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadingWeekly, setLoadingWeekly] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const [editMode, setEditMode] = useState(false)
  const [goalInputs, setGoalInputs] = useState({})
  const [goalSaving, setGoalSaving] = useState(false)
  const [annualGoals, setAnnualGoals] = useState({})

  function showToast(message, type) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchSummary = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getMonthlySummary(year, month)
      setSummary(data)
      const inputs = {}
      const byTopicMap = {}
      for (const row of data?.income?.by_topic ?? []) {
        byTopicMap[row.topic_id] = row
      }
      for (const topic of data?.topics ?? []) {
        inputs[topic.topic_id] = {
          amount: byTopicMap[topic.topic_id]?.amount ?? '',
          memo: '',
        }
      }
      setIncomeInputs(inputs)
    } catch {
      showToast('월간 요약을 불러오지 못했습니다.', 'error')
    } finally {
      setLoading(false)
    }
  }, [year, month])

  const fetchWeeklyData = useCallback(async () => {
    setLoadingWeekly(true)
    try {
      const days = getMonthDays(year, month)
      const promises = days.map((date) =>
        api.get('/api/topic-logs', { params: { date } })
          .then((r) => ({ date, data: r.data.data }))
          .catch(() => ({ date, data: { my_logs: [], spouse_summary: [] } }))
      )
      const results = await Promise.all(promises)
      const logsMap = {}
      for (const { date, data } of results) logsMap[date] = data
      setWeeklyData(logsMap)
    } catch {
      // 주간 데이터 로드 실패는 무시 (메인 요약은 이미 표시됨)
    } finally {
      setLoadingWeekly(false)
    }
  }, [year, month])

  useEffect(() => { fetchSummary() }, [fetchSummary])
  useEffect(() => { fetchWeeklyData() }, [fetchWeeklyData])

  function handleIncomeChange(topicId, field, value) {
    setIncomeInputs((prev) => ({
      ...prev,
      [topicId]: { ...prev[topicId], [field]: value },
    }))
  }

  function moveMonth(delta) {
    let newMonth = month + delta
    let newYear = year
    if (newMonth > 12) { newMonth = 1; newYear += 1 }
    if (newMonth < 1) { newMonth = 12; newYear -= 1 }
    const nowY = now.getFullYear()
    const nowM = now.getMonth() + 1
    if (newYear > nowY || (newYear === nowY && newMonth > nowM)) return
    setEditMode(false)
    setYear(newYear)
    setMonth(newMonth)
  }

  async function handleSaveIncome() {
    setSaving(true)
    try {
      const promises = []
      for (const [topicId, input] of Object.entries(incomeInputs)) {
        if (input.amount === '' || input.amount === null || input.amount === undefined) continue
        promises.push(
          saveTopicIncome({
            topic_id: topicId,
            year,
            month,
            amount: Number(input.amount),
            memo: input.memo ?? '',
          })
        )
      }
      await Promise.all(promises)
      showToast('수익이 저장되었습니다.', 'success')
      await fetchSummary()
    } catch (err) {
      showToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleEnterEditMode() {
    const topics = summary?.topics ?? []
    // 연간 목표 병렬 조회
    const results = await Promise.all(
      topics.map(async (topic) => {
        try {
          const g = await getTopicGoals(topic.topic_id, year)
          return { topic_id: topic.topic_id, goals: g }
        } catch {
          return { topic_id: topic.topic_id, goals: null }
        }
      })
    )
    const annualMap = {}
    for (const r of results) annualMap[r.topic_id] = r.goals

    // 입력 초기값: 기존 월간 목표 or 연간÷12 제안
    const inputs = {}
    for (const topic of topics) {
      const ag = annualMap[topic.topic_id]
      if (!topic.has_items) {
        const monthly = topic.monthly_goal
        const annual = ag?.topic_annual_goal?.target_value
        if (monthly != null) {
          inputs[`t-${topic.topic_id}`] = String(monthly)
        } else if (annual != null) {
          inputs[`t-${topic.topic_id}`] = String(Math.ceil(annual / 12))
        } else {
          inputs[`t-${topic.topic_id}`] = ''
        }
      } else {
        for (const item of topic.items ?? []) {
          const monthly = item.monthly_goal
          const itemAnnual = ag?.item_goals?.find((ig) => ig.item_id === item.item_id)
          const annual = itemAnnual?.annual_goal?.target_value
          if (monthly != null) {
            inputs[`i-${item.item_id}`] = String(monthly)
          } else if (annual != null) {
            inputs[`i-${item.item_id}`] = String(Math.ceil(annual / 12))
          } else {
            inputs[`i-${item.item_id}`] = ''
          }
        }
      }
    }

    setAnnualGoals(annualMap)
    setGoalInputs(inputs)
    setEditMode(true)
  }

  function handleGoalChange(key, value) {
    setGoalInputs((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSaveGoals() {
    setGoalSaving(true)
    try {
      const topics = summary?.topics ?? []
      const promises = []
      for (const topic of topics) {
        if (!topic.has_items) {
          const val = goalInputs[`t-${topic.topic_id}`]
          if (val !== '' && val !== undefined) {
            promises.push(saveTopicGoal(topic.topic_id, { year, month, target_value: Number(val) }))
          }
        } else {
          for (const item of topic.items ?? []) {
            const val = goalInputs[`i-${item.item_id}`]
            if (val !== '' && val !== undefined) {
              promises.push(saveTopicGoal(topic.topic_id, {
                item_id: item.item_id,
                year,
                month,
                target_value: Number(val),
              }))
            }
          }
        }
      }
      await Promise.all(promises)
      showToast('이달 목표가 저장되었습니다.', 'success')
      setEditMode(false)
      await fetchSummary()
    } catch (err) {
      showToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      setGoalSaving(false)
    }
  }

  const canGoNext = !(year === now.getFullYear() && month === now.getMonth() + 1)

  const myIncomeTotal = summary?.income?.my_total ?? null
  const spouseIncomeTotal = summary?.income?.spouse_total ?? null
  const householdTotal = summary?.income?.household_total ?? (
    myIncomeTotal != null && spouseIncomeTotal != null
      ? myIncomeTotal + spouseIncomeTotal
      : myIncomeTotal
  )

  const byTopicIncomeMap = {}
  for (const row of summary?.income?.by_topic ?? []) {
    byTopicIncomeMap[row.topic_id] = row
  }
  const incomeTopics = (summary?.topics ?? []).map((topic) => ({
    ...topic,
    current_amount: byTopicIncomeMap[topic.topic_id]?.amount ?? null,
  }))

  return (
    <div className="page">
      {/* 월 선택기 */}
      <section className="date-picker">
        <button className="date-picker__btn" onClick={() => moveMonth(-1)} aria-label="이전 달">&lt;</button>
        <span className="date-picker__date">{year}년 {month}월</span>
        <button className="date-picker__btn" onClick={() => moveMonth(1)} disabled={!canGoNext} aria-label="다음 달">&gt;</button>
      </section>

      {loading ? (
        <div className="page-loading">
          <div className="spinner" />
          <p>불러오는 중...</p>
        </div>
      ) : (
        <>
          {/* 행동 달성률 */}
          <section className="card">
            <div className="mb-section-header">
              <h2 className="card__title" style={{ margin: 0 }}>이달 행동 달성률</h2>
              {!editMode ? (
                <button
                  className="mb-edit-toggle"
                  onClick={handleEnterEditMode}
                  disabled={goalSaving}
                >
                  목표 편집
                </button>
              ) : (
                <button
                  className="mb-edit-toggle mb-edit-toggle--active"
                  onClick={() => setEditMode(false)}
                  disabled={goalSaving}
                >
                  취소
                </button>
              )}
            </div>
            <ActivitySection
              topics={summary?.topics ?? []}
              editMode={editMode}
              goalInputs={goalInputs}
              onGoalChange={handleGoalChange}
              annualGoals={annualGoals}
            />
            {editMode && (
              <div className="mb-goal-actions">
                <button
                  className="btn btn--secondary"
                  onClick={() => setEditMode(false)}
                  disabled={goalSaving}
                >
                  취소
                </button>
                <button
                  className="btn btn--primary"
                  onClick={handleSaveGoals}
                  disabled={goalSaving}
                >
                  {goalSaving ? '저장 중...' : '이달 목표 저장'}
                </button>
              </div>
            )}
          </section>

          {/* 주간별 요약 */}
          <section className="card">
            <h2 className="card__title">이달 주간별 요약</h2>
            <WeeklyBreakdown
              year={year}
              month={month}
              weeklyData={weeklyData}
              loading={loadingWeekly}
            />
          </section>

          {/* 수익 입력 */}
          <section className="card">
            <div className="card__header">
              <h2 className="card__title" style={{ margin: 0 }}>이달 수익 입력</h2>
            </div>
            <IncomeSection
              incomeTopics={incomeTopics}
              incomeInputs={incomeInputs}
              onIncomeChange={handleIncomeChange}
              saving={saving}
            />
            <div className="save-area">
              <button
                className="btn btn--primary btn--full"
                onClick={handleSaveIncome}
                disabled={saving || loading}
              >
                {saving ? '저장 중...' : '수익 저장'}
              </button>
            </div>
          </section>

          {/* 가구 합산 */}
          <section className="card">
            <h2 className="card__title">가구 합산 수익</h2>
            <HouseholdIncome
              my={myIncomeTotal}
              spouse={spouseIncomeTotal}
              total={householdTotal}
            />
          </section>
        </>
      )}

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  )
}
