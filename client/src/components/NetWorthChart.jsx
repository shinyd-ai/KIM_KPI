// components/NetWorthChart.jsx
// 역할: 분기별 순자산 추이 꺾은선 그래프 (Recharts 기반)
// Props:
//   data: Array<{ snapshot_date: string, net_worth: number }> - 스냅샷 목록
//   annualTarget: number - 연간 목표 금액 (목표 궤도선 계산용)
// 상태: 없음 (순수 표시 컴포넌트)

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'

// 날짜를 분기 라벨로 변환 (예: "2026-03-31" → "Q1'26")
function toQuarterLabel(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  const year = date.getFullYear().toString().slice(2)
  const month = date.getMonth() + 1
  const quarter = Math.ceil(month / 3)
  return `Q${quarter}'${year}`
}

// 원 단위 금액을 억/만 단위로 축약 (예: 320000000 → "3.2억")
function formatAxisKRW(value) {
  if (value >= 100000000) {
    return `${(value / 100000000).toFixed(1)}억`
  }
  if (value >= 10000) {
    return `${Math.round(value / 10000)}만`
  }
  return `${value}`
}

// 툴팁 커스텀
function CustomTooltip({ active, payload, label }) {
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

export default function NetWorthChart({ data = [], annualTarget }) {
  if (!data || data.length === 0) {
    return (
      <div className="chart-empty">
        <p>아직 자산 정보가 없습니다.</p>
        <p>자산 관리에서 입력하세요.</p>
      </div>
    )
  }

  // 연간 목표를 분기별로 균등 배분하여 목표 궤도선 값 계산
  const chartData = data.map((snapshot) => {
    const date = new Date(snapshot.snapshot_date)
    const month = date.getMonth() + 1
    const quarterOfYear = Math.ceil(month / 3)
    const targetAtQuarter = annualTarget ? (annualTarget / 4) * quarterOfYear : null

    return {
      label: toQuarterLabel(snapshot.snapshot_date),
      net_worth: snapshot.net_worth,
      target: targetAtQuarter,
    }
  })

  return (
    <ResponsiveContainer width="100%" height={220}>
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
        <Tooltip content={<CustomTooltip />} />
        <Legend
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12 }}
        />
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
  )
}
