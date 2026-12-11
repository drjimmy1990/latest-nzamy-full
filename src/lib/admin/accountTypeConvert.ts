/**
 * accountTypeConvert.ts — l16 C14 (owner package 25 Nov, §٣.٣), first slice:
 * the admin account-type converter's vocabulary and the checks the route runs
 * before it calls public.admin_change_account_type (20261206_80).
 *
 * The three moves of this slice: lawyer advocate ↔ consultant, individual →
 * lawyer (advocate | consultant), individual → provider (notary | arbitrator |
 * bailiff). Every other move stays on the old «تغيير نوع الحساب» control.
 *
 * Pure (no imports), so `node --test` loads it and the client page can too.
 */

export const CONVERT_TARGETS = ["advocate", "consultant", "notary", "arbitrator", "bailiff"] as const;
export type ConvertTarget = (typeof CONVERT_TARGETS)[number];

export const CONVERT_TARGET_LABEL_AR: Record<ConvertTarget, string> = {
  advocate: "محامٍ مرخّص — مترافع",
  consultant: "مستشار قانوني",
  notary: "موثّق",
  arbitrator: "محكّم",
  bailiff: "مراجع حكومي",
};

export function isConvertTarget(v: unknown): v is ConvertTarget {
  return typeof v === "string" && (CONVERT_TARGETS as readonly string[]).includes(v);
}

export const REASON_MIN = 5;
export const REASON_MAX = 1000;

/**
 * The label of a `profiles.user_type` on its own — used only when the kind
 * was not read (see `AccountKindInput`). «محامٍ أو مستشار قانوني», never
 * «محامٍ» alone: `user_type = 'lawyer'` covers both practice kinds, and the
 * old «محامي» is exactly the mislabel of owner item ١٤ (2 Dec).
 */
const BASE_LABEL_AR: Record<string, string> = {
  individual: "عميل فرد",
  lawyer: "محامٍ أو مستشار قانوني",
  firm: "مكتب محاماة",
  corporate: "شركة",
  micro: "منشأة صغيرة",
  provider: "مزوّد خدمة",
  government: "جهة حكومية",
  ngo: "جمعية خيرية", // owner-approved label (ح١٩, package v3 12-11)
  admin: "مسؤول",
};

/** Every `profiles.user_type`'s base label (see BASE_LABEL_AR), for a select of types. */
export function baseAccountTypeLabelAr(userType: unknown): string {
  return typeof userType === "string" ? BASE_LABEL_AR[userType] ?? "نوع غير معروف" : "نوع غير معروف";
}

/**
 * What an admin screen knows about an account's kind (owner item ١٤, l24):
 *   - a string — `lawyer_profiles.practice_kind` for a lawyer
 *     (advocate | consultant), `provider_profiles.sub_role` for a provider
 *     (notary | arbitrator | bailiff);
 *   - `null` — the account has NO sector row (a lawyer without a
 *     lawyer_profiles row) → «غير مصنّف», said out loud;
 *   - `undefined` — the kind was not read (a failed read, or a screen that
 *     does not read it) → the base label, which makes no claim.
 * `practice_kind` is NOT NULL (20261019_20), so null can only mean «no row».
 */
export type AccountKindInput = string | null | undefined;

/** The one bucket an account falls in on the admin screens (labels, chips, stats). */
export type AccountKindKey =
  | "advocate"
  | "consultant"
  | "lawyer_unclassified"
  | "lawyer_unknown"
  | "notary"
  | "arbitrator"
  | "bailiff"
  | "provider_unclassified"
  | "provider_unknown"
  | "individual"
  | "firm"
  | "corporate"
  | "micro"
  | "government"
  | "ngo"
  | "admin"
  | "unknown";

const OTHER_TYPES = new Set(["individual", "firm", "corporate", "micro", "government", "ngo", "admin"]);

export function accountKindKey(userType: unknown, kind: AccountKindInput): AccountKindKey {
  if (userType === "lawyer") {
    if (kind === "advocate" || kind === "consultant") return kind;
    return kind === null ? "lawyer_unclassified" : "lawyer_unknown";
  }
  if (userType === "provider") {
    if (kind === "notary" || kind === "arbitrator" || kind === "bailiff") return kind;
    return kind === null ? "provider_unclassified" : "provider_unknown";
  }
  return typeof userType === "string" && OTHER_TYPES.has(userType) ? (userType as AccountKindKey) : "unknown";
}

