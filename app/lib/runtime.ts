import { getRawDb, type DbClient } from '@/db';

export type RuntimeEnv = NodeJS.ProcessEnv & { DB: DbClient };

export function getRuntimeEnv(): RuntimeEnv {
  return new Proxy(process.env as RuntimeEnv, {
    get(target, prop) {
      if (prop === 'DB') return getRawDb();
      return target[prop as keyof NodeJS.ProcessEnv];
    },
  });
}

export function waitUntil(promise: Promise<unknown>): void {
  void Promise.resolve(promise).catch((err) => {
    console.error('[background task error]', err);
  });
}
