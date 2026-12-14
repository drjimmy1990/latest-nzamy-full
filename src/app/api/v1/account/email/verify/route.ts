import { NextRequest, NextResponse } from "next/server";
import { EMAIL_ADD_FAILED_AR, verifyEmailAdd } from "@/lib/account/emailAdd";
import { accountEmailGate, NO_STORE, readJsonBody, serverEmailAddDeps } from "@/lib/account/emailAddServer";

/**
 * POST /api/v1/account/email/verify — Body: { code }. Release 18, «add an
 * e-mail later»: the code sent by …/start (5 attempts, one use) makes the
 * new address the account's login e-mail (GoTrue, confirmed), then
 * profiles.email. The account is the session's.
 *
 * 200 { ok: true, email } (also when the update errored but landed on the
 * user's own row, and { repaired } when only profiles.email was empty) ·
 * 400 not six digits / wrong (attemptsLeft) /
 * expired, used or dead (ask a new code) · 401 no session · 403 the account
 * has an e-mail · 409 «هذا البريد مسجّل لحساب آخر.» (before the update, or
 * after any failed update when the address is taken now) · 500 the update
 * failed otherwise — nothing else written. src/lib/account/emailAdd.ts.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const gate = await accountEmailGate(request, "verify");
  if (!gate.ok) return gate.response;
  const body = await readJsonBody(request);
  try {
    const reply = await verifyEmailAdd(serverEmailAddDeps(gate.svc), { id: gate.user.id, email: gate.user.email }, body.code);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[account/email verify]", err instanceof Error ? err.message : "error");
    return NextResponse.json({ ok: false, error: EMAIL_ADD_FAILED_AR }, { status: 500, headers: NO_STORE });
  }
}
