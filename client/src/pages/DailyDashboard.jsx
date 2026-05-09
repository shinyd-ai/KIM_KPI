// pages/DailyDashboard.jsx
// 역할: 주제 기반 일간 체크인 입력 화면 (카드 UI)
// URL: /daily

import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { getDailyTopicLogs, saveDailyTopicLogs, completeTopicItem } from '../api/topics.js'

// ─── 유틸 ────────────────────────────────────────────────────────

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

function formatDisplayDate(dateStr) {
  const days = ['일', '월', '화', '수', '목', '금', '토']
  const date = parseLocalDate(dateStr)
  return `${dateStr} (${days[date.getDay()]})`
}

function formatLastSaved(date) {
  if (!date) return null
  const hours = date.getHours()
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const ampm = hours < 12 ? '오전' : '오후'
  const displayHour = hours % 12 || 12
  return `${ampm} ${displayHour}:${minutes} 저장됨`
}

function pctColor(p) {
  if (p >= 100) return 'var(--color-success)'
  if (p >= 70) return 'var(--color-warning)'
  return 'var(--color-error)'
}

function trackTypeLabel(type, unit) {
  if (type === 'check') return '체크'
  if (type === 'count') return unit ? `횟수·${unit}` : '횟수'
  if (type === 'time') return unit ? `시간·${unit}` : '시간'
  if (type === 'income') return '금액'
  return type
}

// ─── 이달 목표 진행 바 ────────────────────────────────────────────

function DmpBar({ actual, goal, unit }) {
  const val = actual != null ? Number(actual) : 0
  const suffix = unit ? ` ${unit}` : '회'

  if (!goal) {
    return (
      <span className="dmp-bar-wrap">
        <span className="dmp-bar-empty-line">──────────</span>
        <span className="dmp-count dmp-count--muted">{val}{suffix}</span>
      </span>
    )
  }

  const ratio = Math.min(val / goal, 1)
  const filled = Math.round(ratio * 10)
  const empty = 10 - filled
  const pct = Math.round(ratio * 100)
  const color = pctColor(pct)

  return (
    <span className="dmp-bar-wrap">
      <span className="dmp-bar">
        <span style={{ color }}>{'█'.repeat(filled)}</span>
        <span className="dmp-bar__empty">{'░'.repeat(empty)}</span>
      </span>
      <span className="dmp-pct" style={{ color }}>{pct}%</span>
      <span className="dmp-count">{val}/{goal}{suffix}</span>
    </span>
  )
}

// ─── 이달 목표 진행률 스트립 ──────────────────────────────────────

