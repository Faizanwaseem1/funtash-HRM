import { sites } from '@openai/sites-vite-plugin';
import tailwindcss from '@tailwindcss/postcss';
import vinext from 'vinext';
import { defineConfig } from 'vite';
import hostingConfig from './.openai/hosting.json';
import { cloudflare } from '@cloudflare/vite-plugin';

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  '4397ef7c-6d5b-45c9-b0dd-258993bdf819';

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === 'seatbelt';

// Must match wrangler.local.jsonc so `vinext dev` and `wrangler d1 … --local` share one Miniflare D1.
// Must match wrangler.local.jsonc so vinext + wrangler share one Miniflare D1.
// Do not set compatibility_flags here — vinext/sites already injects nodejs_compat.
const localBindingConfig = {
  main: 'vinext/server/app-router-entry',
  name: 'hrm-local',
  compatibility_date: '2026-05-22',
  d1_databases: [
    {
      binding: 'DB',
      database_name: 'hrm-db',
      database_id: '00000000-0000-4000-8000-000000000000',
      migrations_dir: './drizzle',
    },
  ],
  r2_buckets: [
    {
      binding: 'FILES',
      bucket_name: 'funtash-employee-docs',
    },
  ],
};

export default defineConfig(async () => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= 'false';
  process.env.WRANGLER_LOG_PATH ??= '.wrangler/logs';
  process.env.MINIFLARE_REGISTRY_PATH ??= '.wrangler/registry';

  return {
    css: { postcss: { plugins: [tailwindcss()] } },
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    plugins: [
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        config: localBindingConfig,
      }),
    ],
  };
});