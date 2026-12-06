import { Router } from 'express';
import type { Db, Queryable } from '../db/driver';
import { Table } from '../lib/table';
import { parse, z, money } from '../lib/validate';
import { audit, logUnitStatus, siteToday } from '../lib/shared';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { diffDays, newId, pad, unaccent } from '../lib/util';

const zones = new Table('zones', ['code', 'name', 'level', 'sort'], { paginated: true });
const sizes = new Table('unit_sizes', ['name', 'lengthCm', 'widthCm', 'heightCm', 'listPriceMonth'], { paginated: true });

const UNIT_STATUS = ['VACANT', 'RENTED', 'HELD', 'GRACE', 'LOCKED_HOLD', 'MAINTENANCE', 'RETIRED'] as const;

const SIZE_JOIN = `FROM units u JOIN unit_sizes s ON s.account_id = u.account_id AND s.id = u.size_id`;
const UNIT_COLS = `u.*, s.name AS size_name, s.list_price_month,
  s.length_cm * s.width_cm * u.merged_count AS area_cm2,
  s.length_cm * s.width_cm * s.height_cm * u.merged_count AS volume_cm3`;

export const unitView = (u: any) => ({
  id: u.id, code: u.code, zoneId: u.zoneId, sizeId: u.sizeId, sizeName: u.sizeName, position: u.position, span: u.span,
  status: u.status, hasPower: u.hasPower, mergedCount: u.mergedCount, mergedFrom: u.mergedFromJson ?? null, note: u.note,
  areaCm2: u.areaCm2, volumeCm3: u.volumeCm3, listPriceMonth: u.listPriceMonth * u.mergedCount, statusSince: u.statusSince,
});

async function loadUnits(q: Queryable, acct: string, ids: string[], lock = false) {
  const rows = await q.query<any>(
    `SELECT ${UNIT_COLS} ${SIZE_JOIN} WHERE u.account_id = $1 AND u.id = ANY($2::text[]) ORDER BY u.position ${lock ? 'FOR UPDATE OF u' : ''}`,
    [acct, ids],
  );
  return rows;
}

