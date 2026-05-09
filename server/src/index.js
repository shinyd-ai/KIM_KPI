'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const express = require('express');
const cors = require('cors');

const authRouter = require('./routes/auth');
const netWorthRouter = require('./routes/net-worth');
const dailyLogsRouter = require('./routes/daily-logs');
const dashboardRouter = require('./routes/dashboard');
const weeklyReviewRouter = require('./routes/weekly-review');
const monthlyIncomeRouter = require('./routes/monthly-income');
const goalsRouter = require('./routes/goals');
const topicsRouter = require('./routes/topics');
const topicItemsRouter = require('./routes/topic-items');
const topicLogsRouter = require('./routes/topic-logs');
const topicIncomeRouter = require('./routes/topic-income');
const topicSummaryRouter = require('./routes/topic-summary');

const app = express();
const PORT = process.env.PORT || 3001;

// ────────────────────────────────────────────────────────────
// 미들웨어
// ────────────────────────────────────────────────────────────
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// ────────────────────────────────────────────────────────────
// 헬스체크
// ────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ────────────────────────────────────────────────────────────
// API 라우트
// ────────────────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/net-worth', netWorthRouter);
app.use('/api/daily-logs', dailyLogsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/weekly-review', weeklyReviewRouter);
app.use('/api/monthly-income', monthlyIncomeRouter);
app.use('/api/goals', goalsRouter);
app.use('/api/topics', topicsRouter);
app.use('/api/topic-logs', topicLogsRouter);
app.use('/api/topic-income', topicIncomeRouter);
app.use('/api/summary', topicSummaryRouter);

// ────────────────────────────────────────────────────────────
// 404 처리
// ────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    data: null,
    error: {
      code: 'NOT_FOUND',
      message: `${req.method} ${req.path} 경로를 찾을 수 없습니다.`,
    },
  });
});

// ────────────────────────────────────────────────────────────
// 전역 에러 핸들러
// ────────────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[Unhandled Error]', err);
  res.status(500).json({
    success: false,
    data: null,
    error: {
      code: 'INTERNAL_ERROR',
      message: '서버 내부 오류가 발생했습니다.',
    },
  });
});

// ────────────────────────────────────────────────────────────
// 서버 시작
// ────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[KPI Server] 포트 ${PORT}에서 실행 중 (NODE_ENV=${process.env.NODE_ENV || 'development'})`);
});

module.exports = app;
