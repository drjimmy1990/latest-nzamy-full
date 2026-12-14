/**
 * emailAdd.ts — release 18, the «مؤجل» half of the optional lawyer e-mail: a
 * lawyer who signed up without an e-mail (GoTrue e-mail = the no-email
 * placeholder <uuid>@no-email.invalid, profiles.email NULL) adds a real
 * address later from the settings:
 *
 *   POST /api/v1/account/email/start  { email } → a six-digit code to that
 *        address (startEmailAdd);
 *   POST /api/v1/account/email/verify { code }  → the account's login e-mail
 *        becomes that address (verifyEmailAdd).
 *
 * The flow, with every outside effect injected (EmailAddDeps — the server
 * half is emailAddServer.ts), so the order of the writes is unit-tested:
 *
 *   start   the session's GoTrue e-mail must be the placeholder (else 403);
 *           the address must be one plain real address (realEmailOrNull:
 *           never the placeholder or the phone sign-in sink) and not a
 *           throwaway domain (400); e-mail set up and the OTP pepper present,
 *           else «تعذّر إرسال الرمز الآن، حاول لاحقاً.» with NOTHING stored;
 *           then public.email_add_issue stores the HMAC of the code (purpose
 *           "email_add") — 3 sends an hour, 10 minutes — and the code is
 *           mailed (a failed send uses one of the three; the code is unknown
 *           to anyone, so it simply expires).
 *           Whether the address is already on another account is NOT asked
 *           here: that would let anyone probe which addresses are registered.
 *           It is asked only after the code proves the mailbox.
 *   verify  the same session check; public.email_add_verify (5 attempts, one
 *           use) answers the address; public.email_add_taken → 409
 *           «هذا البريد مسجّل لحساب آخر.»; then GoTrue's admin update
 *           (email + email_confirm). ANY error from it — a race lands as HTTP
 *           500 / Postgres 23505, not a clean code — is 409 when the address
 *           is taken now, else 500, and nothing else is written. Only after
 *           GoTrue said yes is profiles.email written.
 *           If that last write fails, the login e-mail has already changed
 *           (a retry would be refused: the account is no longer e-mail-less),
 *           so the answer is still ok — the write is retried once and the
 *           failure logged without the address.
 *
 * Nothing here logs an address or a code. Pure apart from node:crypto (the
 * code and its HMAC, ../lawyerSignup/otpCode.ts); relative ".ts" imports
 * only, so `node --test` loads it.
 */
import { isNoEmailAddress, realEmailOrNull } from "../auth/noEmail.ts";
import { isThrowawayEmail, THROWAWAY_EMAIL_AR } from "../lawyerSignup/throwawayEmail.ts";
import {
  cleanOtpInput,
  generateOtpCode,
  hashOtpCode,
  otpMessageAr,
  otpPepper,
  OTP_TTL_MINUTES,
} from "../lawyerSignup/otpCode.ts";

// ── copy (emailAddCopy.ts: a leaf the client card can import) ───────────────
import {
  ALREADY_HAS_EMAIL_AR,
  CODE_EXPIRED_AR,
  CODE_FORMAT_AR,
  CODE_WRONG_AR,
  EMAIL_ADD_FAILED_AR,
  EMAIL_ADD_MAIL_LINE_AR,
  EMAIL_ADD_MAIL_SUBJECT_AR,
  EMAIL_ADD_MAIL_TAG,
  EMAIL_ADD_RATE_LIMITED_AR,
  EMAIL_INVALID_AR,
  EMAIL_SEND_UNAVAILABLE_AR,
  EMAIL_TAKEN_AR,
} from "./emailAddCopy.ts";
export * from "./emailAddCopy.ts";

/** The code's HMAC purpose — its own, never a sign-up one. */
export const EMAIL_ADD_PURPOSE = "email_add" as const;

/** The mail: the shared code line (otpMessageAr) and where to enter it. */
export function emailAddMailText(code: string): string {
  return `${otpMessageAr(code)}\n${EMAIL_ADD_MAIL_LINE_AR}`;
}

// ── the address ─────────────────────────────────────────────────────────────
export type CleanEmail = { ok: true; email: string } | { ok: false; reason: "invalid" | "throwaway" };

/**
 * The new address, trimmed and lower-cased (GoTrue lower-cases too; one value
 * is used for the code, the mail, the taken check, GoTrue and profiles) — or
 * why not: not one plain real address (realEmailOrNull refuses the no-email
 * placeholder and the phone sign-in sink), or a throwaway domain.
 */
