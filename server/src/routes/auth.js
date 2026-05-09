'use strict';

/**
 * 인증 라우트
 *
 * POST /api/auth/register  — 회원가입 (가구 생성 또는 기존 가구 참여)
 * POST /api/auth/login     — 로그인, Access/Refresh Token 발급
 * POST /api/auth/refresh   — Refresh Token으로 Access Token 갱신
 * GET  /api/auth/me        — 현재 사용자 정보 조회 (JWT 필요)
 *
 * JWT 페이로드: { userId, householdId, name, role }
 * Access Token 만료:  1시간
 * Refresh Token 만료: 30일
 *
 * Refresh Token은 SHA-256 해시 후 DB에 저장한다.
 * (bcrypt는 토큰처럼 긴 무작위 문자열에 적합하지 않으므로 crypto.createHash 사용)
 */

const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { dbGet, dbAll, dbRun } = require('../db/connection');
const authMiddleware = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');

const router = express.Router();

// ────────────────────────────────────────────────────────────
// 상수
// ────────────────────────────────────────────────────────────
const SALT_ROUNDS = 10;
const ACCESS_TOKEN_EXPIRES_IN = '1h';
const REFRESH_TOKEN_EXPIRES_IN = '30d';
const REFRESH_TOKEN_EXPIRES_MS = 30 * 24 * 60 * 60 * 1000; // 30일 (ms)

// ────────────────────────────────────────────────────────────
// 유틸: JWT 발급
// ────────────────────────────────────────────────────────────
/**
 * Access Token 발급
 * @param {{ id: string, household_id: string, name: string, role: string }} user
 * @returns {string}
 */
function signAccessToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      householdId: user.household_id,
      name: user.name,
      role: user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
  );
}

/**
 * Refresh Token 발급 및 DB 저장
 * 반환 값: 클라이언트에 전달할 평문 refresh token (UUID 기반)
 * @param {{ id: string }} user
 * @returns {Promise<string>} 평문 refreshToken
 */
async function issueRefreshToken(user) {
  // 1. 평문 토큰 생성 (128비트 무작위 hex)
  const rawToken = uuidv4().replace(/-/g, '') + uuidv4().replace(/-/g, '');

  // 2. SHA-256 해시 후 DB 저장 (평문은 저장하지 않음)
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const tokenId = uuidv4();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRES_MS).toISOString();

  await dbRun(
    'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [tokenId, user.id, tokenHash, expiresAt]
  );

  return rawToken;
}

/**
 * Refresh Token 검증 및 사용자 반환
 * @param {string} rawToken - 클라이언트가 보낸 평문 refresh token
 * @returns {Promise<object|null>}
 */
async function verifyRefreshToken(rawToken) {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const record = await dbGet(
    `SELECT rt.*, u.id as user_id_ref, u.household_id, u.email, u.name, u.role
     FROM refresh_tokens rt
     JOIN users u ON rt.user_id = u.id
     WHERE rt.token_hash = ? AND rt.revoked = 0`,
    [tokenHash]
  );

  if (!record) return null;

  // 만료 확인
  if (new Date(record.expires_at) < new Date()) {
    // 만료된 토큰 폐기
    await dbRun('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?', [tokenHash]);
    return null;
  }

  return record;
}

// ────────────────────────────────────────────────────────────
// 유틸: 사용자 안전 객체 (password_hash 제외)
// ────────────────────────────────────────────────────────────
function safeUser(user) {
  return {
    id: user.id,
    householdId: user.household_id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.created_at,
  };
}

// ────────────────────────────────────────────────────────────
// POST /api/auth/register
// ────────────────────────────────────────────────────────────
/**
 * 회원가입
 *
 * inviteCode 없음 → 새 household 생성 (최초 가입자 = admin)
 * inviteCode 있음 → 기존 household UUID로 참여 (두 번째 멤버 = member)
 *
 * 요청 Body:
 *   { email, password, name, inviteCode? }
 *
 * 응답 201:
 *   { user: { id, householdId, email, name, role }, accessToken, refreshToken }
 *
 * 에러:
 *   400 MISSING_FIELDS        — email, password, name 누락
 *   400 INVALID_EMAIL         — 이메일 형식 오류
 *   400 WEAK_PASSWORD         — 비밀번호 6자 미만
 *   404 HOUSEHOLD_NOT_FOUND   — inviteCode에 해당하는 가구 없음
 *   409 EMAIL_CONFLICT        — 이미 사용 중인 이메일
 *   409 HOUSEHOLD_FULL        — 가구 정원(2명) 초과
 */
