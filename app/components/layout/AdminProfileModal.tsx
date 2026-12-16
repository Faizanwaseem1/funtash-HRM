'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type React from 'react';
import { SidebarAvatar } from './SidebarAvatar';
import { Icon, Tabs } from '@/app/components/common/ui-kit';
import { apiFetch } from '@/app/lib/leave/csrf-client';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AdminProfileModal({
  open,
  onClose,
  name,
  email,
  logoUrl,
  isSuper,
  accessRoleName,
  designationLabel,
  companyLabel,
  companyAddress,
  accessLabel,
  cardStyle,
  cardLabelStyle,
  cardValueStyle,
  onNavigateUsersAccess,
  initialTab = 'profile',
  flash,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  email: string;
  logoUrl?: string | null;
  isSuper: boolean;
  accessRoleName?: string | null;
  designationLabel: string;
  companyLabel: string;
  companyAddress?: string | null;
  accessLabel: string;
  cardStyle: React.CSSProperties;
  cardLabelStyle: React.CSSProperties;
  cardValueStyle: React.CSSProperties;
  onNavigateUsersAccess: () => void;
  initialTab?: 'profile' | 'settings';
  flash?: (s: string) => void;
}) {
  const [tab, setTab] = useState<'profile' | 'settings'>(initialTab);
  const [newEmail, setNewEmail] = useState(email);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => {
      setTab(initialTab);
      setNewEmail(email);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError('');
      setSuccess('');
    }, 0);
    return () => clearTimeout(id);
  }, [open, initialTab, email]);

  if (!open) return null;

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmedEmail = newEmail.trim().toLowerCase();
    const currentNormalized = email.trim().toLowerCase();
    const emailChanged = Boolean(trimmedEmail && trimmedEmail !== currentNormalized);
    const passwordChanged = Boolean(newPassword);

    if (!currentPassword) {
      setError('Enter your current password to save changes.');
      return;
    }
    if (!emailChanged && !passwordChanged) {
      setError('Enter a new email address or a new password to update.');
      return;
    }
    if (emailChanged && !EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (passwordChanged) {
      if (newPassword.length < 10 || !/[a-z]/.test(newPassword) || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        setError('New password must be at least 10 characters with uppercase, lowercase, and a number.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('New password and confirmation do not match.');
        return;
      }
      if (newPassword === currentPassword) {
        setError('The new password must be different from your current password.');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/account-settings', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newEmail: emailChanged ? trimmedEmail : undefined,
          newPassword: passwordChanged ? newPassword : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        email?: string;
        emailChanged?: boolean;
        passwordChanged?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not update account settings.');
        return;
      }

      const parts: string[] = [];
      if (data.emailChanged) parts.push('email address');
      if (data.passwordChanged) parts.push('password');
      const msg = `Updated ${parts.join(' and ')} successfully.`;
      setSuccess(msg);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (data.email) setNewEmail(data.email);
      flash?.(msg);
      try { window.dispatchEvent(new Event('hrm:refresh-session')); } catch { /* ignore */ }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '540px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <SidebarAvatar name={name} logoUrl={logoUrl} size={42} />
            <div style={{ minWidth: 0 }}>
              <p className="eyebrow">{isSuper ? 'SUPER ADMINISTRATOR' : (accessRoleName || 'Company admin').toUpperCase()}</p>
              <h2 style={{ margin: 0, wordBreak: 'break-word' }}>{name}</h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                {designationLabel} · {companyLabel}
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <Tabs
          tabs={[
            { key: 'profile' as const, label: 'Profile' },
            { key: 'settings' as const, label: 'Account Settings' },
          ]}
          value={tab}
          onChange={k => { setTab(k); setError(''); setSuccess(''); }}
        />

        {tab === 'profile' ? (
          <>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={cardStyle}>
                  <span style={cardLabelStyle}>Designation</span>
                  <span style={cardValueStyle}>{designationLabel}</span>
                </div>
                <div style={cardStyle}>
                  <span style={cardLabelStyle}>Login email</span>
                  <span style={cardValueStyle}>{email}</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: companyAddress ? '1fr 1fr' : '1fr', gap: '10px' }}>
                <div style={cardStyle}>
                  <span style={cardLabelStyle}>Assigned organization</span>
                  <span style={cardValueStyle}>{companyLabel}</span>
                </div>
                {companyAddress && (
                  <div style={cardStyle}>
                    <span style={cardLabelStyle}>Company address</span>
                    <span style={cardValueStyle}>{companyAddress}</span>
                  </div>
                )}
              </div>

              <div style={cardStyle}>
                <span style={{ ...cardLabelStyle, fontWeight: 600 }}>Access level</span>
                <span style={{ ...cardValueStyle, fontSize: '12.5px' }}>{accessLabel}</span>
              </div>

              <p style={{ margin: 0, fontSize: '11.5px', color: '#64748b' }}>
                Use the <strong>Account Settings</strong> tab to update your login email or password.
              </p>
            </div>

            <div className="modal-footer">
              {isSuper && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    onClose();
                    onNavigateUsersAccess();
                  }}
                >
                  Edit in Users &amp; Access
                </button>
              )}
              <button
                type="button"
                className="primary-btn"
                onClick={() => setTab('settings')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Icon name="lock" size={14} /> Account Settings
              </button>
              <button type="button" className="secondary-btn" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSaveSettings}>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {error && (
                <div style={{ padding: '10px 12px', borderRadius: 8, background: '#fdecec', color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>
                  {error}
                </div>
              )}
              {success && (
                <div style={{ padding: '10px 12px', borderRadius: 8, background: '#e8f6ee', color: '#15803d', fontSize: 12.5, fontWeight: 600 }}>
                  {success}
                </div>
              )}

              <label className="field">
                <span>Login Email Address</span>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={e => setNewEmail(e.target.value)}
                  placeholder="admin@company.com"
                  autoComplete="email"
                />
              </label>

              <label className="field">
                <span>Current Password *</span>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={e => setCurrentPassword(e.target.value)}
                  placeholder="Verify your current password"
                  autoComplete="current-password"
                />
              </label>

              <div className="form-grid">
                <label className="field">
                  <span>New Password (optional)</span>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    placeholder="Leave blank to keep current"
                    autoComplete="new-password"
                  />
                </label>
                <label className="field">
                  <span>Confirm New Password</span>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    autoComplete="new-password"
                    disabled={!newPassword}
                  />
                </label>
              </div>

              <p style={{ margin: 0, fontSize: 11.5, color: '#64748b', lineHeight: 1.45 }}>
                Password must be at least 10 characters and include uppercase, lowercase, and a number. Changing your password signs out other active sessions.
              </p>
            </div>

            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={onClose} disabled={saving}>
                Close
              </button>
              <button type="submit" className="primary-btn" disabled={saving}>
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
