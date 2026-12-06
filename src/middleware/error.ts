import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../lib/errors';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ code: 'NOT_FOUND', message: 'Không tìm thấy.' });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    return void res.status(err.status).json({ code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  if (err?.type === 'entity.parse.failed') {
    return void res.status(400).json({ code: 'VALIDATION_FAILED', message: 'JSON không hợp lệ.' });
  }
  // Vi phạm ràng buộc duy nhất của DB (23505) = xung đột nghiệp vụ, không phải lỗi máy chủ.
  const pgCode = err?.code ?? err?.cause?.code;
  if (pgCode === '23505') {
    const c = String(err.constraint ?? err.message ?? '');
    if (c.includes('contracts_one_live_per_unit')) {
      return void res.status(409).json({ code: 'UNIT_NOT_VACANT', message: 'Ngăn không còn trống.' });
    }
    if (c.includes('shifts_one_open')) {
      return void res.status(409).json({ code: 'SHIFT_ALREADY_OPEN', message: 'Đang có ca mở.' });
    }
    return void res.status(409).json({ code: 'DUPLICATE', message: 'Dữ liệu bị trùng.' });
  }
  if (pgCode === '23503') {
    return void res.status(req.method === 'DELETE' ? 409 : 422).json(req.method === 'DELETE' ? { code: 'HAS_REFERENCES', message: 'Dữ liệu còn được tham chiếu.' } : { code: 'INVALID_REFERENCE', message: 'Tham chiếu không tồn tại.' });
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ code: 'INTERNAL', message: 'Lỗi máy chủ.' });
};
