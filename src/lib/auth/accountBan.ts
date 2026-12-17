/**
 * accountBan.ts — the pure half of «حذف نهائي + حظر دائم» (owner v9, decision 5,
 * 16 Dec 2026; release 29, E5).
 *
 * The ordinary permanent delete frees the account's e-mail, mobile and licence
 * number and bans nobody (accountFreeze.ts, unchanged). This is the separate,
 * explicit order of a super admin: the same delete, and the three identifiers
 * stay banned so the person cannot register again, until a super admin lifts
 * the ban. The rules are the database's (20270117_50_delete_and_ban.sql).
 *
 * Pure, relative imports only, so `node --test` and client components load it.
 */
import { deletionErrorAr, isMissingAccountDeletionSchema } from "./accountFreeze.ts";

/** The owner's name for the option. */
export const ADMIN_BAN_ACTION_AR = "حذف نهائي + حظر دائم";
/** Typed by the super admin — not the ordinary delete's phrase, so neither confirms the other. */
export const ADMIN_BAN_CONFIRM_AR = "حظر دائم";

export const BAN_REASON_MIN = 10;
export const BAN_REASON_MAX = 300;
export const BAN_REASON_ERROR_AR = "اكتب السبب في ١٠ أحرف على الأقل و٣٠٠ حرف على الأكثر.";

export type BanIdentifier = "phone" | "email" | "licence";

export const BAN_IDENTIFIER_AR: Readonly<Record<BanIdentifier, string>> = Object.freeze({
  phone: "الجوال",
  email: "البريد الإلكتروني",
  licence: "رقم الترخيص",
});

export function isBanIdentifier(value: unknown): value is BanIdentifier {
  return value === "phone" || value === "email" || value === "licence";
}

/** «الجوال والبريد الإلكتروني ورقم الترخيص». */
export function bannedIdentifiersAr(kinds: readonly BanIdentifier[]): string {
  return kinds.map((k) => BAN_IDENTIFIER_AR[k]).join(" و");
}

/** The mandatory reason, trimmed; counted in characters, as the database counts. */
export function parseBanReason(value: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = typeof value === "string" ? value.trim() : "";
  const length = [...reason].length;
  if (length < BAN_REASON_MIN || length > BAN_REASON_MAX) return { ok: false, error: BAN_REASON_ERROR_AR };
  return { ok: true, reason };
}

/** A team account is never banned: its role is removed first. */
export const ADMIN_BAN_TEAM_AR = "هذا حساب من فريق المنصة. أزل صلاحيته أو عطّله من إدارة الفريق أولاً.";
/** «استعادة» on a banned account. */
export const BANNED_NO_RESTORE_AR = "على هذا الحساب حظر دائم. ارفع الحظر من «الحسابات المحظورة» أولاً، ثم استعد الحساب.";
/** The ordinary permanent delete on a banned account: it would not free what it says it frees. */
export const BANNED_PURGE_AR =
  "على هذا الحساب حظر دائم، فلا يتحرر بريده وجواله وترخيصه بالحذف. أكمل الحذف بـ«حذف نهائي + حظر دائم»، أو ارفع الحظر من «الحسابات المحظورة» أولاً.";
/** Added to the answer when the delete did not finish and the account stayed frozen. */
export const BAN_KEPT_AR = "والحظر الدائم مسجّل على بياناته.";

/**
 * What a person reads when a licence number is refused because of a ban
 * (20270117_50 account_banned_licence): never why. The same words at sign-up,
 * in the licence correction and in the settings.
 */
export const LICENCE_HELD_AR = "لا يُقبل رقم الترخيص هذا. إن كان ترخيصك فتواصل مع الدعم.";
export const LICENCE_HELD_EN = "This licence number cannot be used. If it is yours, contact support.";

export function isHeldLicenceDbError(error: { message?: string | null } | null | undefined): boolean {
  return (error?.message ?? "").includes("account_banned_licence");
}

type DbError = { code?: string | null; message?: string | null };

const TOKENS: ReadonlyArray<readonly [token: string, status: number, text: string]> = [
  ["ACCOUNT_BAN_REASON", 400, BAN_REASON_ERROR_AR],
  ["ACCOUNT_BAN_FORBIDDEN", 403, "هذا الإجراء لمدير المنصة الأعلى فقط."],
  ["ACCOUNT_BAN_SELF", 409, "لا يمكنك حظر حسابك."],
  ["ACCOUNT_BAN_STAFF", 409, ADMIN_BAN_TEAM_AR],
  ["ACCOUNT_BAN_NOTHING", 409, "لا جوال ولا بريد ولا رقم ترخيص على هذا الحساب ليُحظر. استعمل الحذف النهائي."],
  ["ACCOUNT_BAN_NO_USER", 404, "هذا الحساب غير موجود."],
  ["ACCOUNT_BAN_NOT_FOUND", 404, "لم نجد هذا الحظر، وربما رُفع من قبل. حدّث القائمة."],
];

/** The option's database half has not run yet: nothing was deleted and nothing was banned. */
export const BAN_NOT_READY_AR = "هذا الخيار غير مفعّل بعد، فلم يُحذف شيء ولم يُحظر شيء. الحذف النهائي المعتاد يعمل كما هو.";

export function banErrorStatus(error: DbError): number {
  if (isMissingAccountDeletionSchema(error.code)) return 503;
  const hit = TOKENS.find(([token]) => (error.message ?? "").includes(token));
  if (hit) return hit[1];
  return error.code === "55000" ? 409 : 500;
}

/** The database's refusal in Arabic; the delete's own refusals keep their sentences. */
export function banErrorAr(error: DbError): string {
  if (isMissingAccountDeletionSchema(error.code)) return BAN_NOT_READY_AR;
  const hit = TOKENS.find(([token]) => (error.message ?? "").includes(token));
  return hit ? hit[2] : deletionErrorAr(error.message);
}

/** One open ban, as the super admin's list shows it. */
export type AccountBanRow = {
  id: string;
  accountId: string;
  phone: string | null;
  email: string | null;
  licence: string | null;
  reason: string;
  bannedAt: string;
  /** The super admin who ordered it, when his profile can be read. */
  bannedBy: string | null;
  /** true: the account is still there (its delete did not finish); null: not known. */
  accountLeft: boolean | null;
};
