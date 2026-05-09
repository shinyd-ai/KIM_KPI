// pages/TopicManage.jsx
// 역할: 주제(Topic) 및 세부 항목(Item)을 생성·수정·삭제하는 관리 화면
// URL: /topics
// UI: 컴팩트 리스트 형태 — 주제 한 줄 행 + 세부 항목 서브 리스트

import { useState, useEffect, useCallback } from 'react'
import {
  getTopics,
  createTopic,
  updateTopic,
  deactivateTopic,
  reactivateTopic,
  deleteTopic,
  getTopicItems,
  createTopicItem,
  updateTopicItem,
  deleteTopicItem,
} from '../api/topics.js'

// ─── 상수 ────────────────────────────────────────────────────────

const TRACK_TYPE_LABELS = {
  count: '횟수형',
  time: '시간형',
  check: '체크형',
  income: '금액형',
}

const ITEM_TRACK_TYPE_OPTIONS = [
  { value: 'check', label: '체크형' },
  { value: 'count', label: '횟수형' },
  { value: 'time', label: '시간형' },
]

const COLOR_OPTIONS = [
  '#E74C3C', '#3498DB', '#2ECC71', '#F39C12',
  '#9B59B6', '#1ABC9C', '#E67E22', '#95A5A6',
]

const TOPIC_MODAL_DEFAULT = {
  name: '',
  track_type: 'count',
  unit: '',
  color: '#3498DB',
  start_date: '',
  annual_goal: '',
}

const ITEM_MODAL_DEFAULT = {
  name: '',
  recurrence_type: 'recurring',
  track_type: 'check',
  unit: '',
  monthly_goal: '',
}

// ─── 유틸 ────────────────────────────────────────────────────────

function toDateString(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function needsUnit(trackType) {
  return trackType === 'count' || trackType === 'time'
}

// ─── 사용 가이드 카드 ─────────────────────────────────────────────

function GuideCard() {
  const [open, setOpen] = useState(false)
  return (
    <div className="guide-card">
      <button className="guide-card__toggle" onClick={() => setOpen((v) => !v)}>
        <span className="guide-card__toggle-label">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          사용 가이드
        </span>
        <span className="guide-card__chevron">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="guide-card__body">

          <p className="guide-card__section-title">주제 vs 세부항목 — 언제 나누나요?</p>
          <div className="guide-card__table">
            <div className="guide-card__row guide-card__row--head">
              <span>질문</span><span>→ 판단</span>
            </div>
            <div className="guide-card__row">
              <span>매일·매주 반복하나요?</span><span>반복(recurring) 항목</span>
            </div>
            <div className="guide-card__row">
              <span>한 번 끝나면 사라지나요?</span><span>일회성(one-time) 항목</span>
            </div>
            <div className="guide-card__row">
              <span>같은 주제 아래 3개 이상 물건·채널?</span><span>물건별로 주제를 분리</span>
            </div>
            <div className="guide-card__row">
              <span>계층이 3단계 이상 필요하다고 느끼나요?</span><span>항목 이름에 포함 (평탄화)</span>
            </div>
          </div>

          <p className="guide-card__section-title" style={{ marginTop: '0.875rem' }}>예시 — 부동산</p>
          <div className="guide-card__example">
            <div className="guide-card__example-col">
              <p className="guide-card__example-label guide-card__example-label--bad">❌ 너무 깊은 구조</p>
              <pre className="guide-card__pre">{`부동산
└ 부동산 관리
  └ 울산상떼빌
    └ 보일러 설치`}</pre>
            </div>
            <div className="guide-card__example-col">
              <p className="guide-card__example-label guide-card__example-label--good">✅ 권장 구조</p>
              <pre className="guide-card__pre">{`울산상떼빌         ← 주제
├ 임차인 관리  반복
└ 보일러 설치  일회성`}</pre>
            </div>
          </div>

          <p className="guide-card__section-title" style={{ marginTop: '0.875rem' }}>트랙 유형 선택 기준</p>
          <div className="guide-card__table">
            <div className="guide-card__row guide-card__row--head">
              <span>유형</span><span>언제 쓰나요?</span>
            </div>
            <div className="guide-card__row">
              <span>횟수형</span><span>임장 N회, 콘텐츠 N개</span>
            </div>
            <div className="guide-card__row">
              <span>시간형</span><span>공부 N시간, 운동 N분</span>
            </div>
            <div className="guide-card__row">
              <span>체크형</span><span>했다/안했다 (1회성 확인)</span>
            </div>
            <div className="guide-card__row">
              <span>금액형</span><span>월 수익 금액 추적</span>
            </div>
          </div>

        </div>
      )}
    </div>
  )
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

