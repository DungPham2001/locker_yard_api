import { Router } from 'express';
import type { Db } from '../db/driver';
import { z, ZodRawShape } from 'zod';
import { Table } from './table';
import { parse } from './validate';

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
export const ts = z.string().datetime({ offset: true });

export interface CrudOpts {
  table: string;
  shape: ZodRawShape;
  /** Cột chỉ máy chủ được ghi (không nhận từ body) */
  serverCols?: string[];
  filters?: string[];                 // lọc bằng nhau theo query, tên camelCase
  search?: string[];                  // cột chữ cho ?q=
  dateCol?: string;                   // ?from=&to= (YYYY-MM-DD) lọc theo cột này
  json?: string[];
  noPatch?: boolean;                  // sổ chỉ ghi thêm
  noDelete?: boolean;
  order?: string;
  beforeCreate?: (q: Db | any, acct: string, body: any) => Promise<any> | any;
  beforeDelete?: (q: any, acct: string, row: any) => Promise<void> | void;
  list?: (rows: any[], q: any, acct: string) => Promise<any[]> | any[];
}

/** Sinh GET list / POST / GET one / PATCH / DELETE cho một bảng, luôn qua `Table` (tự lọc account_id). */
export function crud(r: Router, db: Db, path: string, o: CrudOpts) {
  const schema = z.object(o.shape);
  const t = new Table(o.table, [...Object.keys(o.shape), ...(o.serverCols ?? [])], { paginated: !o.order, json: o.json });

  r.get(path, async (req, res) => {
    const acct = req.auth!.accountId;
    const qs = req.query as Record<string, string | undefined>;
    const where: string[] = []; const params: unknown[] = [];
    for (const f of o.filters ?? []) if (qs[f] !== undefined) { where.push(`${snake(f)} = ?`); params.push(qs[f]); }
    if (o.search && qs.q) {
      where.push('(' + o.search.map((c) => `lower(${snake(c)}) LIKE ?`).join(' OR ') + ')');
      for (const _ of o.search) params.push(`%${qs.q.toLowerCase()}%`);
    }
    if (o.dateCol && qs.from) { where.push(`${snake(o.dateCol)} >= ?`); params.push(qs.from); }
    if (o.dateCol && qs.to) { where.push(`${snake(o.dateCol)} < (?::date + 1)`); params.push(qs.to); }
    const page = await t.list(db, acct, { where: where.join(' AND ') || undefined, params, limit: Number(qs.limit) || 50, cursor: qs.cursor, order: o.order });
    res.json({ items: o.list ? await o.list(page.items, db, acct) : page.items, nextCursor: page.nextCursor });
  });

  r.post(path, async (req, res) => {
    const acct = req.auth!.accountId;
    let body = parse(schema, req.body);
    const row = await db.tx(async (q) => {
      if (o.beforeCreate) body = (await o.beforeCreate(q, acct, body)) ?? body;
      return t.insert(q, acct, body as any);
    });
    res.status(201).json(row);
  });

  r.get(`${path}/:id`, async (req, res) => res.json(await t.need(db, req.auth!.accountId, req.params.id)));

  if (!o.noPatch) {
    r.patch(`${path}/:id`, async (req, res) => res.json(await t.update(db, req.auth!.accountId, req.params.id, parse(schema.partial(), req.body))));
  }
  if (!o.noDelete) {
    r.delete(`${path}/:id`, async (req, res) => {
      const acct = req.auth!.accountId;
      await db.tx(async (q) => {
        const row = await t.need(q, acct, req.params.id, true);
        if (o.beforeDelete) await o.beforeDelete(q, acct, row);
        await t.remove(q, acct, req.params.id);
      });
      res.status(204).end();
    });
  }
  return t;
}
