import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { clientIpFrom, rateLimit } from "@/lib/rateLimit";
import { libraryReadClientKey } from "@/lib/rateLimitRoutes";
import { turnstilePolicy, verifyTurnstileToken } from "@/lib/auth/turnstileServer";
import { checkSignupPhone } from "@/lib/phoneOtp/signupPhoneCheck";

/**
 * POST /api/v1/auth/signup-phone-check — guest, on the sign-up forms' mobile
 * step (LIVE-29-01 part 1, owner live test 29 Nov 2026).
 *
 * Body: { phone: string, turnstileToken: string, email?: string, licence?: string }
 * (the last two only after the database refused a sign-up: release 29 E5)
 * 200 { ok: true } · 409 { code: "phone_taken", error: <owner ٢٣٥ sentence> }
 * 409 { code: "email_held" | "licence_held" } (signup_identity_held, 20270117_50)
 * 400 { code: "invalid_phone" } · 403 { code: "captcha" } · 429 { code: "too_many" }
 * 503 { code: "unavailable" } (no secret in production, or the database rule
 * cannot be read — the form then goes on; the database refuses a taken number
 * at sign-up anyway: trg_signup_phone_guard, 20261215_41).
 *
 * Nothing is written; nothing says which account holds the number.
 * src/lib/phoneOtp/signupPhoneCheck.ts holds the decisions.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function POST(request: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    const raw = await request.json();
    if (raw && typeof raw === "object" && !Array.isArray(raw)) body = raw as Record<string, unknown>;
  } catch {
    body = {};
  }
  const peer = clientIpFrom(request);
  const visitor = libraryReadClientKey((name) => request.headers.get(name), peer);

  const answer = await checkSignupPhone(
    {
      allow: (key, limit, windowMs) => rateLimit(key, { limit, windowMs }).ok,
      captcha: async () => {
        const secret = process.env.TURNSTILE_SECRET_KEY;
        const policy = turnstilePolicy(secret, process.env.NODE_ENV);
        if (policy === "misconfigured") {
          console.error("[auth/signup-phone-check] TURNSTILE_SECRET_KEY is not set — checks refused");
          return "misconfigured";
        }
        if (policy === "skip") return "ok";
        const passed = await verifyTurnstileToken({
          secret: secret as string,
          token: typeof body.turnstileToken === "string" ? body.turnstileToken : null,
          remoteIp: peer,
          fetchImpl: fetch,
        });
        return passed ? "ok" : "failed";
      },
      unavailable: async (e164) => {
        try {
          const svc = await createServiceClient();
          const { data, error } = await svc.rpc("signup_phone_unavailable", { p_user: null, p_phone: e164 });
          if (error) {
            console.error("[auth/signup-phone-check] rule read failed:", error.code ?? "error");
            return null;
          }
          return data === true;
        } catch {
          return null;
        }
      },
      held: async (email, licence) => {
        try {
          const svc = await createServiceClient();
          const { data, error } = await svc.rpc("signup_identity_held", { p_email: email, p_licence: licence });
          // Unanswered (20270117_50 not run, a failed read): the form shows the server error, as before.
          if (error) return null;
          return data === "email" || data === "licence" ? data : null;
        } catch {
          return null;
        }
      },
    },
    { phone: body.phone, email: body.email, licence: body.licence, visitor },
  );
  return NextResponse.json(answer.body, { status: answer.status, headers: NO_STORE });
}
