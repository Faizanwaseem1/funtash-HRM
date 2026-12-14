'use client';

import { FormEvent, useEffect, useState } from 'react';
import { brandShortName } from '@/app/components/common/BrandMark';
import { sessionFromAuth, type AuthPayload, type UserSession } from '@/app/lib/auth/session-client';

export type { UserSession };

type AuthMode = 'login' | 'forgot-request' | 'forgot-verify';

export function Login({ onLogin }: { onLogin: (session: UserSession) => void }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  // Primary company name + logo for the header ("<Company> HRM Portal").
  const [brand, setBrand] = useState<{ name: string; logoUrl: string | null }>({ name: '', logoUrl: null });
  useEffect(() => {
    fetch('/api/branding')
      .then(r => (r.ok ? (r.json() as Promise<{ name: string; logoUrl: string | null }>) : null))
      .then(b => { if (b) setBrand(b); })
      .catch(() => {});
  }, []);

  const switchMode = (next: AuthMode, keepNotice = false) => {
    setError('');
    if (!keepNotice) setNotice('');
    setMode(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!identifier.trim() || !password) {
      setError('Please enter your work email and password');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: identifier.trim(), password, rememberMe }),
      });
      const data = (await res.json()) as AuthPayload & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Sign-in failed. Please try again.');
        setLoading(false);
        return;
      }
      // Name, designation and company come from the login record (Users & Access).
      onLogin(sessionFromAuth(data));
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  };

  const handleResetRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const email = identifier.trim();
    if (!email) {
      setError('Please enter your work email');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not send reset code. Please try again.');
        setLoading(false);
        return;
      }
      setNotice(data.message || 'If that email is registered, a 6-digit code has been sent.');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setLoading(false);
      switchMode('forgot-verify', true);
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  };

  const handleResetVerify = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!identifier.trim() || !resetCode.trim() || !newPassword) {
      setError('Please complete all fields');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: identifier.trim(),
          code: resetCode.trim(),
          newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not reset password. Please check your code.');
        setLoading(false);
        return;
      }
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setLoading(false);
      setNotice(data.message || 'Password updated. Please sign in.');
      switchMode('login', true);
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  };

  const title =
    mode === 'login'
      ? `${brandShortName(brand.name)} HRM Portal`
      : mode === 'forgot-request'
        ? 'Reset Password'
        : 'Enter Reset Code';

  const subtitle =
    mode === 'login'
      ? 'Sign in to access your enterprise workspace'
      : mode === 'forgot-request'
        ? 'Enter your work email to receive a 6-digit verification code'
        : 'Enter the 6-digit code sent to your email and choose a new password';

  const eyeIcon = (visible: boolean) =>
    visible
      ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><line x1="2" y1="2" x2="22" y2="22" /></svg>
      : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>;

  return (
    <div className="modern-auth-viewport">
      <style>{`
        .modern-auth-viewport{min-height:100vh;width:100vw;display:flex;align-items:center;justify-content:center;background-color:#030712;background-image:radial-gradient(rgba(255,255,255,0.07) 1px,transparent 1px),radial-gradient(circle at 50% 0%,rgba(37,99,235,0.28) 0%,transparent 60%),radial-gradient(circle at 10% 90%,rgba(6,182,212,0.12) 0%,transparent 50%),radial-gradient(circle at 90% 80%,rgba(99,102,241,0.15) 0%,transparent 50%);background-size:28px 28px,100% 100%,100% 100%,100% 100%;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Segoe UI",Roboto,sans-serif;padding:24px;box-sizing:border-box;-webkit-font-smoothing:antialiased;position:relative;overflow:hidden}
        .ambient-glow-top{position:absolute;top:-120px;left:50%;transform:translateX(-50%);width:600px;height:350px;background:radial-gradient(ellipse at center,rgba(56,189,248,0.18) 0%,transparent 70%);filter:blur(50px);pointer-events:none}
        .modern-auth-card{width:100%;max-width:440px;background:rgba(15,23,42,0.78);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);border:1px solid rgba(255,255,255,0.1);border-radius:24px;box-shadow:0 30px 70px -10px rgba(0,0,0,0.6),0 0 0 1px rgba(255,255,255,0.05),inset 0 1px 0 rgba(255,255,255,0.15);padding:40px 36px 32px;box-sizing:border-box;position:relative;z-index:10}
        .auth-brand-header{display:flex;flex-direction:column;align-items:center;margin-bottom:28px;text-align:center}
        .auth-brand-logo{width:56px;height:56px;border-radius:14px;background:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 25px rgba(0,0,0,0.35);margin-bottom:16px;padding:6px}
        .auth-title{font-size:22px;font-weight:700;color:#f8fafc;letter-spacing:-0.02em;margin:0 0 6px}
        .auth-subtitle{font-size:13.5px;color:#94a3b8;margin:0;line-height:1.4}
        .auth-field{margin-bottom:18px}
        .auth-label{display:block;font-size:12px;font-weight:600;color:#cbd5e1;margin-bottom:8px}
        .auth-input-wrapper{position:relative;display:flex;align-items:center}
        .auth-input-icon{position:absolute;left:14px;color:#64748b;display:flex;align-items:center;justify-content:center;pointer-events:none}
        .auth-input{width:100%;padding:13px 14px 13px 42px;background:rgba(30,41,59,0.6);border:1px solid rgba(148,163,184,0.2);border-radius:12px;color:#fff;font-size:14px;outline:none;transition:all .2s ease;box-sizing:border-box}
        .auth-input:focus{background:rgba(15,23,42,0.95);border-color:#3b82f6;box-shadow:0 0 0 4px rgba(37,99,235,0.25)}
        .auth-input::placeholder{color:#64748b;font-size:13.5px}
        .auth-eye-btn{position:absolute;right:12px;background:transparent;border:none;color:#94a3b8;cursor:pointer;padding:6px;border-radius:6px;display:flex;align-items:center;justify-content:center}
        .auth-eye-btn:hover{color:#f1f5f9;background:rgba(255,255,255,0.06)}
        .auth-meta-row{display:flex;justify-content:space-between;align-items:center;font-size:12.5px;color:#94a3b8;margin-bottom:24px}
        .auth-remember{display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none}
        .auth-remember input{accent-color:#2563eb;cursor:pointer;width:15px;height:15px}
        .auth-link-btn{background:transparent;border:none;color:#60a5fa;font-size:12.5px;font-weight:500;cursor:pointer;padding:0}
        .auth-link-btn:hover{color:#93c5fd;text-decoration:underline}
        .auth-submit-button{width:100%;padding:14px;background:linear-gradient(135deg,#2563eb 0%,#1d4ed8 100%);border:1px solid rgba(255,255,255,0.12);border-radius:12px;color:#fff;font-size:14px;font-weight:600;cursor:pointer;box-shadow:0 4px 18px rgba(37,99,235,0.35);display:flex;align-items:center;justify-content:center;gap:8px}
        .auth-submit-button:hover:not(:disabled){background:linear-gradient(135deg,#3b82f6 0%,#2563eb 100%)}
        .auth-submit-button:disabled{opacity:.65;cursor:not-allowed}
        .auth-error-badge{width:100%;padding:10px 14px;border-radius:8px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);color:#fca5a5;font-size:12.5px;margin-bottom:18px;text-align:center;box-sizing:border-box}
        .auth-notice-badge{width:100%;padding:10px 14px;border-radius:8px;background:rgba(34,197,94,0.12);border:1px solid rgba(34,197,94,0.3);color:#86efac;font-size:12.5px;margin-bottom:18px;text-align:center;box-sizing:border-box}
        .auth-secondary-row{display:flex;justify-content:space-between;align-items:center;margin-top:16px}
        .auth-trust-footer{margin-top:26px;padding-top:18px;border-top:1px solid rgba(255,255,255,0.06);display:flex;justify-content:center;align-items:center;gap:16px;font-size:11.5px;color:#64748b}
        .auth-trust-badge{display:flex;align-items:center;gap:5px}
      `}</style>
      <div className="ambient-glow-top" />
      <div className="modern-auth-card">
        <div className="auth-brand-header">
          <div className="auth-brand-logo">
            <img src={brand.logoUrl || '/funtash-logo.png'} alt={`${brandShortName(brand.name)} logo`} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          </div>
          <h1 className="auth-title">{title}</h1>
          <p className="auth-subtitle">{subtitle}</p>
        </div>

        {error && <div className="auth-error-badge">{error}</div>}
        {notice && <div className="auth-notice-badge">{notice}</div>}

        {mode === 'login' && (
          <form onSubmit={handleSubmit}>
            <div className="auth-field">
              <label className="auth-label">Work Email</label>
              <div className="auth-input-wrapper">
                <span className="auth-input-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
                </span>
                <input required type="email" className="auth-input" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="name@company.com" autoComplete="username" />
              </div>
            </div>
            <div className="auth-field">
              <label className="auth-label">Password</label>
              <div className="auth-input-wrapper">
                <span className="auth-input-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                </span>
                <input required type={showPassword ? 'text' : 'password'} className="auth-input" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••••••" autoComplete="current-password" />
                <button type="button" className="auth-eye-btn" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {eyeIcon(showPassword)}
                </button>
              </div>
            </div>
            <div className="auth-meta-row">
              <label className="auth-remember">
                <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} />
                <span>Remember me</span>
              </label>
              <button type="button" className="auth-link-btn" onClick={() => switchMode('forgot-request')}>
                Forgot password?
              </button>
            </div>
            <button type="submit" className="auth-submit-button" disabled={loading}>
              <span>{loading ? 'Authenticating…' : 'Sign In to Portal'}</span>
              {!loading && <span>→</span>}
            </button>
          </form>
        )}

        {mode === 'forgot-request' && (
          <form onSubmit={handleResetRequest}>
            <div className="auth-field">
              <label className="auth-label">Work Email</label>
              <div className="auth-input-wrapper">
                <span className="auth-input-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
                </span>
                <input required type="email" className="auth-input" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="name@company.com" autoComplete="email" />
              </div>
            </div>
            <button type="submit" className="auth-submit-button" disabled={loading}>
              <span>{loading ? 'Sending Code…' : 'Send Reset Code'}</span>
              {!loading && <span>→</span>}
            </button>
            <div className="auth-secondary-row">
              <button type="button" className="auth-link-btn" onClick={() => switchMode('login')}>
                ← Back to sign in
              </button>
              <button type="button" className="auth-link-btn" onClick={() => switchMode('forgot-verify')}>
                Already have a code?
              </button>
            </div>
          </form>
        )}

        {mode === 'forgot-verify' && (
          <form onSubmit={handleResetVerify}>
            <div className="auth-field">
              <label className="auth-label">Work Email</label>
              <div className="auth-input-wrapper">
                <span className="auth-input-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
                </span>
                <input required type="email" className="auth-input" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="name@company.com" autoComplete="email" />
              </div>
            </div>
            <div className="auth-field">
              <label className="auth-label">6-Digit Reset Code</label>
              <div className="auth-input-wrapper">
                <span className="auth-input-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" /></svg>
                </span>
                <input
                  required
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="auth-input"
                  value={resetCode}
                  onChange={e => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  autoComplete="one-time-code"
                />
              </div>
            </div>
            <div className="auth-field">
              <label className="auth-label">New Password</label>
              <div className="auth-input-wrapper">
                <span className="auth-input-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                </span>
                <input
                  required
                  type={showNewPassword ? 'text' : 'password'}
                  className="auth-input"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
                <button type="button" className="auth-eye-btn" onClick={() => setShowNewPassword(!showNewPassword)} aria-label={showNewPassword ? 'Hide password' : 'Show password'}>
                  {eyeIcon(showNewPassword)}
                </button>
              </div>
            </div>
            <div className="auth-field">
              <label className="auth-label">Confirm New Password</label>
              <div className="auth-input-wrapper">
                <span className="auth-input-icon">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                </span>
                <input
                  required
                  type={showNewPassword ? 'text' : 'password'}
                  className="auth-input"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                />
              </div>
            </div>
            <button type="submit" className="auth-submit-button" disabled={loading}>
              <span>{loading ? 'Updating Password…' : 'Update Password'}</span>
              {!loading && <span>→</span>}
            </button>
            <div className="auth-secondary-row">
              <button type="button" className="auth-link-btn" onClick={() => switchMode('login')}>
                ← Back to sign in
              </button>
              <button type="button" className="auth-link-btn" onClick={() => switchMode('forgot-request')}>
                Resend code
              </button>
            </div>
          </form>
        )}

        <div className="auth-trust-footer">
          <div className="auth-trust-badge">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
            <span>256-Bit SSL Encrypted</span>
          </div>
          <span>•</span>
          <div className="auth-trust-badge">
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#22c55e' }} />
            <span>Biometric Synced</span>
          </div>
        </div>
        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <a href="/pricing" style={{ fontSize: 12.5, color: '#2563eb', fontWeight: 600, textDecoration: 'none' }}>
            View Subscription Plans & Pricing →
          </a>
        </div>
      </div>
    </div>
  );
}
