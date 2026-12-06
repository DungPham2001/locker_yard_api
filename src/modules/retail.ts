import { Router } from 'express';
import type { Db, Queryable } from '../db/driver';
import { crud } from '../lib/crud';
import { Table } from '../lib/table';
import { parse, z, money } from '../lib/validate';
import { idempotent } from '../lib/idempotency';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { addPayment, checkAmount, newBill } from '../lib/ledger';
import { siteToday } from '../lib/shared';
import { newId, unaccent } from '../lib/util';
import { RULE_DEFAULTS } from './site';

const items = new Table('stock_items', ['name', 'search', 'price', 'minQty', 'unitLabel'], { paginated: true });
const movements = new Table('stock_movements', ['itemId', 'kind', 'qty', 'unitCost', 'supplierId', 'ref', 'note'], { paginated: true });
const itemBody = z.object({ name: z.string().trim().min(1).max(120), price: z.number().int().nonnegative(), minQty: z.number().int().nonnegative().default(0), unitLabel: z.string().max(20).default('cái') });

/** Tồn kho = tổng các dòng sổ kho, không có cột tồn để sửa trực tiếp. */
export async function stockOf(q: Queryable, acct: string, itemId: string) {
  const [s] = await q.query<{ s: number }>('SELECT COALESCE(sum(qty),0) AS s FROM stock_movements WHERE account_id=$1 AND item_id=$2', [acct, itemId]);
  return s.s;
}
async function addMovement(q: Queryable, acct: string, m: { itemId: string; kind: 'RECEIVE' | 'SALE' | 'WASTE' | 'ADJUST'; qty: number; unitCost?: number | null; supplierId?: string | null; ref?: string | null; note?: string }) {
  return movements.insert(q, acct, { ...m, note: m.note ?? '' });
}
async function lockItem(q: Queryable, acct: string, id: string) {
  const [it] = await q.query<any>('SELECT * FROM stock_items WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, id]);
  if (!it) throw notFound('Mặt hàng không tồn tại.');
  return it;
}

export function retailRouter(db: Db) {
  const r = Router();

  // ===== Dịch vụ phụ =====
  const services = crud(r, db, '/services', { table: 'services', filters: ['active'], search: ['name'], shape: {
    name: z.string().trim().min(1).max(120), price: z.number().int().nonnegative(), unitLabel: z.string().max(20).default('lần'), active: z.boolean().default(true) } });
  r.post('/services/:id/charge', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(z.object({ tenantId: z.string().nullish(), qty: z.number().int().positive().max(1000), method: z.enum(['CASH', 'TRANSFER']) }), req.body);
    const s: any = await services.need(q, acct, req.params.id);
    if (!s.active) throw conflict('SERVICE_INACTIVE', 'Dịch vụ đang ngừng cung cấp.');
    if (b.tenantId) { const [t] = await q.query('SELECT id FROM tenants WHERE account_id=$1 AND id=$2', [acct, b.tenantId]); if (!t) throw notFound('Người thuê không tồn tại.'); }
    const total = s.price * b.qty;
    const bill = await newBill(q, acct, { kind: 'SERVICE', subtotal: total, note: `${s.name} × ${b.qty}`, items: [{ serviceId: s.id, name: s.name, qty: b.qty, price: s.price, tenantId: b.tenantId ?? null }] });
    const payment = await addPayment(q, acct, { billId: bill.id, method: b.method, amount: total, category: 'SERVICE' });
    return { status: 201, body: { billId: bill.id, total, payment } };
  }));

  // ===== Mặt hàng và sổ kho =====
  r.get('/stock-items', async (req, res) => {
    const acct = req.auth!.accountId;
    const qs = req.query as Record<string, string | undefined>;
    const params: unknown[] = [acct]; const where = ['i.account_id = $1'];
    if (qs.q) { params.push(`%${unaccent(qs.q)}%`); where.push(`i.search LIKE $${params.length}`); }
    const rows = await db.query<any>(
      `SELECT i.*, COALESCE((SELECT sum(m.qty) FROM stock_movements m WHERE m.account_id=i.account_id AND m.item_id=i.id),0) AS stock
       FROM stock_items i WHERE ${where.join(' AND ')} ORDER BY i.name`, params);
    const out = rows.map(({ search, ...i }) => ({ ...i, belowMin: i.stock < i.minQty }));
    res.json({ items: qs.belowMin === 'true' ? out.filter((i) => i.belowMin) : out, nextCursor: null });
  });
  r.post('/stock-items', async (req, res) => {
    const b = parse(itemBody, req.body);
    const { search, ...it } = (await items.insert(db, req.auth!.accountId, { ...b, search: unaccent(b.name) })) as any;
    res.status(201).json({ ...it, stock: 0 });
  });
  r.get('/stock-items/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const { search, ...it } = (await items.need(db, acct, req.params.id)) as any;
    res.json({ ...it, stock: await stockOf(db, acct, it.id) });
  });
  r.patch('/stock-items/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(itemBody.partial(), req.body);
    const { search, ...it } = (await items.update(db, acct, req.params.id, { ...b, ...(b.name ? { search: unaccent(b.name) } : {}) })) as any;
    res.json({ ...it, stock: await stockOf(db, acct, it.id) });
  });
  r.delete('/stock-items/:id', async (req, res) => { await items.remove(db, req.auth!.accountId, req.params.id); res.status(204).end(); });

  r.get('/stock-movements', async (req, res) => {
    const itemId = typeof req.query.itemId === 'string' ? req.query.itemId : null;
    res.json(await movements.list(db, req.auth!.accountId, { where: itemId ? 'item_id = ?' : undefined, params: itemId ? [itemId] : [], limit: Number(req.query.limit) || 50, cursor: req.query.cursor as string | undefined }));
  });

  const receiveB = z.object({ itemId: z.string().min(1), qty: z.number().int().positive(), unitCost: money.nullish(), supplierId: z.string().nullish(), note: z.string().max(300).default('') });
  const wasteB = z.object({ itemId: z.string().min(1), qty: z.number().int().positive(), reason: z.string().trim().min(1).max(300) });
  const takeB = z.object({ itemId: z.string().min(1), counted: z.number().int().nonnegative(), note: z.string().max(300).default('') });

  const receive = async (q: Queryable, acct: string, b: z.infer<typeof receiveB>) => { await lockItem(q, acct, b.itemId); return addMovement(q, acct, { kind: 'RECEIVE', ...b }); };
  const waste = async (q: Queryable, acct: string, b: z.infer<typeof wasteB>) => {
    await lockItem(q, acct, b.itemId);
    const have = await stockOf(q, acct, b.itemId);
    if (b.qty > have) throw conflict('OUT_OF_STOCK', 'Hao hụt vượt quá tồn kho.', { stock: have });
    return addMovement(q, acct, { itemId: b.itemId, kind: 'WASTE', qty: -b.qty, note: b.reason });
  };
  r.post('/stock/receive', idempotent(db, async ({ q, acct, req }) => ({ status: 201, body: await receive(q, acct, parse(receiveB, req.body)) })));
  r.post('/stock/waste', idempotent(db, async ({ q, acct, req }) => ({ status: 201, body: await waste(q, acct, parse(wasteB, req.body)) })));
  /** Kiểm kho: ghi dòng ADJUST bằng chênh lệch giữa số đếm và tồn sổ sách. */
  r.post('/stock/stocktake', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(takeB, req.body);
    await lockItem(q, acct, b.itemId);
    const have = await stockOf(q, acct, b.itemId);
    const mv = await addMovement(q, acct, { itemId: b.itemId, kind: 'ADJUST', qty: b.counted - have, note: b.note || 'Kiểm kho' });
    return { status: 201, body: { movement: mv, bookStock: have, counted: b.counted, difference: b.counted - have } };
  }));
  /** POST thẳng vào sổ kho: chỉ nhập/hao hụt/điều chỉnh; bán hàng phải qua /sales. */
  r.post('/stock-movements', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(z.discriminatedUnion('kind', [
      receiveB.extend({ kind: z.literal('RECEIVE') }), wasteB.extend({ kind: z.literal('WASTE') }), takeB.extend({ kind: z.literal('ADJUST') }),
    ]), req.body);
    if (b.kind === 'RECEIVE') return { status: 201, body: await receive(q, acct, b) };
    if (b.kind === 'WASTE') return { status: 201, body: await waste(q, acct, b) };
    await lockItem(q, acct, b.itemId);
    return { status: 201, body: await addMovement(q, acct, { itemId: b.itemId, kind: 'ADJUST', qty: b.counted - (await stockOf(q, acct, b.itemId)), note: b.note }) };
  }));

  // ===== Bán tại quầy: trừ kho và ghi thu trong một giao dịch =====
  r.post('/sales', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(z.object({ items: z.array(z.object({ itemId: z.string().min(1), qty: z.number().int().positive().max(1000) })).min(1).max(50), method: z.enum(['CASH', 'TRANSFER']) }), req.body);
    const merged = new Map<string, number>();
    for (const i of b.items) merged.set(i.itemId, (merged.get(i.itemId) ?? 0) + i.qty);
    const ids = [...merged.keys()].sort(); // khóa theo thứ tự cố định → không deadlock giữa hai đơn
    const lines: { itemId: string; name: string; qty: number; price: number }[] = [];
    for (const id of ids) {
      const it = await lockItem(q, acct, id);
      const qty = merged.get(id)!;
      const have = await stockOf(q, acct, id);
      if (qty > have) throw conflict('OUT_OF_STOCK', `Không đủ hàng: ${it.name}.`, { itemId: id, stock: have, requested: qty });
      lines.push({ itemId: id, name: it.name, qty, price: it.price });
    }
    const total = lines.reduce((s, l) => s + l.qty * l.price, 0);
    const bill = await newBill(q, acct, { kind: 'SALE', subtotal: total, note: 'Bán tại quầy', items: lines });
    const payment = await addPayment(q, acct, { billId: bill.id, method: b.method, amount: total, category: 'RETAIL' });
    for (const l of lines) await addMovement(q, acct, { itemId: l.itemId, kind: 'SALE', qty: -l.qty, ref: bill.id });
    return { status: 201, body: { billId: bill.id, total, items: lines, payment } };
  }));

  crud(r, db, '/suppliers', { table: 'suppliers', search: ['name', 'phone'], shape: { name: z.string().trim().min(1).max(120), phone: z.string().max(30).default(''), note: z.string().max(500).default('') } });
  crud(r, db, '/loans', { table: 'loans', filters: ['tenantId'], search: ['itemName'], serverCols: [], shape: {
    itemName: z.string().trim().min(1).max(120), tenantId: z.string().nullish(), returnedAt: z.string().datetime({ offset: true }).nullish(), note: z.string().max(300).default('') } });

  // ===== Gợi ý giá (chỉ gợi ý, không tự đổi giá) =====
  r.get('/pricing/suggestions', async (req, res) => {
    const acct = req.auth!.accountId;
    const [lv] = await db.query<any>(`SELECT value FROM site_rules WHERE account_id=$1 AND key='longVacantDays'`, [acct]);
    const longVacant = Number(lv?.value ?? RULE_DEFAULTS.longVacantDays);
    const sizes = await db.query<any>(
      `SELECT s.id, s.name, s.list_price_month, s.length_cm*s.width_cm AS area,
              count(u.id) FILTER (WHERE u.status NOT IN ('RETIRED','MAINTENANCE'))::int AS rentable,
              count(u.id) FILTER (WHERE u.status IN ('RENTED','GRACE','LOCKED_HOLD'))::int AS occupied,
              count(u.id) FILTER (WHERE u.status='VACANT' AND u.status_since < now() - ($2 || ' days')::interval)::int AS long_vacant
       FROM unit_sizes s LEFT JOIN units u ON u.account_id=s.account_id AND u.size_id=s.id WHERE s.account_id=$1 GROUP BY s.account_id, s.id ORDER BY area`, [acct, String(longVacant)]);
    const out: any[] = [];
    if (sizes.length) {
      const large = sizes[sizes.length - 1];
      if (large.longVacant > 0) out.push({ kind: 'LARGE_LONG_VACANT', sizeId: large.id, suggestedChangePct: -10,
        text: `Cỡ ${large.name} có ${large.longVacant} ngăn trống trên ${longVacant} ngày. Cân nhắc giảm giá khoảng 10% hoặc làm ưu đãi.` });
    }
    if (sizes.length >= 3) {
      const mid = sizes[Math.floor(sizes.length / 2)];
      if (mid.rentable > 0 && mid.occupied / mid.rentable >= 0.9) out.push({ kind: 'MEDIUM_NEARLY_FULL', sizeId: mid.id, suggestedChangePct: 5,
        text: `Cỡ ${mid.name} đã lấp đầy ${Math.round((mid.occupied / mid.rentable) * 100)}%. Có thể tăng giá khoảng 5%.` });
    }
    res.json(out);
  });

  void unprocessable; void siteToday; void newId; void checkAmount;
  return r;
}