export function cleanNewEmail(raw: unknown): CleanEmail {
  const real = realEmailOrNull(raw);
  if (!real) return { ok: false, reason: "invalid" };
  const email = real.toLowerCase();
  if (isThrowawayEmail(email)) return { ok: false, reason: "throwaway" };
  return { ok: true, email };
}

// ── deps ────────────────────────────────────────────────────────────────────
export type IssueAnswer = { ok: true } | { ok: false; reason: string; retryAfterSec?: number };
export type VerifyAnswer = { ok: true; email: string } | { ok: false; reason: string; attemptsLeft?: number };
export type SendAnswer = "sent" | "sunk" | "unavailable" | "failed";

export interface EmailAddDeps {
  /** process.env.LAWYER_OTP_PEPPER (otpPepper decides whether it is usable). */
  pepperRaw: string | null | undefined;
  /** emailConfigured(process.env): SMTP or Resend set up. */
  emailReady: () => boolean;
  /** public.email_add_issue. */
  issue(args: { userId: string; email: string; codeHash: string }): Promise<IssueAnswer>;
  /** sendEmail — never throws; "sunk" (a test account) counts as sent. */
  send(args: { to: string; subject: string; text: string; tag: string; userId: string }): Promise<SendAnswer>;
  /** public.email_add_verify. */
  verify(args: { userId: string; codeHash: string }): Promise<VerifyAnswer>;
  /** public.email_add_taken. */
  taken(email: string): Promise<boolean>;
  /** auth.admin.updateUserById(id, { email, email_confirm: true }). */
  updateLoginEmail(userId: string, email: string): Promise<{ ok: true } | { ok: false; code: string }>;
  /** profiles.email through the service client; true when written. */
  writeProfileEmail(userId: string, email: string): Promise<boolean>;
  log(message: string): void;
  /** Tests only. */
  generateCode?: () => string;
}

/** The signed-in user as GoTrue knows him (never the body, never profiles). */
export interface SessionAccount {
  id: string;
  email: string | null | undefined;
}

export interface EmailAddReplyBody {
  ok: boolean;
  reason?: string;
  error?: string;
  email?: string;
  expiresInSec?: number;
  retryAfterSec?: number;
  attemptsLeft?: number;
}
export interface EmailAddReply {
  status: number;
  body: EmailAddReplyBody;
}

const reply = (status: number, body: EmailAddReplyBody): EmailAddReply => ({ status, body });
const refuse = (status: number, reason: string, error: string, extra: Partial<EmailAddReplyBody> = {}) =>
  reply(status, { ok: false, reason, error, ...extra });

const hasEmail = () => refuse(403, "has_email", ALREADY_HAS_EMAIL_AR);
const errCode = (err: unknown) => (err instanceof Error ? err.message : "error");

// ── start ───────────────────────────────────────────────────────────────────
export async function startEmailAdd(deps: EmailAddDeps, account: SessionAccount, rawEmail: unknown): Promise<EmailAddReply> {
  if (!isNoEmailAddress(account.email)) return hasEmail();

  const clean = cleanNewEmail(rawEmail);
  if (!clean.ok) {
    return clean.reason === "throwaway"
      ? refuse(400, "throwaway", THROWAWAY_EMAIL_AR)
      : refuse(400, "invalid", EMAIL_INVALID_AR);
  }

  // Nothing is stored unless a code can actually be mailed.
  const pepper = otpPepper(deps.pepperRaw);
  if (!pepper || !deps.emailReady()) return refuse(503, "unavailable", EMAIL_SEND_UNAVAILABLE_AR);

  const code = (deps.generateCode ?? generateOtpCode)();
  const codeHash = hashOtpCode(pepper, account.id, EMAIL_ADD_PURPOSE, code);

  let issued: IssueAnswer;
  try {
    issued = await deps.issue({ userId: account.id, email: clean.email, codeHash });
  } catch (err) {
    deps.log(`[account/email start] issue failed: ${errCode(err)}`);
    return refuse(503, "unavailable", EMAIL_SEND_UNAVAILABLE_AR);
  }
  if (!issued.ok) {
    if (issued.reason === "rate_limited") {
      return refuse(429, "rate_limited", EMAIL_ADD_RATE_LIMITED_AR, issued.retryAfterSec ? { retryAfterSec: issued.retryAfterSec } : {});
    }
    if (issued.reason === "not_email_less") return hasEmail();
    if (issued.reason === "bad_email") return refuse(400, "invalid", EMAIL_INVALID_AR);
    deps.log(`[account/email start] issue refused: ${issued.reason}`);
    return refuse(503, "unavailable", EMAIL_SEND_UNAVAILABLE_AR);
  }

  let sent: SendAnswer;
  try {
    sent = await deps.send({
      to: clean.email,
      subject: EMAIL_ADD_MAIL_SUBJECT_AR,
      text: emailAddMailText(code),
      tag: EMAIL_ADD_MAIL_TAG,
      userId: account.id,
    });
  } catch {
    sent = "failed";
  }
  if (sent !== "sent" && sent !== "sunk") {
    deps.log(`[account/email start] the code mail was not sent: ${sent}`);
    return refuse(503, "unavailable", EMAIL_SEND_UNAVAILABLE_AR);
  }
  return reply(200, { ok: true, expiresInSec: OTP_TTL_MINUTES * 60 });
}

