'use client';

import { useCallback, useEffect, useState } from 'react';

type Preset = { label: string; host: string; port: number; security: 'ssl' | 'starttls'; help: string };
type Sender = {
  senderName: string;
  replyTo: string;
  smtpEnabled: boolean;
  smtpPreset: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'ssl' | 'starttls';
  smtpUser: string;
  smtpFrom: string;
  hasPassword: boolean;
  smtpVerifiedAt: number | null;
  smtpLastError: string | null;
  updatedBy: string | null;
  updatedAt: number | null;
  inventoryAdminCopy: boolean;
  inventoryAdminEmail: string;
};

const HELP_STEPS: Record<string, string[]> = {
  gmail: [
    'Open myaccount.google.com → Security.',
    'Turn on 2-Step Verification (if it is off).',
    'Search for "App passwords" (or open myaccount.google.com/apppasswords).',
    'Type a name like "HRM" and click Create.',
    'Copy the 16-letter password and paste it below.',
  ],
  outlook: [
    'Open account.microsoft.com → Security → Advanced security options.',
    'Turn on two-step verification, then choose "Create a new app password".',
    'Copy it and paste it below.',
    'Company Microsoft 365 accounts: your IT admin must enable "Authenticated SMTP" for this mailbox.',
  ],
  yahoo: ['Open Yahoo Account Info → Account Security.', 'Click "Generate app password", name it "HRM".', 'Copy it and paste it below.'],
  zoho: ['Open Zoho Accounts → Security → App Passwords.', 'Generate a new password named "HRM".', 'Copy it and paste it below.'],
  custom: ['Ask whoever manages your company email for:', 'the SMTP server name, the port (465 or 587) and the security type,', 'and a login + password for the mailbox.'],
};

async function readJson(res: Response) {
  try {
    return (await res.json()) as Record<string, any>;
  } catch {
    return {} as Record<string, any>;
  }
}

