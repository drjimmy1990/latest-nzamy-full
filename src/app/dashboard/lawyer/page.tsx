"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useUser } from "@/hooks/useUser";
import { useTheme } from "@/components/ThemeProvider";
import {
  Scales, Gavel, CheckCircle, Clock,
  CaretLeft, PencilSimple,
  CalendarCheck, Lightning,
  Warning, ArrowClockwise, Plus,
  Flag, Storefront,
  Timer, Folder, Money, Briefcase, ShareNetwork, Graph, MapPin,
} from "@phosphor-icons/react";
import Link from "next/link";
import { LawyerDashboardSkeleton } from "@/components/ui";
import { OnboardingBanner } from "@/components/OnboardingBanner";
import OfficePlanNotice from "@/components/limits/OfficePlanNotice";
import { OfficeLockChip, officeLockAudienceOf } from "@/components/limits/OfficeLockChip";
import { SpaceLockChip } from "@/components/limits/SpaceLockGate";
import { useOfficeGateFor } from "@/components/dashboard/OfficePlanGuard";
import { officeLinkLocked } from "@/lib/auth/officeControls";
import { caseLinkLocked, marketCaseOf } from "@/components/limits/caseLinkLock";
import { homeFailedSections, homeReadFailureNote } from "./_homeMarketCases";
import PendingInvitationsBanner from "@/components/dashboard/PendingInvitationsBanner";

// ─── Subscription tiers — REMOVED ─────────────────────────────────────────────
//
// Deleted here: `type LawyerTier`, a TIER_CONFIG table (free/starter/pro/premium
// carrying canDraft / canScribe / caseLimit / consultLimit) and
// `deriveLawyerTier()`, together with the two surfaces they drove — the
// «باقة … — الصائغ القانوني ومفرغ الجلسات غير متاحَين» upgrade banner and the
// «محجوب / متاح في الاحترافي ↑» pill on the AI quick-access grid.
//
// Every claim in that table was false:
//
//   • canDraft / canScribe gated nothing. src/app/ai/draft/page.tsx and
//     src/app/ai/contracts/page.tsx contain no tier, plan or entitlement check
//     of any kind, and src/proxy.ts lists both paths only under PROTECTED —
//     i.e. «needs a session», not «needs a plan». This very page then linked to
//     /ai/draft twice with no gate at all (the header button, and the «صيغ
//     مستند» quick action), so one screen both locked and opened one tool.
//
//   • «مفرغ الجلسات» was mapped onto /ai/contracts — «محترف العقود», a
//     different tool. The real transcriber is /ai/transcriber, which this page
//     never linked and nothing ever gated.
//
//   • caseLimit / consultLimit existed only inside this file. Nothing else in
//     src/ reads either name, so «حد الاشتراك: ٣ قضايا · ١ استشارة» announced a
//     ceiling that does not exist to a lawyer who can open a fourth case now.
//
// `useUser().tier` reads `user_metadata.tier` and falls back to "free", so this
// banner was on screen for every practising lawyer, every day, telling them a
// tool they use daily was unavailable to them.
//
// Not rebuilt as a real gate: which plan buys which tool is a pricing decision,
// and there is no payment path to upgrade through. Git history keeps the old UI.

// Local imports
import ConsultantHome from "./_components/ConsultantHome";
import { isIndependentConsultantSession } from "@/lib/auth/consultantScope";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import AddCaseModal from "./_components/AddCaseModal";
import AddTaskModal from "./_components/AddTaskModal";
import QuickToolsCustomizer, { QUICK_TOOL_ICONS } from "./_components/QuickToolsCustomizer";
import { ACTIVITY_TYPE_CONFIG } from "./_data/mockData";
import { DEFAULT_QUICK_TOOLS, resolveQuickToolIds, quickToolsFor, quickToolIdsForPracticeKind } from "@/lib/lawyerQuickTools";
import { isConsultantBlockedPath } from "@/lib/auth/practiceKind";
import { getPreferences } from "@/lib/services/preferencesService";
import {
  getLawyerDashboardSummary,
  type LawyerDashboardSummary,
  type LawyerDashboardHearing,
} from "@/lib/services/lawyerDashboardService";
import { apiGet, isSupabaseMode } from "@/lib/services/api";
import { profileShareState, type ProfileShareState } from "./_components/profileShareTargets";
import ShareProfileModal from "./_components/ShareProfileModal";
import FounderMembershipCard from "./_components/FounderMembershipCard";
import FounderCampaignNotice from "./_components/FounderCampaignNotice";
import StagedOffersCard from "@/components/offers/StagedOffersCard";
import { useCampaignLadder } from "@/components/offers/useCampaignLadder";
import { ladderOwnsFounder } from "@/lib/campaigns/campaignLadderView";
import ProfileCompletionNotice from "./_components/ProfileCompletionNotice";
import { profileGapsFromReply, type ProfileGap } from "@/lib/lawyers/profileComplete";
import StickyNotesWall from "@/components/dashboard/notes/StickyNotesWall";
import { formatTimeOfDayAr } from "./hearings/_timeOfDay";
import { useRiyadhToday } from "@/hooks/useRiyadhToday";
import { daysBetween, relativeDayAr, dayUrgency, type DayUrgency } from "@/lib/riyadhDay";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { dashboardItemHref, moreCriticalHref, hiddenCount } from "@/lib/services/dashboardDateItems";
import { describeRequestEvent, type ActivityBadge } from "@/lib/events";
import { orderReference } from "@/lib/services/orderReference";
import { requestTypeLabelAr } from "@/lib/services/requestTypeLabels";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Arabic label for a real `service_requests.status`.
 *
 * Replaces a two-way `mapStatus()` that collapsed every status into
 * «نشطة»/«انتظار» — which meant a case the office had already delivered was
 * labelled «انتظار» to the lawyer, and one merely sitting unassigned was
 * labelled the same as one under review. The set below is exactly the four
 * statuses the summary route returns.
 */
const CASE_STATUS_LABEL: Record<string, { label: string; tone: "active" | "waiting" | "done" }> = {
  assigned:           { label: "نشطة",             tone: "active" },
  in_review:          { label: "قيد المراجعة",      tone: "active" },
  pending_assignment: { label: "بانتظار الإسناد",   tone: "waiting" },
  completed:          { label: "مكتملة",           tone: "done" },
};

/**
 * Hearing-type labels, mirroring EVENT_CONFIG in
 * src/app/dashboard/lawyer/hearings/page.tsx so the overview and the schedule
 * name the same thing identically. Duplicated rather than imported because that
 * file is a client page, not a module — lifting the map into a shared constant
 * is a followUp on that file's owner, not something to do from here.
 * An unrecognised token yields no label at all rather than a guess.
 */
const HEARING_TYPE_LABEL: Record<string, string> = {
  hearing:       "جلسة قضائية",
  deadline:      "طعن / نهائي",
  gov_review:    "مراجعة حكومية",
  notary:        "كتابة عدل",
  client_meet:   "موعد موكل",
  court_collect: "استلام وثيقة",
  police:        "مركز شرطة",
  expert:        "خبير",
  contract:      "توقيع عقد",
  internal:      "مهمة داخلية",
};

/**
 * Task-category labels, mirroring CATEGORY_CONFIG in
 * src/app/dashboard/lawyer/tasks/_data.ts. Duplicated rather than imported so
 * this page does not take a runtime dependency on another group's private
 * `_data` module; an unknown value falls through to the stored token itself,
 * which is at least true, rather than being dropped or renamed.
 */
const TASK_CATEGORY_LABEL: Record<string, string> = {
  case:     "قضية",
  document: "مستند",
  deadline: "ميعاد",
  admin:    "إداري",
  client:   "موكل",
};

/**
 * Display bucket for a stored task priority.
 *
 * The stored vocabulary is urgent/high/normal/low (src/app/dashboard/lawyer/
 * tasks/_types.ts); this card has three dot colours. This is a rendering
 * decision over a real value — it is NOT the old behaviour, which assigned
 * «high» to whatever happened to be first in the array and «low» to the rest,
 * so the top row always carried a pulsing red urgent dot no matter what the
 * lawyer had chosen.
 */
function priorityBucket(priority: string | null): "high" | "medium" | "low" | null {
  if (priority === "urgent" || priority === "high") return "high";
  if (priority === "normal") return "medium";
  if (priority === "low") return "low";
  return null;
}

/** Relative-time label for an ISO date string */
function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "الآن";
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `منذ ${hrs} ساعة`;
  const days = Math.floor(hrs / 24);
  return `منذ ${days} يوم`;
}

/**
 * Whole days from `today` (Riyadh's day, from useRiyadhToday) to a
 * `YYYY-MM-DD` wall-clock date; null before the day is known or for a date
 * that will not parse. Midnight-to-midnight, never instants.
 *
 * CODE-F29: this used the device's own midnight (`new Date()` +
 * setHours(0)), so a lawyer outside Riyadh's zone saw «غداً» for a hearing
 * that is today in Riyadh, and an open tab never noticed midnight passing.
 * The day now comes from one Riyadh source that re-reads itself at Riyadh
 * midnight and when the window regains focus.
 */
function daysUntilDate(dateStr: string, today: string): number | null {
  return today ? daysBetween(today, dateStr) : null;
}

