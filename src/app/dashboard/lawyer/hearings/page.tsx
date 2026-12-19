"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LawyerDeadlinesPanel } from "../_components/LawyerDeadlinesPanel";
import {
  CalendarCheck, Clock, MapPin, Gavel, Plus, Warning,
  CheckCircle, FileText, Buildings, Receipt,
  MagnifyingGlass, CaretDown, Star, CheckSquare,
  Hourglass, CaretRight, CaretLeft, X,
  User, ArrowRight, List, CalendarBlank,
  ArrowSquareOut, Scales, ArrowClockwise, CircleNotch, DownloadSimple, LinkBreak,
  PencilSimple, ClockCounterClockwise, Prohibit, ArrowCounterClockwise,
} from "@phosphor-icons/react";

// ─── Hijri day label ──────────────────────────────────────────────────────────
// This page used to carry its own tabular-Hijri conversion. It was a JS port of
// a C routine that relies on truncation toward zero, and `Math.floor` is not
// that for the negative `(m-14)/12` term, so the Julian day was wrong for most
// months: it disagreed with the app's own Hijri chip on 674 of 730 consecutive
// days, and with the Umm al-Qura calendar — the one Saudi courts file against —
// on 314 of 400.
//
// Intl's `islamic-umalqura` calendar IS Umm al-Qura, so this asks the platform
// instead of re-deriving it. `en-u-ca-islamic-umalqura` + formatToParts is
// deliberate: `ar-SA` resolves to different calendars across ICU builds, and
// reading the `day` PART gives a plain number rather than a localized numeral
// that would have to be parsed back.
//
// No timeZone is set on purpose — the Date passed in is built at LOCAL midnight
// (`new Date(calYear, calMonth, day)`), so it must be read back in the local
// zone or a UTC+3 reader would see the previous day.
//
// If the runtime has no Umm al-Qura data the label is omitted entirely rather
// than filled with an approximation: a wrong Hijri date under a hearing is worse
// than no Hijri date.
// The Umm al-Qura conversion that stood here — an Intl.DateTimeFormat built and
// probed inline, plus a hijriDayLabel() wrapper — moved to
// src/lib/services/hijri.ts on 2026-08-27, unchanged in behaviour.
//
// It moved because it was the CORRECT half of a pair. This page had already
// been repaired to ask the runtime; HijriDateWidget was still doing tabular
// arithmetic and was a full day out (Umm al-Qura 14 Rabiʿ al-Awwal 1448, the
// widget 13). Two implementations is how they came to disagree on 674 of 730
// days in the first place, so fixing the second one by copying this one would
// have rebuilt the same trap. There is now one module, with a 400-day
// round-trip test, and two callers.

/** The Hijri day NUMBER for the calendar strip, or null when unavailable. */
function hijriDayOnly(gDate: Date): string | null {
  const parts = hijriPartsOf(gDate);
  return parts ? String(parts.day) : null;
}
// `Link` was removed with the linked-tasks UI on 2026-08-28 (its only two
// uses were dead code — see the note at LINKED_TASKS below) and re-added on
// 2026-09-03 for the real case-link chip Phase 1 makes possible.
import { useTheme } from "@/components/ThemeProvider";
import { countPhraseAr, type ArabicCountForms } from "@/lib/services/arabicCount";

/**
 * «٠ مجدولة» in shots 19 and 24 — a Western zero in an Arabic heading, with
 * the plural adjective attached to it. Both halves of this line now agree with
 * their number, and neither writes a digit where Arabic writes none.
 */
const SCHEDULED_COUNT: ArabicCountForms = {
  zero: "لا مواعيد مجدولة",
  one: "موعد واحد مجدول",
  two: "موعدان مجدولان",
  few: "مواعيد مجدولة",
  many: "موعداً مجدولاً",
};

const TODAY_COUNT: ArabicCountForms = {
  // Never rendered — the caller guards on `todayCount > 0` — but a form table
  // with a hole in it is an invitation to render the hole.
  zero: "لا مواعيد اليوم",
  one: "موعد واحد اليوم",
  two: "موعدان اليوم",
  few: "مواعيد اليوم",
  many: "موعداً اليوم",
};

/** A-45: the red alert above the list — counted in Arabic-Indic digits. */
const DEADLINE_ALERT_COUNT: ArabicCountForms = {
  zero: "لا مواعيد طعون أو تقديم نهائية قادمة",
  one: "موعد طعن أو تقديم نهائي واحد قادم",
  two: "موعدا طعن أو تقديم نهائي قادمان",
  few: "مواعيد طعون وتقديم نهائية قادمة",
  many: "موعداً قادماً للطعن والتقديم النهائي",
  hundreds: "موعد قادم للطعن والتقديم النهائي",
};
import { getWorkflowRequestsByReceiver } from "@/lib/services/workflowService";
import { hijriPartsOf, toArabicDigits } from "@/lib/services/hijri";
import { isSupabaseMode } from "@/lib/services/api";
import { getLawyerHearings, type HearingDto, type HearingHistoryEntryDto } from "@/lib/services/lawyerHearingsService";
import {
  hearingDisplayState, isClosedHearingStatus, HEARING_DISPLAY_LABEL_AR, type HearingDisplayState,
} from "@/lib/services/hearingVocabulary";
import { allowedHearingActions, HEARING_ACTION_LABEL_AR, type HearingAction } from "@/lib/services/hearingChange";
import HearingActionDialog from "./_HearingActionDialog";
import type { WorkflowRequest } from "@/lib/workflowStore";
import { useUser } from "@/hooks/useUser";
import { firmRoleMayWriteCourtRows } from "@/lib/auth/firmCourtWrites";
import AddHearingModal from "../_components/AddHearingModal";
import ConsultantGate from "@/components/dashboard/ConsultantGate";
import { formatTimeOfDayAr } from "./_timeOfDay";
import { buildHearingIcs, hearingIcsFilename } from "@/lib/calendar/hearingIcs";
import { hearingIcsInput, type FeedHearing } from "@/lib/calendar/calendarFeed";
import HearingsExportBar from "./_HearingsExportBar";
import { googleCalendarUrl } from "@/lib/calendar/googleCalendarLink";
import { formatDurationAr, HEARING_DURATION_LABEL_AR } from "@/lib/services/item59Labels";

// ─── Types ─────────────────────────────────────────────────────────────────────
type EventType = "hearing"|"deadline"|"gov_review"|"notary"|"client_meet"|"court_collect"|"police"|"expert"|"contract"|"internal";
type ViewMode = "list"|"calendar";
interface WorkflowStep { label: string; done: boolean; }
interface CalEvent {
  id: string; type: EventType; title: string;
  // `caseId` was removed on 2026-08-28 — it had been pointing at the
  // hearing's OWN id, which is not a case, so the chip it fed opened a page
  // that could never resolve. Phase 1 (2026-09-03) brings it back for real:
  // `hearings.case_request_id` is an actual foreign key to the case now, not
  // a guess, so the chip can be a link again — see EventCard below.
  client?: string; caseName?: string; caseId?: string;
  // N13 (batch l12): the linked case's columns for the Word / print table.
  caseInfo?: HearingDto["caseInfo"];
  // `date` is the row's own stored "YYYY-MM-DD" — an ABSOLUTE day, and the only
  // one of the two that is actually stored. EVERYTHING the lawyer reads as a
  // date is derived from it: the card's date line (formatEventDateAr), the
  // calendar grid, the notice under the grid, and the Google Calendar link.
  //
  // `dateSort` is a whole-day offset from TODAY, kept because bucketing,
  // filtering and the counters read naturally in it. It is no longer frozen at
  // fetch: the page re-derives it from `date` whenever the local day rolls over
  // (see `todayKey`), so «اليوم» still means today on a tab left open all night.
  location?: string; date: string; dateSort: number;
  time?: string; urgency: "critical"|"high"|"normal";
  // hearings.duration_minutes — «مدة الجلسة» (owner item 59), set from
  // AddHearingModal. null/undefined when the row records none; the card then
  // shows «—».
  durationMinutes?: number | null;
  notes?: string; done?: boolean; deadlineDaysLeft?: number;
  workflow?: WorkflowStep[];
  // CODE-F18: the row's own status (hearings.status) and what the card says
  // about it. `done` used to be `status === "cancelled"` only, so a held
  // sitting stayed in «القادمة» and a cancelled one read like any past row.
  // `displayState` is re-derived with `dateSort` against `todayKey`.
  status?: string;
  displayState?: HearingDisplayState;
  history?: HearingHistoryEntryDto[];
  /** CODE-F18 actions are offered only on rows from public.hearings (not demo rows). */
  actionable?: boolean;
  /**
   * N01-18 «جلساتي»: false for a hearing a colleague assigned to me — its
   * owner's name is shown and only the outcome actions are offered (the PATCH
   * route refuses the rest). `assigneeUserId` / `assigneeName` name the
   * colleague I assigned one of mine to.
   */
  isOwn?: boolean;
  inFirm?: boolean;
  ownerName?: string | null;
  assigneeUserId?: string;
  assigneeName?: string | null;
}

/** N01-18: what the assignee of a colleague's hearing may do (mirrors ASSIGNEE_ACTIONS in the PATCH route). */
const ASSIGNEE_HEARING_ACTIONS: readonly HearingAction[] = ["complete", "postpone", "reopen"];

// ─── Workflow → Hearing mapper (L8) ───────────────────────────────────────────
// Derives a CalEvent from a WorkflowRequest using metadata fields stored by
// AddHearingModal (date/time/type/urgency/location/notes/caseName).
const VALID_EVENT_TYPES: EventType[] = ["hearing","deadline","gov_review","notary","client_meet","court_collect","police","expert","contract","internal"];
const VALID_URGENCIES: CalEvent["urgency"][] = ["critical","high","normal"];

// ─── Days, absolutely ─────────────────────────────────────────────────────────
// Every date this page SHOWS is derived from an absolute local day — the row's
// own stored "YYYY-MM-DD" — and never from an offset captured at fetch time.
//
// The offset was the bug. `getEventDate(dateSort)` used to live below: it read
// `new Date()` at render time and added an offset computed when the diary was
// fetched, so everything it produced was a day late from the moment the tab
// crossed local midnight. `load` runs on mount, on `user.userId`, and on
// «nzamy-workflow-updated»; there is no interval refetch, so nothing corrected
// it. Reproduced in node before this fix: a fetch at 22:00 on 29 Sept with a
// sitting on 30 Sept freezes dateSort = 1; after midnight `getEventDate(1)`
// resolves to 1 October, so the calendar drew the dot on 1 أكتوبر and put a card
// reading «٣٠ سبتمبر ٢٠٢٦» under a heading reading «١ أكتوبر» — and on the
// September grid it printed «لا يقع أيّ من المواعيد … في سبتمبر ٢٠٢٦» over a
// sitting that was happening THAT DAY, on the last day of the month, at the
// hour the claim costs most.
//
// `eventDayDate` is the single parse. It is the expression `formatEventDateAr`
// already used, so the card, the grid and the notice now read one day from one
// source and cannot disagree BY CONSTRUCTION — not merely while a clock is
// fresh.

