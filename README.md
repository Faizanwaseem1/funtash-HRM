# HRM system

Multi-company HR management app (employees, biometric attendance, payroll, leave, announcements) on Next.js 16 + React 19 via **vinext**, Cloudflare Workers, and D1 (Drizzle).

## Run locally

Requires **Node ≥ 22.13** (Node 24 works). Do **not** use `--remote` against production D1 unless you intentionally export.

```powershell
# 1) Install
npm install

# 2) Local D1 schema (empty DB)
$env:CI = 'true'
npx wrangler d1 migrations apply hrm-db --local -c wrangler.local.jsonc

# 3) Optional: import a dump you already exported
#    npx wrangler d1 export hrm-db --remote --output=prod-dump.sql   # only when logged in
node scripts/import-prod-dump-local.mjs
node scripts/reset-local-superadmin.mjs

# 4) Env (gitignored) — non-working SMTP/WhatsApp/B2 placeholders so local never emails staff
#    .dev.vars and .env.local are already set up for safe local use

# 5) Dev server
npm run dev
```

Open **http://localhost:3000/**

After a prod import, local super admin (password reset for local only):

- Email: `superadmin@funtashtech.com`
- Password: `LocalDevAdmin1` (from `scripts/reset-local-superadmin.mjs`)

Useful commands:

```powershell
# List local tables / counts
node scripts/verify-local-d1.mjs

# Smoke-test login + APIs while the server is running
node scripts/verify-local-auth.mjs
```

Config notes:

- Binding name: `DB` (see `.openai/hosting.json` and `db/index.ts`)
- Local database name: `hrm-db` (`wrangler.local.jsonc` + `vite.config.ts`)
- `prod-dump.sql`, `.dev.vars`, and `.env*` are gitignored