router.post('/register', async (req, res) => {
  const { name, email, password, inviteCode } = req.body;

  // 1. 필수 필드 검증
  if (!name || !email || !password) {
    return sendError(res, 400, 'MISSING_FIELDS', 'name, email, password는 필수 항목입니다.');
  }

  // 2. 이메일 형식 검증
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return sendError(res, 400, 'INVALID_EMAIL', '올바른 이메일 형식이 아닙니다.');
  }

  // 3. 비밀번호 최소 길이 검증
  if (password.length < 6) {
    return sendError(res, 400, 'WEAK_PASSWORD', '비밀번호는 최소 6자 이상이어야 합니다.');
  }

  try {
    // 4. 이메일 중복 확인
    const existingUser = await dbGet('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
    if (existingUser) {
      return sendError(res, 409, 'EMAIL_CONFLICT', '이미 사용 중인 이메일입니다.');
    }

    // 5. 가구 결정: inviteCode로 기존 가구 참여 또는 새 가구 생성
    //    inviteCode는 두 가지 형식을 지원한다.
    //    a) JWT 형식 (GET /api/auth/invite 발급): payload.householdId 추출
    //    b) UUID 직접 형식 (레거시): household UUID 그대로 사용
    let householdId;
    let role = 'member';

    if (inviteCode) {
      let resolvedHouseholdId;

      // JWT 형식 판별 (dot이 2개 포함된 문자열 = JWT)
      if (inviteCode.split('.').length === 3) {
        try {
          const payload = jwt.verify(inviteCode, process.env.JWT_SECRET);
          if (payload.type !== 'invite' || !payload.householdId) {
            return sendError(res, 400, 'INVALID_INVITE_CODE', '유효하지 않은 초대 코드 형식입니다.');
          }
          resolvedHouseholdId = payload.householdId;
        } catch (jwtErr) {
          if (jwtErr.name === 'TokenExpiredError') {
            return sendError(res, 400, 'INVITE_CODE_EXPIRED', '초대 코드가 만료되었습니다. 새 초대 코드를 요청하세요.');
          }
          return sendError(res, 400, 'INVALID_INVITE_CODE', '유효하지 않은 초대 코드입니다.');
        }
      } else {
        // UUID 직접 형식 (레거시 지원)
        resolvedHouseholdId = inviteCode;
      }

      const household = await dbGet('SELECT id FROM households WHERE id = ?', [resolvedHouseholdId]);

      if (!household) {
        return sendError(res, 404, 'HOUSEHOLD_NOT_FOUND', '유효하지 않은 초대 코드입니다.');
      }

      // 가구 인원 제한 확인 (부부 2인)
      const memberCount = await dbGet(
        'SELECT COUNT(*) as count FROM users WHERE household_id = ?',
        [household.id]
      );

      if (memberCount.count >= 2) {
        return sendError(res, 409, 'HOUSEHOLD_FULL', '해당 가구는 이미 2명의 구성원이 있습니다.');
      }

      householdId = household.id;
    } else {
      // 새 가구 생성 (첫 번째 등록자 = admin)
      householdId = uuidv4();
      role = 'admin';

      await dbRun('INSERT INTO households (id, name, code) VALUES (?, ?, ?)', [
        householdId,
        `${name}의 가족`,
        householdId, // code 컬럼 호환: UUID 자체를 초대 코드로 사용
      ]);
    }

    // 6. 비밀번호 해싱 및 사용자 생성
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const userId = uuidv4();

    await dbRun(
      'INSERT INTO users (id, household_id, email, password_hash, name, role) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, householdId, email.toLowerCase(), passwordHash, name, role]
    );

    const newUser = await dbGet('SELECT * FROM users WHERE id = ?', [userId]);

    // 7. 토큰 발급
    const accessToken = signAccessToken(newUser);
    const refreshToken = await issueRefreshToken(newUser);

    return sendSuccess(
      res,
      {
        user: safeUser(newUser),
        accessToken,
        refreshToken,
      },
      201
    );
  } catch (err) {
    console.error('[POST /api/auth/register] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/auth/login
// ────────────────────────────────────────────────────────────
/**
 * 로그인
 *
 * 요청 Body:
 *   { email, password }
 *
 * 응답 200:
 *   { user: { id, householdId, email, name, role }, accessToken, refreshToken }
 *
 * 에러:
 *   400 MISSING_FIELDS   — email, password 누락
 *   401 INVALID_PASSWORD — 비밀번호 불일치
 *   404 USER_NOT_FOUND   — 등록되지 않은 이메일
 */
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return sendError(res, 400, 'MISSING_FIELDS', 'email과 password는 필수 항목입니다.');
  }

  try {
    const user = await dbGet('SELECT * FROM users WHERE email = ?', [email.toLowerCase()]);

    if (!user) {
      return sendError(res, 404, 'USER_NOT_FOUND', '등록되지 않은 이메일입니다.');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return sendError(res, 401, 'INVALID_PASSWORD', '비밀번호가 올바르지 않습니다.');
    }

    const accessToken = signAccessToken(user);
    const refreshToken = await issueRefreshToken(user);

    return sendSuccess(res, {
      user: safeUser(user),
      accessToken,
      refreshToken,
    });
  } catch (err) {
    console.error('[POST /api/auth/login] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// POST /api/auth/refresh
// ────────────────────────────────────────────────────────────
/**
 * Refresh Token으로 Access Token 갱신
 *
 * 요청 Body:
 *   { refreshToken }
 *
 * 응답 200:
 *   { accessToken, refreshToken }
 *
 * 보안 정책: Refresh Token Rotation — 기존 토큰 폐기 후 새 토큰 발급
 *
 * 에러:
 *   400 MISSING_FIELDS     — refreshToken 누락
 *   401 INVALID_TOKEN      — 존재하지 않거나 이미 폐기된 토큰
 *   401 TOKEN_EXPIRED      — 만료된 refresh token
 */
router.post('/refresh', async (req, res) => {
  const { refreshToken: rawToken } = req.body;

  if (!rawToken) {
    return sendError(res, 400, 'MISSING_FIELDS', 'refreshToken은 필수 항목입니다.');
  }

  try {
    const record = await verifyRefreshToken(rawToken);

    if (!record) {
      return sendError(res, 401, 'INVALID_TOKEN', '유효하지 않거나 만료된 Refresh Token입니다.');
    }

    // Refresh Token Rotation: 기존 토큰 폐기
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await dbRun('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?', [tokenHash]);

    // 사용자 정보 재조회 (최신 정보 반영)
    const user = await dbGet('SELECT * FROM users WHERE id = ?', [record.user_id]);

    if (!user) {
      return sendError(res, 401, 'INVALID_TOKEN', '사용자를 찾을 수 없습니다.');
    }

    // 새 토큰 발급
    const newAccessToken = signAccessToken(user);
    const newRefreshToken = await issueRefreshToken(user);

    return sendSuccess(res, {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    });
  } catch (err) {
    console.error('[POST /api/auth/refresh] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/auth/invite  (JWT 필요)
// ────────────────────────────────────────────────────────────
/**
 * 초대 코드 발급
 *
 * 로그인한 사용자의 household_id를 payload로 담은 별도 JWT를 생성한다.
 * 이 토큰 자체가 초대 코드이며 24시간 유효하다.
 *
 * 헤더: Authorization: Bearer {accessToken}
 *
 * 응답 200:
 *   { inviteCode: string }  — 24시간 유효한 JWT 기반 초대 코드
 *
 * 에러:
 *   401 UNAUTHORIZED   — 토큰 없음 또는 만료
 *   404 USER_NOT_FOUND — 사용자 없음 (탈퇴 등)
 *   409 HOUSEHOLD_FULL — 가구 정원(2명) 초과 (초대 불필요 상태)
 */
router.get('/invite', authMiddleware, async (req, res) => {
  try {
    // 현재 가구 인원 확인: 이미 2명이면 초대 불필요
    const memberCount = await dbGet(
      'SELECT COUNT(*) as count FROM users WHERE household_id = ?',
      [req.user.householdId]
    );

    if (memberCount.count >= 2) {
      return sendError(
        res,
        409,
        'HOUSEHOLD_FULL',
        '해당 가구는 이미 2명의 구성원이 있어 초대 코드를 발급할 수 없습니다.'
      );
    }

    // household_id를 payload에 담은 24시간 유효 JWT 생성
    const inviteCode = jwt.sign(
      { householdId: req.user.householdId, type: 'invite' },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    return sendSuccess(res, { inviteCode });
  } catch (err) {
    console.error('[GET /api/auth/invite] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

// ────────────────────────────────────────────────────────────
// GET /api/auth/me  (JWT 필요)
// ────────────────────────────────────────────────────────────
/**
 * 현재 사용자 정보 조회
 *
 * 헤더: Authorization: Bearer {accessToken}
 *
 * 응답 200:
 *   { user: { id, householdId, email, name, role, createdAt, household } }
 *
 * 에러:
 *   401 UNAUTHORIZED   — 토큰 없음
 *   401 TOKEN_EXPIRED  — 토큰 만료
 *   401 INVALID_TOKEN  — 유효하지 않은 토큰
 *   404 USER_NOT_FOUND — 사용자 없음 (탈퇴 등)
 */
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await dbGet('SELECT * FROM users WHERE id = ?', [req.user.userId]);

    if (!user) {
      return sendError(res, 404, 'USER_NOT_FOUND', '사용자를 찾을 수 없습니다.');
    }

    // 가구 정보 (초대 UUID 포함) 함께 반환
    const household = await dbGet(
      'SELECT id, name, created_at FROM households WHERE id = ?',
      [user.household_id]
    );

    return sendSuccess(res, {
      user: {
        ...safeUser(user),
        household: household
          ? {
              id: household.id,
              name: household.name,
              inviteCode: household.id, // household UUID가 곧 초대 코드
              createdAt: household.created_at,
            }
          : null,
      },
    });
  } catch (err) {
    console.error('[GET /api/auth/me] Error:', err);
    return sendError(res, 500, 'INTERNAL_ERROR', '서버 오류가 발생했습니다.');
  }
});

module.exports = router;
