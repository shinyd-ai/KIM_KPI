// pages/AssetManage.jsx
// 역할: 분기/반기/연간 순자산 스냅샷 입력, 추이 그래프, 이력 목록 화면
// 상태:
//   summary        - 최신 스냅샷 + 달성률 요약
//   history        - 그래프용 이력 배열
//   list           - 이력 목록 (페이지네이션)
//   listTotal      - 전체 목록 건수
//   listOffset     - 현재 페이지 오프셋
//   filterType     - 목록 필터 탭 ('all' | 'quarterly' | 'halfyear' | 'annual')
//   form           - 입력 폼 상태
//   editingSnapshot - 수정 중인 스냅샷 객체 (null = 신규)
//   loadingSummary, loadingHistory, loadingList, saving
//   toast          - { message, type } | null
// API:
//   GET  /api/net-worth/summary
//   GET  /api/net-worth/history?limit=8
//   GET  /api/net-worth
//   POST /api/net-worth
//   PATCH /api/net-worth/:id
//   DELETE /api/net-worth/:id
// 반응형: 폼 1열(모바일) / 2열(640px+), 테이블 가로 스크롤

import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'
import {
  getNetWorthSummary,
  getNetWorthHistory,
  getNetWorthList,
  createNetWorth,
  updateNetWorth,
  deleteNetWorth,
} from '../api/netWorth.js'

// ===========================
// 유틸리티 함수
// ===========================

function formatComma(val) {
  if (val === '' || val == null) return ''
  const digits = String(val).replace(/,/g, '')
  return digits === '' ? '' : Number(digits).toLocaleString()
}

function parseComma(str) {
  return String(str).replace(/,/g, '')
}

/**
 * 원 단위 금액을 억/만 원 형식으로 포맷
 * 예: 320000000 → "3억 2,000만 원", null → "-"
 */
function formatKRW(amount) {
  if (amount == null) return '-'
  const eok = Math.floor(Math.abs(amount) / 100000000)
  const man = Math.floor((Math.abs(amount) % 100000000) / 10000)
  const sign = amount < 0 ? '-' : ''
  if (eok > 0 && man > 0) return `${sign}${eok}억 ${man.toLocaleString()}만 원`
  if (eok > 0) return `${sign}${eok}억 원`
  if (man > 0) return `${sign}${man.toLocaleString()}만 원`
  return `${sign}0원`
}

/**
 * Y축 축약 표시: 320000000 → "3.2억", 50000000 → "5000만"
 */
function formatAxisKRW(value) {
  if (value >= 100000000) return `${(value / 100000000).toFixed(1)}억`
  if (value >= 10000) return `${Math.round(value / 10000)}만`
  return `${value}`
}

/**
 * 기간 유형과 기간 인덱스에 따른 기간 말일 계산
 * periodType: 'quarterly' | 'halfyear' | 'annual'
 * periodIndex: 분기(1~4), 반기(1~2), 연간(1)
 */
function getPeriodEndDate(year, periodType, periodIndex) {
  if (periodType === 'quarterly') {
    const endMonth = periodIndex * 3
    const lastDay = new Date(year, endMonth, 0).getDate()
    return `${year}-${String(endMonth).padStart(2, '0')}-${lastDay}`
  }
  if (periodType === 'halfyear') {
    return periodIndex === 1 ? `${year}-06-30` : `${year}-12-31`
  }
  return `${year}-12-31`
}

/**
 * 기간 라벨 생성: quarterly+1 → "2026 Q1", halfyear+2 → "2026 H2", annual → "2026년"
 */
function getPeriodLabel(periodType, year, periodIndex) {
  if (periodType === 'quarterly') return `${year} Q${periodIndex}`
  if (periodType === 'halfyear') return `${year} H${periodIndex}`
  return `${year}년`
}

// 현재 연도 기준 ±2 연도 옵션 생성
function getYearOptions() {
  const currentYear = new Date().getFullYear()
  const years = []
  for (let y = currentYear - 2; y <= currentYear + 2; y++) {
    years.push(y)
  }
  return years
}