// ─── 주제 생성/수정 모달 ─────────────────────────────────────────

function TopicModal({ mode, initial, onSave, onClose, saving }) {
  const [form, setForm] = useState(() => ({
    ...TOPIC_MODAL_DEFAULT,
    start_date: toDateString(new Date()),
    ...initial,
  }))

  function set(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  function handleSubmit(e) {
    e.preventDefault()
    const payload = {
      name: form.name.trim(),
      track_type: form.track_type,
      color: form.color,
      start_date: form.start_date || toDateString(new Date()),
    }
    if (needsUnit(form.track_type)) payload.unit = form.unit.trim()
    if (form.annual_goal !== '') {
      payload.annual_goal = {
        year: new Date().getFullYear(),
        target_value: Number(form.annual_goal),
      }
    }
    onSave(payload)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal__header">
          <h2 className="modal__title">{mode === 'create' ? '새 주제 추가' : '주제 수정'}</h2>
          <button className="modal__close" onClick={onClose} aria-label="닫기">×</button>
        </div>

        <form onSubmit={handleSubmit} className="modal__body">
          <div className="form-group">
            <label className="form-label">주제 이름 <span style={{ color: 'var(--color-error)' }}>*</span></label>
            <input
              className="form-input"
              value={form.name}
              onChange={(e) => set('name', e.target.value.slice(0, 30))}
              placeholder="예: 부동산, 강의 제작"
              maxLength={30}
              required
              autoFocus
            />
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)' }}>
              {form.name.length}/30
            </span>
          </div>

          <div className="form-group">
            <label className="form-label">추적 유형</label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              {Object.entries(TRACK_TYPE_LABELS).map(([val, label]) => (
                <label key={val} className="asset-form__radio-label">
                  <input
                    type="radio"
                    className="asset-form__radio"
                    name="track_type"
                    value={val}
                    checked={form.track_type === val}
                    onChange={() => set('track_type', val)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          {needsUnit(form.track_type) && (
            <div className="form-group">
              <label className="form-label">단위</label>
              <input
                className="form-input"
                value={form.unit}
                onChange={(e) => set('unit', e.target.value)}
                placeholder={form.track_type === 'time' ? '예: 시간' : '예: 회, 건'}
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label">색상</label>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {COLOR_OPTIONS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => set('color', color)}
                  style={{
                    width: 28, height: 28, borderRadius: '50%',
                    background: color,
                    border: form.color === color ? '3px solid var(--color-gray-900)' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                  aria-label={color}
                />
              ))}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">시작일</label>
            <input
              type="date"
              className="form-input"
              value={form.start_date}
              onChange={(e) => set('start_date', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">
              올해 연간 목표 <span className="form-label--optional">(선택)</span>
            </label>
            <input
              type="number"
              className="form-input"
              value={form.annual_goal}
              onChange={(e) => set('annual_goal', e.target.value)}
              placeholder="숫자 입력"
              min={0}
            />
          </div>

          <div className="modal__footer">
            <button type="button" className="btn btn--secondary" onClick={onClose} disabled={saving}>취소</button>
            <button type="submit" className="btn btn--primary" disabled={saving || !form.name.trim()}>
              {saving ? '저장 중...' : '저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── 세부 항목 생성/수정 모달 ────────────────────────────────────

function ItemModal({ mode, initial, onSave, onClose, saving }) {
  const [form, setForm] = useState({ ...ITEM_MODAL_DEFAULT, ...initial })

  function set(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  function handleSubmit(e) {
    e.preventDefault()
    const payload = {
      name: form.name.trim(),
      recurrence_type: form.recurrence_type,
      track_type: form.track_type,
    }
    if (needsUnit(form.track_type)) payload.unit = form.unit.trim()
    if (form.monthly_goal !== '') payload.monthly_goal = Number(form.monthly_goal)
    onSave(payload)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal__header">
          <h2 className="modal__title">{mode === 'create' ? '세부 항목 추가' : '세부 항목 수정'}</h2>
          <button className="modal__close" onClick={onClose} aria-label="닫기">×</button>
        </div>

        <form onSubmit={handleSubmit} className="modal__body">
          <div className="form-group">
            <label className="form-label">항목 이름 <span style={{ color: 'var(--color-error)' }}>*</span></label>
            <input
              className="form-input"
              value={form.name}
              onChange={(e) => set('name', e.target.value.slice(0, 50))}
              placeholder="예: 임장가기, 보고서 작성"
              maxLength={50}
              required
              autoFocus
            />
          </div>

          <div className="form-group">
            <label className="form-label">유형</label>
            <div style={{ display: 'flex', gap: '1.25rem' }}>
              {[{ value: 'recurring', label: '🔄 반복형' }, { value: 'one_time', label: '✓ 일회성' }].map(({ value, label }) => (
                <label key={value} className="asset-form__radio-label">
                  <input
                    type="radio"
                    className="asset-form__radio"
                    name="recurrence_type"
                    value={value}
                    checked={form.recurrence_type === value}
                    onChange={() => set('recurrence_type', value)}
                  />
                  {label}
                </label>
              ))}
            </div>
            <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-gray-400)', margin: '0.25rem 0 0' }}>
              {form.recurrence_type === 'recurring' ? '매일 체크인에 표시됩니다.' : '완료 처리하면 체크인에서 사라집니다.'}
            </p>
          </div>

          <div className="form-group">
            <label className="form-label">추적 방식</label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              {ITEM_TRACK_TYPE_OPTIONS.map(({ value, label }) => (
                <label key={value} className="asset-form__radio-label">
                  <input
                    type="radio"
                    className="asset-form__radio"
                    name="item_track_type"
                    value={value}
                    checked={form.track_type === value}
                    onChange={() => set('track_type', value)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          {needsUnit(form.track_type) && (
            <div className="form-group">
              <label className="form-label">단위</label>
              <input
                className="form-input"
                value={form.unit}
                onChange={(e) => set('unit', e.target.value)}
                placeholder={form.track_type === 'time' ? '예: 시간' : '예: 회, 건'}
              />
            </div>
          )}

          {form.recurrence_type === 'recurring' && (
            <div className="form-group">
              <label className="form-label">
                이번 달 목표 <span className="form-label--optional">(선택)</span>
              </label>
              <input
                type="number"
                className="form-input"
                value={form.monthly_goal}
                onChange={(e) => set('monthly_goal', e.target.value)}
                placeholder="숫자 입력"
                min={0}
              />
            </div>
          )}

          <div className="modal__footer">
            <button type="button" className="btn btn--secondary" onClick={onClose} disabled={saving}>취소</button>
            <button type="submit" className="btn btn--primary" disabled={saving || !form.name.trim()}>
              {saving ? '저장 중...' : '저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── 세부 항목 서브 리스트 ────────────────────────────────────────

function ItemSubList({ topicId, saving, onSavingChange, onToast }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [itemModal, setItemModal] = useState(null)

  const fetchItems = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getTopicItems(topicId)
      setItems(data ?? [])
    } catch {
      onToast('항목 목록을 불러오지 못했습니다.', 'error')
    } finally {
      setLoading(false)
    }
  }, [topicId, onToast])

  useEffect(() => { fetchItems() }, [fetchItems])

  async function handleSaveItem(payload) {
    onSavingChange(true)
    try {
      if (itemModal.mode === 'create') {
        await createTopicItem(topicId, payload)
        onToast('항목이 추가되었습니다.', 'success')
      } else {
        await updateTopicItem(topicId, itemModal.itemId, payload)
        onToast('항목이 수정되었습니다.', 'success')
      }
      setItemModal(null)
      await fetchItems()
    } catch (err) {
      onToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      onSavingChange(false)
    }
  }

  async function handleDeleteItem(item) {
    if (!window.confirm(`"${item.name}" 항목을 삭제할까요?`)) return
    onSavingChange(true)
    try {
      await deleteTopicItem(topicId, item.id)
      onToast('항목이 삭제되었습니다.', 'success')
      await fetchItems()
    } catch (err) {
      onToast(err.response?.data?.message || '삭제에 실패했습니다.', 'error')
    } finally {
      onSavingChange(false)
    }
  }

  if (loading) {
    return (
      <div className="tl-items-loading">
        <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
        <span>불러오는 중...</span>
      </div>
    )
  }

  return (
    <div className="tl-items">
      {items.length === 0 && (
        <p className="tl-items__empty">세부 항목이 없습니다.</p>
      )}

      {items.map((item, idx) => (
        <div
          key={item.id}
          className={`tl-item-row${item.is_completed ? ' tl-item-row--done' : ''}`}
        >
          <span className="tl-item-row__num">{idx + 1}</span>
          <span className="tl-item-row__name">{item.name}</span>
          <span className={`tl-item-row__badge tl-item-row__badge--${item.recurrence_type}`}>
            {item.recurrence_type === 'recurring' ? '반복' : '일회'}
          </span>
          <span className="tl-item-row__type">
            {TRACK_TYPE_LABELS[item.track_type] ?? item.track_type}
            {item.unit ? ` · ${item.unit}` : ''}
          </span>
          {item.is_completed ? (
            <span className="tl-item-row__completed">완료</span>
          ) : (
            <div className="tl-item-row__actions">
              <button
                className="tl-btn-icon"
                title="수정"
                onClick={() => setItemModal({
                  mode: 'edit',
                  initial: {
                    name: item.name,
                    recurrence_type: item.recurrence_type,
                    track_type: item.track_type,
                    unit: item.unit ?? '',
                    monthly_goal: item.monthly_goal ?? '',
                  },
                  itemId: item.id,
                })}
                disabled={saving}
              >
                수정
              </button>
              <button
                className="tl-btn-icon tl-btn-icon--danger"
                title="삭제"
                onClick={() => handleDeleteItem(item)}
                disabled={saving}
              >
                삭제
              </button>
            </div>
          )}
        </div>
      ))}

      <button
        className="tl-add-item-btn"
        onClick={() => setItemModal({ mode: 'create', initial: {}, itemId: null })}
        disabled={saving}
      >
        + 항목 추가
      </button>

      {itemModal && (
        <ItemModal
          mode={itemModal.mode}
          initial={itemModal.initial}
          onSave={handleSaveItem}
          onClose={() => setItemModal(null)}
          saving={saving}
        />
      )}
    </div>
  )
}

// ─── 주제 카드 ────────────────────────────────────────────────────

function TopicRow({ topic, onEdit, onToggleActive, onDelete, saving }) {
  const [expanded, setExpanded] = useState(false)
  const [innerSaving, setInnerSaving] = useState(false)
  const [toast, setToast] = useState(null)

  function handleToast(message, type) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3000)
  }

  const ytdActual = topic.ytd_actual ?? 0
  const annualGoal = topic.annual_goal?.target_value ?? null
  const pct = annualGoal && annualGoal > 0 ? Math.round((ytdActual / annualGoal) * 100) : null
  const accentColor = topic.color || '#95A5A6'

  return (
    <div
      className={`tl-card${topic.is_active ? '' : ' tl-card--inactive'}`}
      style={{ borderLeftColor: accentColor }}
    >
      {/* 헤더 — 클릭하면 펼침/접힘 */}
      <div
        className="tl-card__header"
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="tl-card__title-row">
          <span className="tl-card__chevron">{expanded ? '▼' : '▶'}</span>
          <span className="tl-color-dot" style={{ background: accentColor }} />
          <span className="tl-card__name">{topic.name}</span>
          <span className="tl-topic-row__type-badge">
            {TRACK_TYPE_LABELS[topic.track_type] ?? topic.track_type}
          </span>
          {!topic.is_active && (
            <span className="tl-topic-row__inactive-badge">종료됨</span>
          )}
          <div className="tl-card__progress">
            {annualGoal !== null ? (
              <span className="tl-topic-row__ytd">
                {ytdActual.toLocaleString()}
                {topic.unit ? ` ${topic.unit}` : ''}
                <span className="tl-topic-row__ytd-sep">/</span>
                {annualGoal.toLocaleString()}
                {topic.unit ? ` ${topic.unit}` : ''}
                <span className="tl-topic-row__pct"> ({pct}%)</span>
              </span>
            ) : (
              <span className="tl-topic-row__ytd tl-topic-row__ytd--no-goal">목표 미설정</span>
            )}
          </div>
        </div>

        {/* 액션 버튼 — 클릭해도 카드 펼침 안 됨 */}
        <div className="tl-card__actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="tl-btn-icon"
            onClick={() => onEdit(topic)}
            disabled={saving || innerSaving}
          >
            수정
          </button>
          <button
            className={`tl-btn-icon ${topic.is_active ? 'tl-btn-icon--warn' : 'tl-btn-icon--success'}`}
            onClick={() => onToggleActive(topic)}
            disabled={saving || innerSaving}
          >
            {topic.is_active ? '종료' : '재활성화'}
          </button>
          <button
            className="tl-btn-icon tl-btn-icon--danger"
            onClick={() => onDelete(topic)}
            disabled={saving || innerSaving}
          >
            삭제
          </button>
        </div>
      </div>

      {/* 세부 항목 */}
      {expanded && (
        <ItemSubList
          topicId={topic.id}
          saving={innerSaving}
          onSavingChange={setInnerSaving}
          onToast={handleToast}
        />
      )}

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  )
}

// ─── 메인 페이지 ──────────────────────────────────────────────────

export default function TopicManage() {
  const [activeTab, setActiveTab] = useState('mine')
  const [showInactive, setShowInactive] = useState(false)
  const [topics, setTopics] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const [topicModal, setTopicModal] = useState(null)

  function showToast(message, type) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchTopics = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getTopics({ scope: activeTab, is_active: showInactive ? 0 : 1 })
      setTopics(data ?? [])
    } catch {
      showToast('주제 목록을 불러오지 못했습니다.', 'error')
    } finally {
      setLoading(false)
    }
  }, [activeTab, showInactive])

  useEffect(() => { fetchTopics() }, [fetchTopics])

  async function handleSaveTopic(payload) {
    setSaving(true)
    try {
      if (topicModal.mode === 'create') {
        await createTopic(payload)
        showToast('주제가 추가되었습니다.', 'success')
      } else {
        await updateTopic(topicModal.topicId, payload)
        showToast('주제가 수정되었습니다.', 'success')
      }
      setTopicModal(null)
      await fetchTopics()
    } catch (err) {
      showToast(err.response?.data?.message || '저장에 실패했습니다.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive(topic) {
    setSaving(true)
    try {
      if (topic.is_active) {
        await deactivateTopic(topic.id)
        showToast('주제를 종료했습니다.', 'success')
      } else {
        await reactivateTopic(topic.id)
        showToast('주제를 재활성화했습니다.', 'success')
      }
      await fetchTopics()
    } catch (err) {
      showToast(err.response?.data?.message || '처리에 실패했습니다.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(topic) {
    if (!window.confirm(`"${topic.name}" 주제를 삭제할까요?`)) return
    setSaving(true)
    try {
      await deleteTopic(topic.id)
      showToast('주제가 삭제되었습니다.', 'success')
      await fetchTopics()
    } catch (err) {
      const code = err.response?.data?.error?.code
      const message = code === 'TOPIC_HAS_LOGS'
        ? '기록이 있는 주제는 삭제할 수 없습니다. 종료 처리를 이용하세요.'
        : err.response?.data?.message || '삭제에 실패했습니다.'
      showToast(message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page">
      {/* 사용 가이드 */}
      <GuideCard />

      {/* 탭 */}
      <div className="asset-filter-tabs">
        <button
          className={`asset-filter-tabs__btn${activeTab === 'mine' ? ' asset-filter-tabs__btn--active' : ''}`}
          onClick={() => setActiveTab('mine')}
        >
          내 주제
        </button>
        <button
          className={`asset-filter-tabs__btn${activeTab === 'all' ? ' asset-filter-tabs__btn--active' : ''}`}
          onClick={() => setActiveTab('all')}
        >
          가구 전체
        </button>
      </div>

      {/* 툴바 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: 'var(--font-size-sm)', cursor: 'pointer', color: 'var(--color-gray-500)' }}>
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          종료된 주제 보기
        </label>
        <button
          className="btn btn--primary"
          style={{ fontSize: 'var(--font-size-sm)', padding: '0.4rem 0.75rem' }}
          onClick={() => setTopicModal({ mode: 'create', initial: {}, topicId: null })}
          disabled={saving}
        >
          + 새 주제
        </button>
      </div>

      {/* 리스트 */}
      {loading ? (
        <div className="page-loading">
          <div className="spinner" />
          <p>불러오는 중...</p>
        </div>
      ) : topics.length === 0 ? (
        <div className="empty-state">
          <p>{showInactive ? '종료된 주제가 없습니다.' : '아직 주제가 없습니다.'}</p>
          {!showInactive && (
            <button
              className="btn btn--primary"
              onClick={() => setTopicModal({ mode: 'create', initial: {}, topicId: null })}
            >
              첫 주제 만들기
            </button>
          )}
        </div>
      ) : (
        <div className="tl-list">
          {topics.map((topic) => (
            <TopicRow
              key={topic.id}
              topic={topic}
              onEdit={(t) => setTopicModal({
                mode: 'edit',
                initial: {
                  name: t.name,
                  track_type: t.track_type,
                  unit: t.unit ?? '',
                  color: t.color ?? '#3498DB',
                  start_date: t.start_date ?? '',
                  annual_goal: t.annual_goal?.target_value ?? '',
                },
                topicId: t.id,
              })}
              onToggleActive={handleToggleActive}
              onDelete={handleDelete}
              saving={saving}
            />
          ))}
        </div>
      )}

      {topicModal && (
        <TopicModal
          mode={topicModal.mode}
          initial={topicModal.initial}
          onSave={handleSaveTopic}
          onClose={() => setTopicModal(null)}
          saving={saving}
        />
      )}

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  )
}
