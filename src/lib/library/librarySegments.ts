/**
 * librarySegments.ts — the stacked library periods of one account, in order
 * (LAWYER30 spec v3.4 §4 «segments[]», T-LIB30-13 / 14; batch l20).
 *
 * A founder who joins during his free month keeps it: founder_activate grants
 * the founder's 365 days through library_grant_access, which starts them at
 * the END of the running grant (20261030_65). GET /api/v1/library/my-grant
 * answers these periods as `segments`, and <LibrarySubscriptionTimelineCard />
 * shows them one under the other:
 *   المرحلة ١: الشهر المجاني — from … to … (30 days)
 *   المرحلة ٢: باقة المحامي المؤسس — starts by itself after it (365 days)
 *
 * Only the CONTIGUOUS chain from now is listed (the same chain libraryCoverage
 * ends at); a gap ends it. Revoked or ended grants are left out. Pure: no
 * imports, so `node --test` loads it.
 */

export interface LibrarySegmentRow {
  id: string;
  plan_ref: string;
  source: string;
  starts_at: string;
  ends_at: string;
  revoked_at?: string | null;
}

export type LibrarySegmentKind = "trial" | "founder" | "paid" | "granted";

export interface LibrarySegment {
  kind: LibrarySegmentKind;
  planRef: string;
  labelAr: string;
  startsAt: string;
  endsAt: string;
  /** Whole days of the period (its own length). */
  days: number;
  /** Days left of it at `now` (its whole length when it has not started). */
  daysLeft: number;
  status: "active" | "upcoming";
}

const DAY_MS = 86_400_000;

const PAID_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "lib-m1": "المكتبة القانونية — شهري",
  "lib-q1": "المكتبة القانونية — ربع سنوي",
  "lib-q2": "المكتبة القانونية — نصف سنوي",
  "lib-annual": "المكتبة القانونية — سنوي",
});

export function librarySegmentKind(row: Pick<LibrarySegmentRow, "plan_ref" | "source">): LibrarySegmentKind {
  if (row.source === "campaign_trial") return "trial";
  if (row.plan_ref === "lib-founder") return "founder";
  if (row.source === "purchase" && Object.hasOwn(PAID_LABELS, row.plan_ref)) return "paid";
  return "granted";
}

export function librarySegmentLabelAr(row: Pick<LibrarySegmentRow, "plan_ref" | "source">): string {
  const kind = librarySegmentKind(row);
  if (kind === "trial") return "الشهر المجاني للمكتبة القانونية";
  if (kind === "founder") return "باقة المحامي المؤسس";
  if (kind === "paid") return PAID_LABELS[row.plan_ref];
  return "اشتراك المكتبة القانونية";
}

/** The contiguous chain of library periods from `now`, oldest first. */
export function librarySegments(rows: readonly LibrarySegmentRow[], now: Date): LibrarySegment[] {
  const t = now.getTime();
  if (!Number.isFinite(t)) return [];
  const live = rows
    .filter((r) => r && !r.revoked_at)
    .map((r) => ({ r, s: Date.parse(r.starts_at), e: Date.parse(r.ends_at) }))
    .filter((x) => Number.isFinite(x.s) && Number.isFinite(x.e) && x.e > x.s && x.e > t)
    .sort((a, b) => a.s - b.s || a.e - b.e);
  if (live.length === 0) return [];
  const out: LibrarySegment[] = [];
  let reach = Math.max(t, live[0].s);
  // nothing covers now and the first period starts later: the chain starts there
  if (live[0].s > t) reach = live[0].s;
  for (const x of live) {
    if (x.s > reach + 1000) break; // a gap (1 s of rounding allowed) ends the chain
    if (x.e <= reach && out.length > 0) continue; // inside a longer period already listed
    const days = Math.round((x.e - x.s) / DAY_MS);
    const leftFrom = Math.max(t, x.s);
    out.push({
      kind: librarySegmentKind(x.r),
      planRef: x.r.plan_ref,
      labelAr: librarySegmentLabelAr(x.r),
      startsAt: new Date(x.s).toISOString(),
      endsAt: new Date(x.e).toISOString(),
      days,
      daysLeft: Math.max(0, Math.ceil((x.e - leftFrom) / DAY_MS)),
      status: x.s <= t ? "active" : "upcoming",
    });
    reach = Math.max(reach, x.e);
  }
  return out;
}

/** The whole chain's length in days (first start → last end), e.g. 30 + 365 = 395. */
export function librarySegmentsTotalDays(segments: readonly LibrarySegment[]): number {
  if (segments.length === 0) return 0;
  return Math.round((Date.parse(segments[segments.length - 1].endsAt) - Date.parse(segments[0].startsAt)) / DAY_MS);
}