// 기간 유형별 기간 옵션 목록
const PERIOD_OPTIONS = {
  quarterly: [
    { value: 1, label: '1분기 (1~3월)' },
    { value: 2, label: '2분기 (4~6월)' },
    { value: 3, label: '3분기 (7~9월)' },
    { value: 4, label: '4분기 (10~12월)' },
  ],
  halfyear: [
    { value: 1, label: '상반기 (1~6월)' },
    { value: 2, label: '하반기 (7~12월)' },
  ],
  annual: [{ value: 1, label: '연간' }],
}

// 필터 탭 목록
const FILTER_TABS = [
  { value: 'all', label: '전체' },
  { value: 'quarterly', label: '분기' },
  { value: 'halfyear', label: '반기' },
  { value: 'annual', label: '연간' },
]

const LIST_LIMIT = 10

// 빈 폼 초기값
function makeEmptyForm() {
  const currentYear = new Date().getFullYear()
  return {
    periodType: 'quarterly',
    year: currentYear,
    periodIndex: 1,
    snapshotDate: getPeriodEndDate(currentYear, 'quarterly', 1),
    totalAssets: '',
    totalLiabilities: '',
    memo: '',
  }
}

// ===========================
// 차트 툴팁
// ===========================
function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip__label">{label}</p>
      {payload.map((entry) => (
        <p key={entry.dataKey} style={{ color: entry.color, margin: '2px 0' }}>
          {entry.name}: {formatAxisKRW(entry.value)}
        </p>
      ))}
    </div>
  )
}