/** The short label (badges, chips, table cells). */
export const ACCOUNT_KIND_SHORT_LABEL_AR: Readonly<Record<AccountKindKey, string>> = Object.freeze({
  advocate: "محامٍ مرخّص",
  consultant: "مستشار قانوني",
  lawyer_unclassified: "محامٍ/مستشار (غير مصنّف)",
  lawyer_unknown: BASE_LABEL_AR.lawyer,
  notary: "مزوّد خدمة — موثّق",
  arbitrator: "مزوّد خدمة — محكّم",
  bailiff: "مزوّد خدمة — مراجع حكومي",
  provider_unclassified: "مزوّد خدمة (النوع غير محدد)",
  provider_unknown: BASE_LABEL_AR.provider,
  individual: BASE_LABEL_AR.individual,
  firm: BASE_LABEL_AR.firm,
  corporate: BASE_LABEL_AR.corporate,
  micro: BASE_LABEL_AR.micro,
  government: BASE_LABEL_AR.government,
  ngo: BASE_LABEL_AR.ngo,
  admin: BASE_LABEL_AR.admin,
  unknown: "نوع غير معروف",
});

/**
 * The short label of an account for a badge or a table cell: «مستشار قانوني»,
 * «محامٍ مرخّص», «محامٍ/مستشار (غير مصنّف)», «مزوّد خدمة — موثّق»…
 */
export function accountTypeLabelAr(userType: unknown, kind: AccountKindInput): string {
  return ACCOUNT_KIND_SHORT_LABEL_AR[accountKindKey(userType, kind)];
}

/**
 * The account's FULL type (the detail page's header, the converter card):
 * «مستشار قانوني» (owner item ١٤ §4 — never «محامٍ — مستشار قانوني»: an
 * admin screen does not call a legal consultant «محامٍ»), «محامٍ مرخّص —
 * مترافع», «مزوّد خدمة — موثّق»; every other kind as its short label.
 */
export function fullAccountTypeLabelAr(userType: unknown, kind: AccountKindInput): string {
  const key = accountKindKey(userType, kind);
  return key === "advocate" ? "محامٍ مرخّص — مترافع" : ACCOUNT_KIND_SHORT_LABEL_AR[key];
}

/** The commitments that refuse a conversion (admin_account_type_blockers). */
export const BLOCKER_LABEL_AR: Record<string, string> = {
  paid_plan: "اشتراك مدفوع ساري",
  firm_membership: "عضوية في مكتب محاماة أو ملكية مكتب",
  open_cases: "طلب أو قضية مفتوحة",
  founder_seat: "مقعد في حملة المؤسس",
};

export function blockerLabelsAr(blockers: unknown): string[] {
  if (!Array.isArray(blockers)) return [];
  return blockers.filter((b): b is string => typeof b === "string").map((b) => BLOCKER_LABEL_AR[b] ?? "التزام قائم");
}

/** Reads and checks the POST body; the reason is trimmed. */
export function readConvertBody(
  body: unknown,
): { ok: true; target: ConvertTarget; reason: string } | { ok: false; error: string } {
  const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!b) return { ok: false, error: "بيانات غير صالحة" };
  if (!isConvertTarget(b.target)) return { ok: false, error: "اختر النوع الجديد من القائمة." };
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    return { ok: false, error: `اكتب سبب التحويل (من ${REASON_MIN} أحرف إلى ${REASON_MAX} حرف).` };
  }
  return { ok: true, target: b.target, reason };
}

/** The converter's refusal code → HTTP status and Arabic text. */
export function convertRefusal(result: unknown): { status: number; error: string; blockers?: string[] } {
  const r = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  switch (r.code) {
    case "open_commitments": {
      const labels = blockerLabelsAr(r.blockers);
      return {
        status: 409,
        error: `لا يمكن تحويل هذا الحساب الآن لوجود التزامات قائمة: ${labels.join("، ")}. تُعالج هذه الالتزامات أولاً.`,
        blockers: labels,
      };
    }
    case "not_supported":
      return { status: 400, error: "هذا التحويل غير متاح من هنا. المتاح: محامٍ مترافع ↔ مستشار قانوني، ومن عميل فرد إلى محامٍ أو مزوّد خدمة." };
    case "reason_required":
      return { status: 400, error: `اكتب سبب التحويل (من ${REASON_MIN} أحرف إلى ${REASON_MAX} حرف).` };
    case "bad_target":
      return { status: 400, error: "اختر النوع الجديد من القائمة." };
    case "self":
      return { status: 400, error: "لا يمكنك تحويل حسابك من لوحة الإدارة." };
    case "actor_not_admin":
      return { status: 403, error: "هذا الإجراء لحسابات الإدارة فقط." };
    case "not_found":
      return { status: 404, error: "المستخدم غير موجود." };
    default:
      return { status: 500, error: "تعذّر تحويل نوع الحساب. لم يُحفظ أي تغيير." };
  }
}

/** A Postgres / PostgREST error meaning «20261206_80 has not run yet». */
export function isConverterMissing(code: unknown): boolean {
  return code === "42883" || code === "PGRST202" || code === "42P01";
}
