import mysql from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import * as schema from './schema';
import { createRawDb, type DbClient } from './raw';

export type { DbClient, DbMeta, DbResult, PreparedStatement } from './raw';

const globalForDb = globalThis as unknown as {
  __hrmMysqlPool?: mysql.Pool;
};

function createPool(): mysql.Pool {
  const url = process.env.DATABASE_URL;
  if (url) {
    return mysql.createPool({
      uri: url,
      waitForConnections: true,
      connectionLimit: Number(process.env.DB_POOL_LIMIT || 10),
      queueLimit: 0,
      timezone: 'Z',
    });
  }

  return mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hrm_db',
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_LIMIT || 10),
    queueLimit: 0,
    timezone: 'Z',
  });
}

export function getPool(): mysql.Pool {
  if (!globalForDb.__hrmMysqlPool) {
    globalForDb.__hrmMysqlPool = createPool();
  }
  return globalForDb.__hrmMysqlPool;
}

export function getDb() {
  return drizzle(getPool(), { schema, mode: 'default' });
}

export function getRawDb(): DbClient {
  return createRawDb(getPool());
}
