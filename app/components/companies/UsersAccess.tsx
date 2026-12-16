'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/app/components/common/UI';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { useCompanies } from '@/app/hooks/useCompanies';
import { Icon, RowMenu, StatusBadge, Tabs } from '@/app/components/common/ui-kit';

/**
 * Users & Access: every HRM login, its role (rights), company, display name and status.
 * Super admins manage everyone; company admins manage their own company's admin/employee logins.
 *   super_admin   → all companies, all settings
 *   company_admin → HR for one company
 *   employee      → Employee Portal only (own attendance, leave, payslips)
 */

type User = {
  id: number; email: string; role: string; companyId: number | null; companyName: string | null;
  employeeId: number | null; employeeName: string | null; employeeCode: string | null;
  isActive: boolean; mustChangePassword: boolean; lastLoginAt: number | null; lockedUntil: number | null;
  failedLoginCount: number; activeSessions: number; createdAt: number | null;
  displayName: string | null; designation: string | null;
  accessRoleId?: number | null; accessRoleName?: string | null;
  parentCompanyId?: number | null; parentCompanyName?: string | null;
};
type AccessRole = { id: number; name: string; pages: string[]; isSystem: boolean; users: number; updatedAt: number | null; updatedBy: string | null };
type Me = { id: number; role: string; companyId: number | null };
type Emp = { id: number; name: string; code: string; companyId: number | null; company: string };

const ROLE_INFO: Record<string, { label: string; color: string; bg: string; rights: string }> = {
  super_admin: { label: 'Super admin', color: '#7c2d12', bg: '#ffedd5', rights: 'Everything, all companies, including these logins' },
  company_admin: { label: 'Company admin', color: '#382665', bg: '#f3f1f8', rights: 'Admin panel for one company; the pages come from its role' },
  employee: { label: 'Employee', color: '#166534', bg: '#dcfce7', rights: 'Employee Portal; with a role also the admin panel pages of that role' },
};

const when = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never';

function getInitials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'US';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Tell the admin shell to reload the signed-in user's name/company (after editing your own login). */
const refreshSession = () => { try { window.dispatchEvent(new Event('hrm:refresh-session')); } catch { /* ignore */ } };

