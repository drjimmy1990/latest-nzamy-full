import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isAuthUnavailable, authUnavailableResponse } from '@/lib/auth/apiAuth';
import { freezeStateFromUser, ACCOUNT_FROZEN_AR } from '@/lib/auth/accountFreeze';
import { isSuspendedUser, ACCOUNT_SUSPENDED_AR, ACCOUNT_SUSPENDED_CODE } from '@/lib/auth/accountSuspension';
import { isTeamAccount } from '@/lib/auth/staffMfa';
import { staffMfaGate } from '@/lib/auth/staffMfaServer';
import { platformStaffStandingOf } from '@/lib/access-control';
import { roleGateOutcome } from '@/lib/auth/platformStaff';
import { STAFF_CHECK_UNAVAILABLE_AR } from '@/lib/auth/staffDecision';
import type { SupabaseClient, User } from '@supabase/supabase-js';

type Ok = { ok: true; user: User; userType: string; supabase: SupabaseClient };
type Err = { ok: false; response: NextResponse };

/**
 * Verifies the caller is authenticated AND (if `allowed` is given) that their
 * `profiles.user_type` is in `allowed`. Platform staff (`'admin'`) is always
 * permitted.
 *
 * Marketing role unlock (2026-12-07): "platform staff" is an admin whose
 * staff role is not `marketing` (the shared check, access-control's
 * platformStaffStandingOf). A marketing account still meets the admin MFA
 * rule below, but is then reported as `userType: ''` — an account with no
 * type — so it passes no role list and no route's `userType === 'admin'`
 * branch (roleGateOutcome, src/lib/auth/platformStaff.ts). An admin whose role
 * could not be read gets a 503, never a guess.
 *
 * Returns the cookie-scoped, RLS-enforced Supabase client so callers can reuse
 * it instead of re-creating one. This is defense-in-depth on top of RLS — it is
 * NOT a substitute for RLS. Do not swap the returned client for a service-role
 * client on these read paths.
 *
 * Extracted from the inline pattern in src/app/api/v1/admin/credits/route.ts.
 */
export async function assertRole(allowed?: string[]): Promise<Ok | Err> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  // A transport failure is not a signed-out caller: answering 401 here is what
  // made an egress/TLS fault read as a session fault (UAT-LIVE-SESSION-001).
  if (isAuthUnavailable(user, authError)) {
    return { ok: false, response: authUnavailableResponse() };
  }

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'غير مصرح — يرجى تسجيل الدخول' },
        { status: 401 },
      ),
    };
  }

  // D6 (owner ٢٩٨): a frozen account (a pending deletion) is refused here, the
  // one gate most API routes share. It reads app_metadata from the user just
  // returned (no query); /api/v1/me/account-deletion does not use assertRole.
  if (freezeStateFromUser(user).frozen) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: ACCOUNT_FROZEN_AR, code: 'account_frozen' },
        { status: 403 },
      ),
    };
  }

  // TODO 3.5: an account suspended by the administration (GoTrue ban or the
  // app_metadata copy, both on the user just returned; no query).
  if (isSuspendedUser(user)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: ACCOUNT_SUSPENDED_AR, code: ACCOUNT_SUSPENDED_CODE },
        { status: 403 },
      ),
    };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('user_type')
    .eq('id', user.id)
    .single();

  const rawUserType = profile?.user_type ?? '';

  // Owner item 18 (batch l7): `'admin'` passes every role list below, so an
  // admin whose session fails the two-step rule (enrolled but aal1, or not
  // enrolled while ADMIN_MFA_ENFORCE=required) is refused here, on every
  // route this gate guards (src/lib/auth/staffMfa.ts). Every admin account,
  // marketing included: the rule follows profiles.user_type. v9 OWN16-02: the
  // team's lawyers too — a linked team account always signs in with the app.
  if (rawUserType === 'admin' || isTeamAccount(user)) {
    const mfa = await staffMfaGate(supabase, user);
    if (!mfa.ok) {
      return {
        ok: false,
        response: NextResponse.json({ error: mfa.error, code: mfa.code }, { status: 403 }),
      };
    }
  }

  // Marketing role unlock: only platform staff passes as 'admin'.
  const standing = rawUserType === 'admin' ? await platformStaffStandingOf(user.id, 'admin') : null;
  const gate = roleGateOutcome({ userType: rawUserType, standing, allowed });
  if (!gate.ok) {
    if (gate.reason === 'unavailable') {
      return {
        ok: false,
        response: NextResponse.json({ error: STAFF_CHECK_UNAVAILABLE_AR }, { status: 503 }),
      };
    }
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'غير مصرح — صلاحيات غير كافية' },
        { status: 403 },
      ),
    };
  }

  return { ok: true, user, userType: gate.userType, supabase };
}
