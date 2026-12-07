/**
 * freeMemo.test.ts — batch l21 «memo» (owner v4.5, 1 Dec 2026: file 03
 * §2–§6, TC-10..TC-13, TC-29 for the memo's own copy). The code half; the SQL
 * half is supabase/tests/rls/l21_free_memo.test.sql (Docker).
 *
 * Negative controls (each was run and FAILED as expected, see the report):
 *   - freeMemoPopupDue: the snooze 48 h → 24 h                 → "TC-12 popup" fails;
 *   - day3Due: `c.optedIn &&` removed                          → "TC-23 day-3 WhatsApp" fails;
 *   - ORDER_STATUS_AR.pending_manual_fulfillment «يدوي»        → "TC-29 no internal terms" fails.
 * l21 fixer (each run and FAILED as expected before the fix was kept):
 *   - FREE_MEMO_AUTO_PATH_BUILT = true                          → "M3: the switch alone never charges" fails;
 *   - the free-memo early 409 removed from the PATCH route      → "H1: the requester cannot cancel" fails;
 *   - `|| c.offersStopped === true` removed from day3Due        → "opt-out: «إيقاف العروض»" fails;
 *   - FREE_MEMO_DAY3_PATH back to "lib30-day3-free-memo"        → "TC-23 day-3 WhatsApp: inert…" fails (M1 contract);
 *   - «rejoinder» put back into FREE_MEMO_KIND_LABELS_AR         → "the owner's seven kinds" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/membership/freeMemo.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as FM from "./freeMemo.ts";
import {
  FREE_MEMO_HREF,
  FREE_MEMO_KINDS,
  freeMemoPopupDue,
  freeMemoReplyFromAnswer,
  freeMemoTitle,
  freeMemoView,
  memoUsageFilter,
  memoUsageLines,
  parseFreeMemoView,
  parseMemoUsageRows,
  whatsappHref,
  type MemoPerson,
  type MemoUsageRow,
} from "./freeMemo.ts";
import { day3Due, day3Payload, dispatchFreeMemoDay3, saudiMobile, type Day3Candidate } from "../n8n/freeMemoDay3.ts";
import { ORDER_STATUS_AR } from "../services/serviceOrders.ts";
import { cancelBoxShown } from "../../app/dashboard/admin/service-orders/_components/pendingOrderCancel.ts";
import { ADMIN_PAGE_ACTION } from "../auth/adminNavAccess.ts";
import { libraryTrialReplyFromAnswer } from "../library/libraryTrialCore.ts";
import { parseTrialActivation, trialActivationDoneAr, TRIAL_FREE_MEMO_LINE_AR } from "../payments/checkoutView.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const DAY = 86_400_000;
const NOW = new Date("2026-12-10T09:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const ahead = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();
const ID = "11111111-1111-4111-8111-111111111111";

// ── TC-10 / TC-11: the request's answer ─────────────────────────────────────

test("TC-10/11 reply: ok → 201 with the order page; a replay → 200; unexpected → 503", () => {
  const ok = freeMemoReplyFromAnswer({ ok: true, replayed: false, request_id: ID, kind: "appeal" });
  assert.equal(ok.status, 201);
  assert.deepEqual((ok.body as { data: unknown }).data, { id: ID, kind: "appeal", href: `/ai/orders/${ID}`, replayed: false });
  assert.equal(freeMemoReplyFromAnswer({ ok: true, replayed: true, request_id: ID, kind: "claim" }).status, 200);
  assert.equal(freeMemoReplyFromAnswer({ ok: true, request_id: "x", kind: "claim" }).status, 503);
  assert.equal(freeMemoReplyFromAnswer({ ok: true, request_id: ID, kind: "arbitration" }).status, 503);
  assert.equal(freeMemoReplyFromAnswer(null).status, 503);
  assert.equal(freeMemoReplyFromAnswer({ ok: false, error: "whatever" }).status, 503);
});

test("TC-10/11 reply: each refusal has its own code and Arabic sentence", () => {
  const code = (a: unknown) => (freeMemoReplyFromAnswer(a).body as { code: string }).code;
  assert.equal(code({ ok: false, error: "no_credit", reason: "none" }), "free_memo_none");
  assert.equal(code({ ok: false, error: "no_credit", reason: "used" }), "free_memo_used");
  assert.equal(code({ ok: false, error: "no_credit", reason: "expired" }), "free_memo_expired");
  assert.equal(code({ ok: false, error: "invalid_kind" }), "free_memo_kind");
  assert.equal(code({ ok: false, error: "not_advocate_lawyer" }), "free_memo_article18");
  assert.equal(code({ ok: false, error: "licence_not_verified" }), "free_memo_licence");
  assert.equal(freeMemoReplyFromAnswer({ ok: false, error: "licence_not_verified" }).status, 403);
});

test("M3: the switch alone never charges — this build has no automatic path, so the free memo stays the team's request", () => {
  assert.equal(FM.FREE_MEMO_AUTO_PATH_BUILT, false);
  // an auto_mode answer (only the sayegh stage D SQL gives it) never sends the page to a paid run
  const r = freeMemoReplyFromAnswer({ ok: false, error: "auto_mode" });
  assert.equal(r.status, 503);
  assert.notEqual((r.body as { code: string }).code, "free_memo_auto_mode");
  // the GET's view is «manual» even with sayegh_v2_enabled on
  const c1 = { id: "c1", total: 1, remaining: 1, ends_at: "2099-01-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z" };
  assert.equal(freeMemoView({ credit: c1, uses: [], nudge: null, autoMode: true, now: new Date("2026-12-05T00:00:00Z") }).mode, "manual");
  // the page keeps the team path: freeMemoActive does not depend on the switch while the path is not built
  const page = strip(read("app/ai/draft/page.tsx"));
  assert.match(page, /const freeMemoActive = freeMemoParam && freeMemo\?\.state === "available"\s*&& \(!FREE_MEMO_AUTO_PATH_BUILT \|\| /);
  assert.ok(page.includes('if (FREE_MEMO_AUTO_PATH_BUILT && code === "free_memo_auto_mode") setFreeMemoAuto(true);'));
  // the SQL goes automatic only with the stage D credit run (a body that names the seat-less credit)
  const sql = read("../supabase/migrations/20261220_20_lawyer30_free_memo.sql");
  assert.match(sql, /p\.proname = 'ai_start_run_with_credit'\s+and pg_catalog\.strpos\(p\.prosrc, 'lawyer30_offer_v4'\) > 0/);
});

test("the owner's seven kinds («الأنواع السبعة», file 03 §2) — one list for the memo flow, the landing, the popup and the admin screen", () => {
  assert.deepEqual([...FREE_MEMO_KINDS], ["claim", "reply", "supplementary", "closing", "appeal", "cassation", "petition"]);
  assert.deepEqual(Object.values(FM.FREE_MEMO_KIND_LABELS_AR),
    ["صحيفة دعوى", "مذكرة جوابية/رد", "مذكرة تكميلية", "مذكرة ختامية", "استئناف", "نقض", "التماس إعادة نظر"]);
  assert.equal(FM.isFreeMemoKind("rejoinder"), false, "التعقيب is not a free-memo kind");
  // the SQL lists the same seven, and not the rejoinder
  const sql = read("../supabase/migrations/20261220_20_lawyer30_free_memo.sql");
  const kindsLine = sql.split("\n").find((l) => l.includes("v_kinds   constant text[]")) ?? "";
  for (const k of FREE_MEMO_KINDS) assert.ok(kindsLine.includes(`'${k}'`), k);
  assert.ok(!kindsLine.includes("'rejoinder'"));
  assert.equal(freeMemoTitle("appeal", "تجاري"), "استئناف — تجاري");
  assert.equal(freeMemoTitle("claim", "  "), "صحيفة دعوى — عام");
  assert.equal(FM.memoKindLabel("reply"), "مذكرة جوابية/رد");
  assert.ok(FM.FREE_MEMO_KIND_AR.includes("الأنواع السبعة") && !FM.FREE_MEMO_KIND_AR.includes("تعقيب"));
  // the landing pages read this list (no second copy)
  const offer = read("lib/campaigns/lawsOfferV4.ts");
  assert.ok(offer.includes('from "../membership/freeMemo.ts"'));
  assert.ok(!/label: "صحيفة دعوى"/.test(offer), "the landing has no list of its own");
});

test("H1: the requester cannot cancel a free memo — the route refuses before the database, the button is hidden, the lock's error maps to 409", () => {
  assert.equal(FM.isFreeMemoRequest({ free_memo: true }), true);
  assert.equal(FM.isFreeMemoRequest({ free_memo: "true" }), false);
  assert.equal(FM.isFreeMemoRequest(null), false);
  const route = strip(read("app/api/v1/service-requests/[id]/route.ts"));
  const branch = route.indexOf('if (receiver === "ai_workspace") {');
  const early = route.indexOf("if (isFreeMemoRequest(existing.metadata)) {");
  const permitted = route.indexOf("permitted =", branch);
  assert.ok(branch > 0 && early > branch && early < permitted, "refused inside the ai_workspace branch, before `permitted`");
  assert.ok(route.includes('if (error.message === "free_memo_status_locked") {'));
  const actions = strip(read("app/ai/orders/[id]/_components/OrderActions.tsx"));
  assert.ok(actions.includes("|| isFreeMemoRequest(order.metadata)) return null;"));
  // the database lock itself (Docker T10)
  const sql = read("../supabase/migrations/20261220_20_lawyer30_free_memo.sql");
  assert.match(sql, /create trigger trg_01_service_requests_free_memo_lock\s+before insert or update on public\.service_requests/);
  assert.match(sql, /create or replace function public\.guard_free_memo_request_status\(\)\s+returns trigger\s+language plpgsql\s+security invoker/);
});

// ── the lawyer's standing ───────────────────────────────────────────────────

const credit = (over: Partial<FM.FreeMemoCreditRow> = {}): FM.FreeMemoCreditRow => ({
  id: "c1", total: 1, remaining: 1, ends_at: ahead(25), created_at: ago(5), ...over,
});

test("view: available / requested / used / expired / none", () => {
  const v = (c: FM.FreeMemoCreditRow | null, uses: FM.FreeMemoUseRow[] = []) =>
    freeMemoView({ credit: c, uses, nudge: null, autoMode: false, now: NOW });
  assert.equal(v(null).state, "none");
  assert.equal(v(credit()).state, "available");
  const used = v(credit({ remaining: 0 }), [{ request_id: ID, kind: "claim", used_at: ago(1), restored_at: null }]);
  assert.equal(used.state, "requested");
  assert.equal(used.requestHref, `/ai/orders/${ID}`);
  assert.equal(v(credit({ remaining: 0 }), [{ request_id: ID, kind: "claim", used_at: ago(2), restored_at: ago(1) }]).state, "used");
  assert.equal(v(credit({ ends_at: ago(1) })).state, "expired");
  assert.equal(freeMemoView({ credit: credit(), uses: [], nudge: null, autoMode: true, now: NOW }).mode, "manual", "no automatic path in this build");
  assert.deepEqual(parseFreeMemoView({ state: "available", mode: "x", endsAt: 3, requestHref: "https://evil", popupDue: true }),
    { state: "available", mode: "manual", endsAt: null, requestHref: null, popupDue: true });
  assert.equal(parseFreeMemoView({ state: "bogus" }), null);
});

// ── TC-12: the day-3 popup ──────────────────────────────────────────────────

test("TC-12 popup: days 3–14, unused, no request; 48 h after «لاحقاً»; never after «لا تذكرني»", () => {
  const due = (c: Partial<FM.FreeMemoCreditRow>, nudge: FM.FreeMemoNudgeRow | null = null, openRequest = false) =>
    freeMemoPopupDue({ credit: credit(c), openRequest, nudge, now: NOW });
  assert.equal(due({ created_at: ago(1) }), false, "day 2 is too early");
  assert.equal(due({ created_at: ago(2) }), true, "day 3 starts 48 h after the credit");
  assert.equal(due({ created_at: ago(13.9) }), true, "day 14");
  assert.equal(due({ created_at: ago(14) }), false, "after day 14");
  assert.equal(due({ remaining: 0 }), false, "used");
  assert.equal(due({}, null, true), false, "a request exists");
  assert.equal(due({ ends_at: ago(0.01) }), false, "ended");
  assert.equal(due({}, { popup_dismissed_at: ago(1), popup_never_at: null }), false, "24 h after «لاحقاً»");
  assert.equal(due({}, { popup_dismissed_at: ago(1.99), popup_never_at: null }), false, "47.8 h after «لاحقاً»");
  assert.equal(due({}, { popup_dismissed_at: ago(2), popup_never_at: null }), true, "48 h after «لاحقاً»");
  assert.equal(due({}, { popup_dismissed_at: null, popup_never_at: ago(5) }), false, "«لا تذكرني»");
  assert.equal(freeMemoPopupDue({ credit: null, openRequest: false, nudge: null, now: NOW }), false);
  // l21 fixer: the seven kinds' own range (claim 200 … petition 1,500), as the landing says
  assert.equal(FM.freeMemoRangeAr(), "٢٠٠–١٬٥٠٠");
  assert.ok(FM.freeMemoPopupCopy(ahead(3), NOW).body.includes("بقيمة ٢٠٠–١٬٥٠٠ ر.س"));
});



test("TC-12 popup: mounted in the lawyer app, links to the free-memo CTA, records both buttons", () => {
  const layout = strip(read("app/dashboard/lawyer/layout.tsx"));
  assert.ok(layout.includes("<Day3FreeMemoPopup />"));
  const popup = strip(read("components/membership/Day3FreeMemoPopup.tsx"));
  assert.ok(popup.includes("href={FREE_MEMO_HREF}"));
  assert.ok(popup.includes('close("later")') && popup.includes('close("never")'));
  assert.equal(FREE_MEMO_HREF, "/ai/draft?use=free-memo");
});

// ── TC-23: the day-3 WhatsApp ───────────────────────────────────────────────

const cand = (over: Partial<Day3Candidate> = {}): Day3Candidate => ({
  creditId: "c1", userId: "u1", createdAt: ago(3), endsAt: ahead(20), remaining: 1,
  whatsappDay3At: null, popupNeverAt: null, optedIn: true, phone: "+966501234567", name: "محمد أحمد", ...over,
});

test("TC-23 day-3 WhatsApp: opt-in only, once, day 3–14, unused, a Saudi mobile", () => {
  assert.equal(day3Due(cand(), NOW), true);
  assert.equal(day3Due(cand({ optedIn: false }), NOW), false, "no opt-in, no message");
  assert.equal(day3Due(cand({ whatsappDay3At: ago(1) }), NOW), false, "once");
  assert.equal(day3Due(cand({ createdAt: ago(1) }), NOW), false, "too early");
  assert.equal(day3Due(cand({ remaining: 0 }), NOW), false, "used");
  assert.equal(day3Due(cand({ popupNeverAt: ago(1) }), NOW), false, "«لا تذكرني»");
  assert.equal(day3Due(cand({ phone: "0501234567" }), NOW), false, "not E.164");
  assert.equal(saudiMobile("+966 50 123 4567"), "+966501234567");
  // M1 (l21 fixer): the owner's file 02 contract — user_id, name_two_part, phone, days_left, cta_url
  const p = day3Payload(cand({ name: "محمد أحمد العتيبي" }), "https://nezamy.sa/", NOW);
  assert.deepEqual(p, {
    template: "nezamy_lib30_day3_free_memo_v1",
    user_id: "u1",
    name_two_part: "محمد أحمد",
    phone: "+966501234567",
    days_left: 20,
    cta_url: "https://nezamy.sa/ai/draft?use=free-memo",
  });
});

test("TC-23 day-3 WhatsApp: inert without N8N_WEBHOOK_BASE_URL; the secret header when set; never throws", async () => {
  let called = 0;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    called += 1;
    assert.equal(url, "https://n8n.example/webhook/nzamy-ops/lawyer30-day3-reminder", "M1 contract: the owner's path");
    assert.equal((init.headers as Record<string, string>)["X-Webhook-Secret"], "s3");
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const payload = day3Payload(cand(), "https://nezamy.sa", NOW)!;
  const doc = read("../docs/security/n8n-keys-and-contracts.md");
  assert.ok(doc.includes("`nzamy-ops/lawyer30-day3-reminder`") && doc.includes("`user_id`, `name_two_part`, `phone`, `days_left`, `cta_url`"));
  assert.deepEqual(await dispatchFreeMemoDay3(payload, {}, fakeFetch), { delivered: false, configured: false });
  assert.equal(called, 0);
  assert.deepEqual(await dispatchFreeMemoDay3(payload, { N8N_WEBHOOK_BASE_URL: "https://n8n.example/webhook/", N8N_WEBHOOK_SECRET: "s3" }, fakeFetch),
    { delivered: true, configured: true });
  const boom = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
  assert.deepEqual(await dispatchFreeMemoDay3(payload, { N8N_WEBHOOK_BASE_URL: "https://n8n.example" }, boom), { delivered: false, configured: true });
  const cron = strip(read("app/api/v1/cron/free-memo-day3/route.ts"));
  assert.ok(cron.indexOf("cronSecretMatches(") < cron.indexOf("createServiceClient()"), "the secret is checked before any read");
  assert.ok(cron.includes('.is("whatsapp_day3_at", null)'), "claimed only while unclaimed");
  assert.ok(cron.includes('settings.set(r.user_id, r.whatsapp_notifications === true)'), "a missing settings row is not an opt-in");
});

// ── TC-13: the admin memo-usage screen ──────────────────────────────────────

const rows: MemoUsageRow[] = [
  { row_type: "credit", user_id: "u1", source: "lawyer30", path: null, kind: null, status: null, requested_at: ago(5), delivered_at: null, request_id: null, run_id: null, credit_id: "c1", credit_total: 1, credit_remaining: 1, credit_ends_at: ahead(25) },
  { row_type: "credit", user_id: "u2", source: "lawyer30", path: null, kind: null, status: null, requested_at: ago(9), delivered_at: null, request_id: null, run_id: null, credit_id: "c2", credit_total: 1, credit_remaining: 0, credit_ends_at: ahead(20) },
  { row_type: "use", user_id: "u2", source: "lawyer30", path: "manual", kind: "appeal", status: "completed", requested_at: ago(8), delivered_at: ago(6), request_id: ID, run_id: null, credit_id: "c2", credit_total: null, credit_remaining: null, credit_ends_at: null },
  { row_type: "credit", user_id: "u3", source: "founder", path: null, kind: null, status: null, requested_at: ago(30), delivered_at: null, request_id: null, run_id: null, credit_id: "c3", credit_total: 6, credit_remaining: 5, credit_ends_at: ahead(300) },
  { row_type: "use", user_id: "u3", source: "founder", path: "auto", kind: "claim", status: "succeeded", requested_at: ago(3), delivered_at: ago(3), request_id: null, run_id: "r1", credit_id: "c3", credit_total: null, credit_remaining: null, credit_ends_at: null },
  { row_type: "single", user_id: "u4", source: "single", path: "manual", kind: "case", status: "in_review", requested_at: ago(1), delivered_at: null, request_id: "s1", run_id: null, credit_id: null, credit_total: null, credit_remaining: null, credit_ends_at: null },
];
const people = new Map<string, MemoPerson>([
  ["u1", { name: "أ", email: "a@example.invalid", phone: "+966500000001", licence: "L1", isFounder: false }],
  ["u3", { name: "ج", email: null, phone: null, licence: "L3", isFounder: true }],
]);

test("TC-13 admin: one line per use (with used / remaining), one per unused credit, contact + WhatsApp link", () => {
  const lines = memoUsageLines(rows, people);
  assert.equal(lines.length, 4);
  const waiting = lines.find((l) => l.userId === "u1")!;
  assert.equal(waiting.status, "not_requested");
  assert.equal(waiting.whatsappHref, "https://wa.me/966500000001");
  assert.equal(waiting.licence, "L1");
  const u2 = lines.find((l) => l.userId === "u2")!;
  assert.deepEqual([u2.used, u2.remaining, u2.path, u2.kind], [1, 0, "manual", "appeal"]);
  assert.equal(lines.find((l) => l.userId === "u3")!.standing, "founder");
  assert.equal(whatsappHref("0500000001"), null);
});

test("TC-13 admin: the owner's quick filters", () => {
  const lines = memoUsageLines(rows, people);
  assert.deepEqual(memoUsageFilter(lines, "lawyer30_waiting", NOW).map((l) => l.userId), ["u1"]);
  assert.deepEqual(memoUsageFilter(lines, "lawyer30_delivered", NOW).map((l) => l.userId), ["u2"]);
  assert.deepEqual(memoUsageFilter(lines, "manual", NOW).map((l) => l.userId).sort(), ["u2", "u4"]);
  assert.deepEqual(memoUsageFilter(lines, "auto", NOW).map((l) => l.userId), ["u3"]);
  assert.equal(memoUsageFilter(lines, "all", NOW).length, 4);
  assert.equal(parseMemoUsageRows("x"), null);
  assert.equal(parseMemoUsageRows([{ row_type: "credit", user_id: "u", source: "bogus" }])!.length, 0);
});

test("TC-13 admin: orders.manage before the SQL, never cached; the page is classified orders.manage", () => {
  const route = strip(read("app/api/v1/admin/memo-usage/route.ts"));
  const gate = route.indexOf('await requireStaff("orders.manage")');
  assert.ok(gate > -1 && gate < route.indexOf(".rpc("), "the staff gate runs before the first query");
  assert.ok(route.includes('"Cache-Control": "private, no-store"'));
  for (const w of [".insert(", ".update(", ".delete(", ".upsert("]) assert.equal(route.includes(w), false, w);
  assert.equal(ADMIN_PAGE_ACTION["/dashboard/admin/memo-usage"], "orders.manage");
});

// ── the request route ───────────────────────────────────────────────────────

test("POST /api/v1/ai/free-memo: the wizard's intake guard, then ONE SQL call; private, no-store", () => {
  const route = strip(read("app/api/v1/ai/free-memo/route.ts"));
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf("checkOrderIntake(metadata)") < post.indexOf('rpc("free_memo_request_create"'));
  assert.ok(post.indexOf("draftKindFromMemo(") < post.indexOf('rpc("free_memo_request_create"'));
  assert.equal(countOf(post, ".rpc("), 1);
  assert.ok(post.includes('.eq("owner_user_id", user.id)') && post.includes('.is("request_id", null)'), "files bound owner-only, unbound-only");
  assert.ok(route.includes('"Cache-Control": "private, no-store"'));
  assert.equal(post.includes('from("membership_credits").update') || post.includes('from("service_requests").insert'), false,
    "the credit and the request are written by the SQL only");
});

function countOf(s: string, needle: string): number {
  return s.split(needle).length - 1;
}

// ── TC-29: no internal terms in the memo's customer copy ────────────────────

test("TC-29 no internal terms in the free memo's customer copy", () => {
  const banned = ["يدوي", "المراجعة التشغيلية", "الصائغ v2", "lib-m1", "partner_ops", "n8n", "Gemini", "Email OTP", "pending_manual_fulfillment"];
  const customer = [
    FM.FREE_MEMO_TITLE_AR, FM.FREE_MEMO_METHOD_AR, FM.FREE_MEMO_BANNER_AR, FM.FREE_MEMO_SUBMIT_AR, FM.FREE_MEMO_SENT_AR,
    FM.FREE_MEMO_NONE_AR, FM.FREE_MEMO_USED_AR, FM.FREE_MEMO_EXPIRED_AR, FM.FREE_MEMO_KIND_AR, FM.FREE_MEMO_ARTICLE18_AR,
    FM.FREE_MEMO_UNAVAILABLE_AR, FM.FREE_MEMO_AUTO_AR, FM.FREE_MEMO_STATUS_LABEL_AR,
    ORDER_STATUS_AR.pending_manual_fulfillment.label, TRIAL_FREE_MEMO_LINE_AR,
    ...Object.values(FM.freeMemoPopupCopy(ahead(3), NOW)),
  ];
  for (const text of customer) for (const b of banned) assert.equal(text.includes(b), false, `«${b}» in «${text}»`);
  // the order page's own sentence for the new status
  const orderPage = read("app/ai/orders/[id]/page.tsx");
  const block = orderPage.slice(orderPage.indexOf('order.status === "pending_manual_fulfillment"'), orderPage.indexOf('order.status === "pending_assignment" || order.status === "assigned"'));
  assert.ok(block.includes("الصائغ القانوني"));
  for (const b of ["يدوي", "المراجعة التشغيلية"]) assert.equal(block.includes(b), false, b);
});

// ── the new status in the admin queue ───────────────────────────────────────

test("the team can claim and cancel a free memo request in «طلبات الخدمات»", () => {
  assert.equal(cancelBoxShown("pending_manual_fulfillment"), true);
  const page = read("app/dashboard/admin/service-orders/page.tsx");
  assert.ok(page.includes('{ key: "pending_manual_fulfillment"'));
  assert.ok(page.includes('o.status === "pending_assignment" || o.status === "pending_manual_fulfillment"'));
});

// ── the LAWYER30 redemption carries the memo to the checkout ────────────────

test("LAWYER30 activation: free_memo → «وأُضيفت إلى حسابك مذكرة…»; absent → no line", () => {
  const answer = {
    ok: true, redemption_id: "22222222-2222-4222-8222-222222222222", starts_at: ago(0), ends_at: ahead(30), trial_days: 30,
    free_questions_left: 10, fallback_points: 0, campaign: "library_30d_launch_v3", coupon_code: "LAWYER30", plan_ref: "lib-m1",
  };
  const withMemo = libraryTrialReplyFromAnswer({ ...answer, free_memo: true }, { userType: "lawyer", labelAr: "شهر المكتبة", listNet: 119900 });
  assert.equal(withMemo.status, 201);
  const done = parseTrialActivation(withMemo.body)!;
  assert.equal(done.freeMemo, true);
  assert.ok(trialActivationDoneAr(done).includes(TRIAL_FREE_MEMO_LINE_AR));
  const founder = libraryTrialReplyFromAnswer({ ...answer, free_memo: false, free_memo_reason: "founder" }, { userType: "lawyer", labelAr: "شهر المكتبة", listNet: 119900 });
  assert.equal(trialActivationDoneAr(parseTrialActivation(founder.body)!).includes(TRIAL_FREE_MEMO_LINE_AR), false);
});

test("opt-out: «إيقاف العروض» (the LAWYER30 redemption's followups_stopped_at) stops the popup and the day-3 WhatsApp", () => {
  assert.equal(freeMemoPopupDue({ credit: credit(), openRequest: false, nudge: null, now: NOW, offersStopped: true }), false);
  assert.equal(freeMemoView({ credit: credit(), uses: [], nudge: null, autoMode: false, now: NOW, offersStopped: true }).popupDue, false);
  assert.equal(freeMemoView({ credit: credit(), uses: [], nudge: null, autoMode: false, now: NOW }).popupDue, true);
  assert.equal(day3Due(cand({ offersStopped: true }), NOW), false);
  const get = strip(read("app/api/v1/ai/free-memo/route.ts"));
  assert.ok(get.includes("const offersStopped = stopped.error ? true"), "an unreadable opt-out shows no popup");
  const cron = strip(read("app/api/v1/cron/free-memo-day3/route.ts"));
  assert.ok(cron.includes("offersStopped: stopped.has(r.user_id)"));
});

// l28 fix round 1 (review M4): a PAYER (the memo credit came with a paid
// /laws-offer order, so he has no LAWYER30 redemption) gets neither the day-3
// popup nor the day-3 WhatsApp — both speak of LAWYER30 and no paid-stage
// template exists yet. His memo itself (state, page, request) is untouched.
test("l28 M4: a payer (memo credit, no LAWYER30 redemption) gets no day-3 popup and no day-3 WhatsApp", () => {
  assert.equal(freeMemoPopupDue({ credit: credit(), openRequest: false, nudge: null, now: NOW, payer: true }), false);
  assert.equal(freeMemoPopupDue({ credit: credit(), openRequest: false, nudge: null, now: NOW, payer: false }), true);
  const view = freeMemoView({ credit: credit(), uses: [], nudge: null, autoMode: false, now: NOW, payer: true });
  assert.equal(view.popupDue, false);
  assert.equal(view.state, "available", "the payer's memo itself stays available");
  assert.equal(freeMemoView({ credit: credit(), uses: [], nudge: null, autoMode: false, now: NOW, payer: false }).popupDue, true);
  assert.equal(day3Due(cand({ payer: true }), NOW), false);
  assert.equal(day3Due(cand({ payer: false }), NOW), true);

  // the GET route: every redemption of his is read once; an unreadable list
  // counts as both «stopped» and «payer» (fail closed: no popup on a guess)
  const get = strip(read("app/api/v1/ai/free-memo/route.ts"));
  assert.ok(get.includes('.from("library_trial_coupon_redemptions").select("id, followups_stopped_at").eq("user_id", user.id)'));
  assert.ok(get.includes("const offersStopped = stopped.error ? true : redemptions.some((r) => r.followups_stopped_at !== null)"));
  assert.ok(get.includes("const payer = stopped.error ? true : redemptions.length === 0"));
  assert.ok(/freeMemoView\(\{[\s\S]*?offersStopped,[\s\S]*?payer,[\s\S]*?\}\)/.test(get), "the view gets the payer flag");

  // the cron: every redemption in the slice; a credit with none is a payer's
  const cron = strip(read("app/api/v1/cron/free-memo-day3/route.ts"));
  assert.ok(cron.includes('admin.from("library_trial_coupon_redemptions").select("user_id, followups_stopped_at").in("user_id", slice)'));
  assert.ok(cron.includes("redeemed.add(r.user_id)") && cron.includes("if (r.followups_stopped_at !== null) stopped.add(r.user_id)"));
  assert.ok(cron.includes("payer: !redeemed.has(r.user_id)"));
  assert.ok(!cron.includes('.not("followups_stopped_at", "is", null)'), "the cron reads every redemption, not only the stopped ones");
});
