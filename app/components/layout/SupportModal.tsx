'use client';

import { FormEvent, useEffect, useState } from 'react';

export function SupportModal({
  open,
  onClose,
  flash,
  planCode,
  planName,
}: {
  open: boolean;
  onClose: () => void;
  flash: (s: string) => void;
  planCode?: string | null;
  planName?: string | null;
}) {
  const [supportEmail, setSupportEmail] = useState<string | null>(null);
  const [supportWhatsapp, setSupportWhatsapp] = useState<string | null>(null);
  const [supportHours, setSupportHours] = useState('');
  const [enterpriseNote, setEnterpriseNote] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    fetch('/api/support', { cache: 'no-store' })
      .then(r => r.json() as Promise<{
        supportEmail?: string | null;
        supportWhatsapp?: string | null;
        supportHours?: string;
        enterprisePriorityNote?: string;
      }>)
      .then(d => {
        setSupportEmail(d.supportEmail || null);
        setSupportWhatsapp(d.supportWhatsapp || null);
        setSupportHours(d.supportHours || '');
        setEnterpriseNote(d.enterprisePriorityNote || '');
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const isBusiness = planCode === 'business';
  const isEnterprise = planCode === 'enterprise';
  const tierLabel = isEnterprise
    ? 'Priority Support & Dedicated Onboarding'
    : isBusiness
      ? 'Email & WhatsApp Support (Business Hours)'
      : 'Email Support';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const r = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject, message }),
      });
      const d = (await r.json()) as { ok?: boolean; emailed?: boolean; sentTo?: string; notice?: string; error?: string };
      if (!r.ok) {
        setError(d.error || 'Could not send support email.');
        return;
      }
      if (d.emailed === false) {
        setError(d.notice || 'Outgoing SMTP is not configured in local dev. Click "Open in Gmail" below to send.');
        return;
      }
      flash(`Support request emailed to ${d.sentTo || 'support'}.`);
      setSubject('');
      setMessage('');
      onClose();
    } finally {
      setSending(false);
    }
  };

  const gmailHref = supportEmail
    ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(supportEmail)}&su=${encodeURIComponent(
        `${isEnterprise ? '[PRIORITY · Enterprise]' : `[HRM Support · ${planName || 'Starter'}]`} ${subject || 'Support Request'}`,
      )}&body=${encodeURIComponent(message)}`
    : undefined;

  const waDigits = (supportWhatsapp || '').replace(/\D/g, '');
  const waHref = waDigits
    ? `https://wa.me/${waDigits.startsWith('0') ? '92' + waDigits.slice(1) : waDigits}?text=${encodeURIComponent(
        `${isEnterprise ? '[PRIORITY · Enterprise] ' : ''}Hi Support (${planName || 'Business'} Plan): ${subject ? subject + ' — ' : ''}${message}`,
      )}`
    : undefined;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 540 }}>
        <div className="modal-header">
          <div>
            <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: isEnterprise ? '#7c3aed' : '#2563eb', textTransform: 'uppercase' }}>
              {planName ? `${planName} Plan · ` : ''}{tierLabel}
            </p>
            <h2>{isEnterprise ? 'Priority & Dedicated Support' : 'Contact Support'}</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            {isEnterprise && enterpriseNote && (
              <div style={{ marginBottom: 12, padding: '10px 12px', background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: 8, fontSize: 12.5, color: '#5b21b6', fontWeight: 600 }}>
                ★ {enterpriseNote}
              </div>
            )}

            <div style={{ marginBottom: 12, padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12.5, color: '#334155', display: 'grid', gap: 4 }}>
              {supportEmail && <div>Support Email: <strong>{supportEmail}</strong></div>}
              {(isBusiness || isEnterprise) && supportWhatsapp && (
                <div>
                  WhatsApp Support: <strong>{supportWhatsapp}</strong>
                  {!isEnterprise && supportHours ? <span style={{ color: '#64748b' }}> ({supportHours})</span> : null}
                </div>
              )}
              {!isBusiness && !isEnterprise && (
                <div style={{ fontSize: 11.5, color: '#64748b' }}>
                  Starter includes Email Support. Upgrade to Business or Enterprise for WhatsApp &amp; Priority support.
                </div>
              )}
            </div>

            {error && (
              <div style={{ marginBottom: 12, padding: '9px 12px', background: '#fef2f2', color: '#b91c1c', borderRadius: 8, fontSize: 12.5 }}>
                {error}
              </div>
            )}
            <div className="form-grid">
              <label className="field wide">
                <span>Subject *</span>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  placeholder="e.g. Need help with payroll or adding extra employees"
                />
              </label>
              <label className="field wide">
                <span>Message *</span>
                <textarea
                  rows={5}
                  required
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  placeholder="Describe your question or issue…"
                />
              </label>
            </div>
          </div>
          <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {gmailHref && (
                <a href={gmailHref} target="_blank" rel="noopener noreferrer" className="secondary-btn" style={{ textDecoration: 'none' }}>
                  Open in Gmail
                </a>
              )}
              {(isBusiness || isEnterprise) && waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="secondary-btn"
                  style={{ textDecoration: 'none', borderColor: '#16a34a', color: '#15803d', background: '#f0fdf4' }}
                >
                  {isEnterprise ? 'Priority WhatsApp' : 'WhatsApp Support'}
                </a>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="secondary-btn" onClick={onClose}>Cancel</button>
              <button type="submit" className="primary-btn" disabled={sending}>
                {sending ? 'Sending…' : isEnterprise ? 'Send Priority Email' : 'Send Email'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
