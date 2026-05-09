'use strict';

const jwt = require('jsonwebtoken');
const { sendError } = require('../utils/response');

/**
 * JWT 인증 미들웨어
 *
 * Authorization: Bearer {accessToken} 헤더에서 토큰을 추출하고 검증한다.
 *
 * 검증 성공 시 req.user에 아래 객체를 주입한다.
 *   { userId, householdId, name, role }
 *
 * 검증 실패 시 401을 반환한다.
 *
 * JWT 페이로드 구조:
 *   { userId, householdId, name, role, iat, exp }
 */
function authMiddleware(req, res, next) {
  const authHeader = req.headers['authorization'];

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(
      res,
      401,
      'UNAUTHORIZED',
      '인증 토큰이 없습니다. Authorization 헤더를 확인하세요.'
    );
  }

  const token = authHeader.slice(7); // "Bearer " 이후 부분

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);

    // camelCase 키로 통일
    req.user = {
      userId: payload.userId,
      householdId: payload.householdId,
      name: payload.name,
      role: payload.role,
    };

    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return sendError(
        res,
        401,
        'TOKEN_EXPIRED',
        '인증 토큰이 만료되었습니다. 토큰을 갱신하거나 다시 로그인하세요.'
      );
    }

    return sendError(res, 401, 'INVALID_TOKEN', '유효하지 않은 인증 토큰입니다.');
  }
}

module.exports = authMiddleware;
