import path from 'node:path';
import fs from 'node:fs';
import { config } from '../config';

/** Chạy được SQL; dùng cho cả kết nối thường lẫn bên trong giao dịch. */
export interface Queryable {
  /** Trả về mảng dòng, khóa đã đổi snake_case → camelCase (chỉ cấp ngoài cùng). */
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  kind: 'pg' | 'pglite';
}

const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
function camelizeRows(rows: any[]): any[] {
  return rows.map((r) => {
    const o: any = {};
    for (const k of Object.keys(r)) o[camel(k)] = r[k];
    return o;
  });
}

// bigint (20) và numeric (1700) → number; date (1082) giữ nguyên chuỗi YYYY-MM-DD.
const toNumber = (v: string) => Number(v);
const keepString = (v: string) => v;

async function createPg(url: string): Promise<Db> {
  const pg = await import('pg');
  pg.types.setTypeParser(20, toNumber);
  pg.types.setTypeParser(1700, toNumber);
  pg.types.setTypeParser(1082, keepString);
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return {
    kind: 'pg',
    async query(sql, params = []) {
      return camelizeRows((await pool.query(sql, params as any[])).rows);
    },
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = await fn({
          query: async (sql, params = []) => camelizeRows((await c.query(sql, params as any[])).rows),
        });
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    close: () => pool.end(),
  };
}

async function createPglite(dir: string | null): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dir) fs.mkdirSync(path.dirname(path.resolve(dir)), { recursive: true });
  const db = new PGlite(dir ?? undefined);
  const opts = { parsers: { 20: toNumber, 1700: toNumber, 1082: keepString } };
  await db.waitReady;
  return {
    kind: 'pglite',
    async query(sql, params = []) {
      return camelizeRows((await db.query(sql, params as any[], opts)).rows as any[]);
    },
    tx(fn) {
      return db.transaction((t) =>
        fn({ query: async (sql, params = []) => camelizeRows((await t.query(sql, params as any[], opts)).rows as any[]) }),
      );
    },
    close: () => db.close(),
  };
}

/** `memory` = PGlite trong RAM (test). */
export async function createDb(opts: { memory?: boolean } = {}): Promise<Db> {
  if (config.databaseUrl && !opts.memory) return createPg(config.databaseUrl);
  return createPglite(opts.memory ? null : config.pgliteDir);
}
