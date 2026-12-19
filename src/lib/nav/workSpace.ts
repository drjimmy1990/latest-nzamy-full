/**
 * workSpace.ts — owner v10 (19 Dec 2026), R30 Q17 (ح٢٣): «القضية المفتوحة داخل
 * لوحة المكتب تُنسب تلقائياً إلى المكتب … والقضية التي يفتحها في «مساحتي
 * الشخصية» تظل خاصة وتتبع باقته الشخصية».
 *
 * /dashboard/firm/** is the firm's space; every other page is the member's own.
 * A screen that creates a case, a consultation, a client card or a contract
 * says which space it is (`entityScope`); the server proves the membership
 * (src/lib/auth/serviceRequestEntityScope.ts). The firm's own account sends
 * nothing: it has one space and the server's rule for it is unchanged.
 *
 * Pure (relative imports only), so `node --test` loads it. The React half is
 * src/hooks/useWorkSpace.ts.
 */
import { FIRM_CASE_VIEW_ROLES, getFirmRouteDecision } from "../../constants/entityRouteAccess.ts";
import { OFFICE_PLAN_LINK_AR, OFFICE_PLAN_PRICING_HREF } from "../auth/officePlan.ts";
import type { AffiliationRole } from "../../hooks/useUser.ts";

export type WorkSpace = "personal" | "firm";

/** Personal unless the page is under the firm's dashboard. */
export function workSpaceOfPath(pathname: string | null | undefined): WorkSpace {
  return /^\/dashboard\/firm(\/|$)/.test(pathname ?? "") ? "firm" : "personal";
}

/** What a screen sends as `entityScope`; undefined = send nothing and keep the server's own rule. */
export function entityScopeFor(space: WorkSpace, userType: string | null | undefined): WorkSpace | undefined {
  if (userType === "firm") return undefined;
  // Platform staff open the firm's pages without belonging to a firm.
  if (userType === "admin" && space === "firm") return undefined;
  return space;
}

/** True for an active member of a firm who also has an account of his own. */
export function worksInTwoSpaces(user: { userType?: string | null; firmMembership?: unknown }): boolean {
  return Boolean(user.firmMembership) && user.userType !== "firm" && user.userType !== "admin";
}

/**
 * Which client cards (or cases) a form offers: a private case never picks an
 * office card, nor the reverse. A platform account with no card yet belongs to
 * neither; the card made for it takes the form's space.
 */
export function cardInSpace(
  card: { firmId: string | null; source?: "card" | "profile" },
  space: WorkSpace,
  twoSpaces: boolean,
): boolean {
  if (!twoSpaces || card.source === "profile") return true;
  return space === "firm" ? card.firmId !== null : card.firmId === null;
}

/** A row the member filed himself in no firm: not listed on the firm's pages (nobody else in the office reads it). */
export function isOwnPrivateRow(
  row: { firmId?: unknown; requesterUserId?: unknown } | undefined,
  userId: string | null | undefined,
  twoSpaces: boolean,
): boolean {
  return twoSpaces && !!row && !!userId && !row.firmId && row.requesterUserId === userId;
}

export interface SpaceNote {
  text: string;
  link: { href: string; label: string } | null;
}

/**
 * The line «إضافة قضية» and the booking form show a firm member: who sees this
 * record, and where to open one in the other space. `/dashboard/lawyer` itself
 * sends a member back to the firm (firmLanding.ts), so the link names the page.
 */
export function spaceNote(
  space: WorkSpace,
  who: { userType?: string | null; role?: string | null },
  what: "case" | "consultation" = "case",
): SpaceNote {
  if (what === "consultation") {
    if (space === "firm") {
      return {
        text: "تُحفظ هذه الاستشارة ضمن استشارات المكتب، وتطّلع عليها إدارته: حساب المكتب والشريك المدير.",
        link: who.userType === "lawyer"
          ? { href: "/dashboard/lawyer/consultations", label: "استشارة في مساحتي الشخصية" }
          : null,
      };
    }
    const firmPage = "/dashboard/firm/consultations";
    return {
      text: "تُحفظ هذه الاستشارة في مساحتك الشخصية، ولا يراها مكتبك.",
      link: getFirmRouteDecision(firmPage, (who.role ?? null) as AffiliationRole | null).allowed
        ? { href: firmPage, label: "استشارة في لوحة المكتب" }
        : null,
    };
  }
  if (space === "firm") {
    return {
      text: "تُحفظ هذه القضية ضمن قضايا المكتب، ويطّلع عليها أعضاؤه بحسب أدوارهم.",
      link: who.userType === "lawyer"
        ? { href: "/dashboard/lawyer/cases", label: "فتح قضية في مساحتي الشخصية" }
        : null,
    };
  }
  return {
    text: "تُحفظ هذه القضية في مساحتك الشخصية، ولا يراها مكتبك.",
    link: (FIRM_CASE_VIEW_ROLES as readonly string[]).includes(who.role ?? "")
      ? { href: "/dashboard/firm/cases", label: "فتح قضية في لوحة المكتب" }
      : null,
  };
}

