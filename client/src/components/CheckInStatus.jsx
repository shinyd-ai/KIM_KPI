// components/CheckInStatus.jsx
// 역할: 대시보드 오늘 실적 현황 카드 (주제별 완료 건수)
// Props:
//   myLogs: Array (getDailyTopicLogs의 my_logs)
//   spouseSummary: Array (사용 안 함, 향후 확장용)
//   date: string (YYYY-MM-DD)

import { useNavigate } from 'react-router-dom'

function formatDate(dateStr) {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const days = ['일', '월', '화', '수', '목', '금', '토']
  return `${dateStr} (${days[date.getDay()]})`
}

// 주제별 완료/전체 건수 계산
function getTopicCount(topicLog) {
  if (topicLog.has_items) {
    const activeItems = (topicLog.items ?? []).filter(
      (i) => !(i.recurrence_type === 'one_time' && i.is_completed)
    )
    const done = activeItems.filter((i) => (i.value ?? 0) > 0).length
    return { done, total: activeItems.length }
  }
  // 세부항목 없는 주제
  const done = (topicLog.value ?? 0) > 0 ? 1 : 0
  return { done, total: 1 }
}

export default function CheckInStatus({ myLogs, date }) {
  const navigate = useNavigate()

  const totalDone = myLogs.reduce((sum, t) => sum + getTopicCount(t).done, 0)
  const totalAll  = myLogs.reduce((sum, t) => sum + getTopicCount(t).total, 0)

  return (
    <section className="card">
      <div className="card__header">
        <h2 className="card__title">오늘 실적 현황</h2>
        <span className="card__subtitle">{formatDate(date)}</span>
      </div>

      {myLogs.length === 0 ? (
        <p className="empty-text">등록된 주제가 없습니다.</p>
      ) : (
        <>
          <div className="ci-list">
            {myLogs.map((topicLog) => {
              const { done, total } = getTopicCount(topicLog)
              const allDone = done === total
              return (
                <div key={topicLog.topic_id} className="ci-row">
                  <span
                    className="ci-dot"
                    style={{ background: topicLog.color || '#95A5A6' }}
                  />
                  <span className="ci-name">{topicLog.topic_name}</span>
                  <span className={`ci-count${allDone ? ' ci-count--done' : ''}`}>
                    {done}/{total}
                  </span>
                </div>
              )
            })}
          </div>

          <div className="ci-total">
            전체&nbsp;
            <strong style={{ color: totalDone === totalAll ? 'var(--color-success)' : 'var(--color-primary)' }}>
              {totalDone}/{totalAll}
            </strong>
            &nbsp;완료
          </div>
        </>
      )}

      <button
        className="btn btn--secondary btn--full"
        onClick={() => navigate('/daily')}
        style={{ marginTop: '0.75rem' }}
      >
        오늘 실적 입력하러 가기 &rarr;
      </button>
    </section>
  )
}
