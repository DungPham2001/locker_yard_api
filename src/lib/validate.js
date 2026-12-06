const { z } = require('zod');
const { badRequest } = require('./errors');

function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw badRequest('Dữ liệu không hợp lệ.', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  return r.data;
}

const money = z.number().int().nonnegative();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải dạng YYYY-MM-DD');
const ts = z.string().datetime({ offset: true });
const cycleEnum = z.enum(['WEEK', 'MONTH', 'QUARTER']);
const payMethod = z.enum(['CASH', 'TRANSFER', 'FREE']);

module.exports = { z, parse, money, dateStr, ts, cycleEnum, payMethod };
