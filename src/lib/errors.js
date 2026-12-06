/**
 * Error body (doc "Định dạng lỗi"): { code, message, details?, requestId }. `message` defaults to the Vietnamese text
 * given at the throw site and is replaced by the English text from i18n when Accept-Language is `en`.
 */
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, fields) => new AppError(400, 'VALIDATION_FAILED', message, fields ? { fields } : undefined);
const unauthenticated = (code = 'UNAUTHENTICATED', message = 'Chưa đăng nhập.') => new AppError(401, code, message);
const notFound = (what = 'Không tìm thấy.') => new AppError(404, 'NOT_FOUND', what);
const conflict = (code, message, details) => new AppError(409, code, message, details);
const unprocessable = (code, message, details) => new AppError(422, code, message, details);
const tooMany = (retryAfter) => new AppError(429, 'RATE_LIMITED', 'Thao tác quá nhiều lần, hãy thử lại sau.', retryAfter ? { retryAfter } : undefined);

module.exports = { AppError, badRequest, unauthenticated, notFound, conflict, unprocessable, tooMany };
