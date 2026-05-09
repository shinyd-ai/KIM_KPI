// pages/GoalSetting.jsx
// 역할: 연간/반기/분기/월간/주간/일간 목표 계층 설정 화면
// 탭: 연간 | 반기 | 분기 | 월간 | 주간 | 일간
// 상태:
//   activeTab    - 'annual' | 'halfyear' | 'quarterly' | 'monthly' | 'weekly' | 'daily'
//   selectedYear - 선택된 연도
//   goals        - 해당 연도 전체 goals 배열
//   loading      - 데이터 로딩 중
//   saving       - 저장 중
//   toast        - { message, type } | null
// API:
//   GET    /api/goals?year=&period_type=
//   POST   /api/goals
//   PATCH  /api/goals/:id
//   DELETE /api/goals/:id

import { useState, useEffect, useCallback, useRef } from 'react'
import { getGoals, createGoal, updateGoal } from '../api/goals.js'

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

const PERIOD_TABS = [
  { id: 'annual', label: '연간' },
  { id: 'halfyear', label: '반기' },
  { id: 'quarterly', label: '분기' },
  { id: 'monthly', label: '월간' },
  { id: 'weekly', label: '주간' },
  { id: 'daily', label: '일간' },
]

// ISO 주차 계산
function getISOWeek(date) {
  const d = new Date(date)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7))
  const week1 = new Date(d.getFullYear(), 0, 4)
  return (
    1 +
    Math.round(
      ((d.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7
    )
  )
}

function getTotalWeeksInYear(year) {
  const dec28 = new Date(year, 11, 28)
  return getISOWeek(dec28)
}

// ===========================
// 유틸리티
// ===========================
function formatAmount(n) {
  return Number(n || 0).toLocaleString('ko-KR')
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
// 금액 입력 공통 컴포넌트
// ===========================
function AmountInput({ label, value, onChange, disabled, placeholder = '0' }) {
  return (
    <div className="form-group">
      <label className="form-label">{label}</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <input
          type="number"
          className="form-input"
          min="0"
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          disabled={disabled}
          placeholder={placeholder}
          style={{ flex: 1 }}
        />
        <span style={{ whiteSpace: 'nowrap', color: 'var(--color-gray-500, #6b7280)' }}>원</span>
      </div>
      {value > 0 && (
        <p style={{ fontSize: 'var(--font-size-xs, 0.75rem)', color: 'var(--color-gray-400, #9ca3af)', marginTop: '2px' }}>
          {formatAmount(value)} 원
        </p>
      )}
    </div>
  )
}

// ===========================
// 연간 탭
// ===========================
function AnnualTab({ goals, selectedYear, saving, onSave }) {
  const existing = goals.find(
    (g) => g.period_type === 'annual' && g.goal_type === 'amount' && g.period_index === 1
  )
  const [targetValue, setTargetValue] = useState(existing?.target_value ?? 0)

  useEffect(() => {
    setTargetValue(existing?.target_value ?? 0)
  }, [existing?.target_value, existing?.id])

  function handleSave() {
    onSave('annual', 1, null, 'amount', targetValue, null)
  }

  return (
    <section className="card">
      <h2 className="card__title">{selectedYear}년 순자산 목표</h2>
      <AmountInput
        label="연간 순자산 목표"
        value={targetValue}
        onChange={setTargetValue}
        disabled={saving}
        placeholder="예: 1000000000"
      />
      <div className="save-area">
        <button
          className="btn btn--primary btn--full"
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? '저장 중...' : '저장하기'}
        </button>
      </div>
    </section>
  )
}

// ===========================
// 반기 탭
// ===========================
function HalfyearTab({ goals, selectedYear, saving, onSave }) {
  const annualGoal = goals.find(
    (g) => g.period_type === 'annual' && g.goal_type === 'amount' && g.period_index === 1
  )
  const annualTarget = annualGoal?.target_value ?? 0

  const existing1 = goals.find(
    (g) => g.period_type === 'halfyear' && g.period_index === 1 && g.goal_type === 'amount'
  )
  const existing2 = goals.find(
    (g) => g.period_type === 'halfyear' && g.period_index === 2 && g.goal_type === 'amount'
  )

  const [h1, setH1] = useState(existing1?.target_value ?? 0)
  const [h2, setH2] = useState(existing2?.target_value ?? 0)

  useEffect(() => { setH1(existing1?.target_value ?? 0) }, [existing1?.target_value, existing1?.id])
  useEffect(() => { setH2(existing2?.target_value ?? 0) }, [existing2?.target_value, existing2?.id])

  const totalHalf = (h1 || 0) + (h2 || 0)
  const exceedsAnnual = annualTarget > 0 && totalHalf > annualTarget

  async function handleSave() {
    await onSave('halfyear', 1, null, 'amount', h1, null)
    await onSave('halfyear', 2, null, 'amount', h2, null)
  }

  return (
    <section className="card">
      <h2 className="card__title">{selectedYear}년 반기 순자산 목표</h2>
      <AmountInput label="상반기 목표" value={h1} onChange={setH1} disabled={saving} />
      <AmountInput label="하반기 목표" value={h2} onChange={setH2} disabled={saving} />

      <div style={{ borderTop: '1px solid var(--color-gray-200, #e5e7eb)', paddingTop: 'var(--spacing-3, 0.75rem)', marginTop: 'var(--spacing-2, 0.5rem)' }}>
        <p style={{ fontWeight: 600 }}>
          반기 합계: <span style={{ color: exceedsAnnual ? 'var(--color-error, #dc2626)' : 'var(--color-primary, #2563eb)' }}>
            {formatAmount(totalHalf)} 원
          </span>
        </p>
        {annualTarget > 0 && (
          <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-500, #6b7280)', marginTop: '2px' }}>
            연간 목표: {formatAmount(annualTarget)} 원
          </p>
        )}
        {exceedsAnnual && (
          <p style={{ color: 'var(--color-error, #dc2626)', fontSize: 'var(--font-size-sm)', marginTop: '4px', fontWeight: 500 }}>
            합계가 연간 목표를 초과합니다
          </p>
        )}
      </div>

      <div className="save-area">
        <button className="btn btn--primary btn--full" onClick={handleSave} disabled={saving}>
          {saving ? '저장 중...' : '저장하기'}
        </button>
      </div>
    </section>
  )
}

// ===========================
// 분기 탭
// ===========================
function QuarterlyTab({ goals, selectedYear, saving, onSave }) {
  const annualGoal = goals.find(
    (g) => g.period_type === 'annual' && g.goal_type === 'amount' && g.period_index === 1
  )
  const annualTarget = annualGoal?.target_value ?? 0

  const QUARTERS = [
    { index: 1, label: '1분기 (1~3월)' },
    { index: 2, label: '2분기 (4~6월)' },
    { index: 3, label: '3분기 (7~9월)' },
    { index: 4, label: '4분기 (10~12월)' },
  ]

  const [values, setValues] = useState(() => {
    const init = {}
    QUARTERS.forEach((q) => {
      const existing = goals.find(
        (g) => g.period_type === 'quarterly' && g.period_index === q.index && g.goal_type === 'amount'
      )
      init[q.index] = existing?.target_value ?? 0
    })
    return init
  })

  useEffect(() => {
    const init = {}
    QUARTERS.forEach((q) => {
      const existing = goals.find(
        (g) => g.period_type === 'quarterly' && g.period_index === q.index && g.goal_type === 'amount'
      )
      init[q.index] = existing?.target_value ?? 0
    })
    setValues(init)
  }, [goals]) // eslint-disable-line react-hooks/exhaustive-deps

  const totalQuarterly = Object.values(values).reduce((s, v) => s + (v || 0), 0)
  const exceedsAnnual = annualTarget > 0 && totalQuarterly > annualTarget

  async function handleSave() {
    for (const q of QUARTERS) {
      await onSave('quarterly', q.index, null, 'amount', values[q.index] || 0, null)
    }
  }

  return (
    <section className="card">
      <h2 className="card__title">{selectedYear}년 분기별 순자산 목표</h2>
      {QUARTERS.map((q) => (
        <AmountInput
          key={q.index}
          label={q.label}
          value={values[q.index] || 0}
          onChange={(v) => setValues((prev) => ({ ...prev, [q.index]: v }))}
          disabled={saving}
        />
      ))}

      <div style={{ borderTop: '1px solid var(--color-gray-200, #e5e7eb)', paddingTop: 'var(--spacing-3, 0.75rem)', marginTop: 'var(--spacing-2, 0.5rem)' }}>
        <p style={{ fontWeight: 600 }}>
          분기 합계: <span style={{ color: exceedsAnnual ? 'var(--color-error, #dc2626)' : 'var(--color-primary, #2563eb)' }}>
            {formatAmount(totalQuarterly)} 원
          </span>
        </p>
        {annualTarget > 0 && (
          <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-500, #6b7280)', marginTop: '2px' }}>
            연간 목표: {formatAmount(annualTarget)} 원
          </p>
        )}
        {exceedsAnnual && (
          <p style={{ color: 'var(--color-error, #dc2626)', fontSize: 'var(--font-size-sm)', marginTop: '4px', fontWeight: 500 }}>
            합계가 연간 목표를 초과합니다
          </p>
        )}
      </div>

      <div className="save-area">
        <button className="btn btn--primary btn--full" onClick={handleSave} disabled={saving}>
          {saving ? '저장 중...' : '저장하기'}
        </button>
      </div>
    </section>
  )
}

// ===========================
// 월간 탭
// ===========================
function MonthlyGoalTab({ goals, selectedYear, saving, onSave }) {
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1)

  // 해당 월 트랙별 목표 찾기
  function getTrackGoal(trackId) {
    return goals.find(
      (g) =>
        g.period_type === 'monthly' &&
        g.period_index === selectedMonth &&
        g.goal_type === 'amount' &&
        g.track === trackId
    )
  }

  const initialAmounts = () => {
    const init = {}
    TRACKS.forEach((t) => {
      const g = goals.find(
        (g) =>
          g.period_type === 'monthly' &&
          g.period_index === selectedMonth &&
          g.goal_type === 'amount' &&
          g.track === t.id
      )
      init[t.id] = g?.target_value ?? 0
    })
    return init
  }

  const [amounts, setAmounts] = useState(initialAmounts)

  useEffect(() => {
    setAmounts(initialAmounts())
  }, [goals, selectedMonth]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSave() {
    for (const track of TRACKS) {
      await onSave('monthly', selectedMonth, track.id, 'amount', amounts[track.id] || 0, null)
    }
  }

  const total = Object.values(amounts).reduce((s, v) => s + (v || 0), 0)

  return (
    <section className="card">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: 'var(--spacing-3, 0.75rem)' }}>
        <h2 className="card__title" style={{ marginBottom: 0 }}>{selectedYear}년</h2>
        <select
          className="form-input"
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(Number(e.target.value))}
          style={{ width: 'auto' }}
        >
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>{m}월</option>
          ))}
        </select>
        <span style={{ color: 'var(--color-gray-600, #4b5563)' }}>트랙별 수입 목표</span>
      </div>

      {TRACKS.map((track) => (
        <AmountInput
          key={track.id}
          label={track.label}
          value={amounts[track.id] || 0}
          onChange={(v) => setAmounts((prev) => ({ ...prev, [track.id]: v }))}
          disabled={saving}
        />
      ))}

      <div style={{ borderTop: '1px solid var(--color-gray-200, #e5e7eb)', paddingTop: 'var(--spacing-3, 0.75rem)', marginTop: 'var(--spacing-2, 0.5rem)' }}>
        <p style={{ fontWeight: 600 }}>
          월간 수입 목표 합계:{' '}
          <span style={{ color: 'var(--color-primary, #2563eb)' }}>
            {formatAmount(total)} 원
          </span>
        </p>
      </div>

      <div className="save-area">
        <button className="btn btn--primary btn--full" onClick={handleSave} disabled={saving}>
          {saving ? '저장 중...' : '저장하기'}
        </button>
      </div>
    </section>
  )
}

