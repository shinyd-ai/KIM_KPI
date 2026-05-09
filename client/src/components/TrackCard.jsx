// components/TrackCard.jsx
// 역할: 체크인 화면에서 트랙 1개를 나타내는 카드 (체크박스 + 힌트 + 메모)
// Props:
//   track: { id: string, label: string, hint: string }
//   isDone: boolean
//   memo: string
//   onChange: ({ isDone, memo }) => void
//   disabled: boolean (선택, 기본 false)

const MAX_MEMO_LENGTH = 200

export const TRACKS = [
  { id: 'job',     label: '직장',         hint: '업무에서 배운 것, 강의 소재 메모' },
  { id: 'lecture', label: '강의',         hint: '콘텐츠 제작, 수강생 관리' },
  { id: 'dev',     label: '프로그램 개발', hint: '오늘 진행한 것, 막힌 것' },
  { id: 'airbnb',  label: '에어비앤비',   hint: '예약/이슈 체크' },
  { id: 'invest',  label: '부동산·주식',  hint: '시장 공부, 포트폴리오 확인' },
]

export default function TrackCard({ track, isDone, memo, onChange, disabled = false }) {
  function handleCheckChange(e) {
    onChange({ isDone: e.target.checked, memo })
  }

  function handleMemoChange(e) {
    const value = e.target.value.slice(0, MAX_MEMO_LENGTH)
    onChange({ isDone, memo: value })
  }

  return (
    <div className={`track-card${isDone ? ' track-card--done' : ''}${disabled ? ' track-card--disabled' : ''}`}>
      <label className="track-card__header">
        <input
          type="checkbox"
          className="track-card__checkbox"
          checked={isDone}
          onChange={handleCheckChange}
          disabled={disabled}
          aria-label={`${track.label} 완료 체크`}
        />
        <span className="track-card__label">{track.label}</span>
      </label>

      <p className="track-card__hint">{track.hint}</p>

      <div className="track-card__memo-wrap">
        <textarea
          className="track-card__memo"
          value={memo}
          onChange={handleMemoChange}
          placeholder="오늘 한 일을 간단히 메모하세요"
          maxLength={MAX_MEMO_LENGTH}
          disabled={disabled}
          rows={2}
          aria-label={`${track.label} 메모`}
        />
        <span
          className={`track-card__char-count${memo.length >= MAX_MEMO_LENGTH ? ' track-card__char-count--max' : ''}`}
        >
          {memo.length}/{MAX_MEMO_LENGTH}
        </span>
      </div>
    </div>
  )
}
