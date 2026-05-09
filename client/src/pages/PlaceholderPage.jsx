// pages/PlaceholderPage.jsx
// 역할: 추후 구현될 페이지들의 임시 플레이스홀더
// Props: title (페이지 제목)

export default function PlaceholderPage({ title }) {
  return (
    <div className="page">
      <section className="card">
        <h2 className="card__title">{title}</h2>
        <div className="empty-state">
          <p>이 화면은 준비 중입니다.</p>
        </div>
      </section>
    </div>
  )
}
