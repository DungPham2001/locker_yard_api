import { Router } from 'express';
import crypto from 'node:crypto';
import type { Db } from '../db/driver';
import { crud, ts } from '../lib/crud';
import { Table } from '../lib/table';
import { parse, z, dateStr, cycleEnum, money } from '../lib/validate';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { logUnitStatus, siteToday } from '../lib/shared';
import { unaccent } from '../lib/util';
import { loadPromo, promoDiscount, PROMO_KINDS } from '../lib/promo';
import { createDraft } from './contracts';
import { RULE_DEFAULTS } from './site';

const vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ';

export function crmRouter(db: Db) {
  const r = Router();

  // ----- Nhóm doanh nghiệp, liên hệ khẩn, người được phép -----
  crud(r, db, '/tenant-groups', { table: 'tenant_groups', search: ['name'], shape: { name: z.string().trim().min(1).max(120), note: z.string().max(300).default('') } });

  const nested = (path: string, table: string, shape: z.ZodRawShape) => {
    const t = new Table<any>(table, ['tenantId', ...Object.keys(shape)], { paginated: true });
    const schema = z.object(shape);
    const base = `/tenants/:tenantId/${path}`;
    const owns = async (acct: string, tenantId: string) => {
      const [x] = await db.query('SELECT id FROM tenants WHERE account_id=$1 AND id=$2', [acct, tenantId]);
      if (!x) throw notFound('Người thuê không tồn tại.');
    };
    r.get(base, async (req, res) => { await owns(req.auth!.accountId, String(req.params.tenantId)); res.json(await t.list(db, req.auth!.accountId, { where: 'tenant_id = ?', params: [String(req.params.tenantId)], order: 'seq' })); });
    r.post(base, async (req, res) => { await owns(req.auth!.accountId, String(req.params.tenantId)); res.status(201).json(await t.insert(db, req.auth!.accountId, { ...parse(schema, req.body), tenantId: String(req.params.tenantId) })); });
    r.get(`${base}/:id`, async (req, res) => { const row: any = await t.need(db, req.auth!.accountId, String(req.params.id)); if (row.tenantId !== (req.params as any).tenantId) throw notFound(); res.json(row); });
    r.patch(`${base}/:id`, async (req, res) => {
      const row: any = await t.need(db, req.auth!.accountId, String(req.params.id)); if (row.tenantId !== (req.params as any).tenantId) throw notFound();
      res.json(await t.update(db, req.auth!.accountId, row.id, parse(schema.partial(), req.body)));
    });
    r.delete(`${base}/:id`, async (req, res) => {
      const row: any = await t.need(db, req.auth!.accountId, String(req.params.id)); if (row.tenantId !== (req.params as any).tenantId) throw notFound();
      await t.remove(db, req.auth!.accountId, row.id); res.status(204).end();
    });
  };
  nested('emergency-contacts', 'emergency_contacts', { name: z.string().trim().min(1).max(100), phone: z.string().max(30).default(''), relation: z.string().max(60).default('') });
  nested('authorized-persons', 'authorized_persons', { name: z.string().trim().min(1).max(100), phone: z.string().max(30).default(''), note: z.string().max(300).default('') });

  // ----- Khách quan tâm -----
  crud(r, db, '/leads', {
    table: 'leads', filters: ['status', 'source'], search: ['name', 'phone'], serverCols: ['status', 'tenantId'],
    shape: { name: z.string().trim().min(1).max(120), phone: z.string().max(30).default(''), need: z.string().max(500).default(''),
      source: z.enum(['SOCIAL', 'REFERRAL', 'SIGNAGE', 'OTHER']).default('OTHER'), callbackAt: ts.nullish() },
  });
  r.post('/leads/:id/convert', async (req, res) => {
    const acct = req.auth!.accountId;
    const out = await db.tx(async (q) => {
      const [l] = await q.query<any>('SELECT * FROM leads WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, req.params.id]);
      if (!l) throw notFound();
      if (l.tenantId) throw conflict('ALREADY_PROCESSED', 'Khách đã được chuyển thành người thuê.', { tenantId: l.tenantId });
      const t: any = await new Table('tenants', ['name', 'search', 'phone'], { paginated: true }).insert(q, acct, { name: l.name, phone: l.phone, search: `${unaccent(l.name)} ${l.phone.replace(/\D/g, '')}` });
      await q.query(`UPDATE leads SET status='CONVERTED', tenant_id=$3 WHERE account_id=$1 AND id=$2`, [acct, l.id, t.id]);
      return { tenantId: t.id };
    });
    res.status(201).json(out);
  });

  // ----- Giữ chỗ -----
  const holds = new Table('holds', ['leadName', 'fee', 'days', 'expiresAt', 'status', 'unitId', 'contractId'], { paginated: true });
  const holdBody = z.object({ unitId: z.string().min(1), leadName: z.string().trim().min(1).max(120), fee: money.default(0), days: z.number().int().min(1).max(60) });
  const holdMax = async (q: Db | any, acct: string) => {
    const [x] = await q.query(`SELECT value FROM site_rules WHERE account_id=$1 AND key='holdMaxDays'`, [acct]);
    return Number(x?.value ?? RULE_DEFAULTS.holdMaxDays);
  };

  r.get('/holds', async (req, res) => {
    const qs = req.query as Record<string, string | undefined>;
    const where: string[] = []; const params: unknown[] = [];
    if (qs.status) { where.push('status = ?'); params.push(qs.status); }
    if (qs.unitId) { where.push('unit_id = ?'); params.push(qs.unitId); }
    res.json(await holds.list(db, req.auth!.accountId, { where: where.join(' AND ') || undefined, params, limit: Number(qs.limit) || 50, cursor: qs.cursor }));
  });
  r.post('/holds', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(holdBody, req.body);
    const out = await db.tx(async (q) => {
      const [u] = await q.query<any>('SELECT id, status FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, b.unitId]);
      if (!u) throw notFound('Ngăn không tồn tại.');
      const [h] = await q.query('SELECT id FROM holds WHERE account_id=$1 AND unit_id=$2 AND status=$3', [acct, b.unitId, 'ACTIVE']);
      if (h) throw conflict('HOLD_EXISTS', 'Ngăn đã có giữ chỗ còn hiệu lực.');
      if (u.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.');
      const max = await holdMax(q, acct);
      if (b.days > max) throw unprocessable('HOLD_TOO_LONG', `Giữ chỗ tối đa ${max} ngày.`, { max });
      const row: any = await holds.insert(q, acct, { ...b, status: 'ACTIVE', expiresAt: new Date(Date.now() + b.days * 86_400_000) });
      await logUnitStatus(q, acct, b.unitId, 'VACANT', 'HELD', 'HOLD', row.id);
      return row;
    });
    res.status(201).json(out);
  });
  r.get('/holds/:id', async (req, res) => res.json(await holds.need(db, req.auth!.accountId, req.params.id)));
  r.patch('/holds/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ leadName: holdBody.shape.leadName, fee: holdBody.shape.fee, days: holdBody.shape.days }).partial(), req.body);
    res.json(await db.tx(async (q) => {
      const cur: any = await holds.need(q, acct, req.params.id, true);
      if (cur.status !== 'ACTIVE') throw conflict('ALREADY_PROCESSED', 'Giữ chỗ không còn hiệu lực.');
      const patch: Record<string, unknown> = { ...b };
      if (b.days !== undefined) {
        const max = await holdMax(q, acct);
        if (b.days > max) throw unprocessable('HOLD_TOO_LONG', `Giữ chỗ tối đa ${max} ngày.`, { max });
        patch.expiresAt = new Date(new Date(cur.createdAt).getTime() + b.days * 86_400_000);
      }
      return holds.update(q, acct, cur.id, patch);
    }));
  });
  r.post('/holds/:id/cancel', async (req, res) => {
    const acct = req.auth!.accountId;
    res.json(await db.tx(async (q) => {
      const cur: any = await holds.need(q, acct, req.params.id, true);
      if (cur.status !== 'ACTIVE') throw conflict('ALREADY_PROCESSED', 'Giữ chỗ không còn hiệu lực.');
      await q.query('SELECT 1 FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, cur.unitId]);
      await logUnitStatus(q, acct, cur.unitId, 'HELD', 'VACANT', 'HOLD_CANCELLED', cur.id);
      return holds.update(q, acct, cur.id, { status: 'CANCELLED' });
    }));
  });
  r.delete('/holds/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const cur: any = await holds.need(q, acct, req.params.id, true);
      if (cur.status === 'ACTIVE' || cur.status === 'CONVERTED') throw conflict('HOLD_ACTIVE', 'Hãy nhả giữ chỗ trước khi xóa.');
      await holds.remove(q, acct, cur.id);
    });
    res.status(204).end();
  });
  r.post('/holds/:id/convert', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({
      tenantId: z.string().min(1), cycle: cycleEnum.default('MONTH'), startDate: dateStr, pricePerCycle: z.number().int().positive().optional(),
      deposit: money.optional(), promotionCode: z.string().nullish(), staffId: z.string().nullish(),
      goodsDeclaration: z.object({ text: z.string().max(1000).default(''), agreedProhibited: z.literal(true) }), termsAccepted: z.literal(true),
    }), req.body);
    const out = await db.tx(async (q) => {
      const h: any = await holds.need(q, acct, req.params.id, true);
      if (h.status !== 'ACTIVE') throw conflict('ALREADY_PROCESSED', 'Giữ chỗ không còn hiệu lực.');
      const [u] = await q.query<any>(
        `SELECT s.list_price_month * u.merged_count AS price FROM units u JOIN unit_sizes s ON s.account_id=u.account_id AND s.id=u.size_id WHERE u.account_id=$1 AND u.id=$2 FOR UPDATE OF u`, [acct, h.unitId]);
      const factor = b.cycle === 'MONTH' ? 1 : b.cycle === 'QUARTER' ? 3 : 12 / 52;
      const price = b.pricePerCycle ?? Math.round(u.price * factor);
      const draft = await createDraft(q, acct, { ...b, unitId: h.unitId, pricePerCycle: price, deposit: b.deposit ?? price }, h.id);
      await holds.update(q, acct, h.id, { status: 'CONVERTED', contractId: draft.id });
      return draft;
    });
    res.status(201).json(out);
  });

  // ----- Lịch xem kho, danh sách chờ -----
  crud(r, db, '/tours', {
    table: 'tours', filters: ['status', 'leadId', 'unitId', 'staffId'], dateCol: 'startAt', serverCols: [],
    shape: { leadId: z.string().nullish(), unitId: z.string().nullish(), staffId: z.string().nullish(), startAt: ts,
      status: z.enum(['PLANNED', 'DONE', 'CANCELLED']).default('PLANNED'), note: z.string().max(500).default('') },
  });
  /** Chỉ gợi ý người đầu danh sách, không tự xếp ngăn. */
  r.get('/waitlist/match', async (req, res) => {
    const acct = req.auth!.accountId;
    const unitId = z.string().min(1).parse(req.query.unitId);
    const [m] = await db.query<any>(
      `SELECT w.*, l.name AS lead_name, l.phone AS lead_phone FROM waitlist w JOIN units u ON u.account_id=w.account_id AND u.size_id=w.size_id
       JOIN leads l ON l.account_id=w.account_id AND l.id=w.lead_id
       WHERE w.account_id=$1 AND u.id=$2 AND w.status='WAITING' ORDER BY w.seq LIMIT 1`, [acct, unitId]);
    res.json(m ? { entry: { id: m.id, sizeId: m.sizeId, leadId: m.leadId, leadName: m.leadName, leadPhone: m.leadPhone, createdAt: m.createdAt } } : { entry: null });
  });

  crud(r, db, '/waitlist', {
    table: 'waitlist', filters: ['sizeId', 'status', 'leadId'],
    shape: { sizeId: z.string().min(1), leadId: z.string().min(1), status: z.enum(['WAITING', 'FULFILLED', 'CANCELLED']).default('WAITING') },
  });
  // ----- Ưu đãi -----
  crud(r, db, '/promotions', {
    table: 'promotions', filters: ['kind'], serverCols: ['usedCount'], search: ['code', 'name'],
    shape: {
      code: z.string().trim().min(2).max(30).transform((s) => s.toUpperCase()), name: z.string().max(120).default(''), kind: z.enum(PROMO_KINDS),
      value: z.number().nonnegative(), minPeriods: z.number().int().min(1).default(1),
      validFrom: dateStr.nullish(), validTo: dateStr.nullish(), maxUses: z.number().int().positive().nullish(),
    },
  });

  // ----- Báo giá nhanh (không lưu) -----
  r.post('/quotes', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ unitId: z.string().min(1), months: z.number().int().min(1).max(60), promotionCode: z.string().nullish() }), req.body);
    const [u] = await db.query<any>(
      `SELECT u.code, s.list_price_month * u.merged_count AS price FROM units u JOIN unit_sizes s ON s.account_id=u.account_id AND s.id=u.size_id WHERE u.account_id=$1 AND u.id=$2`, [acct, b.unitId]);
    if (!u) throw notFound('Ngăn không tồn tại.');
    const rent = u.price * b.months;
    const promo = b.promotionCode ? await loadPromo(db, acct, b.promotionCode, await siteToday(db, acct)) : null;
    const discount = promo ? promoDiscount(promo, b.months, u.price) : 0;
    const deposit = u.price;
    const firstPaymentTotal = rent - discount + deposit;
    const text = [`Báo giá ngăn ${u.code}`, `Giá: ${vnd(u.price)}/tháng × ${b.months} tháng = ${vnd(rent)}`, discount ? `Ưu đãi (${promo!.code}): -${vnd(discount)}` : null,
      `Tiền cọc: ${vnd(deposit)}`, `Thu lần đầu: ${vnd(firstPaymentTotal)}`].filter(Boolean).join('\n');
    res.json({ rent, discount, deposit, firstPaymentTotal, text });
  });

  // ----- Voucher -----
  const vouchers = new Table('vouchers', ['code', 'value', 'oneTime', 'usedAt', 'usedBillId'], { paginated: true });
  r.get('/vouchers', async (req, res) => res.json(await vouchers.list(db, req.auth!.accountId, { limit: Number(req.query.limit) || 50, cursor: req.query.cursor as string | undefined })));
  r.post('/vouchers', async (req, res) => {
    const b = parse(z.object({ value: z.number().int().positive(), oneTime: z.boolean().default(true) }), req.body);
    res.status(201).json(await vouchers.insert(db, req.auth!.accountId, { ...b, code: `VC-${crypto.randomBytes(5).toString('hex').toUpperCase()}` }));
  });
  r.get('/vouchers/:id', async (req, res) => res.json(await vouchers.need(db, req.auth!.accountId, req.params.id)));
  r.delete('/vouchers/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const v: any = await vouchers.need(q, acct, req.params.id, true);
      if (v.usedAt) throw conflict('VOUCHER_USED', 'Voucher đã dùng, không xóa được.');
      await vouchers.remove(q, acct, v.id);
    });
    res.status(204).end();
  });
  r.post('/vouchers/:code/redeem', async (req, res) => {
    const acct = req.auth!.accountId;
    const { billId } = parse(z.object({ billId: z.string().nullish() }), req.body);
    const out = await db.tx(async (q) => {
      const [v] = await q.query<any>('SELECT * FROM vouchers WHERE account_id=$1 AND code=$2 FOR UPDATE', [acct, req.params.code.toUpperCase()]);
      if (!v) throw notFound('Voucher không tồn tại.');
      if (v.oneTime && v.usedAt) throw conflict('VOUCHER_USED', 'Voucher đã được sử dụng.');
      let applied = v.value;
      if (billId) {
        const [bill] = await q.query<any>('SELECT * FROM bills WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, billId]);
        if (!bill) throw notFound('Phiếu không tồn tại.');
        if (bill.status !== 'OPEN' || bill.kind === 'FIRST_PAYMENT') throw conflict('ALREADY_PROCESSED', 'Không áp voucher được cho phiếu này.');
        applied = Math.min(v.value, bill.subtotal - bill.discount);
        await q.query('UPDATE bills SET discount = discount + $3, total = total - $3 WHERE account_id=$1 AND id=$2', [acct, billId, applied]);
      }
      await q.query('UPDATE vouchers SET used_at = now(), used_bill_id = $3 WHERE account_id=$1 AND id=$2', [acct, v.id, billId ?? null]);
      return { code: v.code, value: v.value, applied, billId: billId ?? null };
    });
    res.json(out);
  });

  return r;
}