export function unitsRouter(db: Db) {
  const r = Router();

  // ----- Khu/dãy -----
  const zoneBody = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9]{1,6}$/, 'Mã khu 1–6 ký tự chữ/số').transform((s) => s.toUpperCase()),
    name: z.string().trim().min(1).max(100), level: z.enum(['AREA', 'BUILDING', 'FLOOR', 'AISLE']).default('AISLE'), sort: z.number().int().default(0),
  });
  r.get('/zones', async (req, res) => res.json(await zones.list(db, req.auth!.accountId, { order: 'sort, code' })));
  r.post('/zones', async (req, res) => res.status(201).json(await zones.insert(db, req.auth!.accountId, parse(zoneBody, req.body))));
  r.get('/zones/:id', async (req, res) => res.json(await zones.need(db, req.auth!.accountId, req.params.id)));
  r.patch('/zones/:id', async (req, res) => res.json(await zones.update(db, req.auth!.accountId, req.params.id, parse(zoneBody.partial(), req.body))));
  r.delete('/zones/:id', async (req, res) => { await zones.remove(db, req.auth!.accountId, req.params.id); res.status(204).end(); });

  // ----- Cỡ ngăn -----
  const dim = z.number().int().positive().max(100_000);
  const sizeBody = z.object({
    name: z.string().trim().min(1).max(60), lengthCm: dim, widthCm: dim, heightCm: dim,
    listPriceMonth: z.number().int().positive(),
  });
  r.get('/unit-sizes', async (req, res) => res.json(await sizes.list(db, req.auth!.accountId, { order: 'list_price_month, seq' })));
  r.post('/unit-sizes', async (req, res) => res.status(201).json(await sizes.insert(db, req.auth!.accountId, parse(sizeBody, req.body))));
  r.get('/unit-sizes/:id', async (req, res) => res.json(await sizes.need(db, req.auth!.accountId, req.params.id)));
  r.patch('/unit-sizes/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const patch = parse(sizeBody.partial(), req.body);
    const out = await db.tx(async (q) => {
      const old = await sizes.need(q, acct, req.params.id, true);
      const n = await sizes.update(q, acct, req.params.id, patch);
      if (patch.listPriceMonth !== undefined) await audit(q, acct, 'UPDATE_PRICE', 'unit_size', req.params.id, { listPriceMonth: (old as any).listPriceMonth }, { listPriceMonth: patch.listPriceMonth });
      return n;
    });
    res.json(out);
  });
  r.delete('/unit-sizes/:id', async (req, res) => { await sizes.remove(db, req.auth!.accountId, req.params.id); res.status(204).end(); });

  // ----- Ngăn -----
  const unitBody = z.object({
    code: z.string().trim().min(1).max(20), zoneId: z.string().min(1), sizeId: z.string().min(1),
    position: z.number().int().min(0).optional(), span: z.number().int().min(1).max(20).default(1),
    hasPower: z.boolean().default(false), note: z.string().max(500).default(''),
  });

  r.get('/units', async (req, res) => {
    const acct = req.auth!.accountId;
    const qs = req.query as Record<string, string | undefined>;
    const where = ['u.account_id = $1']; const params: unknown[] = [acct];
    const add = (cond: string, v: unknown) => { params.push(v); where.push(cond.replace('?', `$${params.length}`)); };
    if (qs.zoneId) add('u.zone_id = ?', qs.zoneId);
    if (qs.sizeId) add('u.size_id = ?', qs.sizeId);
    if (qs.status) add('u.status = ?', qs.status);
    if (qs.q) add('lower(u.code) LIKE ?', `%${unaccent(qs.q)}%`);
    if (qs.cursor) add('u.seq > ?', Number(Buffer.from(qs.cursor, 'base64url').toString()));
    const limit = Math.min(Number(qs.limit) || 100, 500);
    params.push(limit + 1);
    const rows = await db.query<any>(
      `SELECT ${UNIT_COLS} ${SIZE_JOIN} WHERE ${where.join(' AND ')} ORDER BY u.seq LIMIT $${params.length}`, params,
    );
    const more = rows.length > limit;
    const items = (more ? rows.slice(0, limit) : rows).map(unitView);
    res.json({ items, nextCursor: more ? Buffer.from(String(rows[limit - 1].seq)).toString('base64url') : null });
  });

  const positionAfter = async (q: Queryable, acct: string, zoneId: string) => {
    const [m] = await q.query<{ next: number }>(
      'SELECT COALESCE(MAX(position + span), 0) AS next FROM units WHERE account_id=$1 AND zone_id=$2', [acct, zoneId]);
    return m.next;
  };

  r.post('/units', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(unitBody, req.body);
    const u = await db.tx(async (q) => {
      await zones.need(q, acct, b.zoneId, false, 'Khu không tồn tại.');
      await sizes.need(q, acct, b.sizeId, false, 'Cỡ ngăn không tồn tại.');
      const id = newId();
      const position = b.position ?? (await positionAfter(q, acct, b.zoneId));
      await q.query(
        `INSERT INTO units (account_id, id, code, zone_id, size_id, position, span, has_power, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [acct, id, b.code, b.zoneId, b.sizeId, position, b.span, b.hasPower, b.note],
      );
      await logUnitStatus(q, acct, id, null, 'VACANT', 'CREATED');
      return (await loadUnits(q, acct, [id]))[0];
    });
    res.status(201).json(unitView(u));
  });

  r.get('/units/map', async (req, res) => {
    const acct = req.auth!.accountId;
    const today = await siteToday(db, acct);
    const zoneId = typeof req.query.zoneId === 'string' ? req.query.zoneId : null;
    const zs = await db.query<any>(
      `SELECT * FROM zones WHERE account_id = $1 ${zoneId ? 'AND id = $2' : ''} ORDER BY sort, code`, zoneId ? [acct, zoneId] : [acct]);
    const us = await db.query<any>(
      `SELECT ${UNIT_COLS}, c.id AS contract_id, c.end_date, t.name AS tenant_name,
              floor(extract(epoch FROM (now() - u.status_since)) / 86400)::int AS vacant_days
       ${SIZE_JOIN}
       LEFT JOIN contracts c ON c.account_id = u.account_id AND c.unit_id = u.id AND c.status IN ('ACTIVE','GRACE')
       LEFT JOIN tenants t ON t.account_id = c.account_id AND t.id = c.tenant_id
       WHERE u.account_id = $1 AND u.status <> 'RETIRED' ${zoneId ? 'AND u.zone_id = $2' : ''} ORDER BY u.position`,
      zoneId ? [acct, zoneId] : [acct],
    );
    res.json({
      zones: zs.map((z) => ({
        id: z.id, code: z.code, name: z.name,
        units: us.filter((u) => u.zoneId === z.id).map((u) => ({
          id: u.id, code: u.code, status: u.status, span: u.span, sizeId: u.sizeId,
          areaCm2: u.areaCm2, volumeCm3: u.volumeCm3,
          contractId: u.contractId ?? null,
          tenantShortName: u.tenantName ? String(u.tenantName).trim().split(/\s+/).pop() : null,
          daysLeft: u.endDate ? diffDays(u.endDate, today) : null,
          vacantSinceDays: u.status === 'VACANT' ? u.vacantDays : null,
        })),
      })),
    });
  });

  r.get('/units/suggest', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(
      z.object({
        cartons: z.coerce.number().int().min(0).max(5000).default(0), bulky: z.coerce.number().int().min(0).max(500).default(0),
        power: z.enum(['true', 'false']).default('false'),
      }),
      req.query,
    );
    // Ước lượng: thùng carton 60×40×40 cm, món cồng kềnh 0,5 m³, xếp đầy được 70% thể tích.
    const needed = Math.ceil((b.cartons * 96_000 + b.bulky * 500_000) / 0.7);
    const sz = await db.query<any>('SELECT * FROM unit_sizes WHERE account_id = $1 ORDER BY length_cm*width_cm*height_cm', [acct]);
    const rec = sz.find((s) => s.lengthCm * s.widthCm * s.heightCm >= needed) ?? sz[sz.length - 1] ?? null;
    const matches = rec
      ? await db.query<any>(
          `SELECT ${UNIT_COLS} ${SIZE_JOIN} WHERE u.account_id = $1 AND u.status = 'VACANT' AND u.size_id = $2
           ${b.power === 'true' ? 'AND u.has_power' : ''} ORDER BY u.position LIMIT 20`, [acct, rec.id])
      : [];
    res.json({ recommendedSizeId: rec?.id ?? null, neededVolumeCm3: needed, matches: matches.map(unitView) });
  });

  r.get('/units/:id', async (req, res) => {
    const [u] = await loadUnits(db, req.auth!.accountId, [req.params.id]);
    if (!u) throw notFound();
    res.json(unitView(u));
  });

  r.patch('/units/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(unitBody.partial().omit({ zoneId: true }), req.body);
    const u = await db.tx(async (q) => {
      const [cur] = await loadUnits(q, acct, [req.params.id], true);
      if (!cur) throw notFound();
      if (b.sizeId && b.sizeId !== cur.sizeId) {
        if (cur.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Chỉ đổi cỡ khi ngăn đang trống.');
        await sizes.need(q, acct, b.sizeId, false, 'Cỡ ngăn không tồn tại.');
      }
      await q.query(
        `UPDATE units SET code = COALESCE($3, code), size_id = COALESCE($4, size_id), position = COALESCE($5, position),
           span = COALESCE($6, span), has_power = COALESCE($7, has_power), note = COALESCE($8, note)
         WHERE account_id = $1 AND id = $2`,
        [acct, req.params.id, b.code ?? null, b.sizeId ?? null, b.position ?? null, b.span ?? null, b.hasPower ?? null, b.note ?? null],
      );
      return (await loadUnits(q, acct, [req.params.id]))[0];
    });
    res.json(unitView(u));
  });

  /** Chỉ xóa khi ngăn chưa từng có hợp đồng; còn tham chiếu (hợp đồng nháp) thì DB trả 409. */
  r.delete('/units/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const [cur] = await q.query<any>('SELECT * FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, req.params.id]);
      if (!cur) throw notFound();
      if (cur.hadContract) throw conflict('HAS_REFERENCES', 'Ngăn đã từng có hợp đồng, không thể xóa.');
      await q.query('DELETE FROM unit_status_log WHERE account_id=$1 AND unit_id=$2', [acct, cur.id]);
      await q.query('DELETE FROM units WHERE account_id=$1 AND id=$2', [acct, cur.id]);
      await audit(q, acct, 'DELETE', 'unit', cur.id, cur, null);
    });
    res.status(204).end();
  });

  r.get('/units/:id/status-log', async (req, res) => {
    const acct = req.auth!.accountId;
    const [u] = await db.query('SELECT id FROM units WHERE account_id=$1 AND id=$2', [acct, req.params.id]);
    if (!u) throw notFound();
    res.json(await db.query(
      'SELECT from_status, to_status, reason, ref, at FROM unit_status_log WHERE account_id=$1 AND unit_id=$2 ORDER BY seq', [acct, req.params.id]));
  });

  // ----- Tạo hàng loạt -----
  r.post('/units/bulk-create', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(
      z.object({
        zoneCode: z.string().min(1), count: z.number().int().min(1).max(200), sizeId: z.string().min(1),
        startNo: z.number().int().min(1).default(1), dryRun: z.boolean().default(false),
      }),
      req.body,
    );
    const out = await db.tx(async (q) => {
      const [zone] = await q.query<any>('SELECT * FROM zones WHERE account_id=$1 AND code=$2', [acct, b.zoneCode.toUpperCase()]);
      if (!zone) throw notFound('Khu không tồn tại.');
      await sizes.need(q, acct, b.sizeId, false, 'Cỡ ngăn không tồn tại.');
      const codes = Array.from({ length: b.count }, (_, i) => `${zone.code}${pad(b.startNo + i)}`);
      const taken = await q.query<{ code: string }>('SELECT code FROM units WHERE account_id=$1 AND code = ANY($2::text[])', [acct, codes]);
      if (taken.length) throw conflict('UNIT_CODE_EXISTS', 'Có mã ngăn đã tồn tại.', { codes: taken.map((t) => t.code) });
      if (b.dryRun) return { dryRun: true, codes };
      let pos = await positionAfter(q, acct, zone.id);
      for (const code of codes) {
        const id = newId();
        await q.query(
          `INSERT INTO units (account_id, id, code, zone_id, size_id, position) VALUES ($1,$2,$3,$4,$5,$6)`,
          [acct, id, code, zone.id, b.sizeId, pos++],
        );
        await logUnitStatus(q, acct, id, null, 'VACANT', 'CREATED');
      }
      return { dryRun: false, codes, created: codes.length };
    });
    res.status(out.dryRun ? 200 : 201).json(out);
  });

  // ----- Gộp / tách -----
  r.post('/units/merge', async (req, res) => {
    const acct = req.auth!.accountId;
    const { unitIds } = parse(z.object({ unitIds: z.array(z.string()).min(2).max(10) }), req.body);
    const out = await db.tx(async (q) => {
      const ids = [...new Set(unitIds)];
      const us = await loadUnits(q, acct, ids, true); // khóa theo thứ tự position → tránh deadlock
      if (us.length !== ids.length) throw notFound('Có ngăn không tồn tại.');
      if (new Set(us.map((u) => u.zoneId)).size > 1) throw unprocessable('MERGE_NOT_SAME_ROW', 'Các ngăn phải cùng dãy.');
      for (let i = 1; i < us.length; i++) {
        if (us[i].position !== us[i - 1].position + us[i - 1].span) throw unprocessable('MERGE_NOT_ADJACENT', 'Các ngăn phải liền kề nhau.');
      }
      if (new Set(us.map((u) => u.sizeId)).size > 1 || us.some((u) => u.mergedCount !== 1)) {
        throw unprocessable('MERGE_SIZE_MISMATCH', 'Chỉ ghép các ngăn cùng cỡ.');
      }
      const busy = us.filter((u) => u.status !== 'VACANT');
      if (busy.length) throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.', { unitIds: busy.map((u) => u.id) });

      const id = newId();
      const code = us.map((u) => u.code).join('+');
      await q.query(
        `INSERT INTO units (account_id, id, code, zone_id, size_id, position, span, has_power, merged_count, merged_from_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
        [acct, id, code, us[0].zoneId, us[0].sizeId, us[0].position, us.reduce((s, u) => s + u.span, 0),
         us.every((u) => u.hasPower), us.length,
         JSON.stringify(us.map((u) => ({ id: u.id, code: u.code, position: u.position, span: u.span, hasPower: u.hasPower })))],
      );
      await logUnitStatus(q, acct, id, null, 'VACANT', 'MERGED', us.map((u) => u.id).join(','));
      for (const u of us) await logUnitStatus(q, acct, u.id, 'VACANT', 'RETIRED', 'MERGED', id);
      await audit(q, acct, 'MERGE', 'unit', id, { unitIds: ids }, { id, code });
      return (await loadUnits(q, acct, [id]))[0];
    });
    res.status(201).json(unitView(out));
  });

  r.post('/units/:id/split', async (req, res) => {
    const acct = req.auth!.accountId;
    const { parts } = parse(z.object({ parts: z.number().int().min(2) }), req.body);
    const restored = await db.tx(async (q) => {
      const [u] = await loadUnits(q, acct, [req.params.id], true);
      if (!u) throw notFound();
      if (u.mergedCount < 2 || !u.mergedFromJson) throw unprocessable('SPLIT_NOT_MERGED', 'Chỉ tách được ngăn đã gộp.');
      if (u.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.');
      const comps: any[] = u.mergedFromJson;
      if (parts !== comps.length) throw unprocessable('SPLIT_PARTS_MISMATCH', `Ngăn này gộp từ ${comps.length} ngăn.`);
      const olds = await loadUnits(q, acct, comps.map((c) => c.id), true);
      for (const o of olds) await logUnitStatus(q, acct, o.id, o.status, 'VACANT', 'SPLIT', u.id);
      await logUnitStatus(q, acct, u.id, 'VACANT', 'RETIRED', 'SPLIT');
      await audit(q, acct, 'SPLIT', 'unit', u.id, { code: u.code }, { restored: comps.map((c) => c.code) });
      return loadUnits(q, acct, comps.map((c) => c.id));
    });
    res.json({ restored: restored.map(unitView) });
  });

  // ----- Khóa / mở hàng loạt -----
  r.post('/units/bulk-status', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(
      z.object({ unitIds: z.array(z.string()).min(1).max(200), status: z.enum(['MAINTENANCE', 'VACANT']), reason: z.string().max(200).default('') }),
      req.body,
    );
    const out = await db.tx(async (q) => {
      const ids = [...new Set(b.unitIds)];
      const us = await loadUnits(q, acct, ids, true);
      if (us.length !== ids.length) throw notFound('Có ngăn không tồn tại.');
      const from = b.status === 'MAINTENANCE' ? 'VACANT' : 'MAINTENANCE'; // chỉ ngăn trống mới khóa; chỉ ngăn đang khóa mới mở
      const bad = us.filter((u) => u.status !== from);
      if (bad.length) throw conflict(from === 'VACANT' ? 'UNIT_NOT_VACANT' : 'UNIT_NOT_LOCKED', 'Có ngăn không ở trạng thái phù hợp.', { unitIds: bad.map((u) => u.id) });
      for (const u of us) await logUnitStatus(q, acct, u.id, u.status, b.status, b.reason || 'BULK');
      return { updated: us.length };
    });
    res.json(out);
  });

  return r;
}

export { UNIT_STATUS };