// ===========================
// 메인 컴포넌트
// ===========================
export default function AssetManage() {
  const navigate = useNavigate()

  // --- 데이터 상태 ---
  const [summary, setSummary] = useState(null)
  const [history, setHistory] = useState([])
  const [list, setList] = useState([])
  const [listTotal, setListTotal] = useState(0)
  const [listOffset, setListOffset] = useState(0)
  const [filterType, setFilterType] = useState('all')

  // --- 로딩 상태 ---
  const [loadingSummary, setLoadingSummary] = useState(true)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [loadingList, setLoadingList] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [saving, setSaving] = useState(false)

  // --- 에러 상태 ---
  const [errorSummary, setErrorSummary] = useState('')
  const [errorHistory, setErrorHistory] = useState('')
  const [errorList, setErrorList] = useState('')

  // --- 폼 상태 ---
  const [form, setForm] = useState(makeEmptyForm())
  const [editingSnapshot, setEditingSnapshot] = useState(null)

  // --- 토스트 ---
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  // ===========================
  // 토스트 헬퍼
  // ===========================
  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ message, type })
    toastTimerRef.current = setTimeout(() => setToast(null), 3500)
  }, [])

  // ===========================
  // API 호출 함수
  // ===========================
  const fetchSummary = useCallback(async () => {
    setLoadingSummary(true)
    setErrorSummary('')
    try {
      const data = await getNetWorthSummary()
      setSummary(data)
    } catch (err) {
      setErrorSummary(err.response?.data?.message || '요약 데이터를 불러오지 못했습니다.')
    } finally {
      setLoadingSummary(false)
    }
  }, [])

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true)
    setErrorHistory('')
    try {
      const data = await getNetWorthHistory(8)
      setHistory(Array.isArray(data) ? data : data?.items ?? [])
    } catch (err) {
      setErrorHistory(err.response?.data?.message || '그래프 데이터를 불러오지 못했습니다.')
    } finally {
      setLoadingHistory(false)
    }
  }, [])

  const fetchList = useCallback(
    async (offset = 0, filter = filterType, replace = true) => {
      if (offset === 0) setLoadingList(true)
      else setLoadingMore(true)
      setErrorList('')
      try {
        const params = { limit: LIST_LIMIT, offset }
        if (filter !== 'all') params.period_type = filter
        const data = await getNetWorthList(params)
        const items = Array.isArray(data) ? data : data?.items ?? []
        const total = data?.total ?? items.length

        if (replace) {
          setList(items)
        } else {
          setList((prev) => [...prev, ...items])
        }
        setListTotal(total)
        setListOffset(offset + items.length)
      } catch (err) {
        setErrorList(err.response?.data?.message || '목록을 불러오지 못했습니다.')
      } finally {
        setLoadingList(false)
        setLoadingMore(false)
      }
    },
    [filterType]
  )

  // 초기 로드
  useEffect(() => {
    fetchSummary()
    fetchHistory()
  }, [fetchSummary, fetchHistory])

  // 필터 변경 시 목록 재조회
  useEffect(() => {
    setListOffset(0)
    fetchList(0, filterType, true)
  }, [filterType]) // eslint-disable-line react-hooks/exhaustive-deps

  // ===========================
  // 폼 핸들러
  // ===========================

  // 기간 유형 변경 시 기간 인덱스, 날짜 자동 갱신
  function handlePeriodTypeChange(newType) {
    const defaultIndex = 1
    const newDate = getPeriodEndDate(form.year, newType, defaultIndex)
    setForm((prev) => ({
      ...prev,
      periodType: newType,
      periodIndex: defaultIndex,
      snapshotDate: newDate,
    }))
  }

  // 연도 변경 시 날짜 자동 갱신
  function handleYearChange(newYear) {
    const num = parseInt(newYear, 10)
    const newDate = getPeriodEndDate(num, form.periodType, form.periodIndex)
    setForm((prev) => ({ ...prev, year: num, snapshotDate: newDate }))
  }

  // 기간 인덱스 변경 시 날짜 자동 갱신
  function handlePeriodIndexChange(newIndex) {
    const num = parseInt(newIndex, 10)
    const newDate = getPeriodEndDate(form.year, form.periodType, num)
    setForm((prev) => ({ ...prev, periodIndex: num, snapshotDate: newDate }))
  }

  // 수정 버튼 클릭: 폼에 스냅샷 데이터 로드
  function handleEditClick(snapshot) {
    setEditingSnapshot(snapshot)
    setForm({
      periodType: snapshot.period_type,
      year: snapshot.period_year,
      periodIndex: snapshot.period_index,
      snapshotDate: snapshot.snapshot_date,
      totalAssets: snapshot.total_assets != null ? String(snapshot.total_assets) : '',
      totalLiabilities:
        snapshot.total_liabilities != null ? String(snapshot.total_liabilities) : '',
      memo: snapshot.memo || '',
    })
    // 폼 영역으로 스크롤
    document.getElementById('snapshot-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // 폼 취소: 신규 모드로 초기화
  function handleFormCancel() {
    setEditingSnapshot(null)
    setForm(makeEmptyForm())
  }

  // 저장 처리
  async function handleSubmit(e) {
    e.preventDefault()

    const totalAssets = parseFloat(form.totalAssets)
    const totalLiabilities = parseFloat(form.totalLiabilities)

    if (isNaN(totalAssets) || totalAssets < 0) {
      showToast('자산 총액을 올바르게 입력해주세요.', 'error')
      return
    }
    if (isNaN(totalLiabilities) || totalLiabilities < 0) {
      showToast('부채 총액을 올바르게 입력해주세요.', 'error')
      return
    }

    // 미래 날짜 경고
    const selectedDate = new Date(form.snapshotDate)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    if (selectedDate > today) {
      const ok = window.confirm('미래 날짜입니다. 계속 저장하시겠습니까?')
      if (!ok) return
    }

    const payload = {
      snapshot_date: form.snapshotDate,
      period_type: form.periodType,
      period_year: form.year,
      period_index: form.periodIndex,
      total_assets: totalAssets,
      total_liabilities: totalLiabilities,
      memo: form.memo.trim() || undefined,
    }

    setSaving(true)
    try {
      if (editingSnapshot) {
        // 수정 모드
        await updateNetWorth(editingSnapshot.id, payload)
        showToast('스냅샷이 수정되었습니다.')
      } else {
        // 신규 저장
        await createNetWorth(payload)
        showToast('스냅샷이 저장되었습니다.')
      }

      // 폼 리셋 및 데이터 갱신
      setEditingSnapshot(null)
      setForm(makeEmptyForm())
      await Promise.all([fetchSummary(), fetchHistory(), fetchList(0, filterType, true)])
    } catch (err) {
      const status = err.response?.status
      const message = err.response?.data?.message || '저장 중 오류가 발생했습니다.'

      if (status === 409) {
        // 중복 스냅샷 존재 시 수정 모드 전환 여부 확인
        const existingId = err.response?.data?.data?.existing_id
        const ok = window.confirm(
          '해당 기간 스냅샷이 이미 있습니다. 수정 모드로 전환하시겠습니까?'
        )
        if (ok && existingId) {
          try {
            const existing = list.find((item) => item.id === existingId)
            if (existing) {
              handleEditClick(existing)
            } else {
              // 목록에 없으면 API로 단건 조회 후 수정 모드
              const { getNetWorthById } = await import('../api/netWorth.js')
              const fetched = await getNetWorthById(existingId)
              handleEditClick(fetched)
            }
          } catch {
            showToast('기존 스냅샷을 불러오지 못했습니다.', 'error')
          }
        }
      } else {
        showToast(message, 'error')
      }
    } finally {
      setSaving(false)
    }
  }

  // 삭제 처리
  async function handleDelete(snapshot) {
    const periodLabel = getPeriodLabel(snapshot.period_type, snapshot.period_year, snapshot.period_index)
    const ok = window.confirm(`${periodLabel} 스냅샷을 삭제하시겠습니까?`)
    if (!ok) return

    try {
      await deleteNetWorth(snapshot.id)
      showToast('스냅샷이 삭제되었습니다.')
      // 수정 중인 항목이 삭제된 경우 폼 초기화
      if (editingSnapshot?.id === snapshot.id) {
        setEditingSnapshot(null)
        setForm(makeEmptyForm())
      }
      await Promise.all([fetchSummary(), fetchHistory(), fetchList(0, filterType, true)])
    } catch (err) {
      showToast(err.response?.data?.message || '삭제 중 오류가 발생했습니다.', 'error')
    }
  }

  // 더 보기
  function handleLoadMore() {
    fetchList(listOffset, filterType, false)
  }

  // 필터 탭 변경
  function handleFilterChange(tab) {
    setFilterType(tab)
  }

  // ===========================
  // 파생 값 계산
  // ===========================
  const netWorth =
    form.totalAssets !== '' && form.totalLiabilities !== ''
      ? parseFloat(form.totalAssets || 0) - parseFloat(form.totalLiabilities || 0)
      : null

  // 그래프 데이터 가공
  const chartData = history.map((item) => {
    const label = item.label || getPeriodLabel(item.period_type, item.period_year, item.period_index)
    return {
      label,
      net_worth: item.net_worth,
    }
  })

  // 목표 궤도선 추가 (annual_target 있을 때만)
  const annualTarget = summary?.annual_target
  if (annualTarget && chartData.length > 0) {
    chartData.forEach((item, idx) => {
      // 이력 순서 기반으로 균등 배분 (데이터 순서 유지)
      const historyItem = history[idx]
      if (historyItem) {
        let fraction = 1
        if (historyItem.period_type === 'quarterly') fraction = (historyItem.period_index ?? 4) / 4
        else if (historyItem.period_type === 'halfyear') fraction = (historyItem.period_index ?? 2) / 2
        item.target = Math.round(annualTarget * fraction)
      }
    })
  }

  const hasMoreList = listOffset < listTotal

  // ===========================
  // 렌더링
  // ===========================
  return (
    <div className="page">

      {/* ============================
          섹션 1: 현재 순자산 요약 카드
      ============================ */}
      <section className="card">
        <h2 className="card__title">현재 순자산</h2>

        {loadingSummary ? (
          <div className="page-loading" style={{ minHeight: '120px' }}>
            <div className="spinner" />
            <p>불러오는 중...</p>
          </div>
        ) : errorSummary ? (
          <div className="page-error" style={{ minHeight: '80px' }}>
            <p>{errorSummary}</p>
            <button className="btn btn--secondary" onClick={fetchSummary}>
              다시 시도
            </button>
          </div>
        ) : summary?.latest == null ? (
          <div className="empty-state">
            <p>아직 자산 스냅샷이 없습니다.</p>
            <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)' }}>
              아래 입력 폼에서 첫 번째 스냅샷을 입력해보세요.
            </p>
          </div>
        ) : (
          <>
            {/* 최신 스냅샷 날짜 및 기간 */}
            <p className="card__note" style={{ textAlign: 'left', marginBottom: 'var(--spacing-3)' }}>
              기준:{' '}
              {getPeriodLabel(
                summary.latest.period_type,
                summary.latest.period_year,
                summary.latest.period_index
              )}{' '}
              ({summary.latest.snapshot_date})
            </p>

            {/* 자산 / 부채 / 순자산 */}
            <div className="net-worth-summary">
              <div className="net-worth-summary__row">
                <span className="net-worth-summary__label">자산 총액</span>
                <span className="net-worth-summary__value">
                  {formatKRW(summary.latest.total_assets)}
                </span>
              </div>
              <div className="net-worth-summary__row">
                <span className="net-worth-summary__label">부채 총액</span>
                <span className="net-worth-summary__value" style={{ color: 'var(--color-error)' }}>
                  {formatKRW(summary.latest.total_liabilities)}
                </span>
              </div>
              <div
                className="net-worth-summary__row"
                style={{ borderTop: '1px solid var(--color-gray-100)', paddingTop: 'var(--spacing-2)', marginTop: 'var(--spacing-1)' }}
              >
                <span className="net-worth-summary__label" style={{ fontWeight: 700 }}>
                  순자산
                </span>
                <span className="net-worth-summary__value net-worth-summary__value--main">
                  {formatKRW(summary.latest.net_worth)}
                </span>
              </div>
            </div>

            {/* 연간 목표 및 달성률 */}
            {summary.annual_target ? (
              <div style={{ marginTop: 'var(--spacing-4)' }}>
                <div className="net-worth-summary__row">
                  <span className="net-worth-summary__label">연간 목표</span>
                  <span className="net-worth-summary__value">
                    {formatKRW(summary.annual_target)}
                  </span>
                </div>
                <div className="net-worth-summary__row" style={{ marginTop: 'var(--spacing-1)' }}>
                  <span className="net-worth-summary__label">달성률</span>
                  <span
                    className="net-worth-summary__value"
                    style={{ color: 'var(--color-primary)' }}
                  >
                    {summary.achievement_rate != null
                      ? `${summary.achievement_rate.toFixed(1)}%`
                      : '-'}
                  </span>
                </div>
                <div className="progress-bar" style={{ marginTop: 'var(--spacing-2)' }}>
                  <div
                    className="progress-bar__fill"
                    style={{ width: `${Math.min(summary.achievement_rate ?? 0, 100)}%` }}
                    role="progressbar"
                    aria-valuenow={summary.achievement_rate ?? 0}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  />
                </div>

                {/* 궤도 대비 현황 */}
                {summary.on_track_status && (
                  <p
                    className="asset-on-track"
                    data-status={summary.on_track_status}
                    style={{ marginTop: 'var(--spacing-3)' }}
                  >
                    {summary.on_track_status === 'ahead'
                      ? `궤도 상회 +${formatKRW(summary.on_track_diff)}`
                      : `궤도 하회 -${formatKRW(Math.abs(summary.on_track_diff ?? 0))}`}
                  </p>
                )}
              </div>
            ) : (
              <div className="empty-state empty-state--inline" style={{ marginTop: 'var(--spacing-3)' }}>
                <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-gray-500)' }}>
                  목표 설정 화면에서 연간 목표를 설정하세요.
                </p>
                <button className="btn btn--text" onClick={() => navigate('/goals')}>
                  목표 설정하러 가기 &rarr;
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* ============================
          섹션 2: 순자산 추이 그래프
      ============================ */}
      <section className="card">
        <h2 className="card__title">순자산 추이</h2>

        {loadingHistory ? (
          <div className="page-loading" style={{ minHeight: '160px' }}>
            <div className="spinner" />
            <p>불러오는 중...</p>
          </div>
        ) : errorHistory ? (
          <div className="page-error" style={{ minHeight: '80px' }}>
            <p>{errorHistory}</p>
            <button className="btn btn--secondary" onClick={fetchHistory}>
              다시 시도
            </button>
          </div>
        ) : chartData.length === 0 ? (
          <div className="chart-empty">
            <p>아직 자산 스냅샷이 없습니다.</p>
            <p>아래 입력 폼에서 스냅샷을 추가하면 그래프가 표시됩니다.</p>
          </div>
        ) : (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#6b7280' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatAxisKRW}
                  tick={{ fontSize: 11, fill: '#6b7280' }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="net_worth"
                  name="순자산"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#2563eb' }}
                  activeDot={{ r: 6 }}
                />
                {annualTarget && (
                  <Line
                    type="monotone"
                    dataKey="target"
                    name="목표 궤도"
                    stroke="#f59e0b"
                    strokeWidth={1.5}
                    strokeDasharray="5 5"
                    dot={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
            {!annualTarget && (
              <p className="card__note">목표 궤도선을 보려면 연간 목표를 설정하세요.</p>
            )}
          </>
        )}
      </section>

      {/* ============================
          섹션 3: 스냅샷 입력 폼
      ============================ */}
      <section className="card" id="snapshot-form">
        <h2 className="card__title">
          {editingSnapshot
            ? `스냅샷 수정 — ${getPeriodLabel(editingSnapshot.period_type, editingSnapshot.period_year, editingSnapshot.period_index)}`
            : '새 스냅샷 입력'}
        </h2>

        <form onSubmit={handleSubmit} className="asset-form">
          {/* 기간 유형 라디오 */}
          <div className="form-group">
            <label className="form-label">기간 유형</label>
            <div className="asset-form__radio-group">
              {[
                { value: 'quarterly', label: '분기' },
                { value: 'halfyear', label: '반기' },
                { value: 'annual', label: '연간' },
              ].map((opt) => (
                <label key={opt.value} className="asset-form__radio-label">
                  <input
                    type="radio"
                    name="periodType"
                    value={opt.value}
                    checked={form.periodType === opt.value}
                    onChange={() => handlePeriodTypeChange(opt.value)}
                    className="asset-form__radio"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 연도 + 기간 — 2열 그리드 */}
          <div className="asset-form__row">
            <div className="form-group">
              <label className="form-label" htmlFor="year-select">
                연도
              </label>
              <select
                id="year-select"
                className="form-input"
                value={form.year}
                onChange={(e) => handleYearChange(e.target.value)}
              >
                {getYearOptions().map((y) => (
                  <option key={y} value={y}>
                    {y}년
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="period-select">
                기간
              </label>
              <select
                id="period-select"
                className="form-input"
                value={form.periodIndex}
                onChange={(e) => handlePeriodIndexChange(e.target.value)}
              >
                {(PERIOD_OPTIONS[form.periodType] || []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 기준 날짜 */}
          <div className="form-group">
            <label className="form-label" htmlFor="snapshot-date">
              기준 날짜
            </label>
            <input
              id="snapshot-date"
              type="date"
              className="form-input"
              value={form.snapshotDate}
              onChange={(e) => setForm((prev) => ({ ...prev, snapshotDate: e.target.value }))}
              required
            />
            <p className="asset-form__hint">기간 선택 시 자동으로 말일이 설정됩니다. 직접 수정 가능합니다.</p>
          </div>

          {/* 자산 총액 + 부채 총액 — 2열 그리드 */}
          <div className="asset-form__row">
            <div className="form-group">
              <label className="form-label" htmlFor="total-assets">
                자산 총액 (원)
              </label>
              <input
                id="total-assets"
                type="text"
                inputMode="numeric"
                className="form-input"
                placeholder="예: 500,000,000"
                value={formatComma(form.totalAssets)}
                onChange={(e) => {
                  const raw = parseComma(e.target.value)
                  if (/^\d*$/.test(raw)) setForm((prev) => ({ ...prev, totalAssets: raw }))
                }}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="total-liabilities">
                부채 총액 (원)
              </label>
              <input
                id="total-liabilities"
                type="text"
                inputMode="numeric"
                className="form-input"
                placeholder="예: 200,000,000"
                value={formatComma(form.totalLiabilities)}
                onChange={(e) => {
                  const raw = parseComma(e.target.value)
                  if (/^\d*$/.test(raw)) setForm((prev) => ({ ...prev, totalLiabilities: raw }))
                }}
                required
              />
            </div>
          </div>

          {/* 순자산 자동 계산 (읽기 전용) */}
          <div className="form-group">
            <label className="form-label">순자산 (자동 계산)</label>
            <div
              className="asset-form__net-worth-display"
              style={{
                color:
                  netWorth != null && netWorth < 0
                    ? 'var(--color-error)'
                    : 'var(--color-primary)',
              }}
            >
              {netWorth != null ? formatKRW(netWorth) : '-'}
            </div>
          </div>

          {/* 메모 */}
          <div className="form-group">
            <label className="form-label" htmlFor="memo">
              메모{' '}
              <span className="form-label--optional">(선택)</span>
            </label>
            <input
              id="memo"
              type="text"
              className="form-input"
              placeholder="간단한 메모를 입력하세요"
              value={form.memo}
              onChange={(e) => setForm((prev) => ({ ...prev, memo: e.target.value }))}
              maxLength={200}
            />
          </div>

          {/* 버튼 영역 */}
          <div className="asset-form__actions">
            <button
              type="submit"
              className="btn btn--primary btn--full"
              disabled={saving}
            >
              {saving ? '저장 중...' : editingSnapshot ? '수정 완료' : '저장'}
            </button>
            {editingSnapshot && (
              <button
                type="button"
                className="btn btn--secondary btn--full"
                onClick={handleFormCancel}
                disabled={saving}
              >
                취소 (신규 입력으로)
              </button>
            )}
          </div>
        </form>
      </section>

      {/* ============================
          섹션 4: 스냅샷 이력 목록
      ============================ */}
      <section className="card">
        <div className="card__header">
          <h2 className="card__title" style={{ marginBottom: 0 }}>
            스냅샷 이력
          </h2>
        </div>

        {/* 필터 탭 */}
        <div className="asset-filter-tabs">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.value}
              className={`asset-filter-tabs__btn${filterType === tab.value ? ' asset-filter-tabs__btn--active' : ''}`}
              onClick={() => handleFilterChange(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loadingList ? (
          <div className="page-loading" style={{ minHeight: '120px' }}>
            <div className="spinner" />
            <p>불러오는 중...</p>
          </div>
        ) : errorList ? (
          <div className="page-error" style={{ minHeight: '80px' }}>
            <p>{errorList}</p>
            <button className="btn btn--secondary" onClick={() => fetchList(0, filterType, true)}>
              다시 시도
            </button>
          </div>
        ) : list.length === 0 ? (
          <div className="empty-state">
            <p>해당 기간의 스냅샷이 없습니다.</p>
          </div>
        ) : (
          <>
            <div className="asset-table-wrap">
              <table className="asset-table">
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th>기간</th>
                    <th className="asset-table__num">순자산</th>
                    <th className="asset-table__num">증감</th>
                    <th>관리</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((item) => {
                    const periodLabel = getPeriodLabel(
                      item.period_type,
                      item.period_year,
                      item.period_index
                    )
                    const changeValue = item.change ?? item.net_worth_change ?? null
                    return (
                      <tr key={item.id} className={editingSnapshot?.id === item.id ? 'asset-table__row--editing' : ''}>
                        <td className="asset-table__date">{item.snapshot_date}</td>
                        <td>{periodLabel}</td>
                        <td className="asset-table__num">{formatKRW(item.net_worth)}</td>
                        <td className="asset-table__num">
                          {changeValue == null ? (
                            <span style={{ color: 'var(--color-gray-400)' }}>-</span>
                          ) : changeValue > 0 ? (
                            <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>
                              +{formatKRW(changeValue)}
                            </span>
                          ) : changeValue < 0 ? (
                            <span style={{ color: 'var(--color-error)', fontWeight: 600 }}>
                              -{formatKRW(Math.abs(changeValue))}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--color-gray-400)' }}>-</span>
                          )}
                        </td>
                        <td>
                          <div className="asset-table__actions">
                            <button
                              className="btn btn--text"
                              style={{ padding: '2px 8px', fontSize: 'var(--font-size-xs)' }}
                              onClick={() => handleEditClick(item)}
                            >
                              수정
                            </button>
                            <button
                              className="btn btn--text"
                              style={{
                                padding: '2px 8px',
                                fontSize: 'var(--font-size-xs)',
                                color: 'var(--color-error)',
                              }}
                              onClick={() => handleDelete(item)}
                            >
                              삭제
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* 더 보기 */}
            {hasMoreList && (
              <div style={{ textAlign: 'center', marginTop: 'var(--spacing-3)' }}>
                <button
                  className="btn btn--secondary"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                >
                  {loadingMore ? '불러오는 중...' : `더 보기 (${listTotal - listOffset}건 남음)`}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* ============================
          토스트 메시지
      ============================ */}
      {toast && (
        <div className={`toast toast--${toast.type}`} role="alert" aria-live="polite">
          <span>{toast.message}</span>
          <div className="toast__actions">
            <button className="toast__close" onClick={() => setToast(null)} aria-label="닫기">
              x
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