// ===========================
// 주간 탭
// ===========================
function WeeklyGoalTab({ goals, selectedYear, saving, onSave }) {
  const totalWeeks = getTotalWeeksInYear(selectedYear)
  const currentWeek = getISOWeek(new Date())
  const [selectedWeek, setSelectedWeek] = useState(
    new Date().getFullYear() === selectedYear ? currentWeek : 1
  )

  useEffect(() => {
    setSelectedWeek(new Date().getFullYear() === selectedYear ? Math.min(currentWeek, totalWeeks) : 1)
  }, [selectedYear]) // eslint-disable-line react-hooks/exhaustive-deps

  function getTrackGoal(trackId) {
    return goals.find(
      (g) =>
        g.period_type === 'weekly' &&
        g.period_index === selectedWeek &&
        g.goal_type === 'action' &&
        g.track === trackId
    )
  }

  const initialCounts = () => {
    const init = {}
    TRACKS.forEach((t) => {
      const g = getTrackGoal(t.id)
      init[t.id] = g?.target_value ?? 0
    })
    return init
  }

  const [counts, setCounts] = useState(initialCounts)

  useEffect(() => {
    setCounts(initialCounts())
  }, [goals, selectedWeek]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSave() {
    for (const track of TRACKS) {
      await onSave('weekly', selectedWeek, track.id, 'action', counts[track.id] || 0, null)
    }
  }

  return (
    <section className="card">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: 'var(--spacing-3, 0.75rem)' }}>
        <h2 className="card__title" style={{ marginBottom: 0 }}>{selectedYear}년</h2>
        <select
          className="form-input"
          value={selectedWeek}
          onChange={(e) => setSelectedWeek(Number(e.target.value))}
          style={{ width: 'auto' }}
        >
          {Array.from({ length: totalWeeks }, (_, i) => i + 1).map((w) => (
            <option key={w} value={w}>{w}주차</option>
          ))}
        </select>
        <span style={{ color: 'var(--color-gray-600, #4b5563)' }}>트랙별 체크인 목표</span>
      </div>

      <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-500, #6b7280)', marginBottom: 'var(--spacing-3, 0.75rem)' }}>
        각 트랙의 이번 주 최소 체크인 횟수를 입력하세요 (0~7회).
      </p>

      {TRACKS.map((track) => (
        <div key={track.id} className="form-group">
          <label className="form-label">{track.label}</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <input
              type="number"
              className="form-input"
              min="0"
              max="7"
              value={counts[track.id] || 0}
              onChange={(e) => {
                const v = Math.min(7, Math.max(0, Number(e.target.value) || 0))
                setCounts((prev) => ({ ...prev, [track.id]: v }))
              }}
              disabled={saving}
              style={{ flex: 1 }}
            />
            <span style={{ whiteSpace: 'nowrap', color: 'var(--color-gray-500, #6b7280)' }}>회/주</span>
          </div>
        </div>
      ))}

      <div className="save-area">
        <button className="btn btn--primary btn--full" onClick={handleSave} disabled={saving}>
          {saving ? '저장 중...' : '저장하기'}
        </button>
      </div>
    </section>
  )
}

