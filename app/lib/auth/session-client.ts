/** Client session shape + builder shared by Login and the admin shell (page.tsx). */

export type UserSession = {
  role: 'admin' | 'employee';
  /** Real login role from the server. */
  accessRole?: 'super_admin' | 'company_admin' | 'employee';
  /** Employee id for employee logins (used by the Employee Portal), else the login id. */
  id?: number;
  userId?: number;
  name: string;
  code: string;
  email: string;
  designation?: string;
  department?: string;
  company?: string;
  companyId?: number | null;
  /** First login with a temporary password: the portal forces a new password. */
  mustChangePassword?: boolean;
  /** Admin-panel role (Users & Access → Roles) and the pages it opens. Empty = Employee Portal only. */
  accessRoleName?: string | null;
  pages?: string[];
  subscription?: {
    planName?: string | null;
    planCode?: string | null;
    status?: string;
    endsAt?: string | null;
    maxEmployees?: number;
    allowedPages?: string[];
    isBlocked?: boolean;
    blockReason?: string | null;
  } | null;
};

export type AuthPayload = {
  user: {
    id: number;
    email: string;
    role: string;
    companyId: number | null;
    employeeId: number | null;
    mustChangePassword?: boolean;
    displayName?: string | null;
    designation?: string | null;
  };
  employee: {
    fullName: string;
    employeeCode: string;
    designation?: string | null;
    department?: string | null;
  } | null;
  companyName: string | null;
  access?: {
    roleId: number | null;
    roleName: string | null;
    pages: string[];
    subscription?: UserSession['subscription'];
  };
};

export const roleLabel = (r?: string) =>
  r === 'super_admin' ? 'Super Admin' : r === 'company_admin' ? 'Company Admin' : 'Staff Member';

export function sessionFromAuth(data: AuthPayload): UserSession {
  const r = data.user.role as UserSession['accessRole'];
  const isAdmin = r === 'super_admin' || r === 'company_admin';
  return {
    role: isAdmin ? 'admin' : 'employee',
    accessRole: r,
    id: data.user.employeeId ?? data.user.id,
    userId: data.user.id,
    name: data.user.displayName?.trim() || data.employee?.fullName || data.user.email,
    code: data.employee?.employeeCode ?? 'USER-' + data.user.id,
    email: data.user.email,
    designation: data.user.designation?.trim() || data.employee?.designation || roleLabel(r),
    department: data.employee?.department ?? 'Operations',
    company: data.companyName ?? (r === 'super_admin' ? 'All Companies' : 'Unassigned'),
    companyId: data.user.companyId,
    mustChangePassword: Boolean(data.user.mustChangePassword),
    accessRoleName: data.access?.roleName ?? null,
    pages: data.access?.pages ?? (isAdmin ? undefined : []),
    subscription: data.access?.subscription ?? null,
  };
}
