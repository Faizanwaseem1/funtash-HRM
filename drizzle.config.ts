import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  out: './drizzle',
  schema: './db/schema.ts',
  dialect: 'sqlite',
  dbCredentials: {
    url: 'file:./.wrangler/state/v3/d1/miniflare-D1DatabaseObject/27f107023520f4a218f46ceac2dc46672f693e61977fd2eb08f514c0764f9935.sqlite',
  },
});