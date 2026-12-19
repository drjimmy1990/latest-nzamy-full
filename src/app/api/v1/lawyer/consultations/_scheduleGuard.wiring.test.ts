/**
 * _scheduleGuard.wiring.test.ts — the server half of LIVE-F34 / LIVE-F35 /
 * LIVE-F37 / CODE-F31 is wired into every route that writes a consultation
 * slot, and the screens send Riyadh time, not the browser's.
 *
 * The rules themselves are tested in src/lib/services/consultationSchedule.test.ts;
 * these routes import Next and the `@/` alias, which node:test cannot load,
 * so this file reads their source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("POST /api/v1/service-requests runs the slot guard for consultations only, before the insert", () => {
  const src = read("../../service-requests/route.ts");
  const guard = src.indexOf("consultationBookingRefusal(supabase");
  const insert = src.search(/\.from\("service_requests"\)\s*\.insert\(/);
  assert.ok(guard > 0, "guard not called");
  assert.ok(insert > guard, "guard must run before the insert");
  assert.match(src, /if \(shape\.value\.type === "consultation"\) \{\s*const slotRefusal/);
  assert.match(src, /confirmOverlap: requestData\.confirmOverlap === true/);
});

test("the booking guard refuses a partial or past slot and checks overlap only for a self-assigned booking", () => {
  const src = read("./_scheduleGuard.ts");
  assert.match(src, /checkDayTimeSlot\(meta\.day, meta\.time, args\.nowMs\)/);
  assert.match(src, /checkInstantSlot\(meta\.scheduledAt, args\.nowMs, true\)/);
  assert.match(src, /if \(slot\.kind !== "slot" \|\| !args\.assignedToSelf\) return null;/);
  assert.match(src, /\.eq\("status", "scheduled"\)/);
  assert.match(src, /status: 409/);
  assert.match(src, /status: 503/);
});

test("PATCH /api/v1/lawyer/consultations/[id] requires a zoned instant, refuses a new past slot and checks overlap", () => {
  const src = read("./[id]/route.ts");
  assert.match(src, /checkInstantSlot\(body\.scheduledAt, nowMs, false\)/);
  assert.match(src, /\(slotChanged \|\| becomesScheduled\) && effectiveMs <= nowMs/);
  assert.match(src, /overlapRefusal\(supabase, \{/);
  assert.match(src, /excludeId: row\.id/);
  assert.doesNotMatch(src, /patch\.scheduled_at = body\.scheduledAt;/);
});

test("owner ٤٣٨: the legacy PATCH /api/v1/consultations/[id] refuses any scheduled_at change (no overlap check there)", () => {
  const src = read("../../consultations/[id]/route.ts");
  const refuse = src.indexOf('"scheduled_at" in body');
  const update = src.indexOf(".update(updates)");
  assert.ok(refuse > 0, "the refusal is missing");
  assert.ok(update > refuse, "the refusal runs before the update");
  assert.match(src, /\{ status: 400 \}/);
  assert.match(src, /\/api\/v1\/lawyer\/consultations\/\[id\]/, "it points at the lawyer route");
  assert.match(src, /const allowedFields = \["status"\];/);
});

test("the schedule modal converts Riyadh wall clock, not the browser's zone", () => {
  const src = read("../../../../dashboard/lawyer/_components/consultations/ConsultationActionModal.tsx");
  assert.match(src, /riyadhSlotIso\(scheduledDate, scheduledTime\)/);
  assert.match(src, /riyadhWallClock\(consultation\.scheduledAt\)/);
  assert.doesNotMatch(src, /fromDatetimeLocalValue|toDatetimeLocalValue/);
  assert.doesNotMatch(src, /toLocaleTimeString/);
});

test("the lawyer consultations page shows Riyadh time and names the zone; the button says what will happen", () => {
  // the booking form moved to its own component (owner v10, R30 Q17): both files are checked
  const src = read("../../../../dashboard/lawyer/consultations/page.tsx")
    + read("../../../../dashboard/lawyer/_components/consultations/BookingModal.tsx");
  assert.doesNotMatch(src, /toLocaleTimeString/);
  assert.match(src, /RIYADH_ZONE_LABEL_AR/);
  assert.match(src, /hasSlot \? "تأكيد الجدولة" : "حفظ كطلب غير مجدول"/);
  assert.match(src, /checkDayTimeSlot\(date, time, Date\.now\(\)\)/);
});

test("the other consultation screens format in Riyadh time", () => {
  for (const rel of [
    "../../../../dashboard/lawyer/_components/consultations/ConsultationDetail.tsx",
    "../../../../dashboard/firm/consultations/page.tsx",
    "../../../../dashboard/client/consultation/[id]/page.tsx",
  ]) {
    const src = read(rel);
    assert.match(src, /riyadhWallClock|formatRiyadhTimeAr/, rel);
    assert.match(src, /RIYADH_ZONE_LABEL_AR/, rel);
  }
});

test("q357: the guard reads the lawyer's scheduled timed hearings too, and keeps the consultation 409 code", () => {
  const src = read("./_scheduleGuard.ts");
  assert.match(src, /\.from\("hearings"\)[\s\S]*?\.eq\("owner_user_id", args\.lawyerUserId\)[\s\S]*?\.eq\("status", "scheduled"\)[\s\S]*?\.neq\("kind", DEADLINE_HEARING_KIND\)/);
  assert.match(src, /findScheduleClashes\(args\.startMs, args\.durationMinutes, items, exclude\)/);
  // review I2: one refusal, the code a parameter
  assert.match(src, /\{ error: clashMessageAr\(read\.conflicts\), code, conflicts: read\.conflicts \}/);
  assert.match(src, /export async function overlapRefusal\([\s\S]*?return scheduleRefusal\(supabase, args, CONSULTATION_OVERLAP_CODE\);/);
  assert.match(src, /export async function hearingOverlapRefusal\([\s\S]*?return scheduleRefusal\(supabase, args, HEARING_OVERLAP_CODE\);/);
});

test("final review M1: both overlap reads are cut to the slot's window and keep the LATEST rows under the limit", () => {
  const src = read("./_scheduleGuard.ts").replace(/\r\n/g, "\n");
  // hearings: the minute filter on top of the day bounds, latest first
  assert.match(src, /const minuteFilter = hearingQueryMinuteFilter\(args\.startMs, args\.durationMinutes\);/);
  assert.match(src, /if \(minuteFilter\) hearingsQuery = hearingsQuery\.or\(minuteFilter\);/);
  assert.match(src, /hearingsQuery\s*\.order\("hearing_date", \{ ascending: false \}\)\s*\.order\("hearing_time", \{ ascending: false \}\)\s*\.limit\(50\)/);
  // consultations: already cut to the instant window; latest first
  assert.match(src, /\.lt\("scheduled_at", toIso\)\s*\.order\("scheduled_at", \{ ascending: false \}\)\s*\.limit\(50\)/);
  // no read is limited without an order
  assert.equal((src.match(/\.limit\(50\)/g) ?? []).length, 2);
});

test("q357: POST and PATCH /api/v1/lawyer/hearings check the slot before writing, warn-then-confirm", () => {
  const post = read("../hearings/route.ts");
  const guard = post.indexOf("hearingOverlapRefusal(supabase");
  const insert = post.search(/\.from\("hearings"\)\s*\.insert\(/);
  assert.ok(guard > 0 && insert > guard, "POST: guard before the insert");
  assert.match(post, /confirmOverlap: confirmOverlap === true/);
  assert.match(post, /typeToKind\(type as UiHearingType\) === DEADLINE_HEARING_KIND \? null/);
  const patch = read("../hearings/[id]/route.ts");
  const pGuard = patch.indexOf("hearingOverlapRefusal(supabase");
  const update = patch.search(/\.from\("hearings"\)\s*\.update\(/);
  assert.ok(pGuard > 0 && update > pGuard, "PATCH: guard before the update");
  assert.match(patch, /excludeHearingId: current\.id/);
  assert.match(patch, /nextStatus === "scheduled" && slotChanged && nextKind !== DEADLINE_HEARING_KIND/);
});

test("q357: the hearing screens tell the overlap 409 apart by code and offer «حفظ رغم التعارض»", () => {
  // review I2: one client helper, the code a parameter
  const api = read("../../../../../lib/services/api.ts");
  assert.match(api, /response\.status === 409 && errorBody\?\.code === overlapCode/);
  const svc = read("../../../../../lib/services/lawyerHearingsService.ts");
  assert.match(svc, /mutateWithOverlapCode<T>\(url, method, body, "hearing_overlap"/);
  const consult = read("../../../../../lib/services/lawyerConsultationsService.ts");
  assert.match(consult, /mutateWithOverlapCode<T>\(url, method, body, "consultation_overlap"/);
  for (const rel of [
    "../../../../dashboard/lawyer/_components/AddHearingModal.tsx",
    "../../../../dashboard/lawyer/hearings/_HearingActionDialog.tsx",
  ]) {
    const src = read(rel);
    assert.match(src, /instanceof HearingOverlapError/, rel);
    assert.match(src, /حفظ رغم التعارض/, rel);
    assert.match(src, /confirmOverlap/, rel);
  }
});

// ── l26 task 14 (owner 2026-12-04): booking from a lawyer's shared profile link ──
// The decision itself is tested with fakes in src/lib/services/profileBooking.test.ts;
// these read the route, so the wiring cannot drift from it.

test("l26: POST /api/v1/service-requests checks `lawyer=<id>` on the server BEFORE the insert, and refuses with its status", () => {
  const src = read("../../service-requests/route.ts").replace(/\r\n/g, "\n");
  const check = src.indexOf("profileBookingRefusal(");
  const insert = src.search(/\.from\("service_requests"\)\s*\.insert\(/);
  assert.ok(check > 0, "the eligibility check is not called");
  assert.ok(insert > check, "the eligibility check must run before anything is written");
  // only when the body asks for a lawyer; the service client reads the lawyer row
  assert.match(src, /const profileLawyer = profileBookingLawyer\(requestData\);/);
  assert.match(src, /if \(profileLawyer\.requested\) \{\s*bookingAdmin = await createServiceClient\(\);\s*const refusal = await profileBookingRefusal\(bookingAdmin, \{\s*lawyer: profileLawyer\.lawyer,\s*requestType: shape\.value\.type,\s*\}\);\s*if \(refusal\) return NextResponse\.json\(\{ error: refusal\.error \}, \{ status: refusal\.status \}\);/);
  // the 422 sentence is the brief's, character for character
  assert.match(read("../../../../../lib/services/profileBooking.ts"), /export const PROFILE_BOOKING_REFUSED_AR = "هذا المحامي لا يستقبل طلبات حالياً";/);
  assert.match(read("../../../../../lib/services/profileBooking.ts"), /status: 422, error: PROFILE_BOOKING_REFUSED_AR/);
});

test("l26: the existing request flow is unchanged — the session insert still assigns nobody but the caller", () => {
  const src = read("../../service-requests/route.ts");
  assert.match(src, /assigned_to: \(requestData\.assignedTo \?\? requestData\.assigned_to \?\? null\) === user\.id \? user\.id : null,/);
  // the insert itself is still the session's (RLS + the N16 guard apply to it)
  assert.match(src, /const \{ data: serviceRequest, error: reqError \} = await supabase\s*\.from\("service_requests"\)\s*\.insert\(/);
  // the session insert never carries the profile lawyer (the N16 guard would
  // refuse it; the service client assigns him after the check instead)
  assert.doesNotMatch(src, /assigned_to: profileLawyer|assigned_to: requestData\.lawyer/);
});

test("l26: after the insert the SERVICE client assigns the request to the lawyer, the reply carries it, and the admins are told", () => {
  const src = read("../../service-requests/route.ts").replace(/\r\n/g, "\n");
  const insert = src.search(/\.from\("service_requests"\)\s*\.insert\(/);
  const assign = src.indexOf("assignProfileBooking(");
  const notify = src.indexOf("notifyAdminsOfProfileBooking(");
  const event = src.indexOf("await recordEvent({");
  const dispatch = src.indexOf("await dispatchToN8n(");
  const summary = src.indexOf("if (serviceRequest.assigned_to == null) {");
  assert.ok(assign > insert, "assigned after the request row exists");
  assert.ok(notify > assign, "the admins are told after the assignment");
  // the assigned row replaces the inserted one before the event, the n8n push,
  // the open-market summary and the reply — so the reply's assignedTo is the
  // lawyer and no market summary is written for it
  assert.ok(event > assign && dispatch > assign && summary > assign);
  assert.match(src, /if \(profileLawyer\.requested && bookingAdmin\) \{\s*const assigned = await assignProfileBooking\(bookingAdmin, \{\s*requestId: serviceRequest\.id as string,\s*lawyerId: profileLawyer\.lawyer as string,\s*requesterId: user\.id,/);
  // l27 (q٦٩): the block also hands the lawyer's own notice to after()
  assert.match(src, /if \(assigned\) \{\s*Object\.assign\(serviceRequest, assigned\);/);
  assert.match(src, /notifyAdminsOfProfileBooking\(bookingAdmin, profileBookingAdminNotice\(serviceRequest\.id as string, assigned !== null\)\)/);
  // the module calls the existing admin-bell RPC, as the other server callers do
  assert.match(read("../../../../../lib/services/profileBooking.ts"), /admin\.rpc\("library_monitor_notify_admins", \{ p_title: notice\.title, p_body: notice\.body, p_href: notice\.href \}\)/);
});

test("l26: assigned_to is the field the lawyer's consultations list reads (trigger → consultations.lawyer_user_id → RLS → GET)", () => {
  // 1. the phase-3 trigger carries service_requests.assigned_to into the working record
  const phase3 = read("../../../../../../supabase/migrations/20260905_phase3_consultations_and_contracts.sql").replace(/\r\n/g, "\n");
  assert.match(phase3, /set lawyer_user_id = coalesce\(new\.assigned_to, c\.lawyer_user_id\)/);
  assert.match(phase3, /after update of assigned_to, status, firm_id on public\.service_requests/);
  // 2. RLS lets the lawyer read the consultation whose lawyer_user_id is his
  assert.match(phase3, /create policy "consultations select" on public\.consultations for select\s*using \(requester_user_id = auth\.uid\(\) or public\.can_access_case_row\(lawyer_user_id, firm_id\)\);/);
  // 3. the lawyer's list reads that table with his session
  const get = read("./route.ts");
  assert.match(get, /supabase\.from\("consultations"\)\.select\(CONSULTATION_SELECT/);
  assert.match(read("../../../../../lib/services/lawyerConsultationsService.ts"), /const BASE = "\/api\/v1\/lawyer\/consultations";/);
  assert.match(read("../../../../dashboard/lawyer/consultations/page.tsx"), /getLawyerConsultations\(\{ status: "all", limit: 200 \}\)/);
  // 4. the Docker proof of the whole chain, run as the real roles
  const rls = read("../../../../../../supabase/tests/rls/l26_profile_booking.test.sql");
  for (const t of ["T1 PASS", "T2 PASS", "T3 PASS", "T4 PASS"]) assert.ok(rls.includes(t), t);
  assert.match(rls, /set role service_role;/);
});