// ── verify ──────────────────────────────────────────────────────────────────
export async function verifyEmailAdd(deps: EmailAddDeps, account: SessionAccount, rawCode: unknown): Promise<EmailAddReply> {
  if (!isNoEmailAddress(account.email)) return hasEmail();

  const code = cleanOtpInput(rawCode);
  if (!code) return refuse(400, "format", CODE_FORMAT_AR);

  const pepper = otpPepper(deps.pepperRaw);
  if (!pepper) return refuse(503, "unavailable", EMAIL_ADD_FAILED_AR);

  let checked: VerifyAnswer;
  try {
    checked = await deps.verify({ userId: account.id, codeHash: hashOtpCode(pepper, account.id, EMAIL_ADD_PURPOSE, code) });
  } catch (err) {
    deps.log(`[account/email verify] verify failed: ${errCode(err)}`);
    return refuse(500, "error", EMAIL_ADD_FAILED_AR);
  }
  if (!checked.ok) {
    if (checked.reason === "wrong") {
      return refuse(400, "wrong", CODE_WRONG_AR, typeof checked.attemptsLeft === "number" ? { attemptsLeft: checked.attemptsLeft } : {});
    }
    if (checked.reason === "expired" || checked.reason === "no_code" || checked.reason === "too_many") {
      return refuse(400, checked.reason, CODE_EXPIRED_AR);
    }
    if (checked.reason === "not_email_less") return hasEmail();
    deps.log(`[account/email verify] verify refused: ${checked.reason}`);
    return refuse(500, "error", EMAIL_ADD_FAILED_AR);
  }

  // The stored address was checked at start; checked again before GoTrue sees it.
  const clean = cleanNewEmail(checked.email);
  if (!clean.ok) {
    deps.log("[account/email verify] the stored address is not usable");
    return refuse(500, "error", EMAIL_ADD_FAILED_AR);
  }
  const email = clean.email;

  // GoTrue answers a duplicate with a bare 500 / 23505: ask first.
  try {
    if (await deps.taken(email)) return refuse(409, "taken", EMAIL_TAKEN_AR);
  } catch (err) {
    deps.log(`[account/email verify] taken check failed: ${errCode(err)}`);
    return refuse(500, "error", EMAIL_ADD_FAILED_AR);
  }

  let updated: { ok: true } | { ok: false; code: string };
  try {
    updated = await deps.updateLoginEmail(account.id, email);
  } catch (err) {
    updated = { ok: false, code: errCode(err) };
  }
  if (!updated.ok) {
    // Any error: taken now (another account got it in between) → 409, else 500.
    // Nothing else is written either way.
    let takenNow = false;
    try {
      takenNow = await deps.taken(email);
    } catch {
      takenNow = false;
    }
    deps.log(`[account/email verify] login e-mail update failed: ${updated.code}${takenNow ? " (taken)" : ""}`);
    return takenNow ? refuse(409, "taken", EMAIL_TAKEN_AR) : refuse(500, "error", EMAIL_ADD_FAILED_AR);
  }

  // Only now: the profile row the senders and the settings read.
  let written = false;
  for (let i = 0; i < 2 && !written; i++) {
    try {
      written = await deps.writeProfileEmail(account.id, email);
    } catch {
      written = false;
    }
  }
  if (!written) {
    deps.log("[account/email verify] profiles.email was not written after the login e-mail changed");
  }
  return reply(200, { ok: true, email });
}
