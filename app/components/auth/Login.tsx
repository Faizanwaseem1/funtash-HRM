'use client';

import { FormEvent, useEffect, useState } from 'react';
import { brandShortName } from '@/app/components/common/BrandMark';
import { sessionFromAuth, type AuthPayload, type UserSession } from '@/app/lib/auth/session-client';

export type { UserSession };

export function Login({ onLogin }: { onLogin: (session: UserSession) => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Primary company name + logo for the header ("<Company> HRM Portal").
  const [brand, setBrand] = useState<{ name: string; logoUrl: string | null }>({ name: '', logoUrl: null });
  useEffect(() => {
    fetch('/api/branding')
      .then(r => (r.ok ? (r.json() as Promise<{ name: string; logoUrl: string | null }>) : null))
      .then(b => { if (b) setBrand(b); })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('Please enter your work email and password');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: identifier.trim(), password }),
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
        .auth-submit-button{width:100%;padding:14px;background:linear-gradient(135deg,#2563eb 0%,#1d4ed8 100%);border:1px solid rgba(255,255,255,0.12);border-radius:12px;color:#fff;font-size:14px;font-weight:600;cursor:pointer;box-shadow:0 4px 18px rgba(37,99,235,0.35);display:flex;align-items:center;justify-content:center;gap:8px}
        .auth-submit-button:hover:not(:disabled){background:linear-gradient(135deg,#3b82f6 0%,#2563eb 100%)}
        .auth-submit-button:disabled{opacity:.65;cursor:not-allowed}
        .auth-error-badge{width:100%;padding:10px 14px;border-radius:8px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);color:#fca5a5;font-size:12.5px;margin-bottom:18px;text-align:center}
        .auth-trust-footer{margin-top:26px;padding-top:18px;border-top:1px solid rgba(255,255,255,0.06);display:flex;justify-content:center;align-items:center;gap:16px;font-size:11.5px;color:#64748b}
        .auth-trust-badge{display:flex;align-items:center;gap:5px}
      `}</style>
      <div className="ambient-glow-top" />
      <div className="modern-auth-card">
        <div className="auth-brand-header">
          <div className="auth-brand-logo">
            <img src={brand.logoUrl || '/funtash-logo.png'} alt={`${brandShortName(brand.name)} logo`} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          </div>
          <h1 className="auth-title">{brandShortName(brand.name)} HRM Portal</h1>
          <p className="auth-subtitle">Sign in to access your enterprise workspace</p>
        </div>
        {error && <div className="auth-error-badge">{error}</div>}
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
                {showPassword
                  ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><line x1="2" y1="2" x2="22" y2="22" /></svg>
                  : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>}
              </button>
            </div>
          </div>
          <div className="auth-meta-row">
            <label className="auth-remember">
              <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} />
              <span>Remember me</span>
            </label>
          </div>
          <button type="submit" className="auth-submit-button" disabled={loading}>
            <span>{loading ? 'Authenticating…' : 'Sign In to Portal'}</span>
            {!loading && <span>→</span>}
          </button>
        </form>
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
      </div>
    </div>
  );
}