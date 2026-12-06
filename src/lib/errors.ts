export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
export const badRequest = (message: string, fields?: unknown) =>
  new AppError(400, 'VALIDATION_FAILED', message, fields ? { fields } : undefined);
export const unauthenticated = (code = 'UNAUTHENTICATED', message = 'Chưa đăng nhập.') =>
  new AppError(401, code, message);
export const notFound = (what = 'Không tìm thấy.') => new AppError(404, 'NOT_FOUND', what);
export const conflict = (code: string, message: string, details?: Record<string, unknown>) =>
  new AppError(409, code, message, details);
export const unprocessable = (code: string, message: string, details?: Record<string, unknown>) =>
  new AppError(422, code, message, details);
export const tooMany = () => new AppError(429, 'RATE_LIMITED', 'Thao tác quá nhiều lần, hãy thử lại sau.');