/** The row's own stored day as a local-midnight Date, or null if unparseable. */
function eventDayDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + "T00:00:00");
  return isNaN(d.getTime()) ? null : d;
}

/** A local day as "YYYY-MM-DD" — the same shape the rows store. */
function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Whole local days from one stored day to another, or null if either is unreadable.
 *
 * Both ends are built at LOCAL midnight and the quotient is rounded, so a 23- or
 * 25-hour DST day still counts as one day. The Kingdom keeps no DST; a lawyer
 * reading the diary from abroad does.
 */
function daysBetweenDays(fromKey: string, toKey: string): number | null {
  const from = eventDayDate(fromKey);
  const to = eventDayDate(toKey);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

/**
 * Whole days from today to a stored "YYYY-MM-DD", or null when it will not parse.
 *
 * Kept under this name, with exactly the arithmetic it always had
 * (midnight-to-midnight, rounded), because `daysUntilDate` in
 * /dashboard/lawyer/page.tsx documents itself as «same arithmetic as
 * daysFromToday() in /dashboard/lawyer/hearings» — the two pages must go on
 * agreeing about what «غداً» means, and a cross-file note naming a function that
 * no longer exists is how the next reader stops believing the notes.
 */
function daysFromToday(dateStr: string): number | null {
  return daysBetweenDays(localDayKey(new Date()), dateStr);
}

/**
 * A hearing row from /api/v1/lawyer/hearings → a calendar event, or null when
 * the date will not parse.
 *
 * Phase 1 replacement for `workflowToHearing`, which read `service_requests`
 * — a table FOUR different lawyer-owned shapes shared (hearings, tasks,
 * manually-added clients, cases), told apart only by a metadata flag, and
 * whose defaults once rendered every task and client as a court hearing
 * happening today. That whole class of bug cannot recur here: this endpoint
 * returns hearings and only hearings, `type` is a real column constrained by
 * the DB, and there is no default to fall into.
 *
 * The date gate stays, though, for the same reason it always did: `dateSort`
 * is only correct AS OF THIS MOMENT, so the page re-derives it from `date`
 * whenever the local day rolls over (see `todayKey`) rather than trusting a
 * number computed at fetch time.
 */
function hearingDtoToCalEvent(row: HearingDto): CalEvent | null {
  const dateSort = daysFromToday(row.date);
  if (dateSort === null) return null;

  const type: EventType = (VALID_EVENT_TYPES as string[]).includes(row.type) ? (row.type as EventType) : "internal";
  const urgency: CalEvent["urgency"] = (VALID_URGENCIES as string[]).includes(row.urgency) ? (row.urgency as CalEvent["urgency"]) : "normal";
  // CODE-F18: held, cancelled and (legacy) adjourned are all closed — none of
  // them is a sitting still ahead of the lawyer.
  const isDone = isClosedHearingStatus(row.status);

  return {
    id: row.id,
    type,
    title: row.title,
    caseName: row.caseName,
    // Real now: hearings.case_request_id is an actual foreign key, not a
    // guess. The «القضية» chip in EventCard links here when it is set.
    caseId: row.caseRequestId ?? undefined,
    location: row.location || undefined,
    date: row.date,
    dateSort,
    time: row.time || undefined,
    urgency,
    durationMinutes: row.durationMinutes ?? null,
    notes: row.notes || undefined,
    done: isDone,
    workflow: undefined,
    status: row.status,
    history: row.history,
    actionable: true,
    isOwn: row.isOwn !== false,
    inFirm: row.inFirm,
    ownerName: row.ownerName ?? null,
    assigneeUserId: row.assigneeUserId ?? undefined,
    assigneeName: row.assigneeName ?? null,
    caseInfo: row.caseInfo ?? null,
  };
}

/**
 * Demo mode only. `isSupabaseMode` is a module-level constant, so this is
 * dead-code-eliminated from the production bundle — it never runs for the six
 * live lawyer accounts, which all read hearingDtoToCalEvent above instead.
 *
 * Demo mode's local store still holds the OLD shape (AddHearingModal's demo
 * branch writes `metadata.hearing = true` service_requests-style rows,
 * unchanged by Phase 1 — see the note at that branch), so it needs its own
 * mapper rather than being forced through a DTO shape nothing produces here.
 */
function demoWorkflowToHearing(request: WorkflowRequest): CalEvent | null {
  const meta = request.metadata ?? {};
  const dateStr = typeof meta.date === "string" ? meta.date : "";
  const dateSort = daysFromToday(dateStr);
  if (dateSort === null) return null;

  const rawType = typeof meta.type === "string" ? meta.type : "";
  const type: EventType = (VALID_EVENT_TYPES as string[]).includes(rawType) ? (rawType as EventType) : "internal";
  const rawUrgency = typeof meta.urgency === "string" ? meta.urgency : "";
  const urgency: CalEvent["urgency"] = (VALID_URGENCIES as string[]).includes(rawUrgency) ? (rawUrgency as CalEvent["urgency"]) : "normal";
  const isDone = request.status === "completed" || request.status === "cancelled";

  return {
    id: request.id,
    type,
    title: request.title,
    client: request.requester.name || undefined,
    caseName: typeof meta.caseName === "string" ? meta.caseName : undefined,
    location: typeof meta.location === "string" && meta.location ? meta.location : undefined,
    date: dateStr,
    dateSort,
    time: typeof meta.time === "string" && meta.time ? meta.time : undefined,
    urgency,
    durationMinutes: typeof meta.durationMinutes === "number" ? meta.durationMinutes : null,
    notes: typeof meta.notes === "string" && meta.notes ? meta.notes : undefined,
    done: isDone,
    workflow: undefined,
    status: request.status === "cancelled" ? "cancelled" : request.status === "completed" ? "held" : "scheduled",
  };
}

// ─── Config ────────────────────────────────────────────────────────────────────
const EVENT_CONFIG: Record<EventType,{icon:React.ElementType;label:string;color:string}> = {
  hearing:       {icon:Gavel,       label:"جلسة قضائية",  color:"#6366f1"},
  deadline:      {icon:Warning,     label:"طعن / نهائي",  color:"#ef4444"},
  gov_review:    {icon:Buildings,   label:"مراجعة حكومية",color:"#f59e0b"},
  notary:        {icon:CheckSquare, label:"كتابة عدل",    color:"#10b981"},
  client_meet:   {icon:User,        label:"موعد موكل",    color:"#8b5cf6"},
  court_collect: {icon:FileText,    label:"استلام وثيقة", color:"#3b82f6"},
  police:        {icon:Star,        label:"مركز شرطة",    color:"#64748b"},
  expert:        {icon:Hourglass,   label:"خبير",         color:"#0ea5e9"},
  contract:      {icon:Receipt,     label:"توقيع عقد",    color:"#ec4899"},
  internal:      {icon:CheckSquare, label:"مهمة داخلية",  color:"#94a3b8"},
};

// /api/v1/lawyer/hearings defaults to the same 200 server-side; passed
// explicitly so a change to one default cannot silently disagree with the
// other. `total` (below) is checked against what came back so a lawyer who
// ever exceeds it is told rather than quietly shown a partial week.
const HEARINGS_FETCH_LIMIT = 200;

// ─── Linked tasks: REMOVED 2026-08-28 ─────────────────────────────────────────
// What stood here was `const LINKED_TASKS: Record<string, {...}[]> = {}` with
// the comment «empty — will be populated from service». Nothing ever populated
// it: it was written by no code path in the repo, so `LINKED_TASKS[caseId]` was
// `undefined` for every id that could ever be looked up.
//
// It took the whole feature down with it, and all of it is removed rather than
// left dark: the `linkedTasks`/`setLinkedTasks` state (seeded from this map,
// therefore always `[]`), `toggleLinkedTask`, `pendingCount`, the «N مهام» Link
// on the card, the «المهام المرتبطة بهذه القضية» list inside the expander, the
// «عرض كل المهام» link under it, and `CalEvent.caseId` — the key the lookup
// used, which round 1 had already stopped the mapper from setting.
//
// Dead, not dishonest: none of it ever reached a screen, so no lawyer was told
// anything untrue by it. Deleting it is therefore a no-op for the six lawyers
// using this page today and removes ~50 lines that read as a working feature.
// Reviving it needs a real link between a hearing row and a task row — a schema
// question (there is no case/task reference on a service_requests hearing row),
// not a rendering one. Git history keeps the markup.

// ─── Helpers ───────────────────────────────────────────────────────────────────
// ONE definition of «هذا الأسبوع» and «هذا الشهر», used by BOTH the date
// headings in groupByDate and the period filter in the page below.
//
// They had drifted: the heading bucket was `dateSort <= 5` while the `week`
// filter was `dateSort >= 0 && dateSort <= 7`. So a hearing six or seven days
// out was selected by «هذا الأسبوع» and then printed under a heading that said
// «هذا الشهر» — the lawyer filtered to this week and read that the sitting was
// this month. «هذا الشهر» was already sharing 30 with its filter; the week now
// does the same, at 7, because a week is seven days and the filter was the half
// that was right.
const WEEK_HORIZON_DAYS = 7;
const MONTH_HORIZON_DAYS = 30;

const AR_MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
const AR_DAYS  = ["أحد","إثن","ثلا","أرب","خمي","جمع","سبت"];

// `getEventDate(dateSort)` — «today + N days», re-read at render time — stood
// here and is DELETED rather than repaired: it was the single source of the
// day-drift described at `eventDayDate`, and a helper that turns an offset back
// into a date is exactly the shape the next reader would reach for again. Its
// two callers, `googleCalUrl` and the calendar's `eventsByDay` memo, read
// `ev.date` now.

/**
 * «١٥ سبتمبر ٢٠٢٦» from the row's own stored "YYYY-MM-DD".
 *
 * The card used to print `ev.date` raw — the "2026-09-15" string straight out
 * of `<input type="date">` — dropped into an Arabic RTL line, beside a calendar
 * strip that carries Arabic-Indic Hijri numerals. Wrong script and wrong order
 * for the reader. This is the shape the rest of the platform already uses for a
 * date in Arabic prose (`formatArabicDate`, src/lib/services/clientDashboardCards.ts).
 *
 * Formatted from `ev.date`, the absolute stored day. It was already the one
 * date on this page that could not go stale; as of 2026-08-28 it is also what
 * the calendar grid and the grid's notice count from, through the same
 * `eventDayDate` parse — which is what makes it impossible for the grid to place
 * a row on a day the card does not name. See the note at `eventDayDate`.
 *
 * `workflowToHearing` drops any row whose date fails this same parse, so the
 * raw-string branch is unreachable in practice. It returns the raw string rather
 * than «Invalid Date» anyway, because printing English on an Arabic screen is
 * the worse of the two.
 *
 * Latin numerals stay in the calendar GRID — a seven-column day cell is chrome,
 * not prose.
 */
function formatEventDateAr(dateStr: string): string {
  const d = eventDayDate(dateStr);
  const month = d ? AR_MONTHS[d.getMonth()] : undefined;
  if (!d || !month) return dateStr;
  return `${toArabicDigits(d.getDate())} ${month} ${toArabicDigits(d.getFullYear())}`;
}

function googleCalUrl(ev: CalEvent): string | null {
  // The event's own stored day, not «today + dateSort». The old form handed
  // Google the WRONG DAY on any tab that had crossed midnight since the fetch —
  // a sitting on 30 Sept, fetched the evening before, was offered to Google as
  // 1 October. The `Math.max(0, …)` that wrapped it is gone with it, and it is
  // worth being exact about why: that clamp never actually bound, because the
  // callsite already gates on `ev.dateSort>=0`. It was dead reassurance, not
  // protection. The day is right now because it is the row's own, not because
  // anything clamped it.
  //
  // A day that will not parse yields NO link rather than a link to a guess;
  // `workflowToHearing` has already proved this string parseable, so that branch
  // is unreachable in practice.
  //
  // `dates` used to carry YYYYMMDD only, so the hour the lawyer typed was
  // dropped and every hearing reached Google as an ALL-DAY event — no reminder
  // at the hour of the sitting. `ev.time` was in hand the whole time; the card
  // that renders this link prints it two lines above.
  //
  // Owner q352: the link now carries `ctz=Asia/Riyadh` with Riyadh wall-clock
  // stamps. It used to be a floating time, which Google reads in the viewer's
  // own calendar zone — wrong for any lawyer whose calendar is set elsewhere.
  // The stamps, the one-hour default block and the all-day fallback live in
  // src/lib/calendar/googleCalendarLink.ts (pure, tested).
  // N14 (l12, replacing P1-37's title-only rule): the case title, the client's
  // name and the lawyer's notes in full; still no platform line
  // (calendarFeed.ts states the rule).
  const details = hearingIcsInput(feedHearingOf(ev)).description ?? "";
  return googleCalendarUrl({
    title: ev.title,
    date: ev.date,
    time: ev.time ?? null,
    durationMinutes: ev.durationMinutes ?? null,
    details,
    location: ev.location ?? "",
  });
}

/**
 * «تنزيل ملف التقويم (.ics)» — the same event the Google link describes, as an
 * RFC 5545 file with the four reminders of hearingReminderStages.ts (owner ٤٦
 * part ٢). Asia/Riyadh time (TZID) like the Google link's ctz (owner q352);
 * see src/lib/calendar/hearingIcs.ts.
 * Built in the browser from the row already on screen: nothing is fetched and
 * nothing is stored. A day that does not parse yields no file.
 */
/** A card's row in the shape the calendar files read (calendarFeed.ts). */
function feedHearingOf(ev: CalEvent): FeedHearing {
  return {
    id: ev.id, title: ev.title, date: ev.date, time: ev.time ?? null,
    durationMinutes: ev.durationMinutes ?? null, location: ev.location ?? null,
    type: ev.type, status: ev.status ?? null, caseName: ev.caseName ?? null,
    // N14 (owner RAW[71]): the client's name and the lawyer's notes in full.
    clientName: ev.client ?? null, notes: ev.notes ?? null,
  };
}

function downloadHearingIcs(ev: CalEvent): boolean {
  // P1-37: the same privacy rule as «كل جلساتي» (calendarFeed.ts).
  const ics = buildHearingIcs(hearingIcsInput(feedHearingOf(ev)));
  if (!ics) return false;
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = hearingIcsFilename(ev.date);
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Not 0: Safari and older Firefox read the blob after click() returns, and
  // a URL revoked on the next tick can cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

function groupByDate(events: CalEvent[]): [string,CalEvent[]][] {
  const deadlines = events.filter(e => e.type==="deadline");
  const rest = events.filter(e => e.type!=="deadline");
  const groups: Record<string,CalEvent[]> = {};
  // Both ends of this used to be open. «هذا الشهر» was the final, unbounded
  // branch, so a hearing ninety days — or three years — out sat under a heading
  // that said this month; and anything with a NEGATIVE dateSort fell through to
  // `<=5` and was headed «هذا الأسبوع», which is how the الأرشيف view titled
  // last year's sittings. Each row prints its own date, so the heading was the
  // only thing lying, but a heading is what the eye reads first on a diary.
  // Both headings now read their boundary from the SAME constant the matching
  // time-filter reads, so «هذا الأسبوع» cannot again mean 5 days here and 7
  // days there.
  rest.forEach(e => {
    const key = e.dateSort<0?"سابقة"
      :e.dateSort===0?"اليوم"
      :e.dateSort===1?"غداً"
      :e.dateSort<=WEEK_HORIZON_DAYS?"هذا الأسبوع"
      :e.dateSort<=MONTH_HORIZON_DAYS?"هذا الشهر"
      :"لاحقاً";
    if(!groups[key]) groups[key]=[];
    groups[key].push(e);
  });
  const order = ["سابقة","اليوم","غداً","هذا الأسبوع","هذا الشهر","لاحقاً"];
  const result: [string,CalEvent[]][] = order.filter(k=>groups[k]).map(k=>[k,groups[k].sort((a,b)=>a.dateSort-b.dateSort)]);
  if(deadlines.length) result.unshift(["مواعيد الطعون والنهائية",deadlines.sort((a,b)=>a.dateSort-b.dateSort)]);
  return result;
}

// ─── Smart Filter Pill ─────────────────────────────────────────────────────────
// Behavior: when value===options[0] ("الكل"), show ALL pills.
// When a specific value is active, collapse to just [active pill + X].
function FilterRow<T extends string>({
  options, value, onChange, isDark, colorMap
}: {
  options:{key:T;label:string;dot?:string}[];
  value:T; onChange:(v:T)=>void; isDark:boolean;
  colorMap?:Record<string,string>;
}) {
  const allKey = options[0].key as T;
  const isFiltered = value !== allKey;
  const active = options.find(o=>o.key===value);

  return (
    <div className="flex gap-2 flex-wrap items-center">
      <AnimatePresence mode="popLayout">
        {isFiltered ? (
          // Collapsed: only active pill with X
          <motion.button key="active-pill"
            layout initial={{opacity:0,scale:0.85}} animate={{opacity:1,scale:1}} exit={{opacity:0,scale:0.85}}
            onClick={()=>onChange(allKey)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold text-white transition-all shadow-sm"
            style={{backgroundColor: colorMap?.[value] || "#0B3D2E"}}>
            {active?.dot && <span className={`w-1.5 h-1.5 rounded-full ${active.dot}`} />}
            {active?.label}
            <X size={11} className="opacity-90" />
          </motion.button>
        ) : (
          // Expanded: show all options
          options.map(f=>(
            <motion.button key={f.key}
              layout initial={{opacity:0,scale:0.85}} animate={{opacity:1,scale:1}} exit={{opacity:0,scale:0.85}}
              onClick={()=>{ if(f.key !== allKey) onChange(f.key as T); }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold border transition-all flex-shrink-0 ${
                value===f.key
                  ? f.key==="deadlines"?"bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/20":f.key==="archive"?"bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-500/20":isDark?"bg-zinc-700 text-white border-transparent":"bg-[#0B3D2E]/5 text-[#0B3D2E] border-[#0B3D2E]/20"
                  : isDark?"border-white/[0.06] text-zinc-500 hover:text-zinc-300":"border-transparent text-slate-500 hover:bg-slate-50"
              }`}>
              {f.dot && <span className={`w-1.5 h-1.5 rounded-full ${f.dot}`} />}
              {f.label}
            </motion.button>
          ))
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── EventCard ─────────────────────────────────────────────────────────────────
const STATE_CHIP_CLS: Record<HearingDisplayState, { light: string; dark: string }> = {
  upcoming:         { light: "bg-blue-50 text-blue-700", dark: "bg-blue-500/10 text-blue-300" },
  awaiting_outcome: { light: "bg-amber-50 text-amber-800", dark: "bg-amber-500/10 text-amber-300" },
  held:             { light: "bg-emerald-50 text-emerald-700", dark: "bg-emerald-500/10 text-emerald-300" },
  adjourned:        { light: "bg-violet-50 text-violet-700", dark: "bg-violet-500/10 text-violet-300" },
  cancelled:        { light: "bg-red-50 text-red-700", dark: "bg-red-500/10 text-red-300" },
  unknown:          { light: "bg-slate-100 text-slate-600", dark: "bg-white/[0.06] text-zinc-400" },
};
const ACTION_ICON: Record<HearingAction, React.ElementType> = {
  edit: PencilSimple, postpone: ClockCounterClockwise, cancel: Prohibit, complete: CheckCircle, reopen: ArrowCounterClockwise,
};

/** One change-log line: «تأجيل — من ٣ نوفمبر إلى ١٠ نوفمبر — السبب: …». */
function historyLineAr(h: HearingHistoryEntryDto): string {
  const label = HEARING_ACTION_LABEL_AR[h.action as HearingAction] ?? h.action;
  const parts = [label];
  if (h.fromDate && h.toDate && h.fromDate !== h.toDate) parts.push(`من ${formatEventDateAr(h.fromDate)} إلى ${formatEventDateAr(h.toDate)}`);
  else if (h.fromTime !== undefined && h.toTime !== undefined && h.fromTime !== h.toTime) parts.push(`الوقت ${h.toTime ? formatTimeOfDayAr(h.toTime) : "بلا وقت"}`);
  if (h.reason) parts.push(`السبب: ${h.reason}`);
  return parts.join(" — ");
}

function EventCard({ev,isDark}:{ev:CalEvent;isDark:boolean}) {
  const [open,setOpen] = useState(false);
  // CODE-F18: the change being made (dialog open) and whether the log is shown.
  const [pendingAction, setPendingAction] = useState<HearingAction | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const actions = ev.actionable && ev.status
    ? allowedHearingActions(ev.status).filter(a => ev.isOwn !== false || ASSIGNEE_HEARING_ACTIONS.includes(a))
    : [];
  const state = ev.displayState ?? "unknown";
  const history = ev.history ?? [];
  // ── Mutable local state so the workflow steps are interactive ────────────────
  // The `linkedTasks`/`setLinkedTasks` state and `toggleLinkedTask` that stood
  // here were removed on 2026-08-28 with LINKED_TASKS — see the note there.
  const [steps, setSteps] = useState<WorkflowStep[]>(ev.workflow ?? []);

  const toggleStep = (i: number) =>
    setSteps(prev => prev.map((s, idx) => idx === i ? { ...s, done: !s.done } : s));

  const cfg = EVENT_CONFIG[ev.type];
  const Icon = cfg.icon;
  const donePct = steps.length > 0 ? Math.round((steps.filter(s=>s.done).length / steps.length) * 100) : null;
  const isDeadline = ev.type==="deadline";
  const accentColor = ev.urgency==="critical"?"#ef4444":ev.urgency==="high"?"#f59e0b":cfg.color;
  // CODE-F18: «أضف لـ Google» / .ics only for a sitting still ahead — never
  // for a cancelled or held one, which would plant a dead entry in the lawyer's
  // own calendar.
  const calUrl = ev.dateSort>=0 && (state==="upcoming" || !ev.status) ? googleCalUrl(ev) : null;

  return (
    <motion.div layout initial={{opacity:0,y:6}} animate={{opacity:1,y:0}}
      className={`relative rounded-2xl border overflow-hidden transition-all ${ev.done?"opacity-50":""}
        ${isDark?"bg-zinc-900/80 border-white/[0.07] hover:border-white/[0.12]":"bg-white border-slate-100 shadow-[0_2px_16px_-6px_rgba(0,0,0,0.08)] hover:shadow-[0_4px_20px_-6px_rgba(0,0,0,0.12)]"}
        ${isDeadline&&!ev.done&&ev.urgency==="critical"?isDark?"ring-1 ring-red-500/30":"ring-1 ring-red-400/30":""}`}>
      <div className="absolute right-0 top-0 bottom-0 w-1 rounded-r-2xl" style={{backgroundColor:accentColor}} />
      <div className="pr-4 pl-4 py-4 mr-1">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center mt-0.5" style={{backgroundColor:`${cfg.color}18`}}>
            <Icon size={17} weight="duotone" style={{color:cfg.color}} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md" style={{backgroundColor:`${cfg.color}18`,color:cfg.color}}>{cfg.label}</span>
              {/* CODE-F18: the row's real state — a cancelled sitting reads
                  «ملغاة», never like any other past row. */}
              {ev.status && (
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${isDark?STATE_CHIP_CLS[state].dark:STATE_CHIP_CLS[state].light}`}>
                  {HEARING_DISPLAY_LABEL_AR[state]}
                </span>
              )}
              {isDeadline && ev.deadlineDaysLeft!==undefined && (
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-md ${ev.deadlineDaysLeft===0?"bg-red-500 text-white animate-pulse":ev.deadlineDaysLeft<=3?"bg-red-500/10 text-red-500":ev.deadlineDaysLeft<=7?"bg-amber-500/10 text-amber-500":isDark?"bg-white/[0.06] text-zinc-400":"bg-slate-100 text-slate-500"}`}>
                  {ev.deadlineDaysLeft===0?"⚠ اليوم":`${ev.deadlineDaysLeft} يوم`}
                </span>
              )}
            </div>
            <p className={`text-[14px] font-bold leading-snug ${isDark?"text-zinc-100":"text-slate-800"}`}>{ev.title}</p>
            <div className="flex items-center flex-wrap gap-3 mt-1.5">
              <span className={`flex items-center gap-1 text-[11px] font-semibold ${ev.urgency==="critical"?"text-red-500":ev.urgency==="high"?"text-amber-500":isDark?"text-zinc-400":"text-slate-500"}`}>
                <Clock size={11} />{formatEventDateAr(ev.date)}{ev.time?` — ${formatTimeOfDayAr(ev.time)}`:""}
              </span>
              {ev.location&&<span className={`flex items-center gap-1 text-[11px] ${isDark?"text-zinc-500":"text-slate-400"}`}><MapPin size={11}/>{ev.location}</span>}
              {/* «مدة الجلسة» (owner item 59), «—» when the row records none.
                  Not on a deadline: a due date has no length. */}
              {!isDeadline&&<span className={`flex items-center gap-1 text-[11px] ${isDark?"text-zinc-500":"text-slate-400"}`}><Hourglass size={11}/>{HEARING_DURATION_LABEL_AR}: {formatDurationAr(ev.durationMinutes)}</span>}
              {ev.client&&<span className={`flex items-center gap-1 text-[11px] ${isDark?"text-zinc-500":"text-slate-400"}`}><User size={11}/>{ev.client}</span>}
              {/* N01-18: who attends / who assigned it. */}
              {ev.isOwn===false&&(
                <span className={`flex items-center gap-1 text-[11px] font-semibold ${isDark?"text-emerald-400":"text-emerald-700"}`}>
                  <User size={11}/>مُسندة إليك{ev.ownerName?` من ${ev.ownerName}`:" من زميل في المكتب"}
                </span>
              )}
              {ev.isOwn!==false&&ev.assigneeUserId&&(
                <span className={`flex items-center gap-1 text-[11px] ${isDark?"text-zinc-400":"text-slate-500"}`}>
                  <User size={11}/>المحامي المُكلَّف: {ev.assigneeName || "عضو في المكتب"}
                </span>
              )}
            </div>
            {/* Links Row */}
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              {/* A real link when ev.caseId is set — Phase 1 gives a hearing an
                  actual case foreign key (hearings.case_request_id), unlike
                  the old service_requests row where this pointed at the
                  HEARING's own id and could never resolve. A hearing typed
                  from the general diary with only free-text `caseName` (no
                  case chosen) still renders as a plain label — there is
                  nothing to navigate to. */}
              {ev.caseName && (ev.caseId ? (
                <Link href={`/dashboard/lawyer/cases/${ev.caseId}`}
                  className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg transition-colors ${isDark?"bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20":"bg-indigo-50 text-indigo-600 hover:bg-indigo-100"}`}>
                  <Scales size={9}/>{ev.caseName}<ArrowSquareOut size={9}/>
                </Link>
              ) : (
                // CODE-F17: a typed name with no case id is a LABEL, not a
                // link — say so, so it is not mistaken for a case's hearing.
                <span
                  title="هذا الموعد غير مرتبط بأي قضية — لا يظهر في ملف قضية. اربطه من «تعديل»."
                  className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg ${isDark?"bg-white/[0.06] text-zinc-400":"bg-slate-100 text-slate-600"}`}>
                  <LinkBreak size={9}/>{ev.caseName} · غير مرتبط بقضية
                </span>
              ))}
              {!ev.caseName && !ev.caseId && ev.actionable && (
                <span className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg ${isDark?"bg-white/[0.06] text-zinc-400":"bg-slate-100 text-slate-600"}`}>
                  <LinkBreak size={9}/>غير مرتبط بقضية
                </span>
              )}
              {/* The «N مهام» Link to /dashboard/lawyer/tasks stood here. It was
                  gated on `linkedTasks.length>0`, and linkedTasks came from
                  LINKED_TASKS, which nothing populated — removed 2026-08-28. */}
              {calUrl&&(
                <a href={calUrl} target="_blank" rel="noopener noreferrer"
                  className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg transition-colors ${isDark?"bg-blue-500/10 text-blue-400 hover:bg-blue-500/20":"bg-blue-50 text-blue-600 hover:bg-blue-100"}`}>
                  <CalendarBlank size={9}/>أضف لـ Google<ArrowSquareOut size={8}/>
                </a>
              )}
              {calUrl&&(
                <button type="button" onClick={()=>downloadHearingIcs(ev)}
                  aria-label={`تنزيل ملف التقويم (.ics) لموعد ${ev.title}، مع أربعة تنبيهات لتقويم Apple وOutlook`}
                  title="ملف تقويم فيه أربعة تنبيهات (قبل أسبوع، قبل ثلاثة أيام، مساء اليوم السابق، صباح يوم الجلسة) يعمل بها تقويم Apple وOutlook. تقويم Google يستورد الموعد ويطبّق تنبيهاته الافتراضية بدلاً منها."
                  className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal dark:focus-visible:ring-gold ${isDark?"bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20":"bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`}>
                  <DownloadSimple size={9}/>تنزيل ملف التقويم (.ics)
                </button>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {donePct!==null&&(
              <div className="text-center">
                <div className={`text-[11px] font-black ${isDark?"text-zinc-400":"text-slate-600"}`}>{donePct}%</div>
                <svg width="32" height="32" className="-mt-0.5">
                  <circle cx="16" cy="16" r="13" fill="none" stroke={isDark?"rgba(255,255,255,0.06)":"rgba(0,0,0,0.05)"} strokeWidth="3"/>
                  <circle cx="16" cy="16" r="13" fill="none" stroke={accentColor} strokeWidth="3"
                    strokeDasharray={`${(donePct/100)*81.7} 81.7`} strokeLinecap="round" transform="rotate(-90 16 16)"
                    style={{transition:"stroke-dasharray 0.5s ease"}}/>
                </svg>
              </div>
            )}
            {ev.workflow&&(
              <button onClick={()=>setOpen(!open)}
                className={`p-2 rounded-xl transition-all ${isDark?"hover:bg-white/[0.06] text-zinc-500 hover:text-zinc-300":"hover:bg-slate-100 text-slate-400"}`}>
                <motion.span animate={{rotate:open?90:0}} transition={{duration:0.2}} className="block">
                  <CaretRight size={14}/>
                </motion.span>
              </button>
            )}
          </div>
        </div>

        {ev.notes&&(
          <div className={`mt-2 px-3 py-2 rounded-xl text-[12px] leading-relaxed ${ev.urgency==="critical"?isDark?"bg-red-500/10 text-red-400":"bg-red-50 text-red-600":ev.urgency==="high"?isDark?"bg-amber-500/10 text-amber-400":"bg-amber-50 text-amber-700":isDark?"bg-white/[0.04] text-zinc-500":"bg-slate-50 text-slate-500"}`}>
            {ev.notes}
          </div>
        )}

        {/* CODE-F18: edit / postpone / cancel / held / reopen, each through the
            server (PATCH /api/v1/lawyer/hearings/[id]) with its reason kept in
            the row's change log and the case's activity feed. */}
        {(actions.length>0 || history.length>0) && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {actions.map(a => {
              const AIcon = ACTION_ICON[a];
              return (
                <button key={a} type="button" onClick={()=>setPendingAction(a)}
                  aria-label={`${HEARING_ACTION_LABEL_AR[a]}: ${ev.title}`}
                  className={`flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal ${a==="cancel"
                    ? isDark?"bg-red-500/10 text-red-300 hover:bg-red-500/20":"bg-red-50 text-red-700 hover:bg-red-100"
                    : isDark?"bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]":"bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                  <AIcon size={11}/>{HEARING_ACTION_LABEL_AR[a]}
                </button>
              );
            })}
            {history.length>0 && (
              <button type="button" onClick={()=>setShowHistory(v=>!v)} aria-expanded={showHistory}
                className={`text-[11px] font-semibold underline-offset-2 hover:underline ${isDark?"text-zinc-400":"text-slate-500"}`}>
                سجل التغييرات ({toArabicDigits(history.length)})
              </button>
            )}
          </div>
        )}
        {showHistory && history.length>0 && (
          <ol className={`mt-2 space-y-1 rounded-xl px-3 py-2 text-[11px] ${isDark?"bg-white/[0.03] text-zinc-400":"bg-slate-50 text-slate-600"}`}>
            {[...history].reverse().map((h,i)=>(
              <li key={`${h.at}-${i}`}>
                <span className="font-semibold">{h.at ? new Date(h.at).toLocaleDateString("ar-SA-u-ca-gregory-nu-arab",{day:"numeric",month:"short"}) : ""}</span>{" — "}{historyLineAr(h)}
              </li>
            ))}
          </ol>
        )}
        {pendingAction && (
          <HearingActionDialog
            hearing={{ id: ev.id, title: ev.title, status: ev.status ?? "scheduled", date: ev.date, time: ev.time, location: ev.location, notes: ev.notes, caseId: ev.caseId, caseName: ev.caseName, assigneeUserId: ev.assigneeUserId, inFirm: ev.inFirm }}
            action={pendingAction}
            isDark={isDark}
            onClose={()=>setPendingAction(null)}
          />
        )}

        {ev.workflow&&donePct!==null&&!open&&(
          <div className="mt-3">
            <div className={`h-1.5 rounded-full overflow-hidden ${isDark?"bg-zinc-800":"bg-slate-100"}`}>
              <div className="h-full rounded-full transition-all" style={{width:`${donePct}%`,backgroundColor:accentColor}}/>
            </div>
            <p className={`text-[10px] mt-1 ${isDark?"text-zinc-600":"text-slate-400"}`}>{ev.workflow.filter(s=>s.done).length}/{ev.workflow.length} خطوات مكتملة</p>
          </div>
        )}

        <AnimatePresence>
          {open&&ev.workflow&&(
            <motion.div initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}}
              className="overflow-hidden mt-3 pt-3 border-t border-dashed">
              <p className={`text-[10px] font-black uppercase tracking-widest mb-2 ${isDark?"text-zinc-600":"text-slate-400"}`}>خطوات العمل</p>
              <p className={`text-[10px] mb-2 ${isDark?"text-amber-400/70":"text-amber-600/70"}`}>ملاحظة: تعديل الخطوات مرئي فقط هذه الجلسة وغير محفوظ بعد — ربط خطوات الجلسة بقاعدة البيانات غير مفعَّل بعد.</p>
              <div className="space-y-1.5 mb-4">
                {steps.map((step, si) => (
                  <button key={si} onClick={() => toggleStep(si)}
                    className={`w-full flex items-center gap-2.5 py-1.5 px-2 rounded-xl text-start transition-all group/step ${
                      step.done
                        ? isDark ? "bg-emerald-500/10 hover:bg-emerald-500/15" : "bg-emerald-50 hover:bg-emerald-100"
                        : isDark ? "bg-white/[0.02] hover:bg-white/[0.05]" : "bg-slate-50 hover:bg-slate-100"
                    }`}
                  >
                    <div className={`w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 transition-all ${
                      step.done
                        ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                        : isDark ? "border border-zinc-600 group-hover/step:border-emerald-500/50" : "border border-slate-300 group-hover/step:border-emerald-400"
                    }`}>
                      {step.done && <CheckCircle size={10} weight="fill" className="text-white"/>}
                    </div>
                    <span className={`text-[12px] font-medium transition-all ${
                      step.done
                        ? isDark ? "text-emerald-400 line-through opacity-70" : "text-emerald-700 line-through opacity-70"
                        : isDark ? "text-zinc-300" : "text-slate-700"
                    }`}>{step.label}</span>
                  </button>
                ))}
              </div>
              {/* REMOVED 2026-08-28: the «المهام المرتبطة بهذه القضية» list —
                  a toggleable task list plus an «عرض كل المهام» link — stood
                  here, gated on `linkedTasks.length>0`. It was fed by
                  LINKED_TASKS, an empty Record nothing wrote to, so the gate was
                  false for every event and no lawyer ever saw it. Restoring it
                  needs a real hearing→task reference on the row; see the note at
                  the top of the file. */}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

// ─── Calendar View ─────────────────────────────────────────────────────────────
function CalendarView({events,isDark,onAddOnDate}:{events:CalEvent[];isDark:boolean;onAddOnDate?:(dateKey:string)=>void}) {
  // `today`/`calYear`/`calMonth`/`selectedDay` start null and are filled in
  // from the browser's own clock in the effect below, not read at render
  // time. This is a client component, but Next.js still renders it once on
  // the server, and nginx caches that HTML — so a `new Date()` read directly
  // in the render body freezes "today" (and the day the grid opens on) to
  // whenever the page was generated, not whenever the lawyer opened it. The
  // sidebar's Hijri chip hit the identical bug for the identical reason; this
  // is the same fix HijriDateWidget.tsx already applies (`now`/`viewDate`
  // null until a `useEffect` reads the real clock post-mount).
  const [today, setToday] = useState<Date | null>(null);
  const [calYear, setCalYear] = useState<number | null>(null);
  const [calMonth, setCalMonth] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  useEffect(() => {
    const n = new Date();
    setToday(n);
    setCalYear(n.getFullYear());
    setCalMonth(n.getMonth());
    setSelectedDay(n.getDate());
  }, []);

  // The `ev.dateSort>=0 && !ev.done` guard that stood here was removed on
  // 2026-08-28. `events` is already `filtered` — the exact set the lawyer's own
  // period/type/priority/search selection produced — so a SECOND filter here
  // could only contradict the first, and it did: with «الأرشيف» selected, every
  // row is past or done BY DEFINITION, so this guard dropped all of them and
  // drew an empty month grid. The page-level «لا توجد مواعيد مطابقة للفلتر»
  // card could not explain it either, because it is gated on `filtered.length
  // === 0` and `filtered` was full. The calendar now shows exactly what the
  // filter selected, past and done included, matching the list view beside it.
  //
  // `inMonthCount` — how many of the selected events land in the month
  // currently on screen — is counted in the SAME pass, because removing the
  // guard is only half the fix: with «الأرشيف» selected and every archived
  // sitting in a previous month, the grid for THIS month is still legitimately
  // empty, and an empty grid with nothing said is the reported defect whatever
  // the reason for it. The notice under the grid uses this to say which it is.
  const {eventsByDay,inMonthCount} = useMemo(()=>{
    const map: Record<number,CalEvent[]> = {};
    let count = 0;
    events.forEach(ev=>{
      // `ev.date` — the row's own stored day, the SAME value formatEventDateAr
      // prints on the card. This was `getEventDate(ev.dateSort)`, which re-read
      // the clock at memo time and added an offset frozen at fetch: see the
      // reproduction at `eventDayDate`. That is what let the notice below assert
      // a September sitting was not in September, and it did it precisely when
      // the lawyer touched a filter or a month arrow — the action the notice
      // itself recommends.
      const d = eventDayDate(ev.date);
      if(d&&d.getMonth()===calMonth&&d.getFullYear()===calYear){
        const day = d.getDate();
        if(!map[day]) map[day]=[];
        map[day].push(ev);
        count += 1;
      }
    });
    return {eventsByDay:map,inMonthCount:count};
  },[events,calMonth,calYear]);

  const cardCls = isDark?"rounded-2xl border border-white/[0.06] bg-zinc-900/60":"rounded-2xl border border-slate-100 bg-white shadow-sm";

  // Nothing below this line reads the real clock — everything else derives
  // from `today`/`calYear`/`calMonth`, so the grid cannot render until the
  // effect above has actually run in the browser.
  if (calYear === null || calMonth === null || today === null) {
    return (
      <div className={`${cardCls} p-10 flex items-center justify-center`}>
        <CircleNotch size={20} className={`animate-spin ${isDark?"text-zinc-600":"text-slate-300"}`} weight="bold"/>
      </div>
    );
  }

  const firstDayOfMonth = new Date(calYear,calMonth,1).getDay();
  const daysInMonth = new Date(calYear,calMonth+1,0).getDate();
  const isToday = (d:number) => d===today.getDate()&&calMonth===today.getMonth()&&calYear===today.getFullYear();
  const selectedDayEvents = selectedDay?(eventsByDay[selectedDay]||[]):[];
  const cells: (number|null)[] = [];
  for(let i=0;i<firstDayOfMonth;i++) cells.push(null);
  for(let d=1;d<=daysInMonth;d++) cells.push(d);

  return (
    <div className="space-y-4">
      <div className={`${cardCls} p-4`}>
        <div className="flex items-center justify-between mb-4">
          <button onClick={()=>{if(calMonth===0){setCalYear(y=>(y??0)-1);setCalMonth(11);}else setCalMonth(m=>(m??0)-1);setSelectedDay(null);}}
            className={`p-2 rounded-xl ${isDark?"hover:bg-white/[0.08] text-zinc-400":"hover:bg-slate-100 text-slate-500"}`}>
            <CaretLeft size={15}/>
          </button>
          <h3 className={`text-[14px] font-bold ${isDark?"text-zinc-200":"text-slate-700"}`}>{AR_MONTHS[calMonth]} {toArabicDigits(calYear)}</h3>
          <button onClick={()=>{if(calMonth===11){setCalYear(y=>(y??0)+1);setCalMonth(0);}else setCalMonth(m=>(m??0)+1);setSelectedDay(null);}}
            className={`p-2 rounded-xl ${isDark?"hover:bg-white/[0.08] text-zinc-400":"hover:bg-slate-100 text-slate-500"}`}>
            <CaretRight size={15}/>
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 mb-2">
          {AR_DAYS.map(d=><div key={d} className={`text-center text-[10px] font-black py-1 ${isDark?"text-zinc-600":"text-slate-400"}`}>{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((day,i)=>{
            if(!day) return <div key={`e${i}`}/>;
            const dayEvs = eventsByDay[day]||[];
            // Urgency colours are read from the OPEN events only. Done rows now
            // reach this grid (see eventsByDay), and a completed sitting must
            // not paint the same red alarm dot as a live one — «حرجة» describes
            // what is still owed, not what has been dealt with. A day whose
            // events are all done gets the muted dot below.
            const openEvs = dayEvs.filter(e=>!e.done);
            const hasCritical = openEvs.some(e=>e.urgency==="critical");
            const hasHigh = openEvs.some(e=>e.urgency==="high");
            const isSelected = selectedDay===day;
            const gDate = new Date(calYear,calMonth,day);
            const hijri = hijriDayOnly(gDate);
            return (
              <button key={day} onClick={()=>setSelectedDay(isSelected?null:day)}
                onDoubleClick={()=>{setSelectedDay(day);onAddOnDate?.(localDayKey(gDate));}}
                title={onAddOnDate ? "نقر مزدوج لإضافة موعد في هذا اليوم" : undefined}
                className={`relative flex flex-col items-center py-1.5 px-0.5 rounded-xl transition-all ${
                  isSelected?"bg-[#0B3D2E] text-white":isToday(day)?isDark?"bg-zinc-700 text-zinc-100":"bg-slate-200 text-slate-800":isDark?"hover:bg-zinc-800 text-zinc-300":"hover:bg-slate-100 text-slate-600"
                }`}>
                <span className="text-[12px] font-bold">{toArabicDigits(day)}</span>
                {hijri!==null&&(
                  <span className={`text-[10px] font-medium leading-none mt-0.5 ${isSelected?"text-white/70":isDark?"text-zinc-600":"text-slate-400"}`}>{toArabicDigits(hijri)}هـ</span>
                )}
                {dayEvs.length>0&&(
                  <div className="flex gap-0.5 mt-0.5">
                    {hasCritical&&<span className="w-1.5 h-1.5 rounded-full bg-red-500"/>}
                    {!hasCritical&&hasHigh&&<span className="w-1.5 h-1.5 rounded-full bg-amber-500"/>}
                    {!hasCritical&&!hasHigh&&openEvs.length>0&&<span className="w-1.5 h-1.5 rounded-full bg-indigo-400"/>}
                    {openEvs.length===0&&<span className={`w-1.5 h-1.5 rounded-full ${isDark?"bg-zinc-600":"bg-slate-300"}`}/>}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* The grid shows one month; the filter does not. When the two disagree
            the grid goes blank, and a blank month with nothing said reads as
            «you have no appointments» — the whole reason «الأرشيف» in calendar
            view was reported. This says which of the two it is. It is gated on
            the IN-MONTH count, not on `events.length===0`: the page-level
            «لا توجد مواعيد مطابقة للفلتر» card already covers a selection that
            is empty outright, and it is exactly the gate that failed to fire
            here, because the archive selection was not empty — it was just
            somewhere else on the calendar.

            This sentence ASSERTS something, which the blank grid it replaced did
            not, so it is only allowed to stand while it cannot be false. It is
            counted in `eventsByDay` above from the same `ev.date` the card
            prints, never from a clock-relative offset, so «none of them falls in
            this month» and a card reading «٣٠ سبتمبر» can no longer occur in one
            render. Do not reintroduce a now-relative count here. */}
        {events.length>0&&inMonthCount===0&&(
          <p className={`mt-3 pt-3 border-t text-center text-[11px] leading-relaxed ${isDark?"border-white/[0.06] text-zinc-400":"border-slate-100 text-slate-500"}`}>
            لا يقع أيّ من المواعيد المطابقة للفلتر المختار ({toArabicDigits(events.length)}) في {AR_MONTHS[calMonth]} {toArabicDigits(calYear)}.
            <br/>
            استخدم سهمَي الشهر أعلاه للتنقّل، أو اعرضها في القائمة.
          </p>
        )}
      </div>

      {/* Gated on `events.length>0`, not just `selectedDayEvents.length===0`.
          `events` here is `filtered`, the same set the calendar's own
          in-month notice above already reads — it is empty exactly when the
          page-level «لا توجد مواعيد مسجّلة» banner (unfiltered diary is
          empty) or «لا توجد مواعيد مطابقة للفلتر المختار» card (filter
          excluded everything) is already showing above. Today auto-selects
          on mount (see the effect above), so on either of those this panel
          used to render its own «لا توجد مواعيد في هذا اليوم» directly under
          one of them — the same sentence, said twice, for the same reason. A
          day picked out of a NON-empty filtered set still gets its own empty
          message below; only the "nothing at all" case is deduplicated. */}
      <AnimatePresence>
        {selectedDay&&events.length>0&&(
          <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}}>
            <p className={`text-[11px] font-black uppercase tracking-wider mb-3 px-1 ${isDark?"text-zinc-500":"text-slate-400"}`}>
              {toArabicDigits(selectedDay)} {AR_MONTHS[calMonth]} — {selectedDayEvents.length>0?`${toArabicDigits(selectedDayEvents.length)} موعد`:"لا توجد مواعيد"}
            </p>
            {selectedDayEvents.length>0?(
              <div className="space-y-3">
                {selectedDayEvents.map(ev=><EventCard key={ev.id} ev={ev} isDark={isDark}/>)}
              </div>
            ):(
              <div className={`text-center py-8 text-[13px] ${isDark?"text-zinc-600":"text-slate-400"}`}>لا توجد مواعيد في هذا اليوم</div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Page ──────────────────────────────────────────────────────────────────────
/** Art. 18 (owner ١٧٣ / ٢١٩): a consultant gets the lock panel instead of this tool. */
export default function LawyerHearingsRoute() {
  return (
    <ConsultantGate>
      <LawyerHearingsPage />
    </ConsultantGate>
  );
}

function LawyerHearingsPage() {
  const {isDark} = useTheme();
  const user = useUser();
  // B-05: a firm role that does not open «جلسات المكتب» adds and changes no
  // hearing here either (the POST and PATCH routes refuse it).
  const firmCourtOk = user.userType === "admin"
    || firmRoleMayWriteCourtRows(user.affiliation?.entityType === "firm" ? user.affiliation.role : null);
  const searchParams = useSearchParams();
  const workspaceTab = searchParams.get("tab") === "deadlines" ? "deadlines" : "hearings";
  // The rows exactly as fetched. `events` below is this list with `dateSort`
  // re-derived against the current local day — see `todayKey`.
  const [rawEvents, setRawEvents] = useState<CalEvent[]>([]);
  // The local day the whole screen reasons about, as "YYYY-MM-DD". It is STATE,
  // not a `new Date()` read inside a memo, because a memo only recomputes when
  // its dependencies change: that is how touching a filter after midnight used
  // to re-date every row by a day, silently, in the very render that told the
  // lawyer to touch a filter.
  const [todayKey, setTodayKey] = useState<string>(() => localDayKey(new Date()));
  // Three distinct states, never two. A lawyer reading «لا توجد جلسات» over a
  // query that failed misses a hearing, so a failed read has to say so and offer
  // a retry — it must never land on the empty state.
  const [loadState, setLoadState] = useState<"loading"|"error"|"ready">("loading");
  // True when the server holds more rows than this page asked for. Silently
  // showing a partial diary is the same defect as showing an empty one.
  const [truncated, setTruncated] = useState(false);
  const [viewMode,setViewMode] = useState<ViewMode>("list");
  const [timeFilter,setTimeFilter] = useState<"all"|"today"|"week"|"month"|"deadlines"|"archive">("all");
  const [typeFilter,setTypeFilter] = useState<EventType|"all">("all");
  const [urgencyFilter,setUrgencyFilter] = useState<"all"|"critical"|"high"|"normal">("all");
  const [search,setSearch] = useState("");
  const [showAddHearing, setShowAddHearing] = useState(false);
  // Set only by a calendar-day double-click, so AddHearingModal opens with
  // that day already in the date field. Cleared whenever the modal is opened
  // any other way, so a stale day never leaks into the plain "+" flow.
  const [addHearingDate, setAddHearingDate] = useState<string | null>(null);
  const [showDeadlinesOnly,setShowDeadlinesOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false); // To toggle advanced filters

  // ─── Fetch hearings ─────────────────────────────────────────────────────────
  // /api/v1/lawyer/hearings, not /api/v1/service-requests: Phase 1 moved
  // hearings to their own table (public.hearings), scoped to THIS lawyer by
  // the route itself (owner_user_id = uid), so there is no marketplace-browse
  // leak to filter out here the way the old `receiver: "lawyer"` read had.
  // No setState before the first await: the retry button sets "loading" itself,
  // and a refetch triggered by a save deliberately leaves the current list on
  // screen rather than flashing a spinner over a diary the lawyer is reading.
  const load = useCallback(async () => {
    try {
      let events: CalEvent[];
      let cut = false;
      if (isSupabaseMode) {
        const { hearings: rows, truncated: cutFlag } = await getLawyerHearings({ limit: HEARINGS_FETCH_LIMIT });
        cut = cutFlag;
        events = rows.map(hearingDtoToCalEvent).filter((e): e is CalEvent => e !== null);
      } else {
        const rows = await getWorkflowRequestsByReceiver("lawyer");
        const uid = user.userId;
        events = rows
          .filter(r => r.type === "service")
          .filter(r => !uid || r.assignedTo === uid)
          .map(demoWorkflowToHearing)
          .filter((e): e is CalEvent => e !== null);
      }
      setRawEvents(events);
      setTruncated(cut);
      setLoadState("ready");
    } catch (err) {
      console.error("[hearings] failed to load the diary:", err);
      setLoadState("error");
    }
  }, [user.userId]);

  // Wrapped rather than `void load()` so the fetch is not a synchronous call
  // out of the effect body — same shape as src/components/ui/CasePicker.tsx.
  useEffect(() => { (async () => { await load(); })(); }, [load]);

  // AddHearingModal dispatches this on a confirmed save. Without the listener
  // the modal's «تم تسجيل الموعد في جدول أعمالك» was written over a جدول أعمال
  // that still said «لا توجد جلسات قادمة» until a full page reload. Same signal
  // the cases, consultations and contracts pages already listen for.
  useEffect(() => {
    const onUpdated = () => { void load(); };
    window.addEventListener("nzamy-workflow-updated", onUpdated);
    return () => window.removeEventListener("nzamy-workflow-updated", onUpdated);
  }, [load]);

  // Roll the day anchor over at local midnight, and again whenever the tab comes
  // back — a laptop that slept through 00:00 has its timers throttled or dropped,
  // and «اليوم» has to be right on the screen the lawyer wakes up to. Setting an
  // unchanged string is a no-op as far as React is concerned, so the wake
  // handlers cost nothing. The timeout re-arms itself rather than the effect
  // depending on `todayKey`: an effect keyed on that value would stop re-arming
  // on the one tick that did not change it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      const now = new Date();
      // Two seconds past midnight, so a tick can never land on 23:59:59.999.
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2).getTime();
      timer = setTimeout(() => { setTodayKey(localDayKey(new Date())); arm(); }, Math.max(1000, next - now.getTime()));
    };
    arm();
    const sync = () => setTodayKey(localDayKey(new Date()));
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  // `dateSort` re-derived from each row's absolute `date` against today, so the
  // headings, the period filters and the counters go on meaning what they say
  // for as long as the tab stays open. A row whose date stops parsing is dropped
  // rather than parked at offset 0 — the same rule `workflowToHearing` applies,
  // for the same reason: offset 0 is «اليوم», and «اليوم» is a claim.
  const events = useMemo(() => {
    const out: CalEvent[] = [];
    for (const ev of rawEvents) {
      const dateSort = daysBetweenDays(todayKey, ev.date);
      if (dateSort !== null) out.push({ ...ev, dateSort, displayState: hearingDisplayState(ev.status ?? "scheduled", ev.date, todayKey), actionable: ev.actionable && firmCourtOk });
    }
    return out;
  }, [rawEvents, todayKey, firmCourtOk]);

  const card = isDark?"rounded-3xl border border-white/[0.06] bg-zinc-900/50":"rounded-3xl border border-slate-100 bg-white shadow-sm";

  const filtered = useMemo(()=>{
    let evs = events;
    if(timeFilter==="today")     evs=evs.filter(e=>e.dateSort===0);
    // Same constants groupByDate's headings use — see the note beside them.
    if(timeFilter==="week")      evs=evs.filter(e=>e.dateSort>=0&&e.dateSort<=WEEK_HORIZON_DAYS);
    if(timeFilter==="month")     evs=evs.filter(e=>e.dateSort>=0&&e.dateSort<=MONTH_HORIZON_DAYS);
    if(timeFilter==="deadlines") evs=evs.filter(e=>e.type==="deadline");
    if(timeFilter==="archive")   evs=evs.filter(e=>e.done||e.dateSort<0);
    if(timeFilter==="all")       evs=evs.filter(e=>!e.done&&e.dateSort>=0);
    if(showDeadlinesOnly) evs=evs.filter(e=>e.type==="deadline");
    if(typeFilter!=="all")   evs=evs.filter(e=>e.type===typeFilter);
    if(urgencyFilter!=="all") evs=evs.filter(e=>e.urgency===urgencyFilter);
    // The query was lowercased and none of the three haystacks were, so a Latin
    // term typed as it appears on screen («Aramco», «SABIC» — the names that
    // turn up in company and court strings) matched nothing. Arabic has no case
    // and was never affected, which is why this survived. `caseName` is searched
    // too: it is on the card, so it is findable.
    if(search.trim()){
      const q=search.trim().toLowerCase();
      const hit=(s?:string)=>!!s&&s.toLowerCase().includes(q);
      evs=evs.filter(e=>hit(e.title)||hit(e.client)||hit(e.location)||hit(e.caseName));
    }
    return evs;
  },[events,timeFilter,typeFilter,urgencyFilter,search,showDeadlinesOnly]);

  /**
   * True only when a read actually succeeded.
   *
   * `events` is `[]` while the diary is still loading AND after the read
   * failed, so every count below is 0 in three different states — and on a
   * hearings screen «٠ مجدولة» is the single most damaging sentence this
   * platform can print: it tells a practising lawyer their diary is clear.
   * Withheld rather than zeroed everywhere a number appears; «٠» is a claim.
   */
  const countsKnown   = loadState === "ready";
  const deadlineCount = events.filter(e=>e.type==="deadline"&&!e.done&&e.dateSort>=0).length;
  const todayCount    = events.filter(e=>e.dateSort===0&&!e.done).length;
  const scheduledCount= events.filter(e=>!e.done&&e.dateSort>=0).length;
  const groups = groupByDate(filtered);
  // P1-37 + N13 (batch l12): the printout is the list as filtered on screen,
  // as ONE six-column table (date, time, court, case number, client, circuit —
  // src/lib/hearings/hearingsTable.ts); a client meeting's place is left off.
  const tableRows = groups.flatMap(([, evs]) => evs.map((ev) => ({
    date: ev.date, time: ev.time ?? null, location: ev.location ?? null, type: ev.type, caseInfo: ev.caseInfo ?? null,
  })));
  const typeCounts = Object.entries(EVENT_CONFIG).map(([k,v])=>({key:k as EventType,label:v.label,count:events.filter(e=>e.type===k&&!e.done&&e.dateSort>=0).length})).filter(t=>t.count>0);

  // The two option lists bake their counts into the LABEL string, so they are
  // gated at the point of construction: an unread diary offers «طعون» and
  // «الكل» with no figure beside them rather than «طعون (٠)», which reads as
  // "you have no appeal deadlines".
  const TIME_OPTIONS = [
    {key:"all" as const,    label:"الكل"},
    {key:"today" as const,  label:"اليوم"},
    {key:"week" as const,   label:"هذا الأسبوع"},
    {key:"month" as const,  label:"هذا الشهر"},
    {key:"deadlines" as const, label: countsKnown ? `طعون (${toArabicDigits(deadlineCount)})` : "طعون"},
    {key:"archive" as const,label:"الأرشيف"},
  ];
  const TYPE_OPTIONS  = [{key:"all" as const,label: countsKnown ? `الكل (${toArabicDigits(scheduledCount)})` : "الكل"},...typeCounts];
  const URGENCY_OPTIONS = [
    {key:"all" as const,      label:"جميع المستويات"},
    {key:"critical" as const, label:"حرجة",  dot:"bg-red-500"},
    {key:"high" as const,     label:"عالية", dot:"bg-amber-500"},
    {key:"normal" as const,   label:"عادية", dot:"bg-blue-500"},
  ];

  return (
    <div className="max-w-[1100px] mx-auto space-y-5" dir="rtl">
      <nav
        aria-label="الجلسات والمهل القضائية"
        className={`grid grid-cols-2 gap-1 rounded-2xl border p-1 ${isDark ? "border-white/[0.06] bg-zinc-900/70" : "border-slate-200 bg-slate-50"}`}
      >
        <Link
          href="/dashboard/lawyer/hearings"
          aria-current={workspaceTab === "hearings" ? "page" : undefined}
          className={`rounded-xl px-4 py-2.5 text-center text-[13px] font-bold transition ${workspaceTab === "hearings" ? "bg-[#0B3D2E] text-white shadow-sm" : isDark ? "text-zinc-400 hover:bg-white/[0.05]" : "text-slate-500 hover:bg-white"}`}
        >
          الجلسات والمواعيد
        </Link>
        <Link
          href="/dashboard/lawyer/hearings?tab=deadlines"
          aria-current={workspaceTab === "deadlines" ? "page" : undefined}
          className={`rounded-xl px-4 py-2.5 text-center text-[13px] font-bold transition ${workspaceTab === "deadlines" ? "bg-[#0B3D2E] text-white shadow-sm" : isDark ? "text-zinc-400 hover:bg-white/[0.05]" : "text-slate-500 hover:bg-white"}`}
        >
          رادار المهل النظامية
        </Link>
      </nav>

      {workspaceTab === "deadlines" ? <LawyerDeadlinesPanel /> : <>

      {/* Read state. The old banner here said «بيانات تجريبية / لا توجد جلسات
          قادمة» for BOTH a genuinely empty diary and a query that failed —
          i.e. it asserted the lawyer had no hearings whenever the read broke,
          and called the (nonexistent) contents demo data while doing it. */}
      {loadState === "error" && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-red-500/25 bg-red-900/10" : "border-red-200 bg-red-50"}`}>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-red-500/15" : "bg-red-100"}`}>
            <Warning size={18} weight="fill" className="text-red-500" />
          </div>
          <div className="flex-1 min-w-0">
            <p className={`text-[13px] font-bold ${isDark ? "text-red-400" : "text-red-700"}`}>تعذّر قراءة جدول المواعيد</p>
            <p className={`text-[11px] ${isDark ? "text-zinc-400" : "text-red-600/70"}`}>
              هذه ليست قائمة فارغة — لم نتمكّن من قراءة مواعيدك، وقد تكون لديك جلسات لا تظهر هنا الآن. أعد المحاولة قبل الاعتماد على هذه الشاشة.
            </p>
          </div>
          <button onClick={() => { setLoadState("loading"); void load(); }}
            className="flex items-center gap-1.5 flex-shrink-0 rounded-xl px-3 py-2 text-[12px] font-bold bg-red-500 text-white hover:bg-red-600 transition">
            <ArrowClockwise size={13} weight="bold" />إعادة المحاولة
          </button>
        </motion.div>
      )}

      {truncated && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-amber-500/20 bg-amber-900/10" : "border-amber-200 bg-amber-50"}`}>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-amber-500/15" : "bg-amber-100"}`}>
            <Warning size={18} weight="fill" className="text-amber-500" />
          </div>
          <div>
            <p className={`text-[13px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>القائمة غير مكتملة</p>
            <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-amber-600/70"}`}>
              حسابك يحتوي على سجلات أكثر ممّا تم تحميله، فقد لا تظهر هنا كل مواعيدك. لا تعتمد على هذه الشاشة وحدها لهذا اليوم.
            </p>
          </div>
        </motion.div>
      )}

      {loadState === "ready" && events.length === 0 && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-white/[0.06] bg-zinc-900/50" : "border-slate-200 bg-slate-50"}`}>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-white/[0.05]" : "bg-white"}`}>
            <CalendarCheck size={18} weight="duotone" className={isDark ? "text-zinc-500" : "text-slate-400"} />
          </div>
          <div>
            <p className={`text-[13px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>لا توجد مواعيد مسجّلة</p>
            {firmCourtOk && <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>ابدأ بإضافة موعد من زر «موعد جديد» أدناه.</p>}
          </div>
        </motion.div>
      )}

      {/* Deadline banner */}
      {deadlineCount>0&&!showDeadlinesOnly&&timeFilter==="all"&&(
        <motion.div initial={{opacity:0,y:-8}} animate={{opacity:1,y:0}}
          className="flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border"
          style={{background:isDark?"rgba(239,68,68,0.08)":"rgba(254,242,242,1)",borderColor:isDark?"rgba(239,68,68,0.25)":"rgba(254,202,202,1)"}}>
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-red-500/10 flex items-center justify-center flex-shrink-0"><Warning size={16} weight="fill" className="text-red-500"/></span>
            <div>
              <p className="text-[13px] font-black text-red-600">{countPhraseAr(deadlineCount, DEADLINE_ALERT_COUNT)}</p>
              <p className={`text-[11px] ${isDark?"text-red-400/60":"text-red-400"}`}>مواعيد قانونية لا تقبل التأجيل</p>
            </div>
          </div>
          <button onClick={()=>setShowDeadlinesOnly(true)} className="text-[12px] font-bold text-red-500 hover:underline flex items-center gap-1 flex-shrink-0">
            عرض الطعون فقط<ArrowRight size={12}/>
          </button>
        </motion.div>
      )}

      {showDeadlinesOnly&&(
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-red-500/20 bg-red-500/5">
          <Warning size={14} className="text-red-500"/>
          <span className="text-[12px] font-bold text-red-500 flex-1">عرض الطعون فقط</span>
          <button onClick={()=>setShowDeadlinesOnly(false)} className={`p-1.5 rounded-xl ${isDark?"hover:bg-white/[0.06] text-zinc-500":"hover:bg-red-50 text-red-400"}`}><X size={14}/></button>
        </div>
      )}

      {/* Header Area */}
      <div className={`p-5 flex flex-col gap-5 ${card}`}>
        
        {/* Top Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className={`text-xl font-bold mb-1 ${isDark?"text-white":"text-slate-800"}`}>المواعيد والجلسات</h1>
            {/* This line used to read «٠ مجدولة» whenever the read had not
                landed — including on the failure path, directly under the red
                «تعذّر قراءة جدول المواعيد» banner. A lawyer who is told their
                diary is empty stops looking, and that is how a court date is
                missed. The number is now printed only when it has a source. */}
            <p className={`text-[12px] ${isDark?"text-zinc-500":"text-slate-500"}`}>
              {loadState==="loading"
                ? "جارٍ قراءة جدول مواعيدك…"
                : loadState==="error"
                  ? <span className="text-red-500 font-bold">تعذّرت قراءة المواعيد — العدد غير معروف</span>
                  : <>
                      {todayCount>0&&<span className="text-red-500 font-bold">{countPhraseAr(todayCount, TODAY_COUNT)} · </span>}
                      {countPhraseAr(scheduledCount, SCHEDULED_COUNT)}
                    </>}
            </p>
          </div>
          
          <div className="flex items-center gap-2">
            {firmCourtOk && (
            <button onClick={() => { setAddHearingDate(null); setShowAddHearing(true); }} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-bold bg-gradient-to-r from-[#0B3D2E] to-[#1a6b50] text-[#C8A762] shadow-md hover:shadow-lg transition-all">
              <Plus size={15} weight="bold"/>موعد جديد
            </button>
            )}
            <div className={`flex items-center p-1 rounded-xl border ${isDark?"border-white/[0.06] bg-zinc-800":"border-slate-200 bg-slate-50"}`}>
              {([{k:"list"as const,icon:List},{k:"calendar"as const,icon:CalendarBlank}]).map(v=>(
                <button key={v.k} onClick={()=>setViewMode(v.k)} className={`p-1.5 rounded-lg transition-all ${viewMode===v.k?isDark?"bg-zinc-700 text-white":"bg-white text-slate-800 shadow-sm":isDark?"text-zinc-500 hover:text-zinc-300":"text-slate-400 hover:text-slate-600"}`}>
                  <v.icon size={16}/>
                </button>
              ))}
            </div>
          </div>
        </div>

        <HearingsExportBar
          isDark={isDark}
          ready={loadState === "ready" && events.length > 0}
          hearingsTruncated={truncated}
          hearings={events.map(feedHearingOf)}
          tableRows={tableRows}
        />

        {/* Search and sort appear only when there is something to search.
            Finding 157: this bar rendered over a diary of ZERO rows, so a
            lawyer with nothing scheduled was handed a search box and a sort
            drawer that could only ever return nothing. `loadState === "ready"`
            is part of the condition on purpose — while the read is in flight,
            or after it failed, `events.length` is 0 for a reason that has
            nothing to do with the diary being empty, and hiding the controls
            then would be a second wrong answer.

            Finding 194: «الفرز المتقدم» opens a drawer and looked like plain
            text — no chevron, no chrome. The caret below points down when
            closed and up when open, so the control says what it does before
            you click it and says what state it is in after. */}
        {loadState === "ready" && events.length > 0 && (
        <div className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border ${isDark?"border-white/[0.06] bg-zinc-800/80":"border-slate-200 bg-slate-50"}`}>
          <MagnifyingGlass size={16} className={isDark?"text-zinc-500":"text-slate-400"}/>
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="بحث سريع في المواعيد والجلسات..."
            className={`flex-1 text-[13px] font-medium bg-transparent outline-none ${isDark?"text-zinc-200 placeholder:text-zinc-600":"text-slate-700 placeholder:text-slate-400"}`}/>
          <div className={`w-px h-5 mx-1 ${isDark?"bg-zinc-700":"bg-slate-300"}`}/>
          <button onClick={()=>setShowFilters(!showFilters)}
            aria-expanded={showFilters}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[12px] font-bold transition-all ${showFilters?isDark?"border-white/[0.12] bg-zinc-700 text-white":"border-slate-300 bg-slate-200 text-[#0B3D2E]":isDark?"border-white/[0.08] text-zinc-400 hover:bg-zinc-700 hover:text-white":"border-slate-200 text-slate-500 hover:bg-slate-200 hover:text-slate-800"}`}>
            الفرز المتقدم
            <CaretDown size={12} weight="bold" className={`transition-transform ${showFilters ? "rotate-180" : ""}`}/>
          </button>
        </div>
        )}

        {/* Advanced Filters Drawer */}
        <AnimatePresence>
          {showFilters && (
            <motion.div initial={{opacity:0,height:0}} animate={{opacity:1,height:"auto"}} exit={{opacity:0,height:0}} className="overflow-hidden">
              <div className={`pt-4 border-t grid grid-cols-1 md:grid-cols-3 gap-5 ${isDark?"border-zinc-800":"border-slate-100"}`}>
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-wider ${isDark?"text-zinc-600":"text-slate-400"}`}>الفترة</p>
                  <FilterRow options={TIME_OPTIONS} value={timeFilter} onChange={setTimeFilter} isDark={isDark} colorMap={{deadlines:"#ef4444",archive:"#f59e0b"}}/>
                </div>
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-wider ${isDark?"text-zinc-600":"text-slate-400"}`}>نوع الموعد</p>
                  <FilterRow options={TYPE_OPTIONS} value={typeFilter} onChange={setTypeFilter} isDark={isDark}/>
                </div>
                <div className="space-y-2">
                  <p className={`text-[10px] font-black uppercase tracking-wider ${isDark?"text-zinc-600":"text-slate-400"}`}>الأولوية</p>
                  <FilterRow options={URGENCY_OPTIONS} value={urgencyFilter} onChange={setUrgencyFilter} isDark={isDark}/>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Content — only for a read that actually succeeded. Rendering the list
          (and its «لا توجد مواعيد مطابقة للفلتر المختار») under a failed query
          is how an unread hearing becomes an absent one. */}
      {loadState === "loading" && (
        <div className={`${card} p-12 flex flex-col items-center gap-3`}>
          <CircleNotch size={24} className={`animate-spin ${isDark?"text-zinc-600":"text-slate-300"}`} weight="bold"/>
          <p className={`text-sm ${isDark?"text-zinc-500":"text-slate-400"}`}>جارٍ تحميل جدول مواعيدك…</p>
        </div>
      )}
      <AnimatePresence mode="wait">
        {loadState !== "ready" ? null : viewMode==="calendar"?(
          <motion.div key="cal" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}} className="space-y-4">
            {/* Was `filtered.length>0?filtered:events`: when the active
                period/type/priority/search filters excluded every row, the
                calendar quietly fell back to the UNFILTERED diary and drew dots
                the lawyer had just filtered away — so the two views answered the
                same question differently, and the calendar's answer was the one
                that ignored the filter. It now shows exactly what the filter
                selected, and says so when that is nothing, in the same words the
                list view directly below already uses — but only when there was
                something to exclude. On a genuinely empty diary the filter is
                not the reason, and the «لا توجد مواعيد مسجّلة» card at the top
                of the page is already saying the true one. */}
            {events.length>0&&filtered.length===0&&(
              <div className={`${card} p-8 text-center`}>
                <CalendarCheck size={32} weight="duotone" className={`mx-auto mb-3 ${isDark?"text-zinc-700":"text-slate-300"}`}/>
                <p className={`text-sm ${isDark?"text-zinc-500":"text-slate-400"}`}>لا توجد مواعيد مطابقة للفلتر المختار</p>
              </div>
            )}
            <CalendarView events={filtered} isDark={isDark} onAddOnDate={firmCourtOk ? (dateKey)=>{ setAddHearingDate(dateKey); setShowAddHearing(true); } : undefined}/>
          </motion.div>
        ):(
          <motion.div key="list" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}} className="space-y-6">
            {/* The calendar branch above already learned to tell «the filter
                excluded everything» apart from «the diary is empty»; its own
                list sibling, twenty lines below it, did not — so shot 24 caught
                «لا توجد مواعيد مطابقة للفلتر المختار» on a diary with zero rows
                and no filter set, sending a lawyer hunting for a filter that
                was never applied. Same branch, same words, both views. */}
            {groups.length===0&&(
              <div className={`${card} p-12 text-center`}>
                <CalendarCheck size={36} weight="duotone" className={`mx-auto mb-3 ${isDark?"text-zinc-700":"text-slate-300"}`}/>
                {events.length>0 ? (
                  <p className={`text-sm ${isDark?"text-zinc-500":"text-slate-400"}`}>لا توجد مواعيد مطابقة للفلتر المختار</p>
                ) : (
                  <>
                    <p className={`text-sm font-bold ${isDark?"text-zinc-400":"text-slate-500"}`}>لا توجد مواعيد مسجّلة</p>
                    <p className={`text-[12px] mt-1 ${isDark?"text-zinc-600":"text-slate-400"}`}>ابدأ بزر «موعد جديد» في أعلى الصفحة.</p>
                  </>
                )}
              </div>
            )}
            {groups.map(([groupLabel,events])=>{
              const isDL = groupLabel==="مواعيد الطعون والنهائية";
              return (
                <div key={groupLabel}>
                  <div className="flex items-center gap-3 mb-3 px-1">
                    <div className="flex items-center gap-2 flex-1">
                      {isDL?<Warning size={14} weight="fill" className="text-red-500"/>:<CalendarCheck size={14} weight="duotone" className={isDark?"text-zinc-500":"text-slate-400"}/>}
                      <h2 className={`text-[12px] font-black uppercase tracking-wider ${isDL?"text-red-500":isDark?"text-zinc-500":"text-slate-400"}`}>{groupLabel}</h2>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${isDL?"bg-red-500/10 text-red-500":isDark?"bg-white/[0.05] text-zinc-500":"bg-slate-100 text-slate-400"}`}>{toArabicDigits(events.length)}</span>
                    </div>
                    <div className={`flex-1 h-px ${isDark?"bg-white/[0.06]":"bg-slate-100"}`}/>
                  </div>
                  <div className="space-y-3">
                    <AnimatePresence>
                      {events.map(ev=><EventCard key={ev.id} ev={ev} isDark={isDark}/>)}
                    </AnimatePresence>
                  </div>
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showAddHearing && <AddHearingModal onClose={() => { setShowAddHearing(false); setAddHearingDate(null); }} isDark={isDark} user={{ userId: user.userId, name: user.name, userType: user.userType, tier: user.tier }} initialDate={addHearingDate ?? undefined} />}
      </AnimatePresence>
      </>}
    </div>
  );
}