export function SenderSettings({
  companyId,
  companyName,
  myEmail,
  flash,
  onSaved,
  allCompanies = [],
  onSwitchCompany,
}: {
  companyId: number;
  companyName: string;
  myEmail: string;
  flash: (s: string) => void;
  onSaved: () => void;
  /** All companies this admin manages — enables the company picker and "also use for" boxes. */
  allCompanies?: { id: number; name: string }[];
  onSwitchCompany?: (id: number) => void;
}) {
  const otherCompanies = allCompanies.filter(c => c.id !== companyId);
  const [alsoIds, setAlsoIds] = useState<Set<number>>(new Set());
  const [presets, setPresets] = useState<Record<string, Preset>>({});
  const [platform, setPlatform] = useState<{ provider: string | null; fromEmail: string | null }>({ provider: null, fromEmail: null });
  const [saved, setSaved] = useState<Sender | null>(null);
  const [d, setD] = useState<Sender | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/email-sender?companyId=${companyId}`, { cache: 'no-store' });
    const data = await readJson(res);
    if (!res.ok) {
      setError(data.error || 'Sender settings could not be loaded.');
      return;
    }
    setPresets(data.presets || {});
    setPlatform(data.platform || { provider: null, fromEmail: null });
    const sender = {
      ...(data.sender || {}),
      inventoryAdminCopy: Boolean(data.sender?.inventoryAdminCopy),
      inventoryAdminEmail: String(data.sender?.inventoryAdminEmail || ''),
    } as Sender;
    setSaved(sender);
    setD(sender);
    setPassword('');
    setFields({});
    setError('');
  }, [companyId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!d || !saved) return null;
  const preset = presets[d.smtpPreset] || presets.custom;

  const choosePreset = (key: string) => {
    const p = presets[key];
    // Switching to "Other": don't keep a Gmail/Outlook/Yahoo/Zoho server name in the box — that sends the login to the wrong provider.
    const presetHosts = Object.values(presets).map(x => x.host).filter(Boolean);
    const host = key === 'custom' ? (presetHosts.includes(d.smtpHost) ? '' : d.smtpHost) : p.host;
    setD({ ...d, smtpPreset: key, smtpHost: host, smtpPort: p.port, smtpSecurity: p.security });
  };

  const save = async () => {
    setBusy('save');
    setFields({});
    setError('');
    try {
      const res = await fetch('/api/email-sender', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ companyId, ...d, smtpPassword: password, alsoCompanyIds: Array.from(alsoIds) }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        if (data.fields) setFields(data.fields);
        throw new Error(data.error || 'Could not save.');
      }
      const who = Array.isArray(data.companies) && data.companies.length > 1 ? data.companies.join(', ') : companyName;
      flash(d.smtpEnabled ? `Connected: emails for ${who} will now come from ${d.smtpFrom || d.smtpUser}.` : `Sender settings saved for ${who}.`);
      setAlsoIds(new Set());
      await load();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const test = async () => {
    setBusy('test');
    setError('');
    try {
      const res = await fetch('/api/email-sender', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ companyId, to: myEmail }),
      });
      const data = await readJson(res);
      if (data.error) throw new Error(data.error);
      if (data.status === 'sent') flash(`Test email sent to ${myEmail}. Check your inbox (and spam folder).`);
      else setError(data.message || 'Test failed.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const changed = JSON.stringify(d) !== JSON.stringify(saved) || password !== '' || alsoIds.size > 0;
  const usingOwn = saved.smtpEnabled && saved.hasPassword;
  const input = (key: keyof Sender, label: string, extra: Record<string, unknown> = {}) => (
    <label className={`field ${fields[key as string] ? 'has-error' : ''}`}>
      <span>{label}</span>
      <input
        value={String(d[key] ?? '')}
        onChange={e => setD({ ...d, [key]: key === 'smtpPort' ? Number(e.target.value.replace(/\D/g, '')) : e.target.value })}
        autoComplete="off"
        {...extra}
      />
      {fields[key as string] && <small>{fields[key as string]}</small>}
    </label>
  );

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 16, background: '#fff', marginTop: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h4 style={{ margin: 0, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            Who the email comes from —
            {onSwitchCompany && allCompanies.length > 1 ? (
              <select value={companyId} onChange={e => onSwitchCompany(Number(e.target.value))} aria-label="Company"
                style={{ fontSize: 13, padding: '4px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 700 }}>
                {allCompanies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            ) : companyName}
          </h4>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
            {usingOwn
              ? <>Sending from <b>{saved.smtpFrom || saved.smtpUser}</b> (your own account){saved.smtpVerifiedAt ? ' ✓ connected' : ''}.</>
              : platform.provider
                ? <>Sending through the HRM mail service as <b>{saved.senderName || companyName}</b>{saved.replyTo ? <> — replies go to <b>{saved.replyTo}</b></> : ''}.</>
                : <span style={{ color: '#b91c1c' }}>No email account connected yet — connect your own email below.</span>}
          </p>
        </div>
        <button type="button" className="secondary-btn" onClick={() => setOpen(v => !v)}>{open ? 'Close' : 'Change sender'}</button>
      </div>

      {saved.smtpLastError && usingOwn && (
        <div className="connection-result error" style={{ marginTop: 10 }}>
          <strong>Last send from your account failed</strong>
          <span>{saved.smtpLastError}</span>
        </div>
      )}

      <div style={{ marginTop: 14, border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px', background: '#f8fafc' }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 13, color: '#334155' }}>
          <input
            type="checkbox"
            checked={Boolean(d.inventoryAdminCopy)}
            onChange={e => setD({ ...d, inventoryAdminCopy: e.target.checked })}
            style={{ marginTop: 2 }}
          />
          <span>
            <b>Send inventory emails to admin</b>
            <span style={{ display: 'block', marginTop: 2, fontSize: 12, color: '#64748b' }}>
              Off by default. When on, a copy of allocate and return emails also goes to the address below.
            </span>
          </span>
        </label>
        {d.inventoryAdminCopy && (
          <label className={`field ${fields.inventoryAdminEmail ? 'has-error' : ''}`} style={{ marginTop: 10, marginBottom: 0 }}>
            <span>Admin copy address</span>
            <input
              type="email"
              value={d.inventoryAdminEmail || ''}
              onChange={e => setD({ ...d, inventoryAdminEmail: e.target.value })}
              placeholder="hr@yourcompany.com"
              autoComplete="off"
            />
            {fields.inventoryAdminEmail && <small>{fields.inventoryAdminEmail}</small>}
          </label>
        )}
        {(Boolean(d.inventoryAdminCopy) !== Boolean(saved.inventoryAdminCopy)
          || String(d.inventoryAdminEmail || '') !== String(saved.inventoryAdminEmail || '')) && (
          <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="primary-btn" onClick={save} disabled={busy !== ''}>
              {busy === 'save' ? 'Saving…' : 'Save inventory email setting'}
            </button>
          </div>
        )}
      </div>

      {open && (
        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            {input('senderName', 'Sender name (what people see)', { placeholder: `${companyName} HR` })}
            {input('replyTo', 'Reply-to email (replies go here)', { placeholder: 'hr@yourcompany.com', type: 'email' })}
          </div>

          <div style={{ display: 'grid', gap: 8, margin: '16px 0 10px', fontSize: 12.5, color: '#334155' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: platform.provider ? 'pointer' : 'not-allowed', opacity: platform.provider ? 1 : 0.55 }}>
              <input type="radio" disabled={!platform.provider} checked={!d.smtpEnabled} onChange={() => setD({ ...d, smtpEnabled: false })} />
              <span><b>Use the HRM mail service</b> (recommended, nothing to set up){platform.fromEmail ? ` — sent from ${platform.fromEmail}` : ' — not available on this server'}</span>
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="radio" checked={d.smtpEnabled} onChange={() => setD({ ...d, smtpEnabled: true })} />
              <span><b>Use my own email account</b> — emails come from your Gmail, Outlook or company mailbox</span>
            </label>
          </div>

          {d.smtpEnabled && (
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14 }}>
              <label className="field wide">
                <span>Email provider</span>
                <select value={d.smtpPreset} onChange={e => choosePreset(e.target.value)}>
                  {Object.entries(presets).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
                </select>
              </label>

              <div style={{ fontSize: 11.5, color: '#475569', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', margin: '10px 0', lineHeight: 1.6 }}>
                <b>{d.smtpPreset === 'custom' ? 'How to connect your company mailbox' : 'How to get an app password'}</b>
                <ol style={{ margin: '4px 0 0 18px', padding: 0 }}>
                  {(HELP_STEPS[d.smtpPreset] || HELP_STEPS.custom).map(s => <li key={s}>{s}</li>)}
                </ol>
                <div style={{ marginTop: 6, color: '#64748b' }}>
                  {d.smtpPreset === 'custom'
                    ? 'Use the mailbox password (the one you use to log in to webmail). It is stored encrypted and never shown again.'
                    : 'Your normal password will not work. The app password is stored encrypted and never shown again.'}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                {input('smtpUser', 'Email address (login)', { placeholder: 'hr@yourcompany.com' })}
                <label className={`field ${fields.smtpPassword ? 'has-error' : ''}`}>
                  <span>{d.smtpPreset === 'custom' ? 'Mailbox password' : 'App password'}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                      placeholder={saved.hasPassword ? '•••••••• (saved — leave empty to keep)' : d.smtpPreset === 'custom' ? 'mailbox password' : 'paste the app password'} autoComplete="new-password" style={{ flex: 1 }} />
                    <button type="button" className="secondary-btn" style={{ padding: '0 10px' }} onClick={() => setShowPassword(v => !v)}>
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {fields.smtpPassword && <small>{fields.smtpPassword}</small>}
                </label>
                {input('smtpFrom', 'Send from (usually the same address)', { placeholder: d.smtpUser || 'hr@yourcompany.com' })}
              </div>

              {d.smtpPreset === 'custom' && (
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10, marginTop: 10 }}>
                  {input('smtpHost', 'SMTP server', { placeholder: 'mail.yourcompany.com' })}
                  {input('smtpPort', 'Port', { inputMode: 'numeric', placeholder: '465' })}
                  <label className="field">
                    <span>Security</span>
                    <select value={d.smtpSecurity} onChange={e => setD({ ...d, smtpSecurity: e.target.value as 'ssl' | 'starttls' })}>
                      <option value="ssl">SSL (465)</option>
                      <option value="starttls">STARTTLS (587)</option>
                    </select>
                  </label>
                </div>
              )}
              {preset && d.smtpPreset !== 'custom' && (
                <small style={{ display: 'block', marginTop: 8, color: '#94a3b8', fontSize: 11 }}>Server: {preset.host}:{preset.port} ({preset.security.toUpperCase()})</small>
              )}
            </div>
          )}

          {error && (
            <div className="connection-result error" style={{ marginTop: 12 }}>
              <strong>{error}</strong>
            </div>
          )}

          {otherCompanies.length > 0 && (
            <div style={{ marginTop: 14, border: '1px solid #dbeafe', background: '#f8fbff', borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <b style={{ fontSize: 12.5, color: '#1e3a8a' }}>Also use this sender for:</b>
                <button type="button" className="link-button" style={{ fontSize: 12 }}
                  onClick={() => setAlsoIds(alsoIds.size === otherCompanies.length ? new Set() : new Set(otherCompanies.map(c => c.id)))}>
                  {alsoIds.size === otherCompanies.length ? 'Unselect all' : 'Select all companies'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {otherCompanies.map(c => {
                  const on = alsoIds.has(c.id);
                  return (
                    <label key={c.id} style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, cursor: 'pointer',
                      fontSize: 12.5, fontWeight: 600, border: `1px solid ${on ? '#2563eb' : '#e2e8f0'}`,
                      background: on ? '#eff6ff' : '#fff', color: on ? '#1d4ed8' : '#334155',
                    }}>
                      <input type="checkbox" checked={on} onChange={() => {
                        const next = new Set(alsoIds);
                        if (next.has(c.id)) next.delete(c.id); else next.add(c.id);
                        setAlsoIds(next);
                      }} />
                      {c.name}
                    </label>
                  );
                })}
              </div>
              <p style={{ margin: '8px 0 0', fontSize: 11.5, color: '#64748b' }}>
                The ticked companies get exactly the same sender name, reply-to and mailbox (password included) when you save.
              </p>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <button type="button" className="secondary-btn" onClick={test} disabled={busy !== '' || changed}
              title={changed ? 'Save first' : `Sends a short test to ${myEmail}`}>
              {busy === 'test' ? 'Sending…' : `✉ Send test to ${myEmail || 'me'}`}
            </button>
            <button type="button" className="primary-btn" onClick={save} disabled={busy !== '' || !changed}>
              {busy === 'save' ? (d.smtpEnabled ? 'Checking login…' : 'Saving…')
                : `${d.smtpEnabled ? 'Connect & save' : 'Save'}${alsoIds.size ? ` for ${alsoIds.size + 1} companies` : ''}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
