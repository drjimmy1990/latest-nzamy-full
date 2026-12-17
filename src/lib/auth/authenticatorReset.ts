/**
 * The super admin resets a team member's lost authenticator (release 30, M3;
 * owner v9 OWN16-02; review M-1). The order is the whole point:
 *
 *   0. the member is read: without an e-mail of his own he could never set a new
 *      password, so nothing is done (the e-mail is added in the team tools first);
 *   1. public.staff_authenticator_reset() (20270119_51) — in one transaction the
 *      account is marked «always needs the app», its sessions end, its backup
 *      codes go and the audit row with the reason is written;
 *   2. his password is replaced with a random one nobody knows (never returned,
 *      shown or logged);
 *   3. every session ends again, also one opened with the old password between 1
 *      and 2;
 *   4. only then the old authenticator is removed, through the sign-in service;
 *   5. he is e-mailed what happened, with the button to «نسيت كلمة المرور».
 *
 * Until step 4 the account still asks for the old app, so a failure in 2 or 3
 * opens nothing: the reset is «not finished» and the button is pressed again.
 * After step 4 nobody holds the password: the member asks for the recovery link
 * in his own browser (a link made here could not open the reset form: the
 * callback takes PKCE codes only, passwordRecovery.ts), sets a password, signs
 * in, and /auth/mfa asks him for a new app before any page. A password someone
 * else holds therefore never registers an app.
 *
 * Pure, relative imports only — `node --test` loads it.
 */

export interface AuthenticatorResetDeps {
  /** public.staff_authenticator_reset(): its text answer, or the database error code. */
  mark: () => Promise<{ data: unknown; errorCode: string | null }>;
  /** The member as the sign-in service holds him now; `email` only when it is a real address of his. */
  readMember: () => Promise<{ email: string | null; factorIds: string[] } | null>;
  /** A new random password, made and used inside; true once the sign-in service took it. */
  replacePassword: () => Promise<boolean>;
  /** Every session and refresh token ends; true when done. */
  endSessions: () => Promise<boolean>;
  removeFactor: (factorId: string) => Promise<boolean>;
  /** The e-mail to the member, with the way back. Never undoes the reset. */
  tellMember: (email: string) => Promise<"sent" | "not_sent">;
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
  unreadable: refusal(503, "تعذّرت قراءة حساب العضو الآن. لم يتغيّر شيء."),
});

const UNKNOWN = refusal(503, "تعذّرت إعادة التعيين الآن. لم يتغيّر شيء.");
export const RESET_NOT_READY = refusal(503, "إعادة تعيين تطبيق المصادقة غير متاحة بعد. لم يتغيّر شيء.", "not_ready");
export const RESET_NO_EMAIL = refusal(
  409,
  "لا بريد إلكتروني لهذا العضو، فلن يستطيع تعيين كلمة مرور جديدة بعد إعادة التعيين. أضف بريده من أدوات الفريق ثم أعد المحاولة. لم يتغيّر شيء.",
  "no_email",
);
/** Review L-5: until the old app is removed, a sign-in made with it keeps working for its short remaining time. */
const OLD_SIGN_IN_MAY_LAST_AR = "وإلى أن تكتمل قد يبقى دخولٌ سابق للعضو صالحاً حتى تنتهي مدته القصيرة.";
export const RESET_NOT_FINISHED = refusal(
  503,
  `لم تكتمل إعادة التعيين: انتهت جلسات العضو وسُجّل السبب، ولم تُستبدل كلمة مروره بعد، وبقي تطبيق المصادقة القديم مربوطاً فلا يفتح الحساب بكلمة المرور وحدها. اضغط «إعادة تعيين تطبيق المصادقة» مرة أخرى. ${OLD_SIGN_IN_MAY_LAST_AR}`,
  "not_finished",
);
export const RESET_PARTIAL = refusal(
  503,
  `لم تكتمل إعادة التعيين: استُبدلت كلمة مرور العضو وانتهت جلساته وسُجّل السبب، وبقي تطبيق المصادقة القديم مربوطاً بالحساب. اضغط «إعادة تعيين تطبيق المصادقة» مرة أخرى لإكمال الإلغاء. ${OLD_SIGN_IN_MAY_LAST_AR}`,
  "partial",
);
const DONE_AR =
  "أُلغي تطبيق المصادقة القديم، واستُبدلت كلمة مرور العضو بكلمة عشوائية لا يعرفها أحد، وانتهت كل جلساته.";
export const RESET_DONE_AR = `${DONE_AR} أُرسلت إلى بريده طريقة تعيين كلمة مرور جديدة، ثم يربط تطبيق مصادقة جديداً عند أول دخول.`;
export const RESET_DONE_MAIL_NOT_SENT_AR = `${DONE_AR} تعذّر إرسال الرسالة إلى بريده، فأبلغه أن يطلب رابط تعيين كلمة المرور بنفسه من صفحة «نسيت كلمة المرور» ببريده المسجّل، ثم يربط تطبيق مصادقة جديداً عند أول دخول.`;

/** The POST body, or null. */
export function parseResetReason(input: unknown): string | null {
  const reason = input && typeof input === "object" ? (input as { reason?: unknown }).reason : null;
  if (typeof reason !== "string") return null;
  const text = reason.trim();
  return text.length >= 10 && text.length <= 300 ? text : null;
}

const ok = (step: () => Promise<boolean>): Promise<boolean> => step().then((v) => v === true, () => false);

export async function resetAuthenticatorWith(deps: AuthenticatorResetDeps): Promise<AuthenticatorResetReply> {
  const before = await deps.readMember().catch(() => null);
  if (!before) return RESET_ANSWER.unreadable;
  if (!before.email) return RESET_NO_EMAIL;

  const marked = await deps.mark();
  if (marked.errorCode !== null) {
    return marked.errorCode === "PGRST202" || marked.errorCode === "42883" ? RESET_NOT_READY : UNKNOWN;
  }
  if (marked.data !== "ok") return RESET_ANSWER[String(marked.data)] ?? UNKNOWN;

  // the old app still guards the account: nothing below may run before these two
  if (!(await ok(deps.replacePassword))) return RESET_NOT_FINISHED;
  if (!(await ok(deps.endSessions))) return RESET_NOT_FINISHED;

  const member = await deps.readMember().catch(() => null);
  if (!member) return RESET_PARTIAL;
  for (const id of member.factorIds) {
    if (!(await ok(() => deps.removeFactor(id)))) return RESET_PARTIAL;
  }
  const mail = await deps.tellMember(member.email ?? before.email).catch(() => "not_sent" as const);
  return { status: 200, body: { ok: true, message: mail === "sent" ? RESET_DONE_AR : RESET_DONE_MAIL_NOT_SENT_AR } };
}
