'use strict';

/**
 * 공통 응답 헬퍼
 *
 * 모든 API 응답은 아래 구조를 따른다.
 *
 * 성공: { "success": true,  "data": { ... }, "error": null }
 * 실패: { "success": false, "data": null,    "error": { "code": "...", "message": "..." } }
 */

/**
 * 성공 응답을 반환한다.
 * @param {import('express').Response} res
 * @param {*} data  - 응답 데이터 객체
 * @param {number} [status=200] - HTTP 상태 코드
 */
function sendSuccess(res, data, status = 200) {
  return res.status(status).json({
    success: true,
    data,
    error: null,
  });
}

/**
 * 실패 응답을 반환한다.
 * @param {import('express').Response} res
 * @param {number} status        - HTTP 상태 코드
 * @param {string} code          - 에러 코드 (예: 'MISSING_FIELDS')
 * @param {string} message       - 사용자에게 표시할 메시지
 */
function sendError(res, status, code, message) {
  return res.status(status).json({
    success: false,
    data: null,
    error: { code, message },
  });
}

module.exports = { sendSuccess, sendError };
