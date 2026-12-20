/**
 * publicEntityMembers.ts — the members of government bodies and associations
 * (B 5.7; owner v10, 19 Dec 2026: his yes to question 25 of release 30).
 *
 * The same flow as a firm or a company: the account's owner invites, the
 * invited person alone accepts, either side may end it. The rows are
 * `government_members` / `ngo_members`; the database holds the rules
 * (20270119_50 the consent, 20270122_52 the plan's number of users).
 *
 * A membership here gives no access to the body's requests and none to the
 * member's own: it names who belongs to the body, and who may hold one of its
 * library seats (library_seat_holder_ok, 20270119_60: a lawyer in any role, a
 * personal account in the body's legal roles once the team has verified it).
 *
 * Pure: relative ".ts" imports only, so `node --test` loads it.
 */

import { normalizeSaudiMobile, saudiMobileMessage } from "../services/saudiMobile.ts";
import { isPlainEmail } from "../email/emailAddress.ts";
import { realEmailOrNull } from "../auth/noEmail.ts";
import { maskEmail, maskedMobile, mobileHint } from "../lawyerSignup/mask.ts";

export const PUBLIC_ENTITY_KINDS = ["government", "ngo"] as const;
export type PublicEntityKind = (typeof PUBLIC_ENTITY_KINDS)[number];

export function isPublicEntityKind(value: unknown): value is PublicEntityKind {
  return typeof value === "string" && (PUBLIC_ENTITY_KINDS as readonly string[]).includes(value);
}

export type PublicEntityMemberStatus = "invited" | "active" | "suspended" | "removed";

export const PUBLIC_ENTITY = {
  government: {
    table: "government_members",
    fk: "gov_id",
    profileTable: "government_profiles",
    nameColumn: "entity_name_ar",
    nameAr: "جهة حكومية",
    theNameAr: "الجهة",
    roles: {
      counsel: "مستشار حكومي",
      judge: "قاضي",
      prosecutor: "عضو نيابة/ادعاء",
      officer: "ضابط/محقق",
      clerk: "كاتب",
      admin: "إداري",
    },
  },
  ngo: {
    table: "ngo_members",
    fk: "ngo_id",
    profileTable: "ngo_profiles",
    nameColumn: "org_name_ar",
    nameAr: "جمعية",
    theNameAr: "الجمعية",
    roles: {
      legal_advisor: "مسؤول قانوني",
      director: "مدير تنفيذي",
      board_member: "عضو مجلس",
      program_manager: "مدير برنامج",
      volunteer_coordinator: "منسق متطوعين",
      volunteer: "متطوع",
      admin: "إداري",
    },
  },
} as const satisfies Record<PublicEntityKind, {
  table: string; fk: string; profileTable: string; nameColumn: string; nameAr: string; theNameAr: string; roles: Record<string, string>;
}>;

export function publicEntityRoles(kind: PublicEntityKind): Record<string, string> {
  return PUBLIC_ENTITY[kind].roles;
}

function isRole(kind: PublicEntityKind, role: unknown): role is string {
  return typeof role === "string" && Object.hasOwn(publicEntityRoles(kind), role);
}

export function publicEntityRoleLabel(kind: PublicEntityKind, role: string): string {
  return isRole(kind, role) ? publicEntityRoles(kind)[role] : role;
}

export const ROLE_REQUIRED_AR = "اختر دورًا من القائمة.";

export type InviteContact =
  | { ok: true; by: "email" | "phone"; value: string }
  | { ok: false; error: string };

/** One field, an e-mail or a Saudi mobile: anything with «@» is read as an e-mail. */
export function parseInviteContact(raw: unknown): InviteContact {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return { ok: false, error: "اكتب بريد العضو أو رقم جواله." };
  if (value.includes("@")) {
    return isPlainEmail(value) ? { ok: true, by: "email", value } : { ok: false, error: "اكتب بريدًا صحيحًا." };
  }
  const mobile = normalizeSaudiMobile(value);
  return mobile.ok ? { ok: true, by: "phone", value: mobile.e164 } : { ok: false, error: saudiMobileMessage(mobile) };
}

export type PublicEntityMemberPatch =
  | { ok: true; patch: { role?: string; status?: "active" | "suspended" | "removed" } }
  | { ok: false; error: string };

/** What the owner may write on a member's row: a role of that kind of body, a status that is not an answer. */
export function decidePublicEntityMemberPatch(kind: PublicEntityKind, input: Record<string, unknown>): PublicEntityMemberPatch {
  const { role, status } = input;
  if (role === undefined && status === undefined) return { ok: false, error: "لا يوجد ما يُحدَّث." };
  if (role !== undefined && !isRole(kind, role)) return { ok: false, error: ROLE_REQUIRED_AR };
  if (status !== undefined && status !== "active" && status !== "suspended" && status !== "removed") {
    return { ok: false, error: "الحالة غير صحيحة." };
  }
  return { ok: true, patch: { ...(role === undefined ? {} : { role }), ...(status === undefined ? {} : { status }) } };
}

export interface PublicEntityMemberRow {
  id: string;
  user_id: string;
  role: string;
  status: string;
  metadata: unknown;
  accepted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicEntityMemberProfile {
  id: string;
  display_name: string | null;
  email: string | null;
  phone: string | null;
}

export interface PublicEntityMember {
  id: string;
  role: string;
  status: PublicEntityMemberStatus;
  /** Null until he accepts, and when the name could not be read. */
  displayName: string | null;
  email: string | null;
  /** Before he accepts: a hint of the e-mail or mobile the owner typed. */
  contactHint: string | null;
  invitedAt: string;
  acceptedAt: string | null;
}

/**
 * A row for the owner's screen. The name and the e-mail of a person who has not
 * accepted are his: an invitation must not turn a number the owner typed into a
 * name. He sees a hint of what he typed, and the rest after the person's yes.
 * The same hint again once the membership has ended: both are read live, and
 * one who left is not followed.
 */
export function publicEntityMemberDto(row: PublicEntityMemberRow, profile: PublicEntityMemberProfile | undefined): PublicEntityMember {
  const accepted = row.accepted_at !== null;
  const named = accepted && row.status !== "removed";
  const byPhone = (row.metadata as { invited_by?: unknown } | null)?.invited_by === "phone";
  return {
    id: row.id,
    role: row.role,
    status: row.status as PublicEntityMemberStatus,
    displayName: named ? (profile?.display_name ?? null) : null,
    email: named ? realEmailOrNull(profile?.email) : null,
    contactHint: named ? null : byPhone ? maskedMobile(mobileHint(profile?.phone)) : maskEmail(realEmailOrNull(profile?.email)),
    // a row invited again keeps its created_at: the last write is the invitation
    invitedAt: accepted ? row.created_at : row.updated_at,
    acceptedAt: row.accepted_at,
  };
}

/** The body's users (its own account included) and its plan's number; `cap` null = the plan names none. */
export interface PublicEntityUsers {
  used: number;
  cap: number | null;
}

export function usersFull(users: PublicEntityUsers | null): boolean {
  return users !== null && users.cap !== null && users.used >= users.cap;
}

const ar = (n: number) => n.toLocaleString("ar-SA", { useGrouping: false });

export function usersLineAr(users: PublicEntityUsers | null): string | null {
  if (!users || users.cap === null) return null;
  if (users.cap <= 1) return "باقتكم الحالية لمستخدم واحد، هو هذا الحساب.";
  return `المستخدمون: ${ar(users.used)} من ${ar(users.cap)} في باقتكم، ومنهم هذا الحساب والدعوات القائمة.`;
}
