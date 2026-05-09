# 순자산 100억 KPI 웹앱

## 프로젝트 목표

부부가 함께 "순자산 100억" 달성을 위한 일간 행동과 자산 성장을 추적하는 웹앱을 개발한다.

## 핵심 설계 원칙

### 선행 지표 vs 후행 지표

돈은 올바른 행동이 쌓인 결과다. 매일 관리할 것은 행동이지, 금액이 아니다.

| 층위 | 지표 유형 | 추적 내용 |
|---|---|---|
| 일간 / 주간 | 선행 지표 (행동) | 오늘 수익 창출 행동을 했나? |
| 월간 | 중간 지표 (수입) | 행동이 수입으로 전환됐나? |
| 분기 / 반기 / 연간 | 후행 지표 (순자산) | 자산이 목표 궤도 위에 있나? |

### 수입 트랙 (5개)

| 트랙 | 성격 | 일간 추적 방식 |
|---|---|---|
| 직장 | 안정 소득 + 강의 소재 | 업무에서 배운 것, 강의 소재 메모 |
| 강의 | 능동적 사이드 소득 | 콘텐츠 제작, 수강생 관리 여부 |
| 프로그램 개발 | 미래 수익 | 오늘 진행한 것, 막힌 것 |
| 에어비앤비 | 수동적 소득 | 예약/이슈 체크 |
| 부동산·주식 | 투자 자산 | 시장 공부, 포트폴리오 확인 |

## 기술 스택

- Frontend: React
- Backend: Node.js (Express)
- Database: PostgreSQL (로컬 개발은 SQLite)
- Auth: JWT
- Deploy: Vercel (frontend) + Railway 또는 Render (backend)

## 핵심 화면 (5개)

1. **대시보드**: 순자산 추이 그래프, 오늘 체크인 현황, 목표 달성률
2. **오늘 체크인**: 트랙별 체크박스 + 한 줄 메모 (5개 트랙)
3. **주간·월간 기록**: 주간 행동 요약 텍스트, 월별 트랙 수입 금액 입력
4. **자산 관리**: 분기/반기/연간 순자산 입력, 목표 대비 달성률
5. **목표 설정**: 연간 → 반기 → 분기 → 월 → 주 → 일 목표 계층 설정

## 데이터 구조

```
Users          → 부부 2개 계정, 공유 가구(household) ID
Goals          → 층위(annual/halfyear/quarterly/monthly/weekly/daily)
                 + 유형(amount/action) + 목표값
DailyLogs      → 날짜 + 트랙 + 완료 여부 + 메모
MonthlyIncome  → 연월 + 트랙별 수입 금액
NetWorth       → 날짜 + 자산 총액 + 부채 총액 + 순자산
```

## Agent 팀

| Agent | 파일 | 역할 |
|---|---|---|
| ProductDesigner | `.claude/agents/product-designer.md` | 기능 명세, 화면 구성, 데이터 모델 |
| BackendDev | `.claude/agents/backend-dev.md` | Node.js API, DB 스키마, 인증 |
| FrontendDev | `.claude/agents/frontend-dev.md` | React 화면, 컴포넌트, API 연동 |
| ReviewTester | `.claude/agents/review-tester.md` | 기능 검증, 코드 리뷰, 배포 확인 |

## Skill 팀

| Skill | 파일 | 사용 시점 |
|---|---|---|
| kpi-webapp-orchestrator | `.claude/skills/kpi-webapp-orchestrator/SKILL.md` | 전체 개발 흐름 시작 시 |
| feature-spec | `.claude/skills/feature-spec/SKILL.md` | 새 기능 개발 전 |
| api-design | `.claude/skills/api-design/SKILL.md` | 백엔드 개발 시 |
| react-component | `.claude/skills/react-component/SKILL.md` | 프론트엔드 개발 시 |
| code-review | `.claude/skills/code-review/SKILL.md` | 기능 완성 후 검토 시 |

## 시작하는 방법

### 전체 흐름으로 시작할 때 (Orchestrator)

```
/kpi-webapp-orchestrator 체크인 화면을 만들어줘
```

### 특정 Agent를 직접 호출할 때

```
product-designer subagent를 사용해서 목표 설정 화면 명세를 작성해줘
backend-dev subagent를 사용해서 DailyLog API를 만들어줘
frontend-dev subagent를 사용해서 대시보드 컴포넌트를 구현해줘
review-tester subagent를 사용해서 체크인 기능 전체를 검증해줘
```
