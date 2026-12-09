/**
 * marketingAccess.ts — owner 2026-12-08, Section 1 decision 4: the sign-in
 * rules of a «تسويق» (marketing) account.
 *
 * A marketing account is an admin (profiles.user_type = 'admin') whose
 * platform_staff.staff_role is 'marketing'; it holds only outreach.manage
 * (the WhatsApp campaigns page). Before it may use that page it must have:
 *
 *   1. two-step sign-in (TOTP) ON and passed for this session — the staff
 *      rule (./staffMfa.ts) in its "required" mode, whatever the server's
 *      ADMIN_MFA_ENFORCE says (that switch still governs the other roles);
 *   2. a mobile confirmed by WhatsApp — public.phone_otp_gate (20270102_10
 *      holds a marketing account until profiles.phone_verified_at is set,
 *      whatever the sign-up switch says), the same answer /verify-phone and
 *      /api/v1/auth/phone-otp/* read, so the checklist and the code flow can
 *      never disagree;
 *   3. a device within the limit (one mobile + one computer) —
 *      public.account_device_gate (20270102_10 applies it to a marketing
 *      account whatever the public switch says).
 *
 * Pure, no I/O: requireStaff (src/lib/access-control.ts, through
 * ./marketingAccessServer.ts), the status route
 * /api/v1/auth/marketing-access and the console guard all read it.
 */
import { staffMfaDecision, STAFF_MFA_PATH, type Aal } from "./staffMfa.ts";

/** The marketing account's page in the console (adminHomeFor("marketing")). */
export const MARKETING_HOME = "/dashboard/admin/outreach";

/** The machine code of the 403 every admin API answers while a rule is unmet. */
export const MARKETING_REQUIREMENTS_CODE = "marketing_requirements";

export type MarketingRequirement = "two_factor" | "two_factor_code" | "phone" | "device";

/** What the server read about this marketing account and this request. */
export interface MarketingFacts {
  /** A verified TOTP factor (GoTrue's getUser().factors). */
  enrolled: boolean;
  /** The session's aal claim. */
  aal: Aal;
  /** phone_otp_gate's `gated`; null = could not be read. */
  phoneGated: boolean | null;
  /** The account device limit's answer for this device. */
  device: "ok" | "refused";
}

export type MarketingAccessDecision =
  | { ok: true }
  | { ok: false; unavailable: true }
  | { ok: false; missing: MarketingRequirement[]; code: typeof MARKETING_REQUIREMENTS_CODE; error: string };

export function marketingAccessDecision(f: MarketingFacts): MarketingAccessDecision {
  if (f.phoneGated === null) return { ok: false, unavailable: true };
  const missing: MarketingRequirement[] = [];
  const mfa = staffMfaDecision({ hasVerifiedFactor: f.enrolled, aal: f.aal, mode: "required" });
  if (!mfa.ok) missing.push(mfa.need === "enroll" ? "two_factor" : "two_factor_code");
  if (f.phoneGated) missing.push("phone");
  if (f.device === "refused") missing.push("device");
  if (missing.length === 0) return { ok: true };
  return { ok: false, missing, code: MARKETING_REQUIREMENTS_CODE, error: marketingRequirementsErrorAr(missing) };
}

export interface MarketingRequirementItem {
  label: string;
  hint: string;
  action: string;
  href: string;
}

const BACK = encodeURIComponent(MARKETING_HOME);

const ITEMS: Record<MarketingRequirement, MarketingRequirementItem> = {
  two_factor: {
    label: "تفعيل التحقق بخطوتين",
    hint: "اربط حسابك بتطبيق مصادقة على جوالك، ثم أدخل الرمز الذي يظهر فيه.",
    action: "تفعيل التحقق بخطوتين",
    href: `${STAFF_MFA_PATH}?next=${BACK}`,
  },
  two_factor_code: {
    label: "إدخال رمز التحقق بخطوتين",
    hint: "أدخل الرمز الظاهر في تطبيق المصادقة لإكمال الدخول في هذه الجلسة.",
    action: "إدخال الرمز",
    href: `${STAFF_MFA_PATH}?next=${BACK}`,
  },
  phone: {
    label: "تأكيد رقم الجوال عبر واتساب",
    hint: "يُرسَل رمز إلى رقم جوالك عبر واتساب، فأدخله لتأكيد الرقم.",
    action: "تأكيد رقم الجوال",
    href: `/verify-phone?next=${BACK}`,
  },
  device: {
    label: "الدخول من جهاز مسجَّل لحسابك",
    hint:
      "يُقيَّد حساب «تسويق» بجهاز جوال واحد وجهاز حاسوب واحد، وهذا الجهاز ليس منهما. " +
      "ادخل من جهازك المسجَّل، أو اطلب من المشرف الرئيسي إعادة تعيين أجهزتك.",
    action: "تفاصيل حد الأجهزة",
    href: "/device-limit",
  },
};

export function marketingRequirementItem(req: MarketingRequirement): MarketingRequirementItem {
  return ITEMS[req];
}

/** The 403's `error`: what is missing, in one Arabic sentence. */
export function marketingRequirementsErrorAr(missing: readonly MarketingRequirement[]): string {
  const labels = missing.map((m) => ITEMS[m].label).join("، و");
  return `لا يفتح حساب «تسويق» صفحة حملات واتساب قبل إكمال ما يلي: ${labels}.`;
}

/** The checklist page's heading and opening line. */
export const MARKETING_CHECKLIST_TITLE_AR = "أكمل متطلبات الدخول لحساب «تسويق»";
export const MARKETING_CHECKLIST_INTRO_AR =
  "لحماية بيانات المحامين، لا تُفتح صفحة حملات واتساب لحساب «تسويق» إلا بعد إكمال ما يلي:";
export const MARKETING_CHECK_UNAVAILABLE_AR = "تعذّر التحقق من متطلبات حسابك الآن — أعد المحاولة بعد قليل.";
