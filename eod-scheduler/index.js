// HRM daily report scheduler. Secret EOD_CRON_SECRET must match the one set on the HRM worker.
async function tick(env) {
  const res = await env.HRM.fetch('https://hrm.internal/api/reports/eod/cron', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.EOD_CRON_SECRET}` },
  });
  const text = await res.text();
  if (!res.ok) console.error('EOD tick failed', res.status, text);
  else console.log('EOD tick', text);
  return { status: res.status, body: text };
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(tick(env));
  },
  // Opening the scheduler URL in a browser runs one check immediately (handy for testing).
  async fetch(_request, env) {
    const r = await tick(env);
    return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } });
  },
};