function MonthlyProgressStrip({ myLogs, selectedDate }) {
  const [collapsed, setCollapsed] = useState(false)

  const topicsWithGoals = myLogs.filter((t) => {
    if (t.has_items) return (t.items ?? []).some((i) => i.monthly_goal)
    return t.monthly_goal != null
  })

  if (topicsWithGoals.length === 0) return null

  const month = Number(selectedDate.split('-')[1])

  return (
    <section className="card dmp-strip">
      <div className="dmp-strip__header" onClick={() => setCollapsed((v) => !v)}>
        <span className="dmp-strip__title">{month}월 목표 달성률</span>
        <span className="dmp-strip__chevron">{collapsed ? '▶' : '▼'}</span>
      </div>
      {!collapsed && (
        <div className="dmp-topics">
          {topicsWithGoals.map((topic) => {
            const color = topic.color || '#95A5A6'

            if (topic.has_items) {
              const itemsWithGoal = (topic.items ?? []).filter((i) => i.monthly_goal)
              return (
                <div key={topic.topic_id} className="dmp-topic">
                  <div className="dmp-topic__name-row">
                    <span className="dmp-dot" style={{ background: color }} />
                    <span className="dmp-name">{topic.topic_name}</span>
                  </div>
                  {itemsWithGoal.map((item) => (
                    <div key={item.item_id} className="dmp-item">
                      <span className="dmp-item__indent" />
                      <span className="dmp-item__name">└ {item.item_name}</span>
                      <DmpBar actual={item.monthly_actual} goal={item.monthly_goal} unit={topic.unit} />
                    </div>
                  ))}
                </div>
              )
            }

            return (
              <div key={topic.topic_id} className="dmp-topic">
                <div className="dmp-topic__row">
                  <span className="dmp-dot" style={{ background: color }} />
                  <span className="dmp-name">{topic.topic_name}</span>
                  <DmpBar actual={topic.monthly_actual} goal={topic.monthly_goal} unit={topic.unit} />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

// ─── 토스트 ──────────────────────────────────────────────────────

function Toast({ message, type, onRetry, onClose }) {
  return (
    <div className={`toast toast--${type}`} role="alert">
      <span>{message}</span>
      <div className="toast__actions">
        {onRetry && <button className="toast__btn" onClick={onRetry}>다시 시도</button>}
        <button className="toast__close" onClick={onClose} aria-label="닫기">×</button>
      </div>
    </div>
  )
}

// ─── 세부 항목 행 ─────────────────────────────────────────────────

function DailyItemRow({ item, value, memo, onChange, onComplete, disabled }) {
  const [memoOpen, setMemoOpen] = useState(!!memo)
  const isOnce = item.recurrence_type === 'one_time'
  const isCompleted = isOnce && item.is_completed

  if (isCompleted) return null

  function handleCheck(e) {
    if (isOnce) {
      if (!window.confirm(`"${item.item_name}" 항목을 완료 처리할까요?\n이 작업은 되돌릴 수 없습니다.`)) return
      onComplete(item.item_id)
      return
    }
    onChange({ value: e.target.checked ? 1 : 0, memo })
  }

  const showCheck = item.track_type === 'check'
  const showNumber = item.track_type === 'count' || item.track_type === 'time'

  return (
    <div className="dl-item">
      <div className="dl-item__row">
        <div className="dl-item__left">
          <span className="dl-item__bullet">•</span>
          <span className="dl-item__name">{item.item_name}</span>
          {isOnce && <span className="dl-item__once-badge">일회</span>}
          {item.monthly_goal && (
            <span className="dl-item__progress">{item.monthly_actual ?? 0}/{item.monthly_goal}</span>
          )}
        </div>
        <div className="dl-item__right">
          {showCheck && (
            <input
              type="checkbox"
              className="dl-check"
              checked={value === 1}
              onChange={handleCheck}
              disabled={disabled}
            />
          )}
          {showNumber && (
            <input
              type="number"
              className="dl-number"
              value={value || ''}
              onChange={(e) => onChange({ value: parseFloat(e.target.value) || 0, memo })}
              disabled={disabled}
              min={0}
              step={item.track_type === 'time' ? 0.5 : 1}
              placeholder="0"
            />
          )}
          {!isOnce && (
            <button
              className={`dl-memo-btn${memoOpen ? ' dl-memo-btn--active' : ''}`}
              onClick={() => setMemoOpen((v) => !v)}
              type="button"
            >
              메모
            </button>
          )}
        </div>
      </div>
      {memoOpen && !isOnce && (
        <div className="dl-item__memo-row">
          <input
            className="dl-memo"
            value={memo || ''}
            onChange={(e) => onChange({ value, memo: e.target.value.slice(0, 200) })}
            placeholder="메모 입력"
            disabled={disabled}
            maxLength={200}
          />
        </div>
      )}
    </div>
  )
}

// ─── 주제 카드 ────────────────────────────────────────────────────

function DailyTopicCard({ topicLog, logState, onLogChange, onComplete, disabled }) {
  const hasItems = topicLog.has_items
  const [expanded, setExpanded] = useState(true)
  const [memoOpen, setMemoOpen] = useState(!!(logState.memo))

  const directValue = logState.value ?? 0
  const directMemo = logState.memo ?? ''
  const trackType = topicLog.topic_track_type
  const showCheck = trackType === 'check'
  const showNumber = trackType === 'count' || trackType === 'time'
  const accentColor = topicLog.color || '#95A5A6'

  const monthlyActual = topicLog.monthly_actual ?? 0
  const monthlyGoal = topicLog.monthly_goal

  return (
    <div className="dl-card" style={{ borderLeftColor: accentColor }}>

      {/* ── 카드 헤더 ── */}
      <div
        className={`dl-card__header${hasItems ? ' dl-card__header--toggle' : ''}`}
        onClick={hasItems ? () => setExpanded((v) => !v) : undefined}
      >
        <div className="dl-card__title-row">
          {/* 펼침 아이콘 (세부항목 있을 때만) */}
          {hasItems ? (
            <span className="dl-card__chevron">{expanded ? '▼' : '▶'}</span>
          ) : (
            <span className="dl-card__chevron-placeholder" />
          )}
          <span className="dl-card__name">{topicLog.topic_name}</span>
          <span className="dl-card__type-badge">{trackTypeLabel(trackType, topicLog.unit)}</span>
          {monthlyGoal && !hasItems && (
            <span className="dl-card__progress">{monthlyActual}/{monthlyGoal}</span>
          )}
        </div>

        {/* 세부항목 없는 주제: 헤더 우측 인라인 입력 */}
        {!hasItems && (
          <div className="dl-card__inline" onClick={(e) => e.stopPropagation()}>
            {showCheck && (
              <input
                type="checkbox"
                className="dl-check"
                checked={directValue === 1}
                onChange={(e) => onLogChange({ value: e.target.checked ? 1 : 0, memo: directMemo })}
                disabled={disabled}
              />
            )}
            {showNumber && (
              <input
                type="number"
                className="dl-number"
                value={directValue || ''}
                onChange={(e) => onLogChange({ value: parseFloat(e.target.value) || 0, memo: directMemo })}
                disabled={disabled}
                min={0}
                step={trackType === 'time' ? 0.5 : 1}
                placeholder="0"
              />
            )}
            <button
              className={`dl-memo-btn${memoOpen ? ' dl-memo-btn--active' : ''}`}
              onClick={() => setMemoOpen((v) => !v)}
              type="button"
            >
              메모
            </button>
          </div>
        )}
      </div>

      {/* 메모 (세부항목 없는 주제) */}
      {!hasItems && memoOpen && (
        <div className="dl-card__memo-row">
          <input
            className="dl-memo"
            value={directMemo}
            onChange={(e) => onLogChange({ value: directValue, memo: e.target.value.slice(0, 200) })}
            placeholder="메모 입력"
            disabled={disabled}
            maxLength={200}
          />
        </div>
      )}

      {/* ── 세부항목 목록 ── */}
      {hasItems && expanded && (
        <div className="dl-card__items">
          {(topicLog.items ?? []).map((item) => {
            const itemState = logState.items?.[item.item_id] ?? { value: item.value ?? 0, memo: item.memo ?? '' }
            return (
              <DailyItemRow
                key={item.item_id}
                item={item}
                value={itemState.value}
                memo={itemState.memo}
                onChange={(changes) => onLogChange({ itemId: item.item_id, ...changes })}
                onComplete={(itemId) => onComplete(topicLog.topic_id, itemId)}
                disabled={disabled}
              />
            )
          })}
          {(topicLog.items ?? []).filter((i) => i.recurrence_type !== 'one_time' || !i.is_completed).length === 0 && (
            <p className="dl-empty">오늘 입력할 항목이 없습니다.</p>
          )}
        </div>
      )}
    </div>
  )
}

// ─── 배우자 요약 ──────────────────────────────────────────────────

function SpouseSummary({ items }) {
  if (!items || items.length === 0) return null
  return (
    <div className="dl-spouse">
      <span className="dl-spouse__title">배우자</span>
      <div className="dl-spouse__items">
        {items.map((item, idx) => {
          const hasValue = item.value !== null && item.value !== undefined && item.value !== 0
          return (
            <span key={idx} className={`dl-spouse__chip${hasValue ? ' dl-spouse__chip--done' : ''}`}>
              {item.topic_name}
              {hasValue && item.track_type !== 'check' && item.value
                ? ` ${item.value}${item.unit ?? ''}`
                : ''}
            </span>
          )
        })}
      </div>
    </div>
  )
}

// ─── 로그 상태 빌더 ───────────────────────────────────────────────

function buildLogState(myLogs) {
  const state = {}
  for (const topic of myLogs) {
    if (topic.has_items) {
      const items = {}
      for (const item of topic.items ?? []) {
        items[item.item_id] = { value: item.value ?? 0, memo: item.memo ?? '' }
      }
      state[topic.topic_id] = { value: 0, memo: '', items }
    } else {
      state[topic.topic_id] = { value: topic.value ?? 0, memo: topic.memo ?? '' }
    }
  }
  return state
}

function buildPayload(date, myLogs, logState) {
  const logs = []
  for (const topic of myLogs) {
    const state = logState[topic.topic_id]
    if (!state) continue
    if (topic.has_items) {
      for (const item of topic.items ?? []) {
        if (item.recurrence_type === 'one_time' && item.is_completed) continue
        const itemState = state.items?.[item.item_id] ?? { value: 0, memo: '' }
        logs.push({ topic_id: topic.topic_id, item_id: item.item_id, value: itemState.value, memo: itemState.memo })
      }
    } else {
      logs.push({ topic_id: topic.topic_id, value: state.value, memo: state.memo })
    }
  }
  return { date, logs }
}

// ─── 메인 페이지 ──────────────────────────────────────────────────

export default function DailyDashboard() {
  const today = toDateString(new Date())
  const minDate = toDateString(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))

  const [selectedDate, setSelectedDate] = useState(today)
  const [myLogs, setMyLogs] = useState([])
  const [logState, setLogState] = useState({})
  const [spouseSummary, setSpouseSummary] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const [lastSaved, setLastSaved] = useState(null)

  function showToast(message, type, retryFn) {
    setToast({ message, type, retryFn })
  }

  const fetchLogs = useCallback(async (date, { silent = false } = {}) => {
    if (!silent) {
      setLoading(true)
      setToast(null)
    }
    try {
      const data = await getDailyTopicLogs(date)
      const logs = data?.my_logs ?? []
      setMyLogs(logs)
      setLogState(buildLogState(logs))
      setSpouseSummary(data?.spouse_summary ?? [])
    } catch (err) {
      if (!silent) {
        const message = err.response?.data?.message || '데이터를 불러오지 못했습니다.'
        showToast(message, 'error', () => fetchLogs(date))
        setMyLogs([])
        setLogState({})
        setSpouseSummary([])
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => { fetchLogs(selectedDate) }, [selectedDate, fetchLogs])

  function moveDate(delta) {
    const current = parseLocalDate(selectedDate)
    const next = new Date(current.getTime() + delta * 24 * 60 * 60 * 1000)
    const nextStr = toDateString(next)
    if (nextStr < minDate || nextStr > today) return
    setSelectedDate(nextStr)
  }

  function handleLogChange(topicId, changes) {
    setLogState((prev) => {
      const topicState = prev[topicId] ?? {}
      if (changes.itemId) {
        const { itemId, value, memo } = changes
        return {
          ...prev,
          [topicId]: { ...topicState, items: { ...topicState.items, [itemId]: { value, memo } } },
        }
      }
      return { ...prev, [topicId]: { ...topicState, value: changes.value, memo: changes.memo } }
    })
  }

  async function handleComplete(topicId, itemId) {
    setSaving(true)
    try {
      await completeTopicItem(topicId, itemId, { log_date: selectedDate })
      showToast('완료 처리되었습니다.', 'success')
      await fetchLogs(selectedDate)
    } catch (err) {
      showToast(err.response?.data?.message || '완료 처리에 실패했습니다.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleSave() {
    setSaving(true)
    setToast(null)
    try {
      const payload = buildPayload(selectedDate, myLogs, logState)
      await saveDailyTopicLogs(payload)
      setLastSaved(new Date())
      showToast('저장되었습니다.', 'success')
      fetchLogs(selectedDate, { silent: true })  // 이달 달성률 업데이트
    } catch (err) {
      const message = err.response?.data?.message || '저장에 실패했습니다.'
      showToast(message, 'error', handleSave)
    } finally {
      setSaving(false)
    }
  }

  const isPrevDisabled = selectedDate <= minDate
  const isNextDisabled = selectedDate >= today
  const isToday = selectedDate === today

  return (
    <div className="page">
      {/* 날짜 선택기 */}
      <section className="date-picker">
        <button className="date-picker__btn" onClick={() => moveDate(-1)} disabled={isPrevDisabled} aria-label="이전 날짜">&lt;</button>
        <span className="date-picker__date">{formatDisplayDate(selectedDate)}</span>
        <button className="date-picker__btn" onClick={() => moveDate(1)} disabled={isNextDisabled} aria-label="다음 날짜">&gt;</button>
      </section>

      {!isToday && (
        <div style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
          <button className="btn btn--text" onClick={() => setSelectedDate(today)}>오늘로 돌아가기</button>
        </div>
      )}

      <SpouseSummary items={spouseSummary} />

      {/* 이달 목표 진행률 */}
      {!loading && myLogs.length > 0 && (
        <MonthlyProgressStrip myLogs={myLogs} selectedDate={selectedDate} />
      )}

      {/* 내 실적 */}
      <section className="card">
        <div className="dl-section-header">
          <h2 className="card__title" style={{ marginBottom: 0 }}>내 오늘 실적</h2>
          {lastSaved && <span className="dl-last-saved">{formatLastSaved(lastSaved)}</span>}
        </div>

        {loading ? (
          <div className="page-loading">
            <div className="spinner" />
            <p>불러오는 중...</p>
          </div>
        ) : myLogs.length === 0 ? (
          <div className="empty-state">
            <p>등록된 주제가 없습니다.</p>
            <Link to="/topics" className="btn btn--primary">주제 관리에서 첫 주제를 만들어보세요</Link>
          </div>
        ) : (
          <div className="dl-list">
            {myLogs.map((topicLog) => (
              <DailyTopicCard
                key={topicLog.topic_id}
                topicLog={topicLog}
                logState={logState[topicLog.topic_id] ?? {}}
                onLogChange={(changes) => handleLogChange(topicLog.topic_id, changes)}
                onComplete={handleComplete}
                disabled={saving}
              />
            ))}
          </div>
        )}

        {myLogs.length > 0 && (
          <div className="save-area">
            <button
              className="btn btn--primary btn--full"
              onClick={handleSave}
              disabled={loading || saving}
            >
              {saving ? '저장 중...' : '저장하기'}
            </button>
          </div>
        )}
      </section>

      {toast && (
        <Toast message={toast.message} type={toast.type} onRetry={toast.retryFn} onClose={() => setToast(null)} />
      )}
    </div>
  )
}
