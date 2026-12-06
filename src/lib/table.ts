import type { Queryable } from '../db/driver';
import { newId } from './util';
import { notFound } from './errors';

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

/**
 * Tầng truy cập dữ liệu chung: MỌI câu lệnh đều tự gắn `account_id = $1`.
 * Endpoint dùng class này thay vì viết SQL rải rác, nên không thể quên lọc tài khoản.
 * Truy cập id của tài khoản khác → không thấy dòng → `notFound` (404).
 */
export class Table<Row = any> {
  constructor(
    readonly table: string,
    readonly cols: string[],
    readonly opts: { json?: string[]; paginated?: boolean; idCol?: string } = {},
  ) {}

  private val(col: string, i: number) {
    return this.opts.json?.includes(col) ? `$${i}::jsonb` : `$${i}`;
  }
  private enc(col: string, v: unknown) {
    return this.opts.json?.includes(col) && v !== null && v !== undefined ? JSON.stringify(v) : v;
  }

  async get(q: Queryable, acct: string, id: string, forUpdate = false): Promise<Row | null> {
    const rows = await q.query<Row>(
      `SELECT * FROM ${this.table} WHERE account_id = $1 AND id = $2 ${forUpdate ? 'FOR UPDATE' : ''}`,
      [acct, id],
    );
    return rows[0] ?? null;
  }

  async need(q: Queryable, acct: string, id: string, forUpdate = false, what = 'Không tìm thấy.'): Promise<Row> {
    const r = await this.get(q, acct, id, forUpdate);
    if (!r) throw notFound(what);
    return r;
  }

  /** `where` dùng dấu `?` làm chỗ tham số, ví dụ `status = ? AND code ILIKE ?`. */
  async list(
    q: Queryable,
    acct: string,
    o: { where?: string; params?: unknown[]; limit?: number; cursor?: string | null; order?: string } = {},
  ): Promise<{ items: Row[]; nextCursor: string | null }> {
    const params: unknown[] = [acct];
    let sql = `SELECT * FROM ${this.table} WHERE account_id = $1`;
    if (o.where) {
      let n = 1;
      sql += ' AND (' + o.where.replace(/\?/g, () => `$${++n}`) + ')';
      params.push(...(o.params ?? []));
    }
    const limit = Math.min(Math.max(o.limit ?? 50, 1), 200);
    if (this.opts.paginated) {
      if (o.cursor) {
        params.push(Number(Buffer.from(o.cursor, 'base64url').toString()));
        sql += ` AND seq < $${params.length}`;
      }
      params.push(limit + 1);
      sql += ` ORDER BY seq DESC LIMIT $${params.length}`;
      const rows = await q.query<any>(sql, params);
      const more = rows.length > limit;
      const items = more ? rows.slice(0, limit) : rows;
      return {
        items,
        nextCursor: more ? Buffer.from(String(items[items.length - 1].seq)).toString('base64url') : null,
      };
    }
    sql += ` ORDER BY ${o.order ?? 'seq'}`;
    return { items: await q.query<Row>(sql, params), nextCursor: null };
  }

  async insert(q: Queryable, acct: string, data: Record<string, unknown>): Promise<Row> {
    const idCol = this.opts.idCol ?? 'id';
    const row: Record<string, unknown> = { [idCol]: newId(), ...data };
    const keys = Object.keys(row).filter((k) => row[k] !== undefined);
    for (const k of keys) if (k !== idCol && !this.cols.includes(k)) throw new Error(`Cột lạ: ${k}`);
    const sql = `INSERT INTO ${this.table} (account_id, ${keys.map(snake).join(', ')})
      VALUES ($1, ${keys.map((k, i) => this.val(k, i + 2)).join(', ')}) RETURNING *`;
    return (await q.query<Row>(sql, [acct, ...keys.map((k) => this.enc(k, row[k]))]))[0];
  }

  async update(q: Queryable, acct: string, id: string, patch: Record<string, unknown>): Promise<Row> {
    const keys = Object.keys(patch).filter((k) => patch[k] !== undefined);
    for (const k of keys) if (!this.cols.includes(k)) throw new Error(`Cột lạ: ${k}`);
    if (!keys.length) return this.need(q, acct, id);
    const sql = `UPDATE ${this.table} SET ${keys.map((k, i) => `${snake(k)} = ${this.val(k, i + 3)}`).join(', ')}
      WHERE account_id = $1 AND id = $2 RETURNING *`;
    const rows = await q.query<Row>(sql, [acct, id, ...keys.map((k) => this.enc(k, patch[k]))]);
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  async remove(q: Queryable, acct: string, id: string): Promise<void> {
    const rows = await q.query(`DELETE FROM ${this.table} WHERE account_id = $1 AND id = $2 RETURNING id`, [acct, id]);
    if (!rows[0]) throw notFound();
  }
}
