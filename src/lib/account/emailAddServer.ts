/**
 * The server half of «add an e-mail later» (release 18, emailAdd.ts): the
 * gate of the two routes and the EmailAddDeps built from the service client.
 * Server-only.
 *
 *   gate              a signed-in session only (requireApiUser: 401 / 503 on
 *                     a transport fault; a frozen or suspended account
 *                     refused), then a per-process limit per user AND per IP
 *                     on top of the database's (email_add_issue: 3 sends an
 *                     hour; email_add_verify: 5 attempts). /api/v1/account/*
 *                     is held by the phone gate (src/proxy.ts), so only an
 *                     account with a confirmed mobile gets here.
 *   issue / verify /  public.email_add_issue / email_add_verify /
 *   taken             email_add_taken (20270113_20, service_role only).
 *   send              sendEmail directly (controller ruling, Task 6: the
 *                     sign-up adapter's text sends the reader to the licence
 *                     page) — the test-account sink sees the user id.
 *   updateLoginEmail  auth.admin.updateUserById(id, { email, email_confirm:
 *                     true }): GoTrue v2.196.0 sets email_confirmed_at and the
 *                     identity's e-mail, sends no mail; the placeholder stops
 *                     signing in.
 *   writeProfileEmail profiles.email — the address every sender reads.
 *   loginEmailOf      auth.admin.getUserById: the user's OWN GoTrue e-mail,
 *                     read after a failed update (fix round 1, I1 — did it
 *                     land anyway?).
 *   profileEmailOf    the user's OWN profiles.email (fix round 1, I2 — the
 *                     self-repair of a profile write that failed earlier).
 *
 * Nothing here logs an address or a code.
 */

import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { clientIpFrom, rateLimit } from "@/lib/rateLimit";
import { sendEmail } from "@/lib/email/sendEmail";
import { emailConfigured } from "@/lib/email/emailConfig";
import type { EmailAddDeps, IssueAnswer, VerifyAnswer } from "./emailAdd";

export const NO_STORE = { "Cache-Control": "no-store" } as const;

type Svc = Awaited<ReturnType<typeof createServiceClient>>;
type Gate = { ok: true; user: User; svc: Svc } | { ok: false; response: NextResponse };

const LIMITS = {
  start: { perUser: 6, perIp: 30, windowMs: 10 * 60_000 },
  verify: { perUser: 15, perIp: 40, windowMs: 10 * 60_000 },
} as const;

export async function accountEmailGate(request: Request, step: keyof typeof LIMITS): Promise<Gate> {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "سجّل دخولك أولًا." });
  if (auth instanceof NextResponse) return { ok: false, response: auth };
  const limit = LIMITS[step];
  const ip = clientIpFrom(request);
  const byUser = rateLimit(`account-email:${step}:u:${auth.user.id}`, { limit: limit.perUser, windowMs: limit.windowMs });
  const byIp = rateLimit(`account-email:${step}:ip:${ip}`, { limit: limit.perIp, windowMs: limit.windowMs });
  if (!byUser.ok || !byIp.ok) {
    const retry = Math.max(byUser.retryAfterSec, byIp.retryAfterSec);
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "محاولات كثيرة — حاول بعد قليل.", retryAfterSec: retry },
        { status: 429, headers: { ...NO_STORE, "Retry-After": String(retry) } },
      ),
    };
  }
  return { ok: true, user: auth.user, svc: await createServiceClient() };
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const b = await request.json();
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function serverEmailAddDeps(svc: Svc): EmailAddDeps {
  return {
    pepperRaw: process.env.LAWYER_OTP_PEPPER,
    emailReady: () => emailConfigured(process.env),
    issue: async ({ userId, email, codeHash }) => {
      const { data, error } = await svc.rpc("email_add_issue", { p_user: userId, p_email: email, p_code_hash: codeHash });
      if (error) throw new Error(`email_add_issue failed: ${error.code ?? "error"}`);
      const j = (data ?? {}) as { ok?: unknown; reason?: unknown; retry_after_sec?: unknown };
      if (j.ok === true) return { ok: true } satisfies IssueAnswer;
      return {
        ok: false,
        reason: typeof j.reason === "string" ? j.reason : "error",
        retryAfterSec: typeof j.retry_after_sec === "number" ? j.retry_after_sec : undefined,
      } satisfies IssueAnswer;
    },
    send: ({ to, subject, text, tag, userId }) => sendEmail({ to, subject, text, tag, userIds: [userId] }, { env: process.env }),
    verify: async ({ userId, codeHash }) => {
      const { data, error } = await svc.rpc("email_add_verify", { p_user: userId, p_code_hash: codeHash });
      if (error) throw new Error(`email_add_verify failed: ${error.code ?? "error"}`);
      const j = (data ?? {}) as { ok?: unknown; email?: unknown; reason?: unknown; attempts_left?: unknown };
      if (j.ok === true && typeof j.email === "string") return { ok: true, email: j.email } satisfies VerifyAnswer;
      return {
        ok: false,
        reason: typeof j.reason === "string" ? j.reason : "error",
        attemptsLeft: typeof j.attempts_left === "number" ? j.attempts_left : undefined,
      } satisfies VerifyAnswer;
    },
    taken: async (email) => {
      const { data, error } = await svc.rpc("email_add_taken", { p_email: email });
      if (error) throw new Error(`email_add_taken failed: ${error.code ?? "error"}`);
      return data === true;
    },
    updateLoginEmail: async (userId, email) => {
      const { error } = await svc.auth.admin.updateUserById(userId, { email, email_confirm: true });
      if (!error) return { ok: true };
      // GoTrue answers a duplicate with a bare HTTP 500 (Postgres 23505): only
      // the code / status is kept, never the message (it can echo the address).
      const e = error as { code?: unknown; status?: unknown };
      return { ok: false, code: typeof e.code === "string" ? e.code : String(e.status ?? "error") };
    },
    writeProfileEmail: async (userId, email) => {
      const { error } = await svc.from("profiles").update({ email }).eq("id", userId);
      return !error;
    },
    loginEmailOf: async (userId) => {
      const { data, error } = await svc.auth.admin.getUserById(userId);
      if (error) throw new Error(`getUserById failed: ${String((error as { status?: unknown }).status ?? "error")}`);
      return typeof data?.user?.email === "string" ? data.user.email : null;
    },
    profileEmailOf: async (userId) => {
      const { data, error } = await svc.from("profiles").select("email").eq("id", userId).maybeSingle();
      if (error) throw new Error(`profiles read failed: ${error.code ?? "error"}`);
      const email = (data as { email?: unknown } | null)?.email;
      return typeof email === "string" ? email : null;
    },
    log: (message) => console.error(message),
  };
}
