'use client';

/**
 * Shared UI pieces so every page looks and behaves the same.
 *  - Buttons: use the CSS classes  primary-btn | secondary-btn | danger-btn  (+ btn-sm for small).
 *  - StatusBadge, Tabs, RowMenu (the "⋯" menu), useConfirm (styled confirm pop-up), Icon.
 * Colours come from globals.css (--brand #382665, red only for delete/danger).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/* ---------------- Icons (simple line icons, no emojis) ---------------- */
const PATHS: Record<string, ReactNode> = {
  more: <><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
  trash: <><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></>,
  download: <><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>,
  upload: <><path d="M12 21V9" /><path d="m7 14 5-5 5 5" /><path d="M5 3h14" /></>,
  plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.1 6.1C3.6 7.8 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5-1.4" /></>,
  file: <><path d="M14 3H6v18h12V7Z" /><path d="M14 3v4h4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  phone: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" />,
  card: <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2 21a7 7 0 0 1 14 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M22 21a7 7 0 0 0-4-6.3" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  refresh: <><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8" /><path d="M21 3v5h-5" /></>,
  check: <path d="M5 12l5 5L20 7" />,
  x: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
  send: <><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  lock: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>,
  pin: <><path d="M12 17v5" /><path d="M9 3h6l-1 6 3 4H7l3-4Z" /></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9Z" />,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10 21a2 2 0 0 0 4 0" /></>,
  device: <><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M10 18h4" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  monitor: <><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  alert: <><path d="M12 3 2 21h20Z" /><path d="M12 10v5M12 18h.01" /></>,
  building: <><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1" /></>,
};

export function Icon({ name, size = 14 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      {PATHS[name] ?? null}
    </svg>
  );
}

/* ---------------- Status badge (one style everywhere) ---------------- */
const TONES: Record<string, string> = {
  active: 'good', present: 'good', approved: 'good', verified: 'good', processed: 'good', online: 'good', paid: 'good', shown: 'good',
  achieved: 'good', acknowledged: 'good', finalized: 'good', praise: 'good', milestone: 'good',
  inactive: 'bad', absent: 'bad', rejected: 'bad', offline: 'bad', cancelled: 'bad', unverified: 'bad', missed: 'bad', warning: 'bad', expired: 'bad', suspended: 'bad', failed: 'bad',
  pending: 'warn', late: 'warn', draft: 'warn', paused: 'warn', trial: 'warn', past_due: 'warn', submitted: 'brand', coaching: 'brand', feedback: 'brand', shared: 'good', private_hr: 'muted',
  archived: 'muted', hidden: 'muted', closed: 'muted', refunded: 'muted', none: 'muted',
};
export function StatusBadge({ status, label, tone, title }: { status: string; label?: string; tone?: 'good' | 'bad' | 'warn' | 'muted' | 'brand'; title?: string }) {
  const key = String(status || '').toLowerCase();
  const t = tone || TONES[key] || 'muted';
  const text = label ?? (key ? key.charAt(0).toUpperCase() + key.slice(1) : '—');
  return <span className={`ui-badge ${t}`} title={title}>{text}</span>;
}

