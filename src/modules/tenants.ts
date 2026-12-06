import { Router } from 'express';
import type { Db } from '../db/driver';
import { Table } from '../lib/table';
import { parse, z } from '../lib/validate';
import { audit } from '../lib/shared';
import { conflict, notFound } from '../lib/errors';
import { unaccent } from '../lib/util';

const tenants = new Table('tenants', ['name', 'search', 'phone', 'email', 'address', 'kind', 'goodsDeclaration', 'updatedAt', 'anonymizedAt'], { paginated: true });

const body = z.object({
  name: z.string().trim().min(1).max(120), phone: z.string().trim().max(30).default(''), email: z.string().trim().max(254).default(''),
  address: z.string().max(300).default(''), kind: z.enum(['INDIVIDUAL', 'BUSINESS']).default('INDIVIDUAL'),
  goodsDeclaration: z.string().max(1000).default(''),
});
const searchOf = (name: string, phone: string) => `${unaccent(name)} ${phone.replace(/\D/g, '')}`;

export function tenantsRouter(db: Db) {
  const r = Router();

  r.get('/', async (req, res) => {
    const acct = req.auth!.accountId;
    const qs = req.query as Record<string, string | undefined>;
    const where: string[] = []; const params: unknown[] = [];
    if (qs.q) { where.push(`search LIKE ?`); params.push(`%${unaccent(qs.q).replace(/[%_]/g, '')}%`); }
    if (qs.kind) { where.push('kind = ?'); params.push(qs.kind); }
    const page = await tenants.list(db, acct, { where: where.join(' AND ') || undefined, params, limit: Number(qs.limit) || 50, cursor: qs.cursor });
    const ids = page.items.map((t: any) => t.id);
    const stats = ids.length
      ? await db.query<any>(
          `SELECT c.tenant_id, count(*)::int AS contract_count,
                  COALESCE(string_agg(u.code, ',') FILTER (WHERE c.status IN ('ACTIVE','GRACE')), '') AS active_codes,
                  COALESCE((SELECT sum(p.amount) FROM payments p JOIN contracts c2 ON c2.account_id=p.account_id AND c2.id=p.contract_id
                            WHERE p.account_id=$1 AND c2.tenant_id=c.tenant_id), 0) AS total_collected
           FROM contracts c JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id
           WHERE c.account_id=$1 AND c.tenant_id = ANY($2::text[]) AND c.status <> 'DRAFT' GROUP BY c.tenant_id`, [acct, ids])
      : [];
    const m = new Map(stats.map((s) => [s.tenantId, s]));
    res.json({
      items: page.items.map((t: any) => {
        const s = m.get(t.id);
        const { search, ...rest } = t;
        return { ...rest, contractCount: s?.contractCount ?? 0, activeUnitCodes: s?.activeCodes ? s.activeCodes.split(',') : [], totalCollected: s?.totalCollected ?? 0 };
      }),
      nextCursor: page.nextCursor,
    });
  });

  r.post('/', async (req, res) => {
    const b = parse(body, req.body);
    const { search, ...t } = (await tenants.insert(db, req.auth!.accountId, { ...b, search: searchOf(b.name, b.phone) })) as any;
    res.status(201).json(t);
  });

  r.get('/:id', async (req, res) => {
    const { search, ...t } = (await tenants.need(db, req.auth!.accountId, req.params.id)) as any;
    res.json(t);
  });

  r.patch('/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(body.partial(), req.body);
    const cur: any = await tenants.need(db, acct, req.params.id);
    if (cur.anonymizedAt) throw conflict('TENANT_ANONYMIZED', 'Người thuê đã được ẩn danh.');
    const patch: Record<string, unknown> = { ...b, updatedAt: new Date() };
    if (b.name !== undefined || b.phone !== undefined) patch.search = searchOf(b.name ?? cur.name, b.phone ?? cur.phone);
    const { search, ...t } = (await tenants.update(db, acct, req.params.id, patch)) as any;
    res.json(t);
  });

  /** Xóa mềm không áp dụng ở đây: người thuê còn hợp đồng thì DB từ chối (409 HAS_REFERENCES). */
  r.delete('/:id', async (req, res) => {
    await tenants.remove(db, req.auth!.accountId, req.params.id);
    res.status(204).end();
  });

  /** Ẩn danh: chỉ khi đã trả hết ngăn. Xóa dữ liệu cá nhân, giữ số liệu tổng hợp. */
  r.post('/:id/anonymize', async (req, res) => {
    const acct = req.auth!.accountId;
    const out = await db.tx(async (q) => {
      const cur: any = await tenants.need(q, acct, req.params.id, true);
      const [live] = await q.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM contracts WHERE account_id=$1 AND tenant_id=$2 AND status IN ('ACTIVE','GRACE','DRAFT')`, [acct, cur.id]);
      if (live.n > 0) throw conflict('TENANT_HAS_ACTIVE_CONTRACT', 'Người thuê còn hợp đồng chưa kết thúc.');
      await audit(q, acct, 'ANONYMIZE', 'tenant', cur.id, { kind: cur.kind }, null); // không ghi dữ liệu cá nhân vào nhật ký
      const { search, ...t } = (await tenants.update(q, acct, cur.id, {
        name: 'Người thuê đã ẩn danh', search: '', phone: '', email: '', address: '', goodsDeclaration: '', anonymizedAt: new Date(), updatedAt: new Date(),
      })) as any;
      return t;
    });
    res.json(out);
  });

  return r;
}
