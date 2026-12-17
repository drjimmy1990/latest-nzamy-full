/**
 * The super admin resets a team member's lost authenticator (release 30, M3;
 * owner v9 OWN16-02). The order is the whole point:
 *
 *   1. public.staff_authenticator_reset() (20270119_51) — in one transaction the
 *      account is marked «always needs the app», its sessions end, its backup
 *      codes go and the audit row with the reason is written;
 *   2. only then the old authenticator is removed, through the sign-in service.
 *
 * So the password alone never opens administration data: before step 2 the
 * account still asks for the old app, after it for a new one (/auth/mfa, the page
 * every team account without an app already meets). A failure in step 2 opens
 * nothing and the same button is pressed again.
 *
 * Pure, relative imports only — `node --test` loads it.
 */

export interface AuthenticatorResetDeps {
  /** public.staff_authenticator_reset(): its text answer, or the database error code. */
  mark: () => Promise<{ data: unknown; errorCode: string | null }>;
  /** The member as the sign-in service holds him now. */
  readMember: () => Promise<{ email: string | null; factorIds: string[] } | null>;
  removeFactor: (factorId: string) => Promise<boolean>;
  /** The notice to the member. Never decides the answer. */
  tellMember: (email: string | null) => Promise<void>;
}

export interface AuthenticatorResetReply {
  status: number;
  body: { ok: true; message: string } | { error: string; code?: string };
}

const refusal = (status: number, error: string, code?: string): AuthenticatorResetReply => ({
  status,
  body: code ? { error, code } : { error },
});

/** What each answer of staff_authenticator_reset() means to the super admin. */
export const RESET_ANSWER: Readonly<Record<string, AuthenticatorResetReply>> = Object.freeze({
  invalid: refusal(400, "اكتب سبباً من ١٠ إلى ٣٠٠ حرف."),
  self: refusal(400, "لا يمكنك إعادة تعيين تطبيق المصادقة لحسابك من هنا. استخدم أحد رموز الاحتياط."),
  not_authorized: refusal(403, "إعادة التعيين للمشرف الرئيسي بعد تأكيد الدخول بتطبيق المصادقة."),
  not_staff: refusal(404, "هذا الحساب ليس من حسابات الإدارة أو فريق نظامي."),
});

const UNKNOWN = refusal(503, "تعذّرت إعادة التعيين الآن. لم يتغيّر شيء.");
export const RESET_NOT_READY = refusal(503, "إعادة تعيين تطبيق المصادقة غير متاحة بعد. لم يتغيّر شيء.", "not_ready");
export const RESET_PARTIAL = refusal(
  503,
  "انتهت جلسات العضو وسُجّل السبب، وبقي تطبيق المصادقة القديم مربوطاً بالحساب. أعد المحاولة لإكمال الإلغاء.",
  "partial",
);
export const RESET_DONE_AR =
  "أُلغي تطبيق المصادقة القديم وانتهت كل جلسات العضو. عند دخوله التالي بكلمة المرور يُطلب منه ربط تطبيق جديد قبل أي صفحة.";

/** The POST body, or null. */
export function parseResetReason(input: unknown): string | null {
  const reason = input && typeof input === "object" ? (input as { reason?: unknown }).reason : null;
  if (typeof reason !== "string") return null;
  const text = reason.trim();
  return text.length >= 10 && text.length <= 300 ? text : null;
}

export async function resetAuthenticatorWith(deps: AuthenticatorResetDeps): Promise<AuthenticatorResetReply> {
  const marked = await deps.mark();
  if (marked.errorCode !== null) {
    return marked.errorCode === "PGRST202" || marked.errorCode === "42883" ? RESET_NOT_READY : UNKNOWN;
  }
  if (marked.data !== "ok") return RESET_ANSWER[String(marked.data)] ?? UNKNOWN;

  const member = await deps.readMember();
  if (!member) return RESET_PARTIAL;
  for (const id of member.factorIds) {
    if (!(await deps.removeFactor(id))) return RESET_PARTIAL;
  }
  await deps.tellMember(member.email).catch(() => undefined);
  return { status: 200, body: { ok: true, message: RESET_DONE_AR } };
}