export function UsersAccess({ flash, allowCustomRoles = true }: { flash: (s: string) => void; allowCustomRoles?: boolean }) {
  const { companies } = useCompanies();
  const [users, setUsers] = useState<User[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [tab, setTab] = useState<'logins' | 'roles'>('logins');
  const [roles, setRoles] = useState<AccessRole[]>([]);
  const [allPages, setAllPages] = useState<string[]>([]);
  const loadRoles = useCallback(async () => {
    if (!allowCustomRoles) return;
    const res = await fetch('/api/access-roles', { cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as { roles?: AccessRole[]; pages?: string[]; error?: string };
    if (res.ok) { setRoles(data.roles || []); setAllPages(data.pages || []); }
  }, [allowCustomRoles]);
  useEffect(() => { loadRoles(); }, [loadRoles]);

  const load = useCallback(async () => {
    const res = await fetch('/api/users', { cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as { users?: User[]; me?: Me; error?: string };
    if (!res.ok) return setError(res.status === 403 ? 'Only HR administrators can manage logins.' : data.error || `HTTP ${res.status}`);
    setUsers(data.users || []);
    setMe(data.me || null);
    setError('');
  }, []);

  useEffect(() => {
    load();
    fetch('/api/employees', { cache: 'no-store' })
      .then(r => r.json() as Promise<{ employees?: { id: number; full_name: string; employee_code: string; company_id?: number; company_name?: string; company?: string; status?: string }[] }>)
      .then(d =>
        setEmployees((d.employees || []).filter(e => String(e.status || 'active').toLowerCase() === 'active').map(e => ({
          id: e.id, name: e.full_name, code: e.employee_code, companyId: e.company_id ?? null, company: e.company_name || e.company || '',
        }))))
      .catch(() => { });
  }, [load]);

  const shown = useMemo(() => users.filter(u =>
    (roleFilter === 'all' || u.role === roleFilter) &&
    (!search.trim() || `${u.email} ${u.displayName ?? ''} ${u.employeeName ?? ''} ${u.companyName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))), [users, roleFilter, search]);

  const isSuper = me?.role === 'super_admin';
  const counts = (r: string) => users.filter(u => u.role === r).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader eyebrow="SUPER ADMIN · SECURITY" title="Users & Access" desc="Who can log in to HRM, what they can do, and their password status.">
        {tab === 'logins' && (
          <button type="button" className="primary-btn" onClick={() => setCreating(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Icon name="plus" size={14} /> Add login
          </button>
        )}
      </PageHeader>

      {error && <div className="device-alert error"><strong>{error}</strong></div>}

      {tab === 'logins' && (
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {Object.entries(ROLE_INFO).filter(([r]) => isSuper || r !== 'super_admin').map(([r, info]) => {
            const active = roleFilter === r;
            return (
              <button
                key={r}
                type="button"
                className="metric-card"
                onClick={() => setRoleFilter(active ? 'all' : r)}
                style={{
                  textAlign: 'left',
                  display: 'block',
                  background: '#fff',
                  border: `1px solid ${active ? info.color : '#e2e8f0'}`,
                  boxShadow: active ? `0 0 0 2px ${info.bg}` : undefined,
                  padding: '14px 16px',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ background: info.bg, color: info.color, fontWeight: 700, fontSize: 11.5, padding: '3px 9px', borderRadius: 999 }}>{info.label}</span>
                  <strong style={{ fontSize: 20, color: '#0f172a' }}>{counts(r)}</strong>
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 12, color: '#64748b', lineHeight: 1.4 }}>{info.rights}</p>
              </button>
            );
          })}
        </section>
      )}

      <section className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <Tabs
          tabs={[
            { key: 'logins' as const, label: 'Logins', badge: users.length || '' },
            ...(allowCustomRoles ? [{ key: 'roles' as const, label: 'Roles & page access', badge: roles.length || '' }] : []),
          ]}
          value={allowCustomRoles ? tab : 'logins'}
          onChange={setTab}
        />

        {allowCustomRoles && tab === 'roles' ? (
          <div style={{ padding: 16 }}>
            <RolesManager roles={roles} pages={allPages} flash={flash} onChanged={(r) => { setRoles(r); load(); }} />
          </div>
        ) : (
          <>
            <div className="table-toolbar" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1 }}>
                <div className="inline-search" style={{ minWidth: 240, flex: '1 1 240px', maxWidth: 360 }}>
                  <Icon name="search" size={14} />
                  <input placeholder="Search name, email or company…" value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                {roleFilter !== 'all' && (
                  <button type="button" className="secondary-btn btn-sm" onClick={() => setRoleFilter('all')}>
                    Show all roles
                  </button>
                )}
              </div>
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>
                {shown.length} login{shown.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>Login</th>
                    <th>Role</th>
                    <th>Company</th>
                    <th>Status</th>
                    <th>Last Login</th>
                    <th style={{ width: 64, textAlign: 'center' }}>Edit</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(u => {
                    const isSubAdmin = u.role === 'company_admin' && u.parentCompanyId != null;
                    const info = isSubAdmin
                      ? { label: 'Sub-admin', color: '#0369a1', bg: '#e0f2fe', rights: 'Sub-company admin' }
                      : ROLE_INFO[u.role] || ROLE_INFO.employee;
                    const locked = u.lockedUntil && u.lockedUntil > Date.now();
                    const labelName = u.displayName || u.email;
                    return (
                      <tr key={u.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 200 }}>
                            <span style={{ width: 34, height: 34, borderRadius: 9, background: 'linear-gradient(135deg, #eef2ff, #dbeafe)', color: '#1e3a8a', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 11, flexShrink: 0, border: '1px solid #e2e8f0' }}>
                              {getInitials(labelName)}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <strong style={{ fontSize: 12.5, color: '#0f172a' }}>{labelName}</strong>
                                {u.id === me?.id && (
                                  <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: '#eef2ff', color: '#382665' }}>You</span>
                                )}
                              </div>
                              {u.displayName && (
                                <small style={{ display: 'block', fontSize: 11, color: '#475569', marginTop: 1 }}>
                                  {u.email}{u.designation ? ` · ${u.designation}` : ''}
                                </small>
                              )}
                              {!u.displayName && u.designation && (
                                <small style={{ display: 'block', fontSize: 11, color: '#475569', marginTop: 1 }}>{u.designation}</small>
                              )}
                              <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 1 }}>
                                {u.employeeName ? `${u.employeeName} · ${u.employeeCode}` : 'Not linked to an employee'}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span style={{ background: info.bg, color: info.color, fontWeight: 700, fontSize: 11.5, padding: '3px 9px', borderRadius: 999, display: 'inline-block' }}>
                            {info.label}
                          </span>
                          {u.role !== 'super_admin' && (
                            <small style={{ display: 'block', fontSize: 11, color: u.accessRoleName ? '#382665' : '#94a3b8', marginTop: 4 }}>
                              {u.accessRoleName ? `Panel role: ${u.accessRoleName}` : u.role === 'employee' ? 'Portal only' : 'Panel role: Company admin'}
                            </small>
                          )}
                        </td>
                        <td style={{ fontSize: 12.5, color: '#334155' }}>
                          {u.role === 'super_admin' ? 'All companies' : (
                            <>
                              <span>{u.companyName || '—'}</span>
                              {u.parentCompanyId != null && u.parentCompanyName && (
                                <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>
                                  Sub-company of {u.parentCompanyName}
                                </small>
                              )}
                            </>
                          )}
                        </td>
                        <td>
                          {!u.isActive ? <StatusBadge status="inactive" label="Disabled" />
                            : locked ? <StatusBadge status="pending" label="Locked" />
                              : <StatusBadge status="active" />}
                        </td>
                        <td style={{ fontSize: 12, color: '#475569', whiteSpace: 'nowrap' }}>{when(u.lastLoginAt)}</td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            onClick={() => setEditing(u)}
                            title={`Edit ${labelName}`}
                            aria-label={`Edit ${labelName}`}
                            style={{ padding: '6px 9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            <Icon name="edit" size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {!shown.length && (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: 36, color: '#64748b', fontSize: 13 }}>No logins match your filter.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {editing && me && (
        <EditUser user={editing} me={me} companies={companies} roles={roles} allowCustomRoles={allowCustomRoles} flash={flash} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); loadRoles(); }} />
      )}
      {creating && me && (
        <CreateUser me={me} companies={companies} employees={employees} existing={users} roles={roles} allowCustomRoles={allowCustomRoles} flash={flash} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); loadRoles(); }} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ shared bits */
const lbl = { display: 'block', fontSize: 12.5, fontWeight: 700, color: '#334155', margin: '12px 0 6px' } as const;
const ctl = { width: '100%', height: 40, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 14, background: '#fff' } as const;

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.currentTarget === e.target) onClose(); }}>
      <div className="modal" style={{ maxWidth: 520, width: '100%' }}>
        <div className="modal-header"><h2>{title}</h2><button type="button" className="modal-close-btn" onClick={onClose}>×</button></div>
        <div className="modal-body">{children}</div>
        <div className="modal-footer">{footer}</div>
      </div>
    </div>
  );
}

function RoleSelect({ value, onChange, isSuper, disabled }: { value: string; onChange: (v: string) => void; isSuper: boolean; disabled?: boolean }) {
  return (
    <>
      <select style={ctl} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
        {Object.entries(ROLE_INFO).filter(([r]) => isSuper || r !== 'super_admin').map(([r, i]) => <option key={r} value={r}>{i.label}</option>)}
      </select>
      <small style={{ color: '#64748b' }}>{ROLE_INFO[value]?.rights}</small>
    </>
  );
}

function ProfileFields({ displayName, setDisplayName, designation, setDesignation }: {
  displayName: string; setDisplayName: (v: string) => void; designation: string; setDesignation: (v: string) => void;
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <div>
        <span style={lbl}>Display name</span>
        <input style={ctl} value={displayName} maxLength={80} onChange={e => setDisplayName(e.target.value)} placeholder="e.g. Ahmad Aziz" />
      </div>
      <div>
        <span style={lbl}>Designation</span>
        <input style={ctl} value={designation} maxLength={80} onChange={e => setDesignation(e.target.value)} placeholder="e.g. HR Manager" />
      </div>
    </div>
  );
}

function AccessRoleSelect({ loginRole, value, onChange, roles }: {
  loginRole: string; value: string; onChange: (v: string) => void; roles: AccessRole[];
}) {
  if (loginRole === 'super_admin') return null;
  return (
    <>
      <span style={lbl}>Admin panel role{loginRole === 'company_admin' ? '' : ' (optional)'}</span>
      <select style={ctl} value={value} onChange={e => onChange(e.target.value)}>
        {loginRole === 'employee' && <option value="">None — Employee Portal only</option>}
        {loginRole === 'company_admin' && !roles.length && <option value="">Company admin</option>}
        {roles.map(r => (
          <option key={r.id} value={r.id}>
            {r.isSystem ? r.name : `${r.name} — ${r.pages.length} page${r.pages.length === 1 ? '' : 's'}`}
          </option>
        ))}
      </select>
      <small style={{ color: '#64748b' }}>
        {value
          ? `Pages: ${roles.find(r => String(r.id) === value)?.pages.join(', ') || 'none'}. Own company only.`
          : loginRole === 'company_admin'
            ? 'Uses the default Company admin role for this company.'
            : 'The employee keeps their portal and gets no admin panel.'}
      </small>
    </>
  );
}

const defaultRoleId = (roles: AccessRole[]) => String(roles.find(r => r.isSystem)?.id ?? roles[0]?.id ?? '');

const PW_HINT = 'At least 10 characters with upper case, lower case and a number.';

/* ------------------------------------------------------------------ edit */
function EditUser({ user, me, companies, roles, allowCustomRoles, flash, onClose, onSaved }: {
  user: User; me: Me; companies: { id: number; name: string }[]; roles: AccessRole[]; allowCustomRoles: boolean; flash: (s: string) => void; onClose: () => void; onSaved: () => void;
}) {
  const isSuper = me.role === 'super_admin';
  const self = user.id === me.id;
  const [displayName, setDisplayName] = useState(user.displayName ?? '');
  const [designation, setDesignation] = useState(user.designation ?? '');
  const [role, setRoleState] = useState(user.role);
  const [accessRoleId, setAccessRoleId] = useState(user.accessRoleId ? String(user.accessRoleId) : user.role === 'company_admin' ? defaultRoleId(roles) : '');
  useEffect(() => {
    if (role === 'company_admin' && !accessRoleId && roles.length) {
      setAccessRoleId(defaultRoleId(roles));
    }
  }, [role, accessRoleId, roles]);
  const setRole = (r: string) => {
    setRoleState(r);
    if (r === 'company_admin' && !accessRoleId) setAccessRoleId(defaultRoleId(roles));
  };
  const [companyId, setCompanyId] = useState(user.companyId ? String(user.companyId) : '');
  const [isActive, setIsActive] = useState(user.isActive);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const locked = Boolean(user.lockedUntil && user.lockedUntil > Date.now()) || user.failedLoginCount > 0;

  const send = async (url: string, body: Record<string, unknown>) => {
    const res = await apiFetch(url, { method: 'PATCH', body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  };

  const patch = async (body: Record<string, unknown>, msg: string) => {
    setBusy(true);
    setErr('');
    try {
      await send(`/api/users/${user.id}`, body);
      flash(msg);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const body: Record<string, unknown> = {};
    if (role !== user.role) body.role = role;
    if (isSuper && role !== 'super_admin' && companyId !== String(user.companyId ?? '')) body.companyId = companyId;
    if (isActive !== user.isActive) body.isActive = isActive;
    if (role !== 'super_admin' && accessRoleId !== (user.accessRoleId ? String(user.accessRoleId) : '')) body.accessRoleId = accessRoleId || null;
    if (password) body.password = password;
    const profileChanged = displayName.trim() !== (user.displayName ?? '') || designation.trim() !== (user.designation ?? '');
    if (!profileChanged && !Object.keys(body).length) return onClose();

    setBusy(true);
    setErr('');
    try {
      if (profileChanged) await send('/api/users/profile', { id: user.id, displayName, designation });
      if (Object.keys(body).length) await send(`/api/users/${user.id}`, body);
      if (self) refreshSession();
      flash(`Saved ${displayName.trim() || user.email}.`);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Edit login: ${user.email}`} onClose={onClose} footer={<>
      <button type="button" className="secondary-btn" onClick={onClose}>Cancel</button>
      <button type="button" className="primary-btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </>}>
      <ProfileFields displayName={displayName} setDisplayName={setDisplayName} designation={designation} setDesignation={setDesignation} />
      <small style={{ color: '#64748b' }}>Shown in the top bar and profile for this login.</small>

      <span style={lbl}>Role (rights)</span>
      <RoleSelect value={role} onChange={setRole} isSuper={isSuper} disabled={self} />
      {self && <small style={{ display: 'block', color: '#b45309' }}>You cannot change your own role.</small>}

      {isSuper && role !== 'super_admin' && (
        <>
          <span style={lbl}>Company</span>
          <select style={ctl} value={companyId} onChange={e => setCompanyId(e.target.value)}>
            <option value="">Choose…</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <small style={{ color: '#64748b' }}>This login sees only this company&apos;s data.</small>
        </>
      )}

      <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, fontSize: 14, fontWeight: 600, cursor: self ? 'default' : 'pointer' }}>
        <input type="checkbox" checked={isActive} disabled={self} onChange={e => setIsActive(e.target.checked)} style={{ width: 18, height: 18 }} />
        Login enabled
      </label>

      {allowCustomRoles && <AccessRoleSelect loginRole={role} value={accessRoleId} onChange={setAccessRoleId} roles={roles} />}

      <span style={lbl}>Set a new password (optional)</span>
      <input style={ctl} type="text" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Leave empty to keep the current password" />
      <small style={{ color: '#64748b' }}>{PW_HINT}</small>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16, paddingTop: 12, borderTop: '1px solid #e2e8f0' }}>
        {locked && <button type="button" className="secondary-btn" disabled={busy} onClick={() => patch({ unlock: true }, `${user.email} unlocked.`)}><Icon name="lock" /> Unlock</button>}
        {!self && user.activeSessions > 0 && (
          <button type="button" className="secondary-btn" disabled={busy} onClick={() => patch({ signOut: true }, `${user.email} signed out everywhere.`)}>
            <Icon name="logout" /> Sign out everywhere ({user.activeSessions})
          </button>
        )}
      </div>
      <p style={{ fontSize: 12, color: '#64748b', margin: '10px 0 0' }}>Changing role, company, password or disabling signs this person out immediately.</p>
      {err && <p style={{ color: '#b91c1c', fontSize: 13, margin: '10px 0 0' }}>{err}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ create */
function CreateUser({ me, companies, employees, existing, roles, allowCustomRoles, flash, onClose, onSaved }: {
  me: Me; companies: { id: number; name: string }[]; employees: Emp[]; existing: User[]; roles: AccessRole[]; allowCustomRoles: boolean; flash: (s: string) => void; onClose: () => void; onSaved: () => void;
}) {
  const isSuper = me.role === 'super_admin';
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [designation, setDesignation] = useState('');
  const [role, setRoleState] = useState('company_admin');
  const [accessRoleId, setAccessRoleId] = useState(defaultRoleId(roles));
  const setRole = (r: string) => {
    setRoleState(r);
    setAccessRoleId(r === 'company_admin' ? accessRoleId || defaultRoleId(roles) : r === 'employee' ? '' : '');
  };
  const [companyId, setCompanyId] = useState(isSuper ? '' : String(me.companyId ?? ''));
  const [employeeId, setEmployeeId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});

  const company = companies.find(c => String(c.id) === companyId);
  const taken = new Set(existing.map(u => u.employeeId).filter(Boolean));
  const empChoices = employees.filter(e => !taken.has(e.id) && (!company || e.company === company.name || e.companyId === company.id));

  const save = async () => {
    setBusy(true);
    setErr('');
    setFields({});
    try {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({ email, displayName, designation, role, companyId: role === 'super_admin' ? null : companyId, employeeId: employeeId || null, password, accessRoleId: !allowCustomRoles || role === 'super_admin' ? null : accessRoleId || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string> };
      if (!res.ok) { if (data.fields) setFields(data.fields); throw new Error(data.error || `HTTP ${res.status}`); }
      flash(`Login created for ${displayName.trim() || email}.`);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const fe = (k: string) => fields[k] && <small style={{ color: '#b91c1c' }}>{fields[k]}</small>;

  return (
    <Modal title="Add login" onClose={onClose} footer={<>
      <button type="button" className="secondary-btn" onClick={onClose}>Cancel</button>
      <button type="button" className="primary-btn" onClick={save} disabled={busy}>{busy ? 'Creating…' : 'Create login'}</button>
    </>}>
      <span style={lbl}>Email (used to log in)</span>
      <input style={ctl} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.com" />{fe('email')}

      <ProfileFields displayName={displayName} setDisplayName={setDisplayName} designation={designation} setDesignation={setDesignation} />

      <span style={lbl}>Role (rights)</span>
      <RoleSelect value={role} onChange={setRole} isSuper={isSuper} />

      {role !== 'super_admin' && (isSuper || companies.length > 1) && (
        <>
          <span style={lbl}>Company</span>
          <select style={ctl} value={companyId} onChange={e => { setCompanyId(e.target.value); setEmployeeId(''); }}>
            <option value="">Choose…</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>{fe('companyId')}
        </>
      )}

      {role !== 'super_admin' && (
        <>
          <span style={lbl}>Employee {role === 'employee' ? '' : '(optional)'}</span>
          <select style={ctl} value={employeeId} onChange={e => setEmployeeId(e.target.value)}>
            <option value="">{role === 'employee' ? 'Choose…' : 'Not linked'}</option>
            {empChoices.map(e => <option key={e.id} value={e.id}>{e.name} — {e.code}</option>)}
          </select>{fe('employeeId')}
        </>
      )}

      {allowCustomRoles && <AccessRoleSelect loginRole={role} value={accessRoleId} onChange={setAccessRoleId} roles={roles} />}

      <span style={lbl}>Password</span>
      <input style={ctl} type="text" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
      {fe('password') || <small style={{ color: '#64748b' }}>{PW_HINT}</small>}
      {err && <p style={{ color: '#b91c1c', fontSize: 13, margin: '10px 0 0' }}>{err}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ roles */
function RolesManager({ roles, pages, flash, onChanged }: {
  roles: AccessRole[]; pages: string[]; flash: (s: string) => void; onChanged: (r: AccessRole[]) => void;
}) {
  const [draft, setDraft] = useState<{ id?: number; name: string; pages: string[]; isSystem?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const send = async (method: string, body?: unknown, query = '') => {
    setBusy(true);
    setErr('');
    try {
      const res = await apiFetch('/api/access-roles' + query, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      const data = (await res.json().catch(() => ({}))) as { roles?: AccessRole[]; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.roles) onChanged(data.roles);
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return setErr('Give the role a name.');
    const ok = draft.id ? await send('PATCH', { id: draft.id, name: draft.name, pages: draft.pages }) : await send('POST', { name: draft.name, pages: draft.pages });
    if (ok) { flash(`Role "${draft.name.trim()}" saved. It applies on the users' next click.`); setDraft(null); }
  };

  // Delete: pick where the role's logins go (another role, or no admin access).
  const [deleting, setDeleting] = useState<AccessRole | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const startDelete = (id?: number) => {
    const r = roles.find(x => x.id === id);
    if (!r) return;
    setErr('');
    setDeleting(r);
    setMoveTo(String(roles.find(x => x.id !== r.id && x.isSystem)?.id ?? roles.find(x => x.id !== r.id)?.id ?? ''));
  };
  const doDelete = async () => {
    if (!deleting) return;
    const q = `?id=${deleting.id}${deleting.users && moveTo ? `&moveTo=${moveTo}` : ''}`;
    if (await send('DELETE', undefined, q)) { flash(`Role "${deleting.name}" deleted.`); setDeleting(null); setDraft(null); }
  };

  const toggle = (p: string) => draft && setDraft({ ...draft, pages: draft.pages.includes(p) ? draft.pages.filter(x => x !== p) : [...draft.pages, p] });

  return (
    <section className="panel" style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15 }}>Roles &amp; page access</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
            A role is a set of admin-panel pages. Each ticked page gives every action on it, for the user&apos;s own company only.
            Users &amp; Access and the Activity log stay super-admin only.
          </p>
        </div>
        {!draft && <button type="button" className="primary-btn" onClick={() => { setErr(''); setDraft({ name: '', pages: [] }); }}><Icon name="plus" /> New role</button>}
      </div>

      {draft && (
        <div style={{ border: '1px solid #d9d3ea', background: '#faf9fd', borderRadius: 12, padding: 14, marginBottom: 14 }}>
          <span style={lbl}>Role name</span>
          <input style={{ ...ctl, maxWidth: 320 }} value={draft.name} maxLength={60} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. HR, Registrar" />
          <span style={lbl}>Pages</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8 }}>
            {pages.map(p => (
              <label key={p} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, padding: '8px 10px', border: `1px solid ${draft.pages.includes(p) ? '#382665' : '#e2e8f0'}`, borderRadius: 8, background: '#fff', cursor: 'pointer' }}>
                <input type="checkbox" checked={draft.pages.includes(p)} onChange={() => toggle(p)} /> {p}
              </label>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" className="secondary-btn btn-sm" onClick={() => setDraft({ ...draft, pages: draft.pages.length === pages.length ? [] : [...pages] })}>
              {draft.pages.length === pages.length ? 'Untick all' : 'Tick all'}
            </button>
            {draft.id && (
              <button type="button" className="danger-btn btn-sm" onClick={() => startDelete(draft.id)} disabled={busy}><Icon name="trash" /> Delete role</button>
            )}
            <span style={{ flex: 1 }} />
            <button type="button" className="secondary-btn" onClick={() => setDraft(null)} disabled={busy}>Cancel</button>
            <button type="button" className="primary-btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save role'}</button>
          </div>
          {err && <p style={{ color: '#b91c1c', fontSize: 13, margin: '10px 0 0' }}>{err}</p>}
        </div>
      )}
      {deleting && (
        <div style={{ border: '1px solid #fecaca', background: '#fef2f2', borderRadius: 12, padding: 14, marginBottom: 14 }}>
          <strong style={{ fontSize: 14, color: '#991b1b' }}>Delete the role &quot;{deleting.name}&quot;?</strong>
          {deleting.isSystem && (
            <p style={{ fontSize: 12.5, color: '#7f1d1d', margin: '6px 0 0' }}>
              This is the ready-made role: company admins without their own role use it. The role you pick below becomes the new ready-made role.
            </p>
          )}
          {deleting.users > 0 ? (
            <>
              <span style={lbl}>{deleting.users} login{deleting.users === 1 ? '' : 's'} use it. Move {deleting.users === 1 ? 'it' : 'them'} to</span>
              <select style={{ ...ctl, maxWidth: 360 }} value={moveTo} onChange={e => setMoveTo(e.target.value)}>
                {roles.filter(x => x.id !== deleting.id).map(x => <option key={x.id} value={x.id}>{x.name} — {x.pages.length} page{x.pages.length === 1 ? '' : 's'}</option>)}
                <option value="">No role (company admins lose admin access, employees keep only the Employee Portal)</option>
              </select>
            </>
          ) : <p style={{ fontSize: 12.5, color: '#7f1d1d', margin: '6px 0 0' }}>No login uses it.</p>}
          <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'flex-end' }}>
            <button type="button" className="secondary-btn" onClick={() => setDeleting(null)} disabled={busy}>Cancel</button>
            <button type="button" className="danger-btn" onClick={doDelete} disabled={busy}>{busy ? 'Deleting…' : 'Delete role'}</button>
          </div>
        </div>
      )}
      {!draft && err && <p style={{ color: '#b91c1c', fontSize: 13 }}>{err}</p>}

      <div className="responsive-table">
        <table>
          <thead><tr><th>Role</th><th>Pages</th><th>Logins</th><th style={{ textAlign: 'right' }} /></tr></thead>
          <tbody>
            {!roles.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>No roles yet. Apply migration 0028, then add a role.</td></tr>}
            {roles.map(r => (
              <tr key={r.id}>
                <td><strong>{r.name}</strong>{r.isSystem && <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>Ready-made (company admins)</span>}</td>
                <td>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {r.pages.length ? r.pages.map(p => <span key={p} className="soft-tag" style={{ fontSize: 11 }}>{p}</span>) : <span style={{ color: '#94a3b8', fontSize: 12 }}>No pages</span>}
                  </div>
                </td>
                <td>{r.users}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <button type="button" className="secondary-btn btn-sm" onClick={() => { setErr(''); setDraft({ id: r.id, name: r.name, pages: [...r.pages], isSystem: r.isSystem }); }}>
                    <Icon name="edit" /> Edit
                  </button>{' '}
                  <button type="button" className="danger-btn btn-sm" disabled={busy} onClick={() => startDelete(r.id)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
