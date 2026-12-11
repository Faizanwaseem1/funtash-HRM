import type mysql from 'mysql2/promise';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export interface DbMeta {
  changes: number;
  last_row_id: number;
}

export interface DbResult<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: DbMeta;
}

export interface PreparedStatement {
  bind(...values: unknown[]): PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<DbResult<T>>;
  run(): Promise<DbResult>;
  readonly _sql: string;
  readonly _params: unknown[];
}

export interface DbClient {
  prepare(sql: string): PreparedStatement;
  batch<T = Record<string, unknown>>(statements: PreparedStatement[]): Promise<DbResult<T>[]>;
  exec(sql: string): Promise<void>;
}

function normalizeParam(v: unknown): unknown {
  if (v === undefined) return null;
  if (v instanceof Date) return v.getTime();
  return v;
}

function makeStatement(pool: mysql.Pool, sql: string, boundParams: unknown[] = []): PreparedStatement {
  return {
    _sql: sql,
    _params: boundParams,
    bind(...values: unknown[]) {
      return makeStatement(pool, sql, values.map(normalizeParam));
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const [rows] = await pool.query<RowDataPacket[]>(sql, boundParams);
      if (!rows || rows.length === 0) return null;
      const row = rows[0] as Record<string, unknown>;
      if (colName !== undefined) {
        return (row[colName] ?? null) as T | null;
      }
      return row as T;
    },
    async all<T = Record<string, unknown>>(): Promise<DbResult<T>> {
      const [rows] = await pool.query<RowDataPacket[] | ResultSetHeader>(sql, boundParams);
      if (Array.isArray(rows)) {
        return {
          results: rows as unknown as T[],
          success: true,
          meta: { changes: 0, last_row_id: 0 },
        };
      }
      return {
        results: [],
        success: true,
        meta: {
          changes: rows.affectedRows ?? 0,
          last_row_id: rows.insertId ?? 0,
        },
      };
    },
    async run(): Promise<DbResult> {
      const [res] = await pool.query<ResultSetHeader | RowDataPacket[]>(sql, boundParams);
      if (Array.isArray(res)) {
        return { results: res as unknown as Record<string, unknown>[], success: true, meta: { changes: 0, last_row_id: 0 } };
      }
      return {
        results: [],
        success: true,
        meta: {
          changes: res.affectedRows ?? 0,
          last_row_id: res.insertId ?? 0,
        },
      };
    },
  };
}

export function createRawDb(pool: mysql.Pool): DbClient {
  return {
    prepare(sql: string) {
      return makeStatement(pool, sql);
    },
    async batch<T = Record<string, unknown>>(statements: PreparedStatement[]): Promise<DbResult<T>[]> {
      if (statements.length === 0) return [];
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const out: DbResult<T>[] = [];
        for (const stmt of statements) {
          const [res] = await conn.query<RowDataPacket[] | ResultSetHeader>(stmt._sql, stmt._params);
          if (Array.isArray(res)) {
            out.push({ results: res as unknown as T[], success: true, meta: { changes: 0, last_row_id: 0 } });
          } else {
            out.push({
              results: [],
              success: true,
              meta: { changes: res.affectedRows ?? 0, last_row_id: res.insertId ?? 0 },
            });
          }
        }
        await conn.commit();
        return out;
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
  };
}
