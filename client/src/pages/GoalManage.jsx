// pages/GoalManage.jsx
// 역할: 연간 목표 설정 페이지
// URL: /goals

import { useState, useEffect, useCallback } from 'react'
import { getTopics, getTopicGoals, saveTopicGoal } from '../api/topics.js'

const TRACK_TYPE_LABELS = { count: '횟수', time: '시간', check: '체크', income: '수익' }

function pctColor(p) {
  if (p >= 100) return 'var(--color-success)'
  if (p >= 70) return 'var(--color-warning)'
  return 'var(--color-error)'
}

function Toast({ message, type, onClose }) {
  return (
    <div className={`toast toast--${type}`} role="alert">
      <span>{message}</span>
      <button className="toast__close" onClick={onClose} aria-label="닫기">×</button>
    </div>
  )
}

// ─── 주제 행 (항목 없음) ────────────────────────────────────────────

function TopicGoalRow({ topic, goals, inputs, onInput, selectedYear, currentYear, saving, inactive }) {
  const accentColor = topic.color || '#95A5A6'
  const unitSuffix = topic.unit ? ` ${topic.unit}` : '회'
  const isCurrentYear = selectedYear === currentYear

  if (!topic.has_items) {
    const inputKey = `t-${topic.id}`
    const ytdActual = topic.ytd_actual ?? 0
    const goalNum = Number(inputs[inputKey])
    const pct = inputs[inputKey] && goalNum > 0 ? Math.round((ytdActual / goalNum) * 100) : null

    return (
      <div className={`gl-topic${inactive ? ' gl-topic--inactive' : ''}`}>
        <div className="gl-topic__meta">
          <span className="gl-dot" style={{ background: accentColor }} />
          <span className="gl-name">{topic.name}</span>
          <span className="gl-type">{TRACK_TYPE_LABELS[topic.track_type] ?? topic.track_type}</span>
          {inactive && <span className="gl-inactive-badge">종료됨</span>}
        </div>
        <div className="gl-topic__goal-row">
          {isCurrentYear && (
            <span className="gl-ytd">
              YTD {ytdActual}{unitSuffix}
              {pct !== null && (
                <span className="gl-ytd__pct" style={{ color: pctColor(Math.min(pct, 100)) }}> ({pct}%)</span>
              )}
            </span>
          )}
          <input
            type="number"
            className="form-input gl-goal-input"
            value={inputs[inputKey] ?? ''}
            onChange={(e) => onInput(inputKey, e.target.value)}
            placeholder="연간 목표"
            min={0}
            disabled={saving}
          />
          <span className="gl-unit">{unitSuffix}</span>
        </div>
      </div>
    )
  }

  // ── 항목 있는 주제 ──────────────────────────────────────────────
  const ytdActual = topic.ytd_actual ?? 0

  return (
    <div className={`gl-topic gl-topic--has-items${inactive ? ' gl-topic--inactive' : ''}`}>
      <div className="gl-topic__meta">
        <span className="gl-dot" style={{ background: accentColor }} />
        <span className="gl-name">{topic.name}</span>
        <span className="gl-type">{TRACK_TYPE_LABELS[topic.track_type] ?? topic.track_type}</span>
        {inactive && <span className="gl-inactive-badge">종료됨</span>}
        {isCurrentYear && (
          <span className="gl-ytd">YTD {ytdActual}{unitSuffix}</span>
        )}
      </div>
      <div className="gl-items">
        {(goals?.item_goals ?? []).map((item) => {
          const inputKey = `i-${item.item_id}`
          return (
            <div key={item.item_id} className="gl-item">
              <span className="gl-item__indent" />
              <span className="gl-item__name">└ {item.item_name}</span>
              <div className="gl-item__right">
                <input
                  type="number"
                  className="form-input gl-goal-input"
                  value={inputs[inputKey] ?? ''}
                  onChange={(e) => onInput(inputKey, e.target.value)}
                  placeholder="연간 목표"
                  min={0}
                  disabled={saving}
                />
                <span className="gl-unit">{unitSuffix}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── 메인 페이지 ──────────────────────────────────────────────────

export default function GoalManage() {
  const currentYear = new Date().getFullYear()
  const years = [currentYear - 1, currentYear, currentYear + 1]

  const [selectedYear, setSelectedYear] = useState(currentYear)
  const [showInactive, setShowInactive] = useState(false)
  const [topics, setTopics] = useState([])
  const [goalData, setGoalData] = useState({})
  const [inputs, setInputs] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)

  function showToast(msg, type) {
    setToast({ message: msg, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchAll = useCallback(async () => {
    setLoading(true)
    try {
      // 1. 주제 목록 (활성 + 선택 시 비활성)
      const active = await getTopics({ scope: 'mine', is_active: 1 })
      const inactive = showInactive ? await getTopics({ scope: 'mine', is_active: 0 }) : []
      const allTopics = [...active, ...inactive]
      setTopics(allTopics)

      // 2. 선택 연도 목표 병렬 조회
      const results = await Promise.all(
        allTopics.map(async (t) => {
          try {
            const g = await getTopicGoals(t.id, selectedYear)
            return { id: t.id, goals: g }
          } catch {
            return { id: t.id, goals: null }
          }
        })
      )
      const dataMap = {}
      results.forEach((r) => { dataMap[r.id] = r.goals })
      setGoalData(dataMap)

      // 3. 입력창 초기값 설정
      const newInputs = {}
      for (const topic of allTopics) {
        const g = dataMap[topic.id]
        if (!topic.has_items) {
          newInputs[`t-${topic.id}`] = g?.topic_annual_goal?.target_value ?? ''
        } else {
          for (const item of g?.item_goals ?? []) {
            newInputs[`i-${item.item_id}`] = item.annual_goal?.target_value ?? ''
          }
        }
      }
      setInputs(newInputs)
    } catch {
      showToast('데이터를 불러오지 못했습니다.', 'error')
    } finally {
      setLoading(false)
    }
  }, [selectedYear, showInactive])

  useEffect(() => { fetchAll() }, [fetchAll])

  function handleInput(key, value) {
    setInputs((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSave() {
    setSaving(true)
    try {
      const promises = []
      for (const topic of topics) {
        if (!topic.has_items) {
          const val = inputs[`t-${topic.id}`]
          if (val !== '' && val !== undefined && val !== null) {
            promises.push(saveTopicGoal(topic.id, { year: selectedYear, target_value: Number(val) }))
          }
        } else {
          for (const item of goalData[topic.id]?.item_goals ?? []) {
            const val = inputs[`i-${item.item_id}`]
            if (val !== '' && val !== undefined && val !== null) {
              promises.push(saveTopicGoal(topic.id, {
                item_id: item.item_id,
                year: selectedYear,
                target_value: Number(val),
              }))
            }
          }
        }
      }
      await Promise.all(promises)
      showToast('목표가 저장되었습니다.', 'success')
      await fetchAll()
    } catch (err) {
      showToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const activeTopics = topics.filter((t) => t.is_active)
  const inactiveTopics = topics.filter((t) => !t.is_active)

  return (
    <div className="page">
      {/* 연도 탭 */}
      <div className="gl-year-tabs">
        {years.map((y) => (
          <button
            key={y}
            className={`gl-year-tab${y === selectedYear ? ' gl-year-tab--active' : ''}`}
            onClick={() => setSelectedYear(y)}
            disabled={saving}
          >
            {y}년
          </button>
        ))}
      </div>

      {loading ? (
        <div className="page-loading">
          <div className="spinner" />
          <p>불러오는 중...</p>
        </div>
      ) : (
        <>
          {/* 활성 주제 목록 */}
          {activeTopics.length === 0 ? (
            <div className="empty-state">
              <p>설정된 주제가 없습니다.</p>
            </div>
          ) : (
            <section className="card">
              <div className="gl-topics">
                {activeTopics.map((topic) => (
                  <TopicGoalRow
                    key={topic.id}
                    topic={topic}
                    goals={goalData[topic.id]}
                    inputs={inputs}
                    onInput={handleInput}
                    selectedYear={selectedYear}
                    currentYear={currentYear}
                    saving={saving}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 종료된 주제 (토글 켤 때) */}
          {showInactive && inactiveTopics.length > 0 && (
            <section className="card">
              <p className="gl-inactive-header">종료된 주제</p>
              <div className="gl-topics">
                {inactiveTopics.map((topic) => (
                  <TopicGoalRow
                    key={topic.id}
                    topic={topic}
                    goals={goalData[topic.id]}
                    inputs={inputs}
                    onInput={handleInput}
                    selectedYear={selectedYear}
                    currentYear={currentYear}
                    saving={saving}
                    inactive
                  />
                ))}
              </div>
            </section>
          )}

          {/* 하단 툴바 */}
          <div className="gl-toolbar">
            <label className="gl-inactive-toggle">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
              />
              종료된 주제 포함
            </label>
            <button
              className="btn btn--primary"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? '저장 중...' : `${selectedYear}년 목표 저장`}
            </button>
          </div>
        </>
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
