// pages/WeeklyDashboard.jsx
// 역할: 주간 행동 요약 + 요일별 기록 리스트 + 회고 입력 화면
// URL: /weekly
// 상태: weekStart, weekLogs, myReview, spouseReview, loading, saving, toast
// API:
//   GET  /api/topic-logs?date_from=YYYY-MM-DD&date_to=YYYY-MM-DD
//   GET/POST /api/weekly-review

import { useState, useEffect, useCallback } from 'react'
import api from '../api/axios.js'

// ─── ISO 주차 유틸 ────────────────────────────────────────────────

function getISOWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7)
}

function getISOWeekAndYear(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const isoYear = d.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7)
  return { year: isoYear, week }
}

function getMondayOfWeek(date) {
  const d = new Date(date)
  const day = d.getDay() || 7
  d.setDate(d.getDate() - day + 1)
  return toDateString(d)
}

function toDateString(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function addDays(dateStr, n) {
  const d = parseLocalDate(dateStr)
  d.setDate(d.getDate() + n)
  return toDateString(d)
}

function getWeekDates(mondayStr) {
  return Array.from({ length: 7 }, (_, i) => addDays(mondayStr, i))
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

// ─── 집계 유틸 ───────────────────────────────────────────────────

/** weekLogs에서 주제별·항목별로 값을 누적해 배열로 반환 */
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

/** 값 배열을 track_type에 따라 집계 */
function getAggregate(trackType, values) {
  const nonNull = values.filter((v) => v != null)
  if (nonNull.length === 0) return null
  if (trackType === 'check') {
    const done = nonNull.filter((v) => v > 0).length
    return { type: 'check', done, total: 7 }
  }
  const total = nonNull.reduce((sum, v) => sum + Number(v), 0)
  return { type: trackType, total }
}

/** 집계 결과를 표시 문자열로 변환 */
function formatAggregate(agg) {
  if (!agg) return null
  if (agg.type === 'check') return `${agg.done}/7일`
  const val = agg.total % 1 === 0 ? agg.total : Number(agg.total).toFixed(1)
  if (agg.type === 'time') return `${val}시간`
  return `${val}회`
}

/** 하루 단일 값 표시 */
function formatDayValue(trackType, value) {
  if (value == null || value === '' || value === false) return null
  const n = Number(value)
  if (trackType === 'check') return n > 0 ? '✓' : null
  if (n === 0) return null
  const v = n % 1 === 0 ? n : n.toFixed(1)
  if (trackType === 'time') return `${v}시간`
  return `${v}회`
}

// ─── 미니 바 (check 타입용) ──────────────────────────────────────

function MiniBar({ done, total }) {
  return (
    <span className="wl-bar">
      <span className="wl-bar__filled">{'●'.repeat(Math.max(0, done))}</span>
      <span className="wl-bar__empty">{'○'.repeat(Math.max(0, total - done))}</span>
    </span>
  )
}

// ─── 주간 요약 ───────────────────────────────────────────────────

function WeeklySummary({ weekDates, weekLogs }) {
  const topics = summarizeWeek(weekDates, weekLogs)

  if (topics.length === 0) {
    return <p className="empty-text">이번 주 기록이 없습니다.</p>
  }

  return (
    <div className="wl-summary">
      {topics.map((topic) => (
        <div key={topic.topic_id} className="wl-summary__topic">
          {/* 주제 헤더 */}
          <div className="wl-summary__topic-row">
            <span className="wl-summary__dot" style={{ background: topic.color || '#95A5A6' }} />
            <span className="wl-summary__name">{topic.topic_name}</span>
            {!topic.has_items && (() => {
              const agg = getAggregate(topic.track_type, topic.values)
              const label = formatAggregate(agg)
              return label ? (
                <>
                  <span className="wl-summary__value">{label}</span>
                  {agg.type === 'check' && <MiniBar done={agg.done} total={agg.total} />}
                </>
              ) : null
            })()}
          </div>
          {/* 세부 항목 */}
          {topic.has_items && (
            <div className="wl-summary__items">
              {topic.items.map((item) => {
                const agg = getAggregate(item.track_type, item.values)
                const label = formatAggregate(agg)
                return (
                  <div key={item.item_id} className="wl-summary__item-row">
                    <span className="wl-summary__item-name">{item.item_name}</span>
                    {label && (
                      <>
                        <span className="wl-summary__value">{label}</span>
                        {agg.type === 'check' && <MiniBar done={agg.done} total={agg.total} />}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── 요일별 기록 리스트 ───────────────────────────────────────────

const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일']

function DayList({ weekDates, weekLogs }) {
  return (
    <div className="wl-days">
      {weekDates.map((date, idx) => {
        const dayLogs = weekLogs[date]?.my_logs ?? []

        // 기록이 있는 주제만 필터
        const activeLogs = dayLogs.filter((topicLog) => {
          if (topicLog.has_items) {
            return (topicLog.items ?? []).some((item) => (item.value ?? 0) > 0)
          }
          return (topicLog.value ?? 0) > 0
        })

        const [, mm, dd] = date.split('-')

        return (
          <div key={date} className="wl-day">
            <div className="wl-day__header">
              <span className="wl-day__label">{DAY_NAMES[idx]}</span>
              <span className="wl-day__date">{Number(mm)}/{Number(dd)}</span>
            </div>

            {activeLogs.length === 0 ? (
              <p className="wl-day__empty">기록 없음</p>
            ) : (
              <div className="wl-day__logs">
                {activeLogs.map((topicLog) => {
                  if (topicLog.has_items) {
                    const doneItems = (topicLog.items ?? []).filter(
                      (item) => (item.value ?? 0) > 0
                    )
                    const detailText = doneItems
                      .map((item) => {
                        const val = formatDayValue(item.track_type, item.value)
                        return val && val !== '✓' ? `${item.item_name} ${val}` : item.item_name
                      })
                      .join(' · ')
                    return (
                      <div key={topicLog.topic_id} className="wl-day__row">
                        <span className="wl-day__dot" style={{ background: topicLog.color || '#95A5A6' }} />
                        <span className="wl-day__name">{topicLog.topic_name}</span>
                        <span className="wl-day__detail">{detailText}</span>
                      </div>
                    )
                  }

                  // 세부항목 없는 주제
                  const val = formatDayValue(topicLog.topic_track_type, topicLog.value)
                  return (
                    <div key={topicLog.topic_id} className="wl-day__row">
                      <span className="wl-day__dot" style={{ background: topicLog.color || '#95A5A6' }} />
                      <span className="wl-day__name">{topicLog.topic_name}</span>
                      {val && val !== '✓' && (
                        <span className="wl-day__detail">{val}</span>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── 메인 페이지 ──────────────────────────────────────────────────

export default function WeeklyDashboard() {
  const [weekStart, setWeekStart] = useState(() => getMondayOfWeek(new Date()))
  const [weekLogs, setWeekLogs] = useState({})
  const [myReview, setMyReview] = useState('')
  const [spouseReview, setSpouseReview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [savingReview, setSavingReview] = useState(false)
  const [toast, setToast] = useState(null)

  const weekDates = getWeekDates(weekStart)
  const weekEnd = weekDates[6]

  function showToast(message, type) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchWeek = useCallback(async () => {
    setLoading(true)
    try {
      // 백엔드가 범위 조회를 지원하지 않으므로 7일치 개별 조회
      const dayPromises = weekDates.map((date) =>
        api.get('/api/topic-logs', { params: { date } })
          .then((r) => ({ date, data: r.data.data }))
          .catch(() => ({ date, data: { my_logs: [], spouse_summary: [] } }))
      )
      const results = await Promise.all(dayPromises)
      const logsMap = {}
      for (const { date, data } of results) logsMap[date] = data
      setWeekLogs(logsMap)

      // 주간 회고 조회
      try {
        const { year: isoYear, week: isoWeek } = getISOWeekAndYear(parseLocalDate(weekStart))
        const reviewResp = await api.get('/api/weekly-review', {
          params: { year: isoYear, week: isoWeek },
        })
        const reviewData = reviewResp.data.data
        const reviews = reviewData?.reviews ?? []
        const myEntry = reviews.find((r) => r.is_me)
        const spouseEntry = reviews.find((r) => !r.is_me)
        setMyReview(myEntry?.summary ?? reviewData?.my_review ?? '')
        setSpouseReview(spouseEntry?.summary ?? reviewData?.spouse_review ?? null)
      } catch {
        // 회고 조회 실패는 무시 (로그는 이미 세팅됨)
      }
    } catch {
      showToast('주간 데이터를 불러오지 못했습니다.', 'error')
    } finally {
      setLoading(false)
    }
  }, [weekStart])

  useEffect(() => { fetchWeek() }, [fetchWeek])

  function moveWeek(delta) {
    const current = parseLocalDate(weekStart)
    current.setDate(current.getDate() + delta * 7)
    const nextMonday = getMondayOfWeek(current)
    if (nextMonday > getMondayOfWeek(new Date())) return
    setWeekStart(nextMonday)
  }

  async function handleSaveReview() {
    setSavingReview(true)
    try {
      const { year: isoYear, week: isoWeek } = getISOWeekAndYear(parseLocalDate(weekStart))
      await api.post('/api/weekly-review', {
        year: isoYear,
        week: isoWeek,
        summary: myReview,
        next_plan: '',
      })
      showToast('회고가 저장되었습니다.', 'success')
    } catch (err) {
      showToast(err.response?.data?.message || '회고 저장에 실패했습니다.', 'error')
    } finally {
      setSavingReview(false)
    }
  }

  const currentISOWeek = getISOWeek(parseLocalDate(weekStart))
  const currentYear = parseLocalDate(weekStart).getFullYear()
  const isThisWeek = weekStart === getMondayOfWeek(new Date())

  return (
    <div className="page">
      {/* 주 선택기 */}
      <section className="date-picker">
        <button className="date-picker__btn" onClick={() => moveWeek(-1)} aria-label="이전 주">&lt;</button>
        <span className="date-picker__date">
          {currentYear}년 {currentISOWeek}주차
          {isThisWeek && (
            <span style={{ marginLeft: '0.4rem', fontSize: 'var(--font-size-xs)', color: 'var(--color-primary)' }}>이번 주</span>
          )}
        </span>
        <button
          className="date-picker__btn"
          onClick={() => moveWeek(1)}
          disabled={isThisWeek}
          aria-label="다음 주"
        >
          &gt;
        </button>
      </section>

      <div style={{ textAlign: 'center', fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)', marginBottom: '0.25rem' }}>
        {weekStart} ~ {weekEnd}
      </div>

      {loading ? (
        <div className="page-loading">
          <div className="spinner" />
          <p>불러오는 중...</p>
        </div>
      ) : (
        <>
          {/* 주간 요약 */}
          <section className="card">
            <h2 className="card__title">이번 주 요약</h2>
            <WeeklySummary weekDates={weekDates} weekLogs={weekLogs} />
          </section>

          {/* 요일별 기록 */}
          <section className="card">
            <h2 className="card__title">요일별 기록</h2>
            <DayList weekDates={weekDates} weekLogs={weekLogs} />
          </section>

          {/* 내 주간 회고 */}
          <section className="card">
            <h2 className="card__title">내 주간 회고</h2>
            <div className="form-group">
              <textarea
                className="form-input"
                value={myReview}
                onChange={(e) => setMyReview(e.target.value.slice(0, 500))}
                placeholder="이번 주를 돌아보며... (최대 500자)"
                rows={5}
                maxLength={500}
                disabled={savingReview}
                style={{ resize: 'vertical' }}
              />
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)', textAlign: 'right' }}>
                {myReview.length}/500
              </span>
            </div>
            <div className="save-area">
              <button
                className="btn btn--primary btn--full"
                onClick={handleSaveReview}
                disabled={savingReview}
              >
                {savingReview ? '저장 중...' : '회고 저장'}
              </button>
            </div>
          </section>

          {/* 배우자 회고 (읽기 전용) */}
          <section className="card card--secondary">
            <h3 className="card__title card__title--sm">배우자 회고 (읽기 전용)</h3>
            {spouseReview ? (
              <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-700)', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                {spouseReview}
              </p>
            ) : (
              <p className="empty-text">아직 작성 전입니다.</p>
            )}
          </section>
        </>
      )}

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  )
}