/** What a form adds; the page of the same name exists on both dashboards. */
export type SpaceRecord = "case" | "consultation" | "client" | "contract" | "hearing" | "task" | "deadline" | "time" | "expense" | "trust" | "map";

const RECORDS: Readonly<Record<SpaceRecord, { page: string; adding: string; add: string }>> = {
  case: { page: "cases", adding: "إضافة القضايا", add: "افتح القضية" },
  consultation: { page: "consultations", adding: "حجز الاستشارات", add: "احجز الاستشارة" },
  client: { page: "clients", adding: "إضافة الموكلين", add: "أضف الموكل" },
  contract: { page: "contracts", adding: "إضافة العقود", add: "أضف العقد" },
  hearing: { page: "hearings", adding: "إضافة المواعيد", add: "أضف الموعد" },
  task: { page: "tasks", adding: "ربط المهام بالقضايا", add: "أضف المهمة" },
  // A deadline, a time or an expense entry is filed in its case's space (or its
  // card's): the office adds them from its cases' pages. Owner v10, 19 Dec 2026.
  deadline: { page: "cases", adding: "مهل القضايا", add: "أضف المهلة" },
  time: { page: "cases", adding: "تسجيل الوقت", add: "سجّل الوقت" },
  expense: { page: "cases", adding: "تسجيل المصروفات", add: "سجّل المصروف" },
  trust: { page: "finance", adding: "تسجيل الأمانات", add: "سجّل الأمانة" },
  map: { page: "cases", adding: "تعديل خرائط القضايا", add: "افتح قضية" },
};

/** The office's page where this member adds the record, or null when his role adds none there. */
function officePageFor(who: { userType?: string | null; role?: string | null }, what: SpaceRecord): string | null {
  if (what === "case" && who.role === "trainee") return null;
  if (what === "consultation" && who.userType !== "lawyer") return null;
  const page = `/dashboard/firm/${RECORDS[what].page}`;
  return getFirmRouteDecision(page, (who.role ?? null) as AffiliationRole | null).allowed ? page : null;
}

/**
 * A space his plan does not reach: «القضية التي يفتحها في «مساحتي الشخصية» تظل
 * خاصة وتتبع باقته الشخصية». Shown before the form, with the ways out: the same
 * record in the other space (`otherOpen`: that space is open to him), or a plan
 * of his own (src/components/limits/SpaceLockGate.tsx).
 */
export function spaceLockNote(
  space: WorkSpace,
  who: { userType?: string | null; role?: string | null },
  what: SpaceRecord,
  otherOpen: boolean,
): { text: string; links: { href: string; label: string }[] } {
  const { page, adding, add } = RECORDS[what];
  if (space === "firm") {
    return {
      text: `باقة مكتبك الحالية لا تشمل ${adding} في لوحة المكتب. راجع إدارة مكتبك.`,
      links: otherOpen && who.userType === "lawyer"
        ? [{ href: `/dashboard/lawyer/${page}`, label: `${add} في مساحتي الشخصية` }]
        : [],
    };
  }
  const office = otherOpen ? officePageFor(who, what) : null;
  const links = [
    ...(office ? [{ href: office, label: `${add} في لوحة المكتب` }] : []),
    ...(who.userType === "lawyer" ? [{ href: OFFICE_PLAN_PRICING_HREF, label: OFFICE_PLAN_LINK_AR }] : []),
  ];
  return {
    text: `مساحتك الشخصية تتبع باقتك أنت لا باقة مكتبك، وباقتك الحالية لا تشمل ${adding} فيها.`
      + (office ? " ما تضيفه من لوحة المكتب يُحفظ ضمن أعمال المكتب." : links.length ? "" : " راجع إدارة مكتبك."),
    links,
  };
}