/* ---------------- Tabs ---------------- */
export function Tabs<K extends string | number>({
  tabs,
  value,
  onChange,
}: {
  tabs: readonly { key: K; label: string; disabled?: boolean; badge?: string | number }[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <div className="ui-tabs" role="tablist">
      {tabs.map(t => (
        <button
          key={String(t.key)}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          disabled={t.disabled}
          className={value === t.key ? 'active' : ''}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.badge !== undefined && t.badge !== '' && <span className="ui-tab-badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------------- "⋯" row menu ---------------- */
export type RowMenuItem = { label: string; icon?: string; onClick: () => void; danger?: boolean; disabled?: boolean; hidden?: boolean };

export function RowMenu({ items, label = 'More actions' }: { items: RowMenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number }>({ top: 0, right: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const closeOnScroll = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    window.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('resize', closeOnScroll);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('resize', closeOnScroll);
    };
  }, [open]);

  const toggle = () => {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const right = Math.max(8, window.innerWidth - rect.right);
      if (spaceBelow < 220 && rect.top > 220) {
        setPos({ bottom: window.innerHeight - rect.top + 4, right });
      } else {
        setPos({ top: rect.bottom + 4, right });
      }
    }
    setOpen(o => !o);
  };

  const shown = items.filter(i => !i.hidden);
  return (
    <div className="ui-menu" ref={ref} onClick={e => e.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        className="ui-menu-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div
          className="ui-menu-list"
          role="menu"
          style={{
            position: 'fixed',
            top: pos.top !== undefined ? pos.top : 'auto',
            bottom: pos.bottom !== undefined ? pos.bottom : 'auto',
            left: 'auto',
            right: pos.right,
            zIndex: 9999,
            minWidth: 190,
          }}
        >
          {shown.map(i => (
            <button key={i.label} type="button" role="menuitem" disabled={i.disabled}
              className={i.danger ? 'danger' : ''}
              onClick={() => { setOpen(false); i.onClick(); }}>
              {i.icon && <Icon name={i.icon} />}
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Styled confirm pop-up (replaces the browser's OK/Cancel box) ---------------- */
type ConfirmOpts = { title: string; message?: ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean };

export function useConfirm(): [(o: ConfirmOpts) => Promise<boolean>, ReactNode] {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>(resolve => setState({ ...o, resolve })), []);
  const done = (v: boolean) => { state?.resolve(v); setState(null); };
  const node = state ? (
    <div className="modal-backdrop" style={{ zIndex: 10050 }} onMouseDown={e => { if (e.currentTarget === e.target) done(false); }}>
      <div className="modal" role="alertdialog" aria-modal="true" style={{ maxWidth: 440 }}>
        <div className="modal-header">
          <h2 style={{ fontSize: 16, margin: 0 }}>{state.title}</h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={() => done(false)}>×</button>
        </div>
        {state.message && <div className="modal-body" style={{ fontSize: 13, color: '#475569', lineHeight: 1.55 }}>{state.message}</div>}
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={() => done(false)}>{state.cancelLabel || 'Cancel'}</button>
          <button type="button" className={state.danger ? 'danger-btn' : 'primary-btn'} autoFocus onClick={() => done(true)}>
            {state.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  ) : null;
  return [confirm, node];
}

/* ---------------- Password-confirmed pop-up for destructive actions ---------------- */
type PasswordConfirmOpts = {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  passwordLabel?: string;
  passwordPlaceholder?: string;
  danger?: boolean;
};

export function usePasswordConfirm(): [(o: PasswordConfirmOpts) => Promise<string | null>, ReactNode] {
  const [state, setState] = useState<(PasswordConfirmOpts & { resolve: (v: string | null) => void }) | null>(null);
  const [password, setPassword] = useState('');
  const confirmWithPassword = useCallback((o: PasswordConfirmOpts) => {
    setPassword('');
    return new Promise<string | null>(resolve => setState({ ...o, resolve }));
  }, []);
  const done = (v: string | null) => {
    state?.resolve(v);
    setState(null);
    setPassword('');
  };
  const node = state ? (
    <div className="modal-backdrop" style={{ zIndex: 10050 }} onMouseDown={e => { if (e.currentTarget === e.target) done(null); }}>
      <form
        className="modal"
        role="alertdialog"
        aria-modal="true"
        style={{ maxWidth: 440 }}
        onSubmit={e => {
          e.preventDefault();
          if (!password.trim()) return;
          done(password);
        }}
      >
        <div className="modal-header">
          <h2 style={{ fontSize: 16, margin: 0 }}>{state.title}</h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={() => done(null)}>×</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {state.message && <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.55 }}>{state.message}</div>}
          <label className="field" style={{ margin: 0 }}>
            <span>{state.passwordLabel || 'Enter your Super Admin password to confirm'}</span>
            <input
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              placeholder={state.passwordPlaceholder || 'Super Admin password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={() => done(null)}>{state.cancelLabel || 'Cancel'}</button>
          <button type="submit" className={state.danger ? 'danger-btn' : 'primary-btn'} disabled={!password.trim()}>
            {state.confirmLabel || 'Confirm'}
          </button>
        </div>
      </form>
    </div>
  ) : null;
  return [confirmWithPassword, node];
}

/* ---------------- Sorting by Employee ID (GX/0001 before GX/0002, empty last) ---------------- */
export function compareStaffId(a: string, b: string) {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