/** «هذا الشهر · صدر ٣٬٠٠٠ · متبقٍّ ١٬٢٠٠» — each part only when the server sent it. */
function revenueSub(issued: number | null, outstanding: number | null): string {
  const parts = ["هذا الشهر"];
  if (issued !== null) parts.push(`صدر ${issued.toLocaleString("ar-SA")}`);
  if (outstanding !== null) parts.push(`متبقٍّ ${outstanding.toLocaleString("ar-SA")}`);
  return parts.join(" · ");
}

/** «اليوم» / «غداً» / the weekday, from a real stored date. */
function dayLabel(dateStr: string, today: string): string {
  const days = daysUntilDate(dateStr, today);
  if (days === 0) return "اليوم";
  if (days === 1) return "غداً";
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("ar-SA", { weekday: "long", day: "numeric", month: "long" });
}

/**
 * Map the badge `describeRequestEvent()` returns onto this page's icon config.
 *
 * The previous version substring-matched the raw event token, which was wrong
 * twice over: it never matched anything real (no `request_events` token
 * contains "urgent", "overdue", "success" or "reject", so every row fell to
 * "info"), and the one match it did make was accidental — `email` contains
 * "ai", so `notification.email_sent` was painted as AI activity.
 */
function badgeToActivityType(badge: ActivityBadge): keyof typeof ACTIVITY_TYPE_CONFIG {
  switch (badge) {
    case "delivery":  return "success";
    // Amber «تنبيه» rather than red «عاجل»: a cancellation is a closed outcome,
    // not something the lawyer has to act on right now.
    case "cancelled": return "warning";
    default:          return "info";
  }
}

/** Short order reference — the same one the activity log and admin console quote. */
function shortRequestRef(requestId: string | undefined): string {
  // Owner item ٤ — was a third private copy of the short-reference format.
  return requestId ? `طلب ${orderReference(requestId)}` : "—";
}

// ─── Page ─────────────────────────────────────────────────────────────────────

/**
 * Owner decision (22-23 Nov 2026): the independent consultant's dashboard is
 * the library home, not the lawyer's. The proxy already keeps him off every
 * other page of this workspace; this is what /dashboard/lawyer itself shows.
 * A consultant who is an active firm member is not the independent one (the
 * proxy lets him in), so he keeps the lawyer dashboard.
 *
 * l26 (م/١٨): the admin previewing «مستشار (م ١٨)» with limits on gets that
 * same library home (useAdminToolsView — UI only).
 */
export default function LawyerDashboardPage() {
  const { userType, practiceKind, firmMembership, loading } = useUser();
  const { simulatesConsultant } = useAdminToolsView();
  if (loading) return <LawyerDashboardSkeleton />;
  if (simulatesConsultant) return <ConsultantHome />;
  if (isIndependentConsultantSession(userType, practiceKind, !!firmMembership)) return <ConsultantHome />;
  return <LawyerDashboardContent />;
}

