/**
 * profileComplete.ts — L-36 (owner package 12-11): when a lawyer's profile is
 * complete enough to be listed in the public lawyers' directory.
 *
 * The user's decision (12-11): a lawyer does NOT appear in the public
 * directory until his profile is complete. Complete is all three:
 *   - a city — `profiles.city`, the column the directory shows (not
 *     `lawyer_profiles.city`, a separate column); blank is no city;
 *   - at least one specialty — `lawyer_profiles.specialties`, one non-blank
 *     entry;
 *   - years of experience > 0 — `lawyer_profiles.years_experience`; 0 is
 *     «not stated» (src/lib/services/lawyerDirectory.ts, 20270106_10).
 * Since L-36 the lawyer's sign-up no longer asks these three; he fills them
 * in «أكمل ملفك» (COMPLETE_PROFILE_PATH, which holds all three fields).
 *
 * One rule, read by:
 *   - GET /api/v1/lawyers — onlyCompleteProfiles() in the query (so `total`
 *     counts the same rows) and directoryRowComplete() on every row;
 *   - the city pages /lawyers/in — the same filters in _cityData.ts, and
 *     publicCityLawyer() (cityPages.ts) re-checks every row;
 *   - the lawyer dashboard's notice (ProfileCompletionNotice).
 * The filters are the rule in PostgREST terms. They cannot see a blank entry
 * inside the array or a city of spaces only; the row check drops those.
 * A lawyer's own page reached by direct link (/lawyers/[slug]) is not gated.
 *
 * Pure (no imports), so `node --test` loads it.
 */

export type ProfileGap = "city" | "specialties" | "experience";

export interface ProfileCompletenessInput {
  /** profiles.city */
  city: unknown;
  /** lawyer_profiles.specialties (text[]) */
  specialties: unknown;
  /** lawyer_profiles.years_experience (integer; 0 = not stated) */
  yearsExperience: unknown;
}

const filled = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";

/** What is still missing, in the order the notice names it; empty = complete. */
export function lawyerProfileGaps(i: ProfileCompletenessInput): ProfileGap[] {
  const gaps: ProfileGap[] = [];
  if (!filled(i.city)) gaps.push("city");
  if (!Array.isArray(i.specialties) || !i.specialties.some(filled)) gaps.push("specialties");
  const y = i.yearsExperience;
  if (!(typeof y === "number" && Number.isFinite(y) && y > 0)) gaps.push("experience");
  return gaps;
}

export function lawyerProfileComplete(i: ProfileCompletenessInput): boolean {
  return lawyerProfileGaps(i).length === 0;
}

/**
 * A row of the directory reads (profiles + the `lawyer_profiles!inner`
 * embed, which PostgREST returns as an object or a one-element array).
 */
export function directoryRowComplete(row: unknown): boolean {
  if (!row || typeof row !== "object") return false;
  const r = row as Record<string, unknown>;
  const embedded = r.lawyer_profiles;
  const lp = (Array.isArray(embedded) ? embedded[0] : embedded) as Record<string, unknown> | null | undefined;
  if (!lp || typeof lp !== "object") return false;
  return lawyerProfileComplete({ city: r.city, specialties: lp.specialties, yearsExperience: lp.years_experience });
}

/** The query side of the rule: one PostgREST filter per gap, on the profiles read with the lawyer_profiles embed. */
export const DIRECTORY_COMPLETE_FILTERS: ReadonlyArray<{ gap: ProfileGap; column: string; operator: string; value: unknown }> = [
  // NULL <> '' is not true, so a NULL city drops out too.
  { gap: "city", column: "city", operator: "neq", value: "" },
  // An empty array is no specialty; a NULL drops out the same way.
  { gap: "specialties", column: "lawyer_profiles.specialties", operator: "neq", value: "{}" },
  { gap: "experience", column: "lawyer_profiles.years_experience", operator: "gt", value: 0 },
];

export interface PostgrestFilterable<Q> {
  filter(column: string, operator: string, value: unknown): Q;
}

/** Adds the three filters to a directory query (supabase-js `.filter`). */
export function onlyCompleteProfiles<Q extends PostgrestFilterable<Q>>(query: Q): Q {
  let q = query;
  for (const f of DIRECTORY_COMPLETE_FILTERS) q = q.filter(f.column, f.operator, f.value);
  return q;
}

/* ── The dashboard notice ─────────────────────────────────────────────── */

export const PROFILE_GAP_LABEL_AR: Record<ProfileGap, string> = {
  city: "المدينة",
  specialties: "التخصصات",
  experience: "سنوات الخبرة",
};

/** «أكمل ملفك»: the profile editor, which holds the city, the specialties and the years. */
export const COMPLETE_PROFILE_PATH = "/dashboard/lawyer/profile/edit";

export interface ProfileCompletionNotice {
  title: string;
  body: string;
  href: string;
  hrefLabel: string;
}

/** The lawyer's notice for these gaps; null when the profile is complete. */
export function profileCompletionNotice(gaps: readonly ProfileGap[]): ProfileCompletionNotice | null {
  if (gaps.length === 0) return null;
  return {
    title: "ملفك المهني غير مكتمل",
    body: `لن يظهر ملفك في دليل المحامين حتى تُكمل: ${gaps.map((g) => PROFILE_GAP_LABEL_AR[g]).join("، ")}.`,
    href: COMPLETE_PROFILE_PATH,
    hrefLabel: "أكمل ملفك",
  };
}

/**
 * The lawyer dashboard's own GET /api/v1/profile reply → the gaps, read the
 * way the directory reads them (profiles.city, lawyer_profiles.specialties /
 * years_experience). Null when either record could not be read or is absent:
 * no notice rather than a wrong one.
 */
export function profileGapsFromReply(reply: unknown): ProfileGap[] | null {
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return null;
  const r = reply as { profile?: unknown; roleProfile?: unknown; roleProfileReadFailed?: unknown };
  if (r.roleProfileReadFailed === true) return null;
  const profile = r.profile;
  const role = r.roleProfile;
  if (typeof profile !== "object" || profile === null || typeof role !== "object" || role === null) return null;
  const p = profile as { city?: unknown };
  const lp = role as { specialties?: unknown; years_experience?: unknown };
  return lawyerProfileGaps({ city: p.city, specialties: lp.specialties, yearsExperience: lp.years_experience });
}