// ===========================
// 일간 탭
// ===========================
function DailyGoalTab({ goals, selectedYear, saving, onSave }) {
  function getTrackGoal(trackId) {
    return goals.find(
      (g) =>
        g.period_type === 'daily' &&
        g.goal_type === 'action' &&
        g.track === trackId
    )
  }

  const initialActions = () => {
    const init = {}
    TRACKS.forEach((t) => {
      const g = getTrackGoal(t.id)
      init[t.id] = g?.target_action ?? ''
    })
    return init
  }

  const [actions, setActions] = useState(initialActions)

  useEffect(() => {
    setActions(initialActions())
  }, [goals]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSave() {
    for (const track of TRACKS) {
      await onSave('daily', null, track.id, 'action', null, actions[track.id] || '')
    }
  }

  return (
    <section className="card">
      <h2 className="card__title">일간 행동 기준</h2>

      <div
        style={{
          background: 'var(--color-gray-50, #f9fafb)',
          border: '1px solid var(--color-gray-200, #e5e7eb)',
          borderRadius: '6px',
          padding: '10px 14px',
          marginBottom: 'var(--spacing-4, 1rem)',
          fontSize: 'var(--font-size-sm)',
          color: 'var(--color-gray-600, #4b5563)',
        }}
      >
        이 기준은 체크인 화면 가이드로 표시됩니다. 각 트랙에서 "완료"로 체크할 수 있는 최소 행동을 정의하세요.
      </div>

      {TRACKS.map((track) => (
        <div key={track.id} className="form-group">
          <label className="form-label">{track.label}</label>
          <textarea
            className="form-input"
            rows={2}
            placeholder={`${track.label} 트랙의 일간 행동 기준...`}
            value={actions[track.id] || ''}
            onChange={(e) => setActions((prev) => ({ ...prev, [track.id]: e.target.value }))}
            disabled={saving}
            style={{ resize: 'vertical', minHeight: '56px' }}
            maxLength={300}
          />
        </div>
      ))}

      <div className="save-area">
        <button className="btn btn--primary btn--full" onClick={handleSave} disabled={saving}>
          {saving ? '저장 중...' : '저장하기'}
        </button>
      </div>
    </section>
  )
}

// ===========================
// 메인 컴포넌트
// ===========================
export default function GoalSetting() {
  const currentYear = new Date().getFullYear()
  const [activeTab, setActiveTab] = useState('annual')
  const [selectedYear, setSelectedYear] = useState(currentYear)
  const [goals, setGoals] = useState([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ message, type })
    toastTimerRef.current = setTimeout(() => setToast(null), 3500)
  }, [])

  const fetchGoals = useCallback(async (year) => {
    setLoading(true)
    try {
      const data = await getGoals(year)
      setGoals(Array.isArray(data) ? data : [])
    } catch (err) {
      showToast(err.response?.data?.message || '목표 데이터를 불러오지 못했습니다.', 'error')
      setGoals([])
    } finally {
      setLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    fetchGoals(selectedYear)
  }, [selectedYear, fetchGoals])

  // ===========================
  // 목표 저장 헬퍼
  // ===========================
  function findGoal(periodType, periodIndex, track) {
    return goals.find(
      (g) =>
        g.period_type === periodType &&
        (periodIndex === null ? g.period_index == null : g.period_index === periodIndex) &&
        (track === null ? g.track == null : g.track === track)
    ) || null
  }

  async function handleSaveGoal(periodType, periodIndex, track, goalType, targetValue, targetAction) {
    setSaving(true)
    try {
      const existing = findGoal(periodType, periodIndex, track)
      if (existing) {
        await updateGoal(existing.id, {
          target_value: targetValue,
          target_action: targetAction,
          period_index: periodIndex,
        })
      } else {
        await createGoal({
          period_type: periodType,
          goal_type: goalType,
          track,
          year: selectedYear,
          period_index: periodIndex,
          target_value: targetValue,
          target_action: targetAction,
        })
      }
      const fresh = await getGoals(selectedYear)
      setGoals(Array.isArray(fresh) ? fresh : [])
      showToast('저장되었습니다.', 'success')
    } catch (err) {
      showToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      setSaving(false)
    }
  }

  function moveYear(delta) {
    setSelectedYear((prev) => prev + delta)
  }

  // 공통 props
  const tabProps = {
    goals,
    selectedYear,
    saving,
    onSave: handleSaveGoal,
  }

  return (
    <div className="page">
      {/* 연도 선택기 */}
      <div className="date-picker" style={{ marginBottom: 'var(--spacing-4, 1rem)' }}>
        <button
          className="date-picker__btn"
          onClick={() => moveYear(-1)}
          aria-label="이전 연도"
        >
          &lt;
        </button>
        <span className="date-picker__date">{selectedYear}년</span>
        <button
          className="date-picker__btn"
          onClick={() => moveYear(1)}
          aria-label="다음 연도"
        >
          &gt;
        </button>
      </div>

      {/* 탭 헤더 */}
      <div
        style={{
          display: 'flex',
          gap: '0.25rem',
          marginBottom: 'var(--spacing-4, 1rem)',
          flexWrap: 'wrap',
        }}
      >
        {PERIOD_TABS.map((tab) => (
          <button
            key={tab.id}
            className={`btn ${activeTab === tab.id ? 'btn--primary' : 'btn--secondary'}`}
            onClick={() => setActiveTab(tab.id)}
            style={{ flex: '1 1 auto', minWidth: '60px', padding: '6px 8px', fontSize: 'var(--font-size-sm)' }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 탭 콘텐츠 */}
      {loading ? (
        <div className="page-loading">
          <div className="spinner" />
          <p>불러오는 중...</p>
        </div>
      ) : (
        <>
          {activeTab === 'annual' && <AnnualTab {...tabProps} />}
          {activeTab === 'halfyear' && <HalfyearTab {...tabProps} />}
          {activeTab === 'quarterly' && <QuarterlyTab {...tabProps} />}
          {activeTab === 'monthly' && <MonthlyGoalTab {...tabProps} />}
          {activeTab === 'weekly' && <WeeklyGoalTab {...tabProps} />}
          {activeTab === 'daily' && <DailyGoalTab {...tabProps} />}
        </>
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
