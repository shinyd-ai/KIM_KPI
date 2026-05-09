'use strict';

/**
 * 마이그레이션 실행 스크립트
 * 실행: node src/db/migrate.js
 *
 * SQLite (개발):    src/migrations/*.sql 파일을 순서대로 실행
 * PostgreSQL (배포): src/migrations_pg/*.sql 파일을 순서대로 실행
 */

const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const dbType = NODE_ENV === 'production' ? 'pg' : 'sqlite';

// ── SQLite 마이그레이션 (동기) ───────────────────────────────
function runSqliteMigrations() {
  const { DatabaseSync } = require('node:sqlite');
  const dbDir = path.resolve(__dirname, '../../db');
  if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

  const db = new DatabaseSync(path.resolve(dbDir, 'kpi.sqlite'));
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA foreign_keys=ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      filename   TEXT UNIQUE NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  const applied = new Set(
    db.prepare('SELECT filename FROM schema_migrations ORDER BY filename').all().map((r) => r.filename)
  );

  const migrationsDir = path.resolve(__dirname, '../migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

  let count = 0;
  for (const filename of files) {
    if (applied.has(filename)) {
      console.log(`[SKIP] ${filename}`);
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8');
    console.log(`[RUN ] ${filename}`);
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (filename) VALUES (?)').run(filename);
      db.exec('COMMIT');
      console.log(`[DONE] ${filename}`);
      count++;
    } catch (err) {
      db.exec('ROLLBACK');
      console.error(`[FAIL] ${filename}:`, err.message);
      throw err;
    }
  }

  if (count === 0) {
    console.log('모든 마이그레이션이 이미 적용되어 있습니다.');
  } else {
    console.log(`\n마이그레이션 완료: ${count}개 파일 적용`);
  }
}

// ── PostgreSQL 마이그레이션 (비동기) ────────────────────────
async function runPgMigrations() {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });

  // schema_migrations 테이블 생성
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id          SERIAL PRIMARY KEY,
      filename    TEXT UNIQUE NOT NULL,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const { rows } = await pool.query('SELECT filename FROM schema_migrations ORDER BY filename');
  const applied = new Set(rows.map((r) => r.filename));

  const migrationsDir = path.resolve(__dirname, '../migrations_pg');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

  let count = 0;
  for (const filename of files) {
    if (applied.has(filename)) {
      console.log(`[SKIP] ${filename}`);
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8');
    console.log(`[RUN ] ${filename}`);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
      await client.query('COMMIT');
      console.log(`[DONE] ${filename}`);
      count++;
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`[FAIL] ${filename}:`, err.message);
      throw err;
    } finally {
      client.release();
    }
  }

  await pool.end();

  if (count === 0) {
    console.log('All migrations already applied.');
  } else {
    console.log(`\nMigrations complete: ${count} file(s) applied`);
  }
}

// ── 실행 ────────────────────────────────────────────────────
if (dbType === 'pg') {
  runPgMigrations().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
} else {
  runSqliteMigrations();
}