function LawyerDashboardContent() {
  const { name, tier: userTier, userId, userType, practiceKind, loading: userLoading } = useUser();
  // Art. 18 (owner ١٧٣ / ٢١٩): a consultant may not plead or manage hearings,
  // so his dashboard drops the hearings banner, the «المواعيد القادمة» and
  // «مواعيد حرجة» cards, the «جدول الجلسات» quick action and the court tools
  // among his quick tools.
  const isConsultant = practiceKind === "consultant";
  const { isDark } = useTheme();
  // N-07 (owner package v3): the staged offers — one ladder read for a lawyer session. The founder
  // cards step aside only when it ANSWERED and shows the founder itself (ladderOwnsFounder): a
  // loading defers both legacy cards. A failed read restores the fallback.
  const ladder = useCampaignLadder(!userLoading && userType === "lawyer");
  const founderOwned = ladderOwnsFounder(ladder);
  // A-12: on the free side a link into a page OfficePlanGuard locks carries
  // 🔒 and the plan's name, as the sidebar row does; the href stays.
  const officeGate = useOfficeGateFor("office");
  const lockAudience = officeLockAudienceOf(userType);
  const BOOK_HREF = "/dashboard/lawyer/consultations?book=1";
  const lockChipFor = (href: string) => officeLinkLocked(officeGate.locked, href) ? <OfficeLockChip plan={lockAudience} /> : null;
  // A-12: a row that opens a case page — locked on the free side unless the
  // case reached him from the market (the summary's `marketCase`; unknown → no chip).
  const caseChipFor = (marketCase: boolean | null) => caseLinkLocked(officeGate.locked, marketCase) ? <OfficeLockChip plan={lockAudience} /> : null;
  const today = useRiyadhToday();
  // `activityTab` — REMOVED. It only ever held "all": the «نشاط AI» filter it
  // drove could not match a row, because nothing records AI-tool usage. See the
  // note on the activity card below.
  const [showAddCase, setShowAddCase] = useState(false);
  const [showAddTask, setShowAddTask] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState<LawyerDashboardSummary | null>(null);
  // The three states this screen has to keep apart. `loadError` holds the
  // reason the whole summary could not be read; a section that failed on its
  // own arrives as a `null` field inside `dashboardData` instead. Neither may
  // ever be rendered as an empty practice — see the comment on the fetch below.
  const [loadError, setLoadError] = useState<string | null>(null);
  // What ShareProfileModal shows while open, null when closed (T28-29b): the
  // link + QR of a published profile, or why there is none (owner Q151).
  const [shareState, setShareState] = useState<ProfileShareState | null>(null);
  // «أدوات نظامي — وصول سريع» (T28-30): the lawyer's saved tools from
  // user_settings.preferences.quickTools. `null` while that read is in flight
  // (supabase mode only) so the grid never shows the defaults first and then
  // swaps them; demo mode starts on the defaults, having nothing to read.
  const [quickToolIds, setQuickToolIds] = useState<string[] | null>(() =>
    isSupabaseMode ? null : [...DEFAULT_QUICK_TOOLS],
  );
  const [showQuickToolsCustomizer, setShowQuickToolsCustomizer] = useState(false);
  // The `lawyer_profiles` fields the share modal needs (slug, verification,
  // visibility), read once from GET /api/v1/profile. Until that read answers,
  // the button stays off (`shareReady`), so the modal never answers early.
  const [shareReady, setShareReady] = useState(false);
  // L-36: what «أكمل ملفك» still lacks (city / specialties / years), from the
  // same read; null until it answers or when it fails — then no notice.
  const [profileGaps, setProfileGaps] = useState<ProfileGap[] | null>(null);
  const [shareInput, setShareInput] = useState({
    slug: "",
    hasRoleProfile: false,
    roleProfileReadFailed: false,
    verificationStatus: null as string | null,
    marketplaceVisible: false,
  });

  // Fetch real dashboard data, and re-fetch whenever a workflow item is
  // added/changed (the add-case / add-task modals dispatch nzamy-workflow-updated).
  //
  // This handler used to be `.catch(() => setLoading(false))` with no error
  // state at all, over a service whose own catch returned an all-zero summary.
  // The result was that an expired session or a database error painted four ٠
  // tiles, «لا توجد جلسات قادمة», «لا توجد مواعيد حرجة» and «لا توجد قضايا نشطة» —
  // a clean, complete, entirely false picture of the lawyer's own practice, with
  // nothing anywhere saying the read had failed. A lawyer who believes that
  // misses a hearing. Failure is now a state of its own, and it is visible.
  //
  // Nothing is set synchronously here — the previous error stays on screen
  // until the retry actually answers, rather than blinking away and leaving a
  // reassuring blank while the second attempt is still in flight (and it also
  // keeps this callable straight from an effect without a cascading render).
  const loadSummary = useCallback(() => {
    getLawyerDashboardSummary()
      .then((result) => {
        if (result.ok) {
          setDashboardData(result.summary);
          setLoadError(null);
        } else {
          setDashboardData(null);
          setLoadError(result.reason);
        }
      })
      .catch((err: unknown) => {
        // getLawyerDashboardSummary does not reject, but a future edit to it
        // must not be able to reintroduce a silent empty dashboard.
        console.error("[lawyer dashboard] summary load threw:", err);
        setDashboardData(null);
        setLoadError("تعذّر تحميل بيانات لوحة التحكم.");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadSummary();
    const handler = () => loadSummary();
    window.addEventListener("nzamy-workflow-updated", handler);
    return () => window.removeEventListener("nzamy-workflow-updated", handler);
  }, [loadSummary]);

  // ─── Public profile link (WP-4 G4; owner Q151, 2026-10-03) ────────────────
  //
  // The owner keeps the lawyers DIRECTORY closed but lets each lawyer share
  // their OWN profile. /lawyers/[slug] renders only a published profile
  // (verification_status = 'verified' AND marketplace_visible), so this button
  // opens the same modal as /dashboard/lawyer/profile's «مشاركة», fed by
  // `profileShareState` (profileShareTargets.ts): link + QR when published,
  // the reason when not, nothing asserted when the record could not be read.
  // Signed out / demo sessions carry no user id, so the button stays off; it
  // also waits for the profile read below to settle.
  const canShareProfile = Boolean(userId) && shareReady;
  const shareDisabledReason = userId
    ? "جارٍ التحقق من حالة ملفك المهني…"
    : "سجّل الدخول بحسابك المهني لمشاركة رابط ملفك العام";

  // One read of GET /api/v1/profile for the fields `profileShareState` needs.
  // No banner on failure: the modal then says the record could not be read.
  useEffect(() => {
    if (!isSupabaseMode || !userId || userType !== "lawyer") return;
    let cancelled = false;
    apiGet<{
      profile?: { city?: string | null } | null;
      roleProfile?: {
        slug?: string | null;
        verification_status?: string | null;
        marketplace_visible?: boolean | null;
        specialties?: string[] | null;
        years_experience?: number | null;
      } | null;
      roleProfileReadFailed?: boolean;
    }>("/api/v1/profile")
      .then((res) => {
        if (cancelled) return;
        setProfileGaps(profileGapsFromReply(res));
        const r = res.roleProfile ?? null;
        setShareInput({
          slug: r?.slug?.trim() || "",
          hasRoleProfile: r != null,
          roleProfileReadFailed: res.roleProfileReadFailed === true,
          verificationStatus: r?.verification_status ?? null,
          marketplaceVisible: r?.marketplace_visible === true,
        });
        setShareReady(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[lawyer dashboard] public profile record unavailable:", err);
        setShareInput((prev) => ({ ...prev, roleProfileReadFailed: true }));
        setShareReady(true);
      });
    return () => { cancelled = true; };
  }, [userId, userType]);

  // Opens ShareProfileModal (T28-29b) with the published / unpublished state.
  const handleShareProfile = useCallback(() => {
    if (!canShareProfile || !userId) return;
    setShareState(profileShareState({ origin: window.location.origin, userId, practiceKind, ...shareInput }));
  }, [canShareProfile, userId, practiceKind, shareInput]);
  const closeShareModal = useCallback(() => setShareState(null), []);

  // One read of the saved quick tools. getPreferences() answers null on a
  // failed read (and {} for an account that never saved) — both fall back to
  // the defaults; a failure here is not worth a banner on a dashboard whose
  // real data has its own. resolveQuickToolIds drops ids the registry no
  // longer knows, so a stale choice can never render a dead tile.
  useEffect(() => {
    if (!isSupabaseMode) return;
    let cancelled = false;
    getPreferences()
      .then((prefs) => {
        if (!cancelled) setQuickToolIds(resolveQuickToolIds(prefs?.quickTools));
      })
      // getPreferences catches its own errors today; this keeps a future
      // change from leaving the grid on its placeholders forever.
      .catch(() => {
        if (!cancelled) setQuickToolIds([...DEFAULT_QUICK_TOOLS]);
      });
    return () => { cancelled = true; };
  }, []);
  // Art. 18 (owner ١٧٣ / ٢١٩): a consultant's grid drops the court tools, and
  // falls back to his own default if fewer than three are left. It stays on the
  // placeholders until the session says which kind of lawyer this is, so a
  // consultant never sees a court tool flash past.
  const visibleQuickToolIds = useMemo(
    () => (quickToolIds && !userLoading ? quickToolIdsForPracticeKind(quickToolIds, practiceKind) : null),
    [quickToolIds, userLoading, practiceKind],
  );
  const quickTools = useMemo(
    () => (visibleQuickToolIds ? quickToolsFor(visibleQuickToolIds) : null),
    [visibleQuickToolIds],
  );

  // ─── Derived tier — REMOVED ───────────────────────────────────────────────
  // `deriveLawyerTier()` translated `useUser().tier` into the four-plan
  // vocabulary described at the top of this file, and its only two readers were
  // the upgrade banner and the AI-grid padlock. Both are gone, and this page
  // now gates nothing, so the mapping had nobody left to answer. `userTier`
  // itself is real and is still passed to AddCaseModal at the bottom of it.

  // ─── Computed stats ───────────────────────────────────────────────────────
  //
  // `value: null` means the server could not read that figure, and the tile
  // renders «تعذّر القراءة» for it. It must never fall back to ٠: this platform
  // legitimately answers ٠ all the time, so a zero standing in for a failure is
  // unfalsifiable from the lawyer's side.
  //
  // The trend badge that used to sit on every tile is gone. It rendered an ↑
  // (or an hourglass) beside an empty `trend` string, i.e. a growth claim with
  // no period, no baseline and no source.
  const stats = useMemo(() => {
    if (!dashboardData) return [];
    const revenue = dashboardData.revenueThisMonth;
    return [
      { label: "القضايا النشطة", value: dashboardData.activeCases === null ? null : String(dashboardData.activeCases), icon: Scales, color: "text-royal", bg: "bg-royal/8", sub: "نشطة" },
      { label: "الاستشارات المعلقة", value: dashboardData.pendingConsultations === null ? null : String(dashboardData.pendingConsultations), icon: Briefcase, color: "text-amber-500", bg: "bg-amber-500/8", sub: "بانتظار رد" },
      // «المواعيد», not «الجلسات»: the store behind it holds every schedule
      // type AddHearingModal offers — جلسة قضائية, طعن, مراجعة حكومية, موعد
      // موكل — so counting a client meeting under «الجلسات القادمة» would
      // overstate the court diary. The COUNT, not the length of the (capped)
      // list in the card beside it.
      { label: "المواعيد القادمة", value: dashboardData.upcomingHearingsCount === null ? null : String(dashboardData.upcomingHearingsCount), icon: Gavel, color: "text-blue-500", bg: "bg-blue-500/8", sub: "قادمة" },
      // CODE-F15: collected this Riyadh month (by collection date), with what
      // was issued this month and what is still owed beside it.
      { label: "الإيرادات المحصّلة", value: revenue === null ? null : `${revenue.toLocaleString("ar-SA")} ر.س`, icon: Money, color: "text-emerald-500", bg: "bg-emerald-500/8", sub: revenueSub(dashboardData.revenueIssuedThisMonth ?? null, dashboardData.revenueOutstanding ?? null) },
    ];
  }, [dashboardData]);

  // ─── Computed urgent tasks ─────────────────────────────────────────────────
  //
  // Real task rows now (`service_requests` with `metadata.task`), carrying the
  // priority and the due date the lawyer actually chose in «+ إضافة مهمة».
  //
  // What this replaces: `recentCases.slice(0,4)` with `priority` assigned from
  // the array index (first row always «high», with the pulsing red dot) and the
  // case's `updated_at` printed under a clock icon as if it were the delivery
  // date — so «تاريخ التسليم» showed a time in the PAST. Both real fields were
  // one metadata key away, and this very card's own «+ إضافة مهمة» button is
  // what writes them. It also meant «المهام العاجلة» and the «القضايا النشطة»
  // table below it rendered the identical four rows under two headings.
  const tasks = useMemo(() => {
    if (!dashboardData?.urgentTasks) return [];
    return dashboardData.urgentTasks.map((t) => {
      const days = t.dueDate ? daysUntilDate(t.dueDate, today) : null;
      return {
        id: t.id,
        title: t.title,
        // null → the card omits the whole due-date chip rather than printing
        // «—» or, worse, a date it made up.
        dueLabel: t.dueDate ? dayLabel(t.dueDate, today) : null,
        // A date in the past is stated as past. Without this the chip reads
        // «الخميس ٢٠ أغسطس» and a lawyer scanning the card has to do the
        // subtraction to notice the task is already late.
        overdue: days !== null && days < 0,
        priority: priorityBucket(t.priority),
        category: t.category ? TASK_CATEGORY_LABEL[t.category] ?? t.category : null,
      };
    });
  }, [dashboardData, today]);

  // ─── Computed recent cases ────────────────────────────────────────────────
  const recentCases = useMemo(() => {
    if (!dashboardData?.recentCases) return [];
    return dashboardData.recentCases.map((c) => ({
      id: c.id,
      title: c.title || "—",
      status: CASE_STATUS_LABEL[c.status] ?? { label: c.status, tone: "waiting" as const },
      date: c.updated_at ? relativeTime(c.updated_at) : null,
      // N06-20: the Arabic name of service_requests.type («خدمة»), never the raw "service".
      type: requestTypeLabelAr(c.type),
      marketCase: marketCaseOf(c),
    }));
  }, [dashboardData]);

  // ─── Computed activity timeline ───────────────────────────────────────────
  const activityTimeline = useMemo(() => {
    if (!dashboardData?.recentActivity) return [];
    // API returns { id, event, created_at, request_id } — nothing else.
    // `event` is a raw namespaced token (`service_request.status_changed`), and
    // it used to be rendered verbatim, so this card showed English to the
    // lawyer. Since the summary route stopped filtering `request_events` by
    // actor, admin-performed claims/deliveries/cancellations land here too —
    // i.e. MORE raw tokens than before. Translate with the same helper the
    // activity log uses so both surfaces read identically.
    //
    // The route hands back neither the request's status nor its Arabic service
    // name, so describeRequestEvent() degrades to its generic line («طلب خدمة»)
    // and a coarse `status_changed` can't be resolved into claim/deliver/cancel
    // here — still Arabic, still accurate, just less specific than the activity
    // log. Widening the route would fix that, but it is not this page's to edit.
    //
    // `requestId` is deliberately not passed: the short reference is rendered
    // once in `caseRef` below, and passing it here would repeat it inside the
    // title of every «تم قيد طلبكم» row.
    const events = dashboardData.recentActivity;
    return events.map((e, i) => {
      const described = describeRequestEvent({ event: e.event });
      return {
        id: i + 1,
        time: relativeTime(e.created_at),
        action: described.title,
        type: badgeToActivityType(described.badge),
        caseRef: shortRequestRef(e.request_id),
        // No `category` field any more. It was pinned to the literal "manual"
        // for every row — nothing in `request_events` records AI-tool usage —
        // and its only reader was the «نشاط AI» filter, now removed with the
        // tab itself. Before that it was derived by matching `includes("ai")`
        // on the raw token, which fired solely on the "ai" inside
        // `notification.email_sent`: the AI tab was really an email-notice tab.
      };
    });
  }, [dashboardData]);

  // ─── Computed hearings and critical dates ─────────────────────────────────
  //
  // Both cards used to read `upcomingDeadlines`, which the summary route filled
  // from the `consultations` table — zero rows in production and no writer in
  // the repo. Real hearings live in `service_requests.metadata.date`, written by
  // AddHearingModal and read back by /dashboard/lawyer/hearings. So this page
  // printed «لا توجد جلسات قادمة» over hearings that page was listing, on the
  // same account, at the same moment. The route now reads the same store the
  // schedule does; these two memos just present it.
  //
  // Every string below comes off a stored field. The old block built `court` and
  // `case` from `d.type` — a column the query did not even select — so both
  // lines were «جلسة» / «موعد قادم» placeholders by construction.
  const hearings = useMemo(() => {
    if (!dashboardData?.upcomingHearings) return [];
    // CODE-F29: the colour says how near the sitting is — one meaning, the
    // same on every row — not where it falls in the list (it used to be
    // red / amber / blue by index, so the first row was always red).
    const tone: Record<DayUrgency | "unknown", { color: string; bg: string; borderColor: string }> = {
      overdue: { color: "text-red-500",   bg: isDark ? "bg-red-500/10"   : "bg-red-50",   borderColor: isDark ? "border-red-500/20"   : "border-red-200" },
      today:   { color: "text-red-500",   bg: isDark ? "bg-red-500/10"   : "bg-red-50",   borderColor: isDark ? "border-red-500/20"   : "border-red-200" },
      soon:    { color: "text-amber-500", bg: isDark ? "bg-amber-500/10" : "bg-amber-50", borderColor: isDark ? "border-amber-500/20" : "border-amber-200" },
      later:   { color: "text-blue-500",  bg: isDark ? "bg-blue-500/10"  : "bg-blue-50",  borderColor: isDark ? "border-blue-500/20"  : "border-blue-200" },
      unknown: { color: isDark ? "text-zinc-400" : "text-slate-500", bg: isDark ? "bg-white/[0.03]" : "bg-slate-50", borderColor: isDark ? "border-white/[0.06]" : "border-slate-200" },
    };
    return dashboardData.upcomingHearings.map((h: LawyerDashboardHearing) => ({
      id: h.id,
      title: h.title,
      href: h.href ?? dashboardItemHref({ source: h.source ?? "hearing", caseId: h.caseId ?? null }),
      dateLabel: dayLabel(h.date, today),
      // Not defaulted: a hearing saved without a time shows no time at all
      // rather than an invented «١٢:٠٠ ص» that a lawyer could plan around.
      time: h.time,
      typeLabel: h.type ? HEARING_TYPE_LABEL[h.type] ?? null : null,
      location: h.location,
      marketCase: marketCaseOf(h),
      ...tone[(today ? dayUrgency(today, h.date) : null) ?? "unknown"],
    }));
  }, [dashboardData, isDark, today]);

  // «مواعيد حرجة» — the same stored rows, narrowed by the route to the ones the
  // lawyer flagged critical or filed as an appeal/final deadline. `severity` is
  // computed from the real remaining days, not asserted.
  const criticalDeadlines = useMemo(() => {
    if (!dashboardData?.criticalDeadlines) return [];
    return dashboardData.criticalDeadlines.map((d: LawyerDashboardHearing) => {
      const days = daysUntilDate(d.date, today);
      // An older server sends no `source`: a deadlines-table row is the one
      // with type «deadline» and no time.
      const source = d.source ?? (d.type === "deadline" && !d.time ? "deadline" : "hearing");
      return {
        id: d.id,
        label: d.title,
        typeLabel: d.type ? HEARING_TYPE_LABEL[d.type] ?? null : null,
        date: dayLabel(d.date, today),
        daysLeft: days,
        // «متأخرة ٣ أيام» / «اليوم» / «غداً» / «خلال ٥ أيام» — never «خلال -٣ أيام».
        relative: today ? relativeDayAr(today, d.date, toArabicDigits) : "",
        severity: (days === null ? "normal" : days <= 2 ? "urgent" : days <= 7 ? "warning" : "normal") as "urgent" | "warning" | "normal",
        source,
        // CODE-F16: a deadline opens the deadline (its case's «المهل» tab or
        // the radar), a hearing opens the hearing — never the diary for both.
        href: d.href ?? dashboardItemHref({ source, caseId: d.caseId ?? null }),
        marketCase: marketCaseOf(d),
      };
    });
  }, [dashboardData, today]);

  // How many critical dates the card is NOT showing. Unlike «المواعيد القادمة»,
  // this card has no KPI tile beside it carrying the true total, so without
  // this line a fifth critical deadline would simply not exist on this screen.
  // null = the server could not count them (CODE-F14): the card then says so
  // instead of implying there are none beyond the four it shows.
  const hiddenCriticalCount = hiddenCount(dashboardData?.criticalDeadlinesCount ?? null, criticalDeadlines.length);
  const moreCriticalLink = moreCriticalHref(criticalDeadlines.some((d) => d.source === "deadline"));

  // The banner below renders THIS row, not `[0]`. The old one was gated on
  // «some row is urgent» but always described row 0, so it could announce a
  // deadline three weeks out as the two-day emergency.
  const soonestUrgent = criticalDeadlines.find((d) => d.severity === "urgent") ?? null;

  if (loading) return <LawyerDashboardSkeleton />;

  // ─── Read failures ────────────────────────────────────────────────────────
  // `loadError` = the whole summary could not be fetched (every section below
  // is therefore unknown). `degraded` = the fetch succeeded but the server
  // could not read these particular sections. Both must be visible; neither may
  // be allowed to reach the screen as an empty practice.
  // A-12: "marketCases" = the server could not tell which case rows reached
  // him from the market, so those rows carry no 🔒 chip. Said on the free side
  // only (the paid side opens every case); never guessed either way.
  const failedSections = homeFailedSections(dashboardData?.degraded ?? [], officeGate.locked);
  const sectionFailed = (key: string) => Boolean(loadError) || failedSections.includes(key);
  const anyReadFailed = Boolean(loadError) || failedSections.length > 0;

  /** Shared «تعذّر القراءة» body for a card whose own section failed. */
  const readFailedBlock = (retryLabel = "إعادة المحاولة") => (
    <div className={`text-center py-6 ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
      <Warning size={18} weight="fill" className="mx-auto mb-1.5 text-amber-500" />
      <p className="text-xs font-bold">تعذّرت قراءة هذا القسم</p>
      <p className={`text-[11px] mt-0.5 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
        هذه ليست نتيجة فارغة — لم نتمكن من القراءة
      </p>
      <button
        type="button"
        onClick={loadSummary}
        className="mt-2 text-[11px] font-bold text-royal hover:underline cursor-pointer"
      >
        {retryLabel}
      </button>
    </div>
  );

  const card = `rounded-2xl border ${isDark
    ? "bg-zinc-900/60 border-white/[0.06]"
    : "bg-white border-slate-100 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]"}`;

  const activityIconMap = Object.fromEntries(
    Object.entries(ACTIVITY_TYPE_CONFIG).map(([key, cfg]) => [
      key,
      {
        icon: cfg.icon,
        color: cfg.color,
        bg: isDark ? cfg.bgDark : cfg.bgLight,
        border: isDark ? cfg.borderDark : cfg.borderLight,
      },
    ])
  ) as Record<string, { icon: React.ElementType; color: string; bg: string; border: string }>;

  // `filteredTimeline` — REMOVED. It filtered on a category no row could carry,
  // so with the «نشاط AI» tab gone it is exactly `activityTimeline`.

  return (
    <div className="max-w-[1400px] mx-auto space-y-5" dir="rtl">

      {/* Review A5/F03 — an invitation to a company or firm roster is the
          one thing that must be answered before anything else on this page
          is true: until it is accepted the inviting entity sees none of
          this person's work, and after it is accepted it sees some of it.
          Renders nothing at all when there is no invitation. */}
      <PendingInvitationsBanner />

      {/* ── Onboarding Welcome (first-visit only) ── */}
      <OnboardingBanner role="lawyer" name={name} isDark={isDark} hearingLock={lockChipFor("/dashboard/lawyer/hearings")} />

      {/* ── L-36: the profile the directory needs (city, specialties, years) ── */}
      {!isConsultant && <ProfileCompletionNotice gaps={profileGaps} />}

      {/* ── س٢١٢: what the free account holds, and what «إدارة المكتب» adds ── */}
      <OfficePlanNotice isDark={isDark} />

      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <motion.h1
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            className={`text-2xl font-bold mb-1 ${isDark ? "text-white" : "text-slate-800"}`}
            style={{ fontFamily: "var(--font-brand)" }}
          >
            {/* The comma belongs to the name, not to the greeting.
                With `name` empty this printed «مرحباً،» — a salutation with a
                trailing comma and nothing after it, which is what shot 08
                caught beside a blank avatar. Both are the same un-hydrated
                moment; neither is a state worth punctuating. */}
            {name?.trim() ? `مرحباً، ${name.trim()}` : "مرحباً"}
          </motion.h1>
          <p className={`text-sm ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
            نظرة سريعة على أعمالك وقضاياك اليوم
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* The title sits on the wrapper, not the button: a disabled control
              swallows pointer events in several browsers, and with it the only
              explanation of why this button is greyed out. */}
          <span
            className="inline-flex"
            title={canShareProfile ? "شارك رابط ملفك المهني العام مع موكليك" : shareDisabledReason}
          >
            <button
              type="button"
              onClick={handleShareProfile}
              disabled={!canShareProfile}
              aria-label={canShareProfile ? "مشاركة ملفي المهني" : shareDisabledReason}
              aria-haspopup="dialog"
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
                !canShareProfile
                  ? `opacity-50 cursor-not-allowed ${isDark ? "border-white/[0.08] text-zinc-500" : "border-slate-200 text-slate-400"}`
                  : `cursor-pointer ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`
              }`}
            >
              <ShareNetwork size={16} weight="duotone" />
              مشاركة ملفي المهني 🔗
            </button>
          </span>
          {/* The graph lives on the case detail page (?tab=graph), so this is a
              deep link and not a second implementation. There is no lawyer-facing
              "all cases" graph route — /dashboard/business/kanban renders a global
              one but its layout only admits corporate and admin — so this opens
              the most recently updated case. With no cases there is nothing to
              draw, and the control says so instead of linking nowhere. */}
          {recentCases.length > 0 ? (
            <Link href={`/dashboard/lawyer/cases/${recentCases[0].id}?tab=graph`}
              title="افتح جراف علاقات آخر قضية عملت عليها"
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
                isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Graph size={16} weight="duotone" /> جراف القضايا 🕸️
              {caseChipFor(recentCases[0].marketCase)}
            </Link>
          ) : (
            <span className="inline-flex" title="لا توجد قضايا بعد لعرض خريطة القضية">
              <button type="button" disabled aria-label="لا توجد قضايا بعد لعرض خريطة القضية"
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border opacity-50 cursor-not-allowed ${
                  isDark ? "border-white/[0.08] text-zinc-500" : "border-slate-200 text-slate-400"
                }`}
              >
                <Graph size={16} weight="duotone" /> جراف القضايا 🕸️
              </button>
            </span>
          )}
          <Link href="/dashboard/lawyer/marketplace"
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
              isDark ? "border-[#C8A762]/30 text-[#C8A762] hover:bg-[#C8A762]/10" : "border-[#C8A762]/40 text-[#C8A762] hover:bg-[#C8A762]/5"
            }`}
          >
            <Storefront size={16} weight="duotone" /> سوق الطلبات
          </Link>
          <Link href="/ai/draft"
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0B3D2E]/90 transition-colors"
          >
            <PencilSimple size={16} weight="duotone" /> الصائغ القانوني
          </Link>
          <button onClick={() => setShowAddCase(true)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
          >
            <Plus size={16} weight="bold" /> قضية جديدة
            <SpaceLockChip space="personal" />
          </button>
        </div>
      </div>

      {/* ── Manual copy fallback — MOVED ──
          The «تعذّر النسخ تلقائياً — انسخ الرابط يدوياً» panel lived here. The
          link now sits in ShareProfileModal's read-only field, which is
          selected with the same message when both clipboard tiers fail. */}

      {/* ── Read-failure banner ── */}
      {/* The single most important element on this page when it appears. Six
          practising lawyers read this screen for their hearings; without this
          banner a failed read is indistinguishable from a quiet week. */}
      {anyReadFailed && (
        <motion.div
          initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 border flex flex-wrap items-center gap-3 ${isDark ? "border-amber-500/30 bg-amber-900/15" : "border-amber-300 bg-amber-50"}`}
        >
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-amber-500/15" : "bg-amber-100"}`}>
            <Warning size={18} weight="fill" className="text-amber-500" />
          </div>
          <div className="flex-1 min-w-[220px]">
            <p className={`text-[13px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>
              {loadError ? "تعذّر تحميل بيانات لوحة التحكم" : "تعذّرت قراءة بعض بيانات لوحة التحكم"}
            </p>
            <p className={`text-[11px] mt-0.5 ${isDark ? "text-zinc-400" : "text-amber-700/70"}`}>
              {loadError
                ? `${loadError} لا تعتمد على ما يظهر هنا الآن — راجع جدول الجلسات مباشرة.`
                : homeReadFailureNote(failedSections)}
            </p>
          </div>
          <button
            type="button"
            onClick={loadSummary}
            className={`shrink-0 flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
              isDark ? "bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14]" : "bg-white text-amber-800 border border-amber-300 hover:bg-amber-100"
            }`}
          >
            <ArrowClockwise size={13} weight="bold" /> إعادة المحاولة
          </button>
        </motion.div>
      )}

      {/* ── Subscription Banner — REMOVED ─────────────────────────────────────
          Deleted here: the gold «باقة مجاني — الصائغ القانوني ومفرغ الجلسات غير
          متاحَين» banner, its «حد الاشتراك: ٣ قضايا · ١ استشارة» sub-line and its
          «ترقية الباقة» call to action.

          It stated three things, and none of them was true — no tier check
          exists on either tool, «مفرغ الجلسات» pointed at a different tool
          entirely, and no case or consultation ceiling is enforced anywhere in
          src/. The full evidence is in the note at the top of this file.

          Nothing honest was left to put in its place: the plan name alone is
          not news, and an upgrade prompt is a promise about a purchase this
          platform cannot yet take. ────────────────────────────────────────── */}

      {/* ── Demo Data Banner (only in demo mode) ── */}
      {!isSupabaseMode && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-amber-500/20 bg-amber-900/10" : "border-amber-200 bg-amber-50"}`}>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isDark ? "bg-amber-500/15" : "bg-amber-100"}`}>
            <Warning size={18} weight="fill" className="text-amber-500" />
          </div>
          <div>
            <p className={`text-[13px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>بيانات تجريبية</p>
            <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-amber-600/60"}`}>تعمل المنصة في الوضع التجريبي — اضبط NEXT_PUBLIC_NZAMY_WORKFLOW_BACKEND=supabase لعرض بياناتك الفعلية.</p>
          </div>
        </motion.div>
      )}

      {/* ── Urgent Deadlines Banner ── */}
      {/* Describes the row that triggered it, in its own words. The previous
          version hardcoded «لديك موعد طعن خلال يومين» over whatever happened to
          be first in the list — so a client meeting could be announced as an
          appeal deadline, and a date eight days out as two days away. */}
      {soonestUrgent && !isConsultant && (
        <motion.div
          initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-red-700/30 bg-red-900/10" : "border-red-200 bg-red-50"}`}
        >
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-red-500/15" : "bg-red-100"}`}>
            <Lightning size={18} weight="fill" className="text-red-500" />
          </div>
          <div className="flex-1">
            <p className={`text-[13px] font-bold ${isDark ? "text-red-400" : "text-red-700"}`}>
              <Warning size={14} weight="fill" className="inline mb-0.5 me-1" />
              {soonestUrgent.source === "deadline" ? "مهلة" : "موعد"} {soonestUrgent.relative} — {soonestUrgent.label}
            </p>
            <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-red-600/60"}`}>
              {soonestUrgent.date}{soonestUrgent.typeLabel ? ` · ${soonestUrgent.typeLabel}` : ""}
            </p>
          </div>
          <Link href={soonestUrgent.href}
            className="flex items-center gap-1 text-[12px] font-bold text-red-500 hover:underline flex-shrink-0"
          >
            {soonestUrgent.source === "deadline" ? "فتح المهلة" : "فتح الموعد"} <CaretLeft size={11} />
            {lockChipFor(soonestUrgent.href)}{caseChipFor(soonestUrgent.marketCase)}
          </Link>
        </motion.div>
      )}

      {/* ── Staged offers (owner package v3, N-07 / priority #19) ──
          The lawyer's campaign ladder: the welcome library offer (LAWYER30,
          then the paid stage), then the founder offer — the current step,
          an open later offer as a line, active / used steps as lines.
          Nothing while loading or on a failed read. */}
      <StagedOffersCard reply={ladder} />

      {/* ── Founder campaign notice (owner item 0.4, 17 Nov package) ──
          Before the opening a countdown, during the campaign a join card
          linking to /founder (unless the invite below already shows),
          nothing after it or for anyone but a non-member advocate lawyer.
          Dismissible; the dismissal is remembered per phase.
          N-07: steps aside when the ladder shows the founder offer (or his
          seat) — the same offer is never said twice or two ways. */}
      {!founderOwned.notice && (
        <FounderCampaignNotice
          isDark={isDark}
          userLoading={userLoading}
          userType={userType ?? null}
          practiceKind={practiceKind ?? null}
        />
      )}

      {/* ── «عضويتي المؤسسة» (P3 Task 9) ──
          A paid founder sees his membership; a verified lawyer who is not
          one sees a one-line invite to the founder card while the sale is
          open; everyone else, and every loading or failed read, nothing.
          N-07: while the ladder shows the founder offer as eligible he holds
          no seat, so only the invite line steps aside — a member's card never. */}
      {!founderOwned.invite && (
        <FounderMembershipCard
          isDark={isDark}
          userLoading={userLoading}
          userType={userType ?? null}
          practiceKind={practiceKind ?? null}
        />
      )}

      {/* ── Quick Actions Bar ── */}
      <motion.div
        initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.12, type: "spring", stiffness: 180, damping: 22 }}
        className={`rounded-2xl border p-3 ${isDark
          ? "bg-zinc-900/40 border-white/[0.05]"
          : "bg-white border-slate-100 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]"}`}
      >
        <div className="flex items-center gap-1 flex-wrap">
          {/* Section label */}
          <span className={`text-[10px] font-black uppercase tracking-widest px-2 shrink-0 ${
            isDark ? "text-zinc-600" : "text-slate-400"
          }`}>
            إجراءات سريعة
          </span>
          <div className={`h-4 w-px mx-1 shrink-0 ${ isDark ? "bg-white/10" : "bg-slate-200"}`} />

          {/* ── «Q / C / D» keyboard hints — REMOVED ──────────────────────────
              Deleted here: a `shortcut` field that was on all six of these
              items — three carried a letter, three an empty string — and the
              two <kbd> render sites (the button branch and the link branch)
              that turned it into three chips, so «قضية جديدة» wore a
              Q, «استشارة جديدة» a C and «صيغ مستند» a D.

              Nothing implemented any of them. There is no keydown listener on
              this page, in its layout, or anywhere else in src/ that responds
              to those keys pressed alone — not by `e.key`, and not by the
              layout-independent `e.code` either. The rule behind that, which
              outlives any list of files: every global keydown handler in this
              tree — window-level and document-level alike — either requires
              Ctrl/⌘ or binds a non-letter key such as Escape. None binds a
              bare letter. So a lawyer who pressed Q got nothing; the chip was
              the whole feature.

              Deliberately NOT implemented instead. `e.key` is layout-dependent
              — the physical Q on an Arabic keyboard reports «ض», and that is
              the layout these lawyers type in — so an honest handler would have
              to bind `e.code`, and a bare unmodified letter bound at window
              level can fire while «قضية جديدة» is half filled in and navigate
              the form out from under its author. A decorative hint is not worth
              a global key handler over an open modal. ─────────────────────── */}
          {[
            { label: "قضية جديدة",      icon: Plus,          action: () => setShowAddCase(true),  accent: false },
            // `?book=1` opens the booking form on arrival — and it is now read.
            // /dashboard/lawyer/consultations imports `useSearchParams`, derives
            // `bookParam` from it and seeds `useState(bookParam === "1")`, so
            // <BookingModal> is mounted on that page's FIRST render instead of
            // waiting for a second click on «جدولة استشارة». The literal is
            // load-bearing: the reader tests `=== "1"`, so `?book=true` or a
            // bare `?book` would arrive inert.
            //
            // The history matters, because this link has been wrong in both
            // directions already. The param was originally here while that page
            // read nothing at all, i.e. a URL promising an open form over a
            // plain list; it was removed for that reason, and the reader was
            // built afterwards — which left working machinery no one could
            // reach, since nothing in the tree emitted the param. Both halves
            // exist now. Before deleting this again, grep the destination for
            // `useSearchParams`: it is the reader that decides whether this is
            // a promise or a feature.
            //
            // Seeded there as an INITIAL state rather than from an effect, so
            // closing the form is final even while the URL still says book=1 —
            // the modal cannot re-open itself behind the lawyer.
            { label: "استشارة جديدة",    icon: CalendarCheck, href: BOOK_HREF, accent: false },
            { label: "صيغ مستند",       icon: PencilSimple,  href: "/ai/draft",   accent: true  },
            { label: "جدول الجلسات",     icon: Gavel,         href: "/dashboard/lawyer/hearings", accent: false },
            { label: "مستنداتي",           icon: Folder,        href: "/dashboard/lawyer/documents", accent: false },
            { label: "تتبع الوقت",        icon: Timer,         href: "/dashboard/lawyer/tasks",    accent: false },
          ]
            // Art. 18: a consultant is not offered the hearings schedule.
            .filter((item) => !(isConsultant && item.href && isConsultantBlockedPath(item.href)))
            .map((item) => {
            const Icon = item.icon;
            const base = `flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-semibold transition-all select-none ${
              item.accent
                ? "bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0B3D2E]/90"
                : isDark
                  ? "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-800"
            }`;
            if (item.href) {
              return (
                <Link key={item.label} href={item.href} className={base}>
                  <Icon size={14} weight="duotone" />
                  {item.label}
                  {lockChipFor(item.href)}
                  {/* Owner v9, rule ح١: the page is open, the booking is an office tool */}
                  {item.href === BOOK_HREF && officeGate.locked && <OfficeLockChip plan={lockAudience} />}
                </Link>
              );
            }
            return (
              <button key={item.label} onClick={item.action} className={base}>
                <Icon size={14} weight="duotone" />
                {item.label}
              </button>
            );
          })}
        </div>
      </motion.div>

      {/* ── KPI Stats ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.length === 0 ? (
          // Reached only when the whole summary failed; the banner above already
          // says why, so this states the same fact rather than «لا توجد إحصائيات»,
          // which reads as "you have none".
          <div className={`col-span-full text-center py-8 ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
            <p className="text-sm font-bold">تعذّرت قراءة الإحصائيات</p>
            <button type="button" onClick={loadSummary} className="mt-1.5 text-xs font-bold text-royal hover:underline cursor-pointer">
              إعادة المحاولة
            </button>
          </div>
        ) : stats.map((stat, i) => {
          const Icon = stat.icon;
          return (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.07 }}
              className={`${card} p-5`}
            >
              <div className="flex items-start justify-between mb-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${stat.bg}`}>
                  <Icon size={20} weight="duotone" className={stat.color} />
                </div>
                {/* A failed figure is marked on the tile itself, so the number
                    slot below can never be mistaken for a real ٠. */}
                {stat.value === null && (
                  <span className={`flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full ${
                    isDark ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" : "bg-amber-50 text-amber-600 border border-amber-200"
                  }`}>
                    <Warning size={9} weight="fill" /> تعذّرت القراءة
                  </span>
                )}
              </div>
              <p className={`text-[11px] mb-0.5 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{stat.label}</p>
              {stat.value === null ? (
                <p className={`text-xl font-bold font-mono ${isDark ? "text-zinc-600" : "text-slate-300"}`}>—</p>
              ) : (
                <p className={`text-xl font-bold font-mono ${isDark ? "text-white" : "text-slate-800"}`}>{stat.value}</p>
              )}
              <p className={`text-[10px] mt-1 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                {stat.value === null ? "غير معروف" : stat.sub}
              </p>
            </motion.div>
          );
        })}
      </div>

      {/* ── Secondment: no card here, and no entry point either ───────────────
          This line used to say the entry point was «the sidebar link to
          /dashboard/lawyer/secondment (gated there)». Both halves were false,
          and the next reviewer would have taken them on trust:

            • There is no such sidebar link. Searched today, this comment was
              the ONLY occurrence of that path anywhere in src/ — nothing links
              it, nothing lists it, so the route is unreachable by navigation.
            • It is not «gated». src/app/dashboard/lawyer/secondment/page.tsx
              renders DashboardComingSoon — «الانتدابات القانونية … غير متاحة
              حالياً» — which is a placeholder, not a permission check.

          The sidebar's secondment entries belong to a different subtree:
          /dashboard/firm/secondment/new, which entityRouteAccess.ts opens to
          managing_partner and partner only. So a lawyer reading THIS dashboard
          has no secondment surface at all, and there is no data behind one
          either — which is why nothing is rendered here. ──────────────────── */}

      {/* ── حائط الملاحظات (N3.4, owner §٤٧ ٣) — real rows only, empty state, no seed notes ── */}
      <StickyNotesWall />

      {/* ── Second Grid: Tasks + Hearings + Deadlines ──
          A consultant keeps only the tasks card, full width (Art. 18). */}
      <div className={isConsultant ? "grid grid-cols-1 gap-5" : "grid grid-cols-1 lg:grid-cols-3 gap-5"}>

        {/* Urgent Tasks */}
        <div className={`${card} p-5 flex flex-col`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className={`text-sm font-bold flex items-center gap-2 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              {/* «أقرب المهام», not «المهام العاجلة»: this list is the lawyer's
                  open tasks sorted by the due date they set — nothing marks any
                  of them urgent. The old heading was the invented-priority bug
                  restated in the title bar. */}
              <CheckCircle size={15} className="text-royal" weight="duotone" /> أقرب المهام
            </h2>
            <Link href="/dashboard/lawyer/tasks" className="text-xs text-royal hover:underline">عرض الكل</Link>
          </div>
          <div className="space-y-2 flex-1">
            {sectionFailed("tasks") ? readFailedBlock() : tasks.length === 0 ? (
              <div className={`text-center py-6 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                <p className="text-xs">لا توجد مهام مفتوحة</p>
              </div>
            ) : tasks.map((task) => (
              <div
                key={task.id}
                className={`flex items-start gap-2.5 p-3 rounded-xl border transition-colors ${isDark ? "border-white/[0.04] bg-white/[0.02]" : "border-slate-100 bg-slate-50/80"}`}
              >
                {/* No dot when the task carries no priority — a grey-green
                    "low" marker over an unset field is a claim about urgency
                    the lawyer never made. */}
                {task.priority && (
                  <div className={`w-2 h-2 mt-1.5 flex-shrink-0 rounded-full ${task.priority === "high" ? "bg-red-400" : task.priority === "medium" ? "bg-amber-400" : "bg-emerald-400"}`} />
                )}
                <div className="flex-1 min-w-0">
                  <p className={`text-[13px] font-medium leading-snug mb-1 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{task.title}</p>
                  <div className={`flex flex-wrap items-center gap-2 text-[10px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                    {/* Both chips are omitted entirely when their field is
                        unset, rather than rendered as «—» or back-filled from
                        some other column. */}
                    {task.dueLabel && (
                      <span className={`flex items-center gap-1 ${task.overdue ? "text-red-500 font-bold" : ""}`}>
                        <Clock size={10} /> {task.overdue ? `متأخرة · ${task.dueLabel}` : task.dueLabel}
                      </span>
                    )}
                    {task.category && (
                      <span className={`px-1.5 py-0.5 rounded-full ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`}>{task.category}</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <button onClick={() => setShowAddTask(true)} className={`w-full mt-3 py-2.5 border border-dashed rounded-xl text-xs font-medium transition-colors ${isDark ? "border-white/10 text-zinc-600 hover:border-white/20 hover:text-zinc-400" : "border-slate-200 text-slate-400 hover:border-royal/30 hover:text-royal"}`}>
            + إضافة مهمة
          </button>
        </div>

        {/* Upcoming Hearings */}
        {!isConsultant && (
        <div className={`${card} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className={`text-sm font-bold flex items-center gap-2 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              <CalendarCheck size={15} className="text-blue-500" weight="duotone" /> المواعيد القادمة
            </h2>
            <Link href="/dashboard/lawyer/hearings" className="inline-flex items-center gap-1 text-xs text-royal hover:underline">الجدول الكامل{lockChipFor("/dashboard/lawyer/hearings")}</Link>
          </div>
          <div className="space-y-2.5">
            {sectionFailed("hearings") ? readFailedBlock() : hearings.length === 0 ? (
              <div className={`text-center py-6 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                <p className="text-xs">لا توجد مواعيد قادمة</p>
              </div>
            ) : hearings.map((h) => (
              <Link key={h.id} href={h.href} className={`block p-3.5 rounded-xl border hover:opacity-90 transition ${h.borderColor} ${h.bg}`}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className={`text-[11px] font-bold ${h.color}`}>
                    {/* UX05: the time is Riyadh wall-clock time, and says so. */}
                    {h.dateLabel}{h.time ? ` · ${formatTimeOfDayAr(h.time)} بتوقيت الرياض` : ""}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {lockChipFor(h.href)}
                    {caseChipFor(h.marketCase)}
                    <Gavel size={13} className={h.color} weight="duotone" />
                  </span>
                </div>
                <p className={`text-[12px] font-semibold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{h.title}</p>
                {(h.typeLabel || h.location) && (
                  <p className={`flex items-center gap-1 text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                    {h.typeLabel}
                    {h.typeLabel && h.location ? " · " : ""}
                    {h.location && <><MapPin size={10} weight="duotone" />{h.location}</>}
                  </p>
                )}
              </Link>
            ))}
          </div>
        </div>
        )}

        {/* Critical Deadlines */}
        {!isConsultant && (
        <div className={`${card} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className={`text-sm font-bold flex items-center gap-2 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              <Flag size={15} className="text-red-500" weight="fill" /> مواعيد حرجة
            </h2>
            <Link href="/dashboard/lawyer/deadlines" className="inline-flex items-center gap-1 text-xs text-royal hover:underline">رادار المهل{lockChipFor("/dashboard/lawyer/deadlines")}</Link>
          </div>
          <div className="space-y-2">
            {sectionFailed("hearings") || sectionFailed("deadlines") ? readFailedBlock() : criticalDeadlines.length === 0 ? (
              <div className={`text-center py-6 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                <p className="text-xs">لا توجد مواعيد حرجة</p>
              </div>
            ) : criticalDeadlines.map((d, i) => {
              const severityConfig = {
                urgent:  { bar: "bg-red-500",   text: isDark ? "text-red-400"   : "text-red-600",   bg: isDark ? "bg-red-500/10"   : "bg-red-50",   border: isDark ? "border-red-500/20"   : "border-red-200" },
                warning: { bar: "bg-amber-500", text: isDark ? "text-amber-400" : "text-amber-600", bg: isDark ? "bg-amber-500/10" : "bg-amber-50", border: isDark ? "border-amber-500/20" : "border-amber-200" },
                normal:  { bar: "bg-blue-500",  text: isDark ? "text-blue-400"  : "text-blue-600",  bg: isDark ? "bg-blue-500/10"  : "bg-blue-50",  border: isDark ? "border-blue-500/20"  : "border-blue-200" },
              };
              const cfg = severityConfig[d.severity];
              return (
                <motion.div
                  key={d.id}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.08 }}
                  className={`rounded-xl p-3.5 border ${cfg.border} ${cfg.bg}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <Link href={d.href} className={`inline-flex items-center gap-1.5 text-[13px] font-bold hover:underline ${cfg.text}`}>{d.label}{lockChipFor(d.href)}{caseChipFor(d.marketCase)}</Link>
                    {/* `daysLeft` is null only when the stored date will not
                        parse; then the countdown chip is omitted rather than
                        showing «٠ أيام», which would read as "today". */}
                    {d.daysLeft !== null && (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${d.severity === "urgent" ? "bg-red-500 text-white" : isDark ? "bg-white/[0.06] text-zinc-400" : "bg-white text-slate-500"}`}>
                        {d.relative}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <CalendarCheck size={11} className={cfg.text} />
                    <span className={`text-[11px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
                      {d.date}{d.typeLabel ? ` · ${d.typeLabel}` : ""}
                    </span>
                  </div>
                  {d.daysLeft !== null && (
                    <div className={`h-1 rounded-full mt-2 overflow-hidden ${isDark ? "bg-white/[0.06]" : "bg-white"}`}>
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, Math.max(10, 100 - (d.daysLeft * 10)))}%` }}
                        transition={{ duration: 0.8, delay: 0.3 + i * 0.1 }}
                        className={`h-full rounded-full ${cfg.bar}`}
                      />
                    </div>
                  )}
                </motion.div>
              );
            })}
            {hiddenCriticalCount === null ? (
              <Link href={moreCriticalLink}
                className={`block text-center text-[11px] font-bold pt-1 text-royal hover:underline`}
              >
                تعذّر عدّ المواعيد الحرجة — قد يوجد غيرها {lockChipFor(moreCriticalLink)}
              </Link>
            ) : hiddenCriticalCount > 0 && (
              <Link href={moreCriticalLink}
                className={`block text-center text-[11px] font-bold pt-1 text-royal hover:underline`}
              >
                و{toArabicDigits(hiddenCriticalCount)} موعد حرج آخر — عرض الكل {lockChipFor(moreCriticalLink)}
              </Link>
            )}
          </div>
        </div>
        )}
      </div>

      {/* ── Main Grid: Activity + Cases ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

        {/* Activity Timeline */}
        <div className={`${card} p-5 flex flex-col`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className={`text-sm font-bold flex items-center gap-2 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              <Clock size={15} className="text-[#C8A762]" weight="duotone" /> سجل النشاط
            </h2>
            {/* ── «الكل / نشاط AI» toggle — REMOVED ──────────────────────────
                Deleted here: a two-button segmented control whose «نشاط AI»
                half emptied the card on every account, on every click.

                It filtered the timeline on `category === "ai"`, and this card
                is built from `request_events` — a table that records requests,
                claims, deliveries and notifications, and nothing at all about
                AI-tool usage. So no row could carry that category, and the tab
                was a live, undisabled control that could only ever answer «لا
                يوجد». An empty state reached by clicking is still a control
                that lied about itself before the click.

                Not replaced with a disabled tab: there is no AI-activity log to
                be temporarily empty of. Recording tool usage would need a new
                event source, so this is reported as needing a backend rather
                than dressed up as «قريباً». ─────────────────────────────── */}
          </div>
          <div className="space-y-0 flex-1 relative mt-2">
            <div className={`absolute top-3 bottom-3 w-px ${isDark ? "bg-white/[0.06]" : "bg-slate-100"}`} style={{ right: "13px" }} />
            {sectionFailed("recentActivity") ? readFailedBlock() : activityTimeline.length === 0 ? (
              <div className={`text-center py-8 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                <p className="text-xs">لا يوجد نشاط حالياً</p>
              </div>
            ) : (
            <AnimatePresence mode="popLayout">
              {activityTimeline.map((item, i) => {
                const config = activityIconMap[item.type] ?? activityIconMap["info"];
                const ActivityIcon = config.icon;
                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, x: 8, scale: 0.95 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, x: -8, scale: 0.95 }}
                    transition={{ delay: i * 0.04 }}
                    className="flex items-start gap-3 py-2.5 relative"
                  >
                    {/* No «ai» branch on either of these two. Both used to test
                        `item.type === "ai"` for gold AI styling, and `type`
                        comes from badgeToActivityType(), which returns only
                        success / warning / info — so the branch was unreachable
                        on every row of every account. It was the last fragment
                        of the «نشاط AI» tab removed above. Rendering is
                        byte-for-byte what it already was. */}
                    <div className={`flex-shrink-0 w-[27px] h-[27px] rounded-lg flex items-center justify-center z-10 ${config.bg} border ${config.border}`}>
                      <ActivityIcon size={12} weight="fill" className={config.color} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`text-[12px] font-bold leading-snug ${isDark ? "text-zinc-300" : "text-slate-700"}`}>
                        {item.action}
                      </p>
                      <div className={`flex items-center gap-2 mt-1 text-[10px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                        <span className="flex items-center gap-1"><Clock size={10} /> {item.time}</span>
                        <span>·</span>
                        <span className="truncate">{item.caseRef}</span>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
            )}
          </div>
        </div>

        {/* Cases Table */}
        <div className={`lg:col-span-2 ${card} p-5`}>
          <div className="flex items-center justify-between mb-4">
            {/* «أحدث القضايا», not «القضايا النشطة»: this list deliberately
                includes completed cases, so the old heading contradicted the
                «مكتملة» rows inside it. The active COUNT is the KPI tile above. */}
            <h2 className={`text-sm font-bold flex items-center gap-2 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              <Scales size={15} className="text-royal" weight="duotone" /> أحدث القضايا
            </h2>
            <Link href="/dashboard/lawyer/cases" className="text-xs text-royal hover:underline flex items-center gap-1">
              إدارة القضايا <CaretLeft size={10} />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse min-w-[500px]">
              <thead>
                <tr className={`border-b ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
                  {/* «الخطوة القادمة» was dropped: it read `metadata.next_step`,
                      a key NOTHING in this repository writes, so the column was
                      «—» on every row of every account — a heading promising a
                      case-plan feature that does not exist. */}
                  {["اسم القضية", "النوع", "الحالة", "آخر تحديث", ""].map((h, i) => (
                    <th key={i} className={`pb-3 text-[11px] font-semibold ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? "divide-white/[0.04]" : "divide-slate-50"}`}>
                {sectionFailed("cases") ? (
                  <tr>
                    <td colSpan={5} className="py-2">{readFailedBlock()}</td>
                  </tr>
                ) : recentCases.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`text-center py-8 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                      <p className="text-xs">لا توجد قضايا بعد</p>
                    </td>
                  </tr>
                ) : recentCases.map((c) => (
                  <tr key={c.id} className={`group transition-colors ${isDark ? "hover:bg-white/[0.02]" : "hover:bg-slate-50/50"}`}>
                    <td className="py-3.5">
                      <p className={`text-[13px] font-semibold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{c.title}</p>
                    </td>
                    <td className="py-3.5">
                      {/* No «عام» default: the row's real type or nothing. */}
                      {c.type && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-white/[0.04] text-zinc-400" : "bg-slate-100 text-slate-500"}`}>
                          {c.type}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        c.status.tone === "active"
                          ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20"
                          : c.status.tone === "done"
                            ? "bg-blue-500/10 text-blue-500 border-blue-500/20"
                            : "bg-amber-500/10 text-amber-500 border-amber-500/20"
                      }`}>
                        {c.status.label}
                      </span>
                    </td>
                    <td className={`py-3.5 text-[12px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{c.date ?? ""}</td>
                    <td className="py-3.5 pl-2">
                      <Link href={`/dashboard/lawyer/cases/${c.id}`}
                        className={`inline-flex items-center justify-center gap-1 min-w-7 h-7 rounded-lg transition-all ${isDark ? "text-zinc-600 hover:bg-white/[0.06] hover:text-zinc-300" : "text-slate-300 hover:bg-royal hover:text-white"}`}
                      >
                        <CaretLeft size={14} />
                        {caseChipFor(c.marketCase)}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── Quick tools (T28-30) ──
          Was «أدوات نظامي AI — وصول سريع», six fixed AI tiles from the AI_QUICK
          constant — one of them a «قريباً» page (/ai/direction-support) and one
          a page built on literals (/ai/secretary). Now the lawyer's own 3..8
          tools, office and AI, from LAWYER_QUICK_TOOLS (src/lib/
          lawyerQuickTools.ts, which only lists real pages), saved in
          user_settings.preferences.quickTools; the owner's four by default.
          «إجراءات سريعة» above is unchanged.
          The «محجوب / متاح في الاحترافي ↑» padlock tile that used to sit here
          stays gone: no tool has a plan check behind it (see the top of this
          file). */}
      <div className={`${card} p-5`}>
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Lightning size={14} className="text-[#C8A762]" weight="duotone" />
            <span className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
              أدوات نظامي — وصول سريع
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/ai" className="text-xs font-semibold text-royal hover:underline">كل أدوات الذكاء الاصطناعي</Link>
            <button
              type="button"
              onClick={() => setShowQuickToolsCustomizer(true)}
              disabled={!quickTools}
              aria-haspopup="dialog"
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                !quickTools
                  ? isDark ? "border-white/[0.06] text-zinc-600 cursor-not-allowed" : "border-slate-100 text-slate-300 cursor-not-allowed"
                  : isDark ? "border-white/[0.1] text-zinc-300 hover:bg-white/5 cursor-pointer" : "border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
              }`}
            >
              <PencilSimple size={12} /> تخصيص
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {!quickTools
            // Reading the saved choice — neutral placeholders, no tool names.
            ? [0, 1, 2, 3].map((i) => (
                <div key={i} aria-hidden="true" className={`h-[112px] rounded-xl animate-pulse ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`} />
              ))
            : quickTools.map((tool) => {
                const Icon = QUICK_TOOL_ICONS[tool.icon];
                return (
                  <Link key={tool.id} href={tool.href}
                    className={`group relative flex flex-col items-center gap-2 px-4 py-4 rounded-xl border text-center transition-all hover:scale-[1.02] ${isDark ? "border-white/[0.06] bg-white/[0.02] hover:bg-[#0B3D2E]/15 hover:border-[#C8A762]/20" : "border-slate-100 hover:border-royal/20 hover:bg-royal/[0.02]"}`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${isDark ? "bg-white/[0.04] group-hover:bg-[#0B3D2E]/30" : "bg-royal/5 group-hover:bg-royal/10"}`}>
                      <Icon size={20} weight="duotone" className={isDark ? "text-[#C8A762]" : "text-royal"} />
                    </div>
                    <span className={`text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>{tool.label}</span>
                    <span className={`text-[10px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{tool.desc}</span>
                  </Link>
                );
              })}
        </div>
      </div>

      {/* ── AI Secretary Notice — REMOVED ────────────────────────────────────
          Deleted here: a card, rendered unconditionally with no state and no
          query, that told every lawyer «التقرير اليومي من السكرتير الذكي جاهز»
          and «جداولك مزدحمة غداً — تم تحضير مسودات الردود المطلوبة تلقائياً»,
          over a «مراجعة» link to /ai/secretary.

          Nothing on the page computed a schedule density; no daily report is
          fetched anywhere; and it appeared identically on an account with zero
          hearings and zero requests. The destination does not hold the report
          either — /ai/secretary is built entirely on literals, down to a
          greeting hardcoded to a different person's name. So the claim, the
          drafts it promised, and the evidence page behind it were all fiction,
          and a lawyer could act on it: «مسودات الردود جاهزة» is a reason not to
          write the replies yourself tonight.

          Not replaced with an honest empty state, because there is no daily
          report — no record, no table, no job. There is nothing here to be
          empty of. /ai/secretary itself is out of this group's file list and is
          reported as a followUp. ────────────────────────────────────────────── */}

      {/* ── Modals ── */}
      <AnimatePresence>
        {/* `user` is what makes the case land in this lawyer's workspace.
            Without it AddCaseModal sends `assignedTo: undefined` → the server
            stores `assigned_to: null` → every summary query here filters on
            that column, so a case created from this page showed a «تم» success
            screen and then never appeared again. The identical flow on
            /dashboard/lawyer/cases passes the prop and works, which is exactly
            what made this look like the lawyer's mistake. */}
        {showAddCase && (
          <AddCaseModal
            space="personal"
            onClose={() => setShowAddCase(false)}
            isDark={isDark}
            user={{ userId, name, userType, tier: userTier }}
          />
        )}
        {showAddTask && <AddTaskModal onClose={() => setShowAddTask(false)} isDark={isDark} />}
        {showQuickToolsCustomizer && visibleQuickToolIds && (
          <QuickToolsCustomizer
            key="quick-tools"
            isDark={isDark}
            currentIds={visibleQuickToolIds}
            practiceKind={practiceKind}
            canSave={isSupabaseMode}
            onClose={() => setShowQuickToolsCustomizer(false)}
            onSaved={setQuickToolIds}
          />
        )}
        {shareState && (
          <ShareProfileModal
            key="share-profile"
            onClose={closeShareModal}
            isDark={isDark}
            state={shareState}
            lawyerName={name ?? ""}
          />
        )}
      </AnimatePresence>

    </div>
  );
}
