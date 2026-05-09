// pages/DailyCheckIn.jsx
// 역할: 오늘의 트랙별 체크인을 입력하는 화면
// 상태: selectedDate, logs(5개 트랙 상태), spouseSummary, loading, saving, error, lastSaved
// API:
//   GET  /api/daily-logs?date=YYYY-MM-DD
//   POST /api/daily-logs
// 반응형: 카드 1열(모바일) / 2열(태블릿 이상)

import { useState, useEffect, useCallback } from 'react'
import { getDailyLogs, saveDailyLogs } from '../api/dashboard.js'
import TrackCard, { TRACKS } from '../components/TrackCard.jsx'

// YYYY-MM-DD 형식으로 날짜 포맷
function toDateString(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// YYYY-MM-DD → Date 객체 (로컬 시간 기준)
function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// 날짜 표시 포맷 (예: 2026-05-06 (수))
function formatDisplayDate(dateStr) {
  const days = ['일', '월', '화', '수', '목', '금', '토']
  const date = parseLocalDate(dateStr)
  const dayName = days[date.getDay()]
  return `${dateStr} (${dayName})`
}

// 기본 로그 초기화 (5개 트랙 모두 미체크)
function buildDefaultLogs() {
  return TRACKS.map((track) => ({
    id: null,
    track: track.id,
    is_done: false,
    memo: '',
  }))
}

// 배우자 현황 컴포넌트 (읽기 전용)
function SpouseStatus({ spouseSummary }) {
  if (!spouseSummary) {
    return (
      <section className="card card--secondary">
        <h3 className="card__title card__title--sm">배우자 현황</h3>
        <p className="empty-text">아직 체크인 전입니다.</p>
      </section>
    )
  }

  return (
    <section className="card card--secondary">
      <h3 className="card__title card__title--sm">배우자 현황 (읽기 전용)</h3>
      <div className="spouse-summary">
        {TRACKS.map((track) => {
          const done = spouseSummary[track.id] ?? false
          return (
            <div key={track.id} className="spouse-summary__item">
              <span
                className={`spouse-summary__mark ${done ? 'spouse-summary__mark--done' : 'spouse-summary__mark--pending'}`}
              >
                {done ? 'V' : '-'}
              </span>
              <span className="spouse-summary__label">{track.label}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

// 토스트 메시지 컴포넌트
function Toast({ message, type, onRetry, onClose }) {
  return (
    <div className={`toast toast--${type}`} role="alert">
      <span>{message}</span>
      <div className="toast__actions">
        {onRetry && (
          <button className="toast__btn" onClick={onRetry}>
            다시 시도
          </button>
        )}
        <button className="toast__close" onClick={onClose} aria-label="닫기">
          x
        </button>
      </div>
    </div>
  )
}

export default function DailyCheckIn() {
  const today = toDateString(new Date())
  const minDate = toDateString(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))

  const [selectedDate, setSelectedDate] = useState(today)
  const [logs, setLogs] = useState(buildDefaultLogs())
  const [spouseSummary, setSpouseSummary] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null) // { message, type, retryFn }
  const [lastSaved, setLastSaved] = useState(null) // Date 객체

  const fetchLogs = useCallback(async (date) => {
    setLoading(true)
    setToast(null)
    try {
      const data = await getDailyLogs(date)
      // my_logs가 있으면 반영, 없으면 기본값
      if (data?.my_logs?.length > 0) {
        // TRACKS 순서에 맞춰 정렬하여 병합
        const merged = TRACKS.map((track) => {
          const found = data.my_logs.find((l) => l.track === track.id)
          return found
            ? { id: found.id, track: track.id, is_done: found.is_done, memo: found.memo ?? '' }
            : { id: null, track: track.id, is_done: false, memo: '' }
        })
        setLogs(merged)
      } else {
        setLogs(buildDefaultLogs())
      }
      setSpouseSummary(data?.spouse_summary ?? null)
    } catch (err) {
      const message =
        err.response?.data?.message ||
        '체크인 데이터를 불러오지 못했습니다.'
      setToast({ message, type: 'error', retryFn: () => fetchLogs(date) })
      setLogs(buildDefaultLogs())
      setSpouseSummary(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchLogs(selectedDate)
  }, [selectedDate, fetchLogs])

  // 날짜 이동 (이전/다음)
  function moveDate(delta) {
    const current = parseLocalDate(selectedDate)
    const next = new Date(current.getTime() + delta * 24 * 60 * 60 * 1000)
    const nextStr = toDateString(next)
    if (nextStr < minDate || nextStr > today) return
    setSelectedDate(nextStr)
  }

  // 트랙 상태 변경
  function handleTrackChange(trackId, { isDone, memo }) {
    setLogs((prev) =>
      prev.map((log) =>
        log.track === trackId ? { ...log, is_done: isDone, memo } : log
      )
    )
  }

  // 저장
  async function handleSave() {
    setSaving(true)
    setToast(null)
    try {
      await saveDailyLogs({
        date: selectedDate,
        logs: logs.map(({ track, is_done, memo }) => ({ track, is_done, memo })),
      })
      setLastSaved(new Date())
      setToast({ message: '저장되었습니다.', type: 'success' })
    } catch (err) {
      const message =
        err.response?.data?.message ||
        '저장에 실패했습니다. 네트워크 상태를 확인해주세요.'
      setToast({ message, type: 'error', retryFn: handleSave })
    } finally {
      setSaving(false)
    }
  }

  // 마지막 저장 시각 포맷
  function formatLastSaved(date) {
    if (!date) return null
    const hours = date.getHours()
    const minutes = String(date.getMinutes()).padStart(2, '0')
    const ampm = hours < 12 ? '오전' : '오후'
    const displayHour = hours % 12 || 12
    return `${ampm} ${displayHour}:${minutes} 마지막 저장`
  }

  const isPrevDisabled = selectedDate <= minDate
  const isNextDisabled = selectedDate >= today
  const isToday = selectedDate === today

  return (
    <div className="page">
      {/* 날짜 선택기 */}
      <section className="date-picker">
        <button
          className="date-picker__btn"
          onClick={() => moveDate(-1)}
          disabled={isPrevDisabled}
          aria-label="이전 날짜"
        >
          &lt;
        </button>
        <span className="date-picker__date">{formatDisplayDate(selectedDate)}</span>
        <button
          className="date-picker__btn"
          onClick={() => moveDate(1)}
          disabled={isNextDisabled}
          aria-label="다음 날짜"
        >
          &gt;
        </button>
      </section>

      {!isToday && (
        <div style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
          <button
            className="btn btn--text"
            onClick={() => setSelectedDate(today)}
          >
            오늘로 돌아가기
          </button>
        </div>
      )}

      {/* 배우자 현황 */}
      <SpouseStatus spouseSummary={spouseSummary} />

      {/* 내 체크인 */}
      <section className="card">
        <h2 className="card__title">내 체크인</h2>

        {loading ? (
          <div className="page-loading">
            <div className="spinner" />
            <p>불러오는 중...</p>
          </div>
        ) : (
          <div className="track-grid">
            {TRACKS.map((track) => {
              const log = logs.find((l) => l.track === track.id)
              return (
                <TrackCard
                  key={track.id}
                  track={track}
                  isDone={log?.is_done ?? false}
                  memo={log?.memo ?? ''}
                  onChange={(changes) => handleTrackChange(track.id, changes)}
                  disabled={saving}
                />
              )
            })}
          </div>
        )}

        {/* 저장 버튼 영역 */}
        <div className="save-area">
          {lastSaved && (
            <p className="save-area__timestamp">{formatLastSaved(lastSaved)}</p>
          )}
          <button
            className="btn btn--primary btn--full"
            onClick={handleSave}
            disabled={loading || saving}
          >
            {saving ? '저장 중...' : '저장하기'}
          </button>
        </div>
      </section>

      {/* 토스트 메시지 */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onRetry={toast.retryFn}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  )
}
