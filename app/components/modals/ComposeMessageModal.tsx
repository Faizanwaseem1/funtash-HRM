'use client';

import { FormEvent, useEffect, useState } from 'react';
import { BroadcastResult } from '@/app/types/hrm';
import { useCompanies } from '@/app/hooks/useCompanies';

function ChannelResultRow({ name, result }: { name: string; result: BroadcastResult }) {
  return (
    <div className="channel-result-row">
      <div>
        <strong>{name}</strong>
        <span>{result.message}</span>
      </div>
      <div>
        <b>{result.accepted}</b>
        <small>accepted</small>
      </div>
      <div>
        <b>{result.failed}</b>
        <small>failed</small>
      </div>
      <div>
        <b>{result.skipped}</b>
        <small>skipped</small>
      </div>
    </div>
  );
}

export function ComposeMessageModal({
  recipientFallback,
  close,
  flash,
}: {
  recipientFallback: number;
  close: () => void;
  flash: (s: string) => void;
}) {
  const { companyNames } = useCompanies();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [targetCompany, setTargetCompany] = useState<string>('All Companies');
  const [sendVia, setSendVia] = useState<'email' | 'whatsapp' | 'both'>('email');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    status: string;
    recipients: number;
    channels: { email: BroadcastResult; whatsapp: BroadcastResult };
  } | null>(null);
  const [settings, setSettings] = useState<{
    recipients: { active: number; email: number; whatsapp: number };
    settings: {
      email: { configured: boolean; provider: string; senderEmail: string };
      whatsapp: { configured: boolean; provider: string; groupMessaging: boolean };
    };
  } | null>(null);

  useEffect(() => {
    fetch('/api/communications/broadcast', { cache: 'no-store' })
      .then(async response => {
        if (response.ok) setSettings(await response.json());
      })
      .catch(() => {});
  }, []);

  const selectedChannels =
    sendVia === 'both' ? ['email', 'whatsapp'] : sendVia === 'email' ? ['email'] : ['whatsapp'];
  const recipients = settings?.recipients.active || recipientFallback;

  const prepare = (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (subject.trim().length < 2) {
      setError('Subject is required.');
      return;
    }
    if (message.trim().length < 2) {
      setError('Message is required.');
      return;
    }
    setConfirming(true);
  };

  const send = async () => {
    if (sending) return;
    setSending(true);
    setError('');
    const idempotencyKey = crypto.randomUUID();
    try {
      const response = await fetch('/api/communications/broadcast', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          subject: subject.trim(),
          message: message.trim(),
          channels: selectedChannels,
          idempotencyKey,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        status: string;
        recipients: number;
        channels: { email: BroadcastResult; whatsapp: BroadcastResult };
      };
      if (!response.ok) throw new Error(data.error || 'Message could not be sent.');
      setResult(data);
      setConfirming(false);
      flash(
        data.status === 'accepted'
          ? 'Message accepted successfully'
          : 'Broadcast completed with attention required'
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Message could not be sent.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal compose-modal" onSubmit={prepare}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">EMPLOYEE COMMUNICATION</p>
            <h2>Compose Message</h2>
            <p>Send one secure broadcast without exposing employee contact lists.</p>
          </div>
          <button type="button" className="modal-close-btn" onClick={close}>
            ×
          </button>
        </div>
        <div className="modal-body">
          {result ? (
            <div className="broadcast-result">
              <span className={result.status === 'accepted' ? 'success' : 'warning'}>
                {result.status === 'accepted' ? '✓' : '!'}
              </span>
              <h3>
                {result.status === 'accepted'
                  ? 'Message accepted successfully'
                  : 'Broadcast completed with partial or failed delivery'}
              </h3>
              <p>{result.recipients} active employees evaluated.</p>
              <ChannelResultRow name="Email" result={result.channels.email} />
              <ChannelResultRow name="WhatsApp" result={result.channels.whatsapp} />
            </div>
          ) : confirming ? (
            <div className="broadcast-confirm">
              <span>✉</span>
              <h3>Confirm employee broadcast</h3>
              <p>
                Send this message to <strong>{recipients} active employees</strong> via{' '}
                <strong>
                  {sendVia === 'both' ? 'Email and WhatsApp' : sendVia === 'email' ? 'Email' : 'WhatsApp'}
                </strong>
                ?
              </p>
              <dl>
                <div>
                  <dt>Target Company</dt>
                  <dd><strong>{targetCompany}</strong></dd>
                </div>
                <div>
                  <dt>Subject</dt>
                  <dd>{subject}</dd>
                </div>
                <div>
                  <dt>Message preview</dt>
                  <dd>
                    {message.slice(0, 180)}
                    {message.length > 180 ? '…' : ''}
                  </dd>
                </div>
              </dl>
            </div>
          ) : (
            <>
              <div className="recipient-banner">
                <div>
                  <strong>Recipients: {targetCompany === 'All Companies' ? `${recipients} Active Employees (Both Companies)` : `Active Employees in ${targetCompany}`}</strong>
                  <span>Email and verified WhatsApp availability is checked securely when sending.</span>
                </div>
                <span>Target Company</span>
              </div>
              <div className="form-grid compose-grid">
                <label className="field wide">
                  <span>Target Company *</span>
                  <select
                    value={targetCompany}
                    onChange={e => setTargetCompany(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12.5px',
                      color: '#0f172a',
                      background: '#ffffff',
                    }}
                  >
                    <option value="All Companies">🏢 All Companies</option>
                    {companyNames.map(name => (
                      <option key={name} value={name}>
                        🔹 {name} only
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field wide">
                  <span>Subject *</span>
                  <input
                    value={subject}
                    maxLength={200}
                    placeholder="Message subject"
                    onChange={e => setSubject(e.target.value)}
                  />
                </label>
                <label className="field wide">
                  <span>Message</span>
                  <textarea
                    value={message}
                    maxLength={5000}
                    placeholder="Write your employee message…"
                    onChange={e => setMessage(e.target.value)}
                  />
                  <small>{message.length}/5000</small>
                </label>
                <fieldset className="channel-picker wide">
                  <legend>Send Via</legend>
                  {(
                    [
                      ['email', '✉', 'Email'],
                      ['whatsapp', '◉', 'WhatsApp'],
                      ['both', '✦', 'Email + WhatsApp'],
                    ] as const
                  ).map(([value, icon, label]) => (
                    <label className={sendVia === value ? 'selected' : ''} key={value}>
                      <input
                        type="radio"
                        name="sendVia"
                        value={value}
                        checked={sendVia === value}
                        onChange={() => setSendVia(value)}
                      />
                      <span>{icon}</span>
                      <strong>{label}</strong>
                    </label>
                  ))}
                </fieldset>
              </div>
              <div className="provider-status">
                <div>
                  <span
                    className={`config-dot ${settings?.settings.email.configured ? 'ready' : 'missing'}`}
                  />
                  <strong>Email · {settings?.settings.email.provider || 'Resend'}</strong>
                  <small>
                    {settings?.settings.email.configured
                      ? `Ready${settings.settings.email.senderEmail ? ' · ' + settings.settings.email.senderEmail : ''}`
                      : 'Secure provider configuration required'}
                  </small>
                </div>
                <div>
                  <span
                    className={`config-dot ${settings?.settings.whatsapp.configured ? 'ready' : 'missing'}`}
                  />
                  <strong>WhatsApp · Official Cloud API</strong>
                  <small>
                    {settings?.settings.whatsapp.configured
                      ? 'Ready for approved template messages'
                      : 'Meta Business configuration required'}
                  </small>
                </div>
              </div>
            </>
          )}
          {error && (
            <div className="connection-result error">
              <strong>! {error}</strong>
            </div>
          )}
        </div>
        <div className="modal-footer">
          {result ? (
            <button type="button" className="primary-btn" onClick={close}>
              Done
            </button>
          ) : confirming ? (
            <>
              <button
                type="button"
                className="secondary-btn"
                disabled={sending}
                onClick={() => setConfirming(false)}
              >
                Back
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={sending}
                onClick={send}
              >
                {sending ? 'Sending…' : 'Confirm & Send'}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="secondary-btn" onClick={close}>
                Cancel
              </button>
              <button className="primary-btn">Send Message</button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
