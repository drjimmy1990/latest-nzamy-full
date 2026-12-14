import { NextRequest, NextResponse } from "next/server";
import { EMAIL_SEND_UNAVAILABLE_AR, startEmailAdd } from "@/lib/account/emailAdd";
import { accountEmailGate, NO_STORE, readJsonBody, serverEmailAddDeps } from "@/lib/account/emailAddServer";

/**
 * POST /api/v1/account/email/start — Body: { email }. Release 18, «add an
 * e-mail later»: a six-digit code to the new address of an e-mail-less
 * account (its GoTrue e-mail is the no-email placeholder). The account is the
 * session's — never the body, never profiles.
 *
 * 200 { ok, expiresInSec } · 200 { ok, email, repaired } when the login e-mail
 * is already real and only profiles.email was empty (written now) · 400
 * invalid / throwaway address · 401 no session · 403 the account has an
 * e-mail · 429 3 sends an hour (+ the per-process
 * limits) · 503 «تعذّر إرسال الرمز الآن، حاول لاحقاً.» (e-mail or the pepper
 * not set up — nothing stored — or the mail failed). src/lib/account/emailAdd.ts.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const gate = await accountEmailGate(request, "start");
  if (!gate.ok) return gate.response;
  const body = await readJsonBody(request);
  try {
    const reply = await startEmailAdd(serverEmailAddDeps(gate.svc), { id: gate.user.id, email: gate.user.email }, body.email);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[account/email start]", err instanceof Error ? err.message : "error");
    return NextResponse.json({ ok: false, error: EMAIL_SEND_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });
  }
}
