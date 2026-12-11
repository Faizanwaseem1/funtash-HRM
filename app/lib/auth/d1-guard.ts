import { requireAuth, type AuthUser } from './guard';
import { userCompanyScope, userEmployeeScope } from './scope';

export type D1AuthOk = {
  ok: true;
  user: AuthUser;
  scope: number | null;
  employeeScope: number | null;
  sessionId: string;
};
export type D1AuthFail = { ok: false; response: Response };
export type D1Auth = D1AuthOk | D1AuthFail;

export async function requireAuthD1(request: Request): Promise<D1Auth> {
  // CSRF is covered by SameSite=Lax cookie; skip header-based check
  const guard = await requireAuth(request, { skipCsrf: true });
  if (!guard.ok) return { ok: false, response: guard.response };
  return {
    ok: true,
    user: guard.ctx.user,
    scope: userCompanyScope(guard.ctx.user),
    employeeScope: userEmployeeScope(guard.ctx.user),
    sessionId: guard.ctx.sessionId,
  };
}