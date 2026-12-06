import { z, ZodType } from 'zod';
import { badRequest } from './errors';

export function parse<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const fields = r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw badRequest('Dữ liệu không hợp lệ.', fields);
  }
  return r.data;
}

export const money = z.number().int().nonnegative();
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải dạng YYYY-MM-DD');
export const cycleEnum = z.enum(['WEEK', 'MONTH', 'QUARTER']);
export const payMethod = z.enum(['CASH', 'TRANSFER', 'FREE']);
export { z };
