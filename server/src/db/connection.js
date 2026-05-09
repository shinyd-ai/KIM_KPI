'use strict';

/**
 * DB 연결 모듈 - 통합 async 인터페이스
 *
 * 개발 (NODE_ENV !== 'production'): node:sqlite (Node.js 22.5+ 내장)
 * 프로덕션 (NODE_ENV === 'production'): PostgreSQL (pg)
 *
 * 내보내는 함수 (모두 async):
 *   dbGet(sql, params?)         — 단일 행 조회, 없으면 null
 *   dbAll(sql, params?)         — 다중 행 조회, 항상 배열
 *   dbRun(sql, params?)         — INSERT/UPDATE/DELETE
 *   dbExec(sql)                 — 여러 문장 실행 (트랜잭션용)
 *   dbTransaction(fn)           — fn({ get, all, run, exec }) 트랜잭션
 *
 * SQL 플레이스홀더: 항상 ? 사용 (PostgreSQL에서는 자동으로 $1, $2... 변환)
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const dbType = NODE_ENV === 'production' ? 'pg' : 'sqlite';

let _pool = null;
let _sqlite = null;

// ── PostgreSQL Pool ──────────────────────────────────────────
function getPool() {
  if (!_pool) {
    const { Pool } = require('pg');
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
  }
  return _pool;
}

// ── SQLite Instance ──────────────────────────────────────────
function getSqlite() {
  if (!_sqlite) {
    const { DatabaseSync } = require('node:sqlite');
    const fs = require('fs');
    const dbDir = path.resolve(__dirname, '../../db');
    if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
    _sqlite = new DatabaseSync(path.resolve(dbDir, 'kpi.sqlite'));
    _sqlite.exec('PRAGMA journal_mode=WAL');
    _sqlite.exec('PRAGMA foreign_keys=ON');
  }
  return _sqlite;
}

// ── 유틸 ────────────────────────────────────────────────────
// ? → $1, $2, ... 변환 (PostgreSQL 파라미터 형식)
function toPgParams(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

// PostgreSQL bigint (COUNT 등) → JavaScript number 변환
function pgCoerce(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === 'string' && /^\d+$/.test(v) ? parseInt(v, 10) : v;
  }
  return out;
}

// ── 공개 async 인터페이스 ────────────────────────────────────
async function dbGet(sql, params = []) {
  if (dbType === 'pg') {
    const { rows } = await getPool().query(toPgParams(sql), params);
    return pgCoerce(rows[0] ?? null);
  }
  return getSqlite().prepare(sql).get(...params) ?? null;
}

async function dbAll(sql, params = []) {
  if (dbType === 'pg') {
    const { rows } = await getPool().query(toPgParams(sql), params);
    return rows.map(pgCoerce);
  }
  return getSqlite().prepare(sql).all(...params);
}

async function dbRun(sql, params = []) {
  if (dbType === 'pg') {
    await getPool().query(toPgParams(sql), params);
  } else {
    getSqlite().prepare(sql).run(...params);
  }
}

async function dbExec(sql) {
  if (dbType === 'pg') {
    await getPool().query(sql);
  } else {
    getSqlite().exec(sql);
  }
}

/**
 * 트랜잭션 헬퍼
 * @param {function} fn - async fn({ get, all, run, exec }) → any
 * @returns {Promise<any>}
 */
async function dbTransaction(fn) {
  if (dbType === 'pg') {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn({
        get: async (sql, params = []) => {
          const { rows } = await client.query(toPgParams(sql), params);
          return pgCoerce(rows[0] ?? null);
        },
        all: async (sql, params = []) => {
          const { rows } = await client.query(toPgParams(sql), params);
          return rows.map(pgCoerce);
        },
        run: async (sql, params = []) => {
          await client.query(toPgParams(sql), params);
        },
        exec: async (sql) => {
          await client.query(sql);
        },
      });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } else {
    const db = getSqlite();
    db.exec('BEGIN');
    try {
      const result = await fn({
        get: (sql, params = []) => db.prepare(sql).get(...params) ?? null,
        all: (sql, params = []) => db.prepare(sql).all(...params),
        run: (sql, params = []) => db.prepare(sql).run(...params),
        exec: (sql) => db.exec(sql),
      });
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

module.exports = { dbGet, dbAll, dbRun, dbExec, dbTransaction, dbType };
