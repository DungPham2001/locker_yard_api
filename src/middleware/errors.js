const config = require('../config');
const { AppError } = require('../lib/errors');
const { t } = require('../i18n');

const notFound = (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Không tìm thấy.'));

/** Body: { code, message, details?, requestId }. Never leaks internals, never echoes tokens or passwords. */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let status = err.status || err.statusCode || 500;
  let code = typeof err.code === 'string' ? err.code : null;
  let message = err.message;
  let details = err.details;

  if (err.type === 'entity.parse.failed') {
    status = 400; code = 'VALIDATION_FAILED'; message = 'JSON không hợp lệ.';
  } else if (err.type === 'entity.too.large') {
    status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Dữ liệu quá lớn.';
  } else if (err.code === 11000) {
    // unique index violation = business conflict, not a server error
    status = 409;
    const idx = `${err.message} ${JSON.stringify(err.keyPattern || {})}`;
    if (/live|unitId/.test(idx) && /contracts/.test(err.message)) { code = 'UNIT_NOT_VACANT'; message = 'Ngăn không còn trống.'; }
    else if (/one_open_shift/.test(idx)) { code = 'SHIFT_ALREADY_OPEN'; message = 'Đang có ca mở.'; }
    else if (/one_active_hold/.test(idx)) { code = 'HOLD_EXISTS'; message = 'Ngăn đã có giữ chỗ còn hiệu lực.'; }
    else { code = 'DUPLICATE'; message = 'Dữ liệu bị trùng.'; }
    details = undefined;
  } else if (!(err instanceof AppError)) {
    status = 500;
  }

  if (status >= 500) {
    console.error(req.requestId, err);
    code = 'INTERNAL';
    message = config.env === 'production' ? 'Lỗi máy chủ.' : `Lỗi máy chủ: ${err.message}`;
    details = undefined;
  }
  if (status === 429 && details?.retryAfter) res.set('Retry-After', String(details.retryAfter));
  const english = t(code, req.lang);
  res.status(status).json({ code: code || 'ERROR', message: english || message, ...(details ? { details } : {}), requestId: req.requestId });
}

module.exports = { notFound, errorHandler };
