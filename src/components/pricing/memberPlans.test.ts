/**
 * Release 30, track F — OWN16-12 (owner v9, 16 Dec 2026): after sign-in the
 * plans screen shows «باقتك الحالية» first (what, until when — the server's
 * own subscription rows), then the upgrades and the fitting top-ups; the
 * lower plans wait behind «عرض الكل». No plan → the normal list. A failed
 * read never claims «no plan»: the full list, with a quiet note.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/pricing/memberPlans.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { billingDateAr } from "../../lib/payments/billingView.ts";
import {
  MEMBER_PLAN_READ_FAILED_AR,
  bundleOrderToRead,
  heldPlansFromRows,
  memberBlockLines,
  memberCardMark,
  memberLibraryFromRows,
  memberPlanFromRows,
  memberPlanLines,
  sectionCoveredLineAr,
  splitMemberPlans,
  withBundleOrder,
  withPaidPlanOrder,
  type MemberPlanRead,
  type MemberView,
} from "./memberPlans.ts";

const NOW = Date.parse("2026-12-18T09:00:00Z");
const DAY = 86_400_000;
const row = (plan_id: string, tier: string, endMs: number | null, billing_cycle = "yearly", metadata: unknown = null) => ({
  plan_id,
  tier,
  billing_cycle,
  status: "active",
  current_period_end: endMs === null ? null : new Date(endMs).toISOString(),
  metadata,
});

test("the read: an error or a broken body is «failed» — never «none»", () => {
  assert.deepEqual(memberPlanFromRows({ data: null, error: { message: "boom" } }, NOW), { kind: "failed" });
  assert.deepEqual(memberPlanFromRows({ data: [row("lawyer-pro", "pro", NOW + DAY)], error: { code: "42501" } }, NOW), { kind: "failed" });
  assert.deepEqual(memberPlanFromRows({ data: "nope", error: null }, NOW), { kind: "failed" });
  assert.deepEqual(memberPlanFromRows({ data: null, error: null }, NOW), { kind: "failed" });
});

test("the read: no running row is «none»; the running row the server grants is the plan (highest tier, then the longer)", () => {
  assert.deepEqual(memberPlanFromRows({ data: [], error: null }, NOW), { kind: "none" });
  assert.deepEqual(memberPlanFromRows({ data: [row("lawyer-pro", "pro", NOW - DAY)], error: null }, NOW), { kind: "none" }, "an ended row is not the current plan");
  const read = memberPlanFromRows({ data: [row("ind-ai", "ai", NOW + 90 * DAY), row("lawyer-pro", "pro", NOW + 30 * DAY, "quarterly")], error: null }, NOW);
  assert.deepEqual(read, { kind: "plan", planId: "lawyer-pro", tier: "pro", endsAt: new Date(NOW + 30 * DAY).toISOString(), billing: "quarterly", orderId: null });
  const open = memberPlanFromRows({ data: [row("firm-basic", "corp", null)], error: null }, NOW);
  assert.equal(open.kind === "plan" && open.endsAt, null, "an open-ended row has no end date");
});

const cards = ["lawyer-pro", "lawyer-bundle", "lib-q1", "lib-m1", "topup-500", "consultant-independent"].map((id) => ({ id }));
const plan = (planId: string, tier: string, endsAt: string | null = null): MemberPlanRead => ({ kind: "plan", planId, tier, endsAt, billing: "yearly", orderId: null });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

test("no plan, still loading or a failed read: the full list, nothing hidden", () => {
  for (const read of [{ kind: "none" }, { kind: "failed" }, { kind: "loading" }] as MemberPlanRead[]) {
    const split = splitMemberPlans(cards, read);
    assert.deepEqual(ids(split.shown), ids(cards), read.kind);
    assert.deepEqual(split.lower, [], read.kind);
  }
});

test("review M1: «إدارة المكتب» keeps its own card (renewal); nothing at its level is hidden, only what is BELOW it", () => {
  const split = splitMemberPlans(cards, plan("lawyer-pro", "pro"));
  assert.deepEqual(ids(split.lower), [], "the consultant's card is the same level, not below");
  assert.deepEqual(ids(split.shown), ids(cards));
});

test("review M1: the bundle keeps its own card; the office plan and the passes it already holds are below", () => {
  const split = splitMemberPlans(cards, plan("lawyer-bundle", "pro"));
  assert.deepEqual(ids(split.lower), ["lawyer-pro", "lib-q1", "lib-m1", "consultant-independent"]);
  assert.deepEqual(ids(split.shown), ["lawyer-bundle", "topup-500"], "his own plan and the top-ups");
});

test("review M1: a row outside the book (a legacy tier, a staff grant by tier) hides nothing", () => {
  for (const read of [plan("max", "max"), plan("legacy-x", "pro"), { kind: "plan", planId: null, tier: "max", endsAt: null, billing: null, orderId: null } as MemberPlanRead]) {
    const split = splitMemberPlans(cards, read);
    assert.deepEqual(split.lower, [], String(read.kind === "plan" && read.planId));
  }
});

test("review M1: a section left with nothing above the plan says so instead of standing empty", () => {
  const library = ["lib-m1", "lib-q1"].map((id) => ({ id }));
  const bundle = plan("lawyer-bundle", "pro");
  const split = splitMemberPlans(library, bundle);
  assert.deepEqual(split.shown, []);
  assert.equal(sectionCoveredLineAr(bundle, split.shown, split.lower), "المكتبة القانونية مشمولة في باقتك الحالية.");
  const firm = ["firm-basic", "firm-bundle-5"].map((id) => ({ id }));
  const top = plan("firm-enterprise", "enterprise");
  const firmSplit = splitMemberPlans(firm, top);
  assert.equal(sectionCoveredLineAr(top, firmSplit.shown, firmSplit.lower), "أنت على أعلى باقة في هذا القسم.");
  assert.equal(sectionCoveredLineAr(bundle, [{ id: "topup-500" }], split.lower), null, "cards left: no line");
  assert.equal(sectionCoveredLineAr({ kind: "failed" }, [], []), null);
});

test("firms: a 5-user office keeps its card and sees every larger offer; a 15-user firm keeps its card and the larger bundle", () => {
  const firm = ["firm-basic", "firm-bundle-5", "firm-enterprise", "firm-bundle-15", "topup-500"].map((id) => ({ id }));
  assert.deepEqual(ids(splitMemberPlans(firm, plan("firm-basic", "corp")).lower), []);
  assert.deepEqual(ids(splitMemberPlans(firm, plan("firm-enterprise", "enterprise")).lower), ["firm-basic", "firm-bundle-5"]);
  assert.deepEqual(ids(splitMemberPlans(firm, plan("firm-enterprise", "enterprise")).shown), ["firm-enterprise", "firm-bundle-15", "topup-500"]);
  assert.deepEqual(ids(splitMemberPlans(firm, plan("firm-bundle-5", "corp")).lower), ["firm-basic"], "a bundle-5 holder: the plain office plan is below");
});

test("cards the book does not rank (company, provider, government plans; one service) are never hidden", () => {
  const list = ["biz-sm-basic", "biz-sm-pro", "pay-per-piece", "provider-pro"].map((id) => ({ id }));
  const split = splitMemberPlans(list, plan("biz-sm-pro", "pro"));
  assert.deepEqual(ids(split.shown), ids(list));
  assert.deepEqual(split.lower, []);
});

test("the individual's smart plan: its own card stays (renewal), with one service and the top-ups", () => {
  const list = ["pay-per-piece", "ind-ai", "topup-100", "topup-250"].map((id) => ({ id }));
  const split = splitMemberPlans(list, plan("ind-ai", "ai"));
  assert.deepEqual(ids(split.lower), []);
  assert.deepEqual(ids(split.shown), ids(list));
});

test("«باقتك الحالية» lines: the book's name, the cycle and the last day; an open-ended plan says so", () => {
  const lines = memberPlanLines({ kind: "plan", planId: "lawyer-pro", tier: "pro", endsAt: "2027-03-18T09:00:00.000Z", billing: "quarterly", orderId: null }, "lawyer", "advocate");
  assert.equal(lines.nameAr, "إدارة المكتب");
  assert.equal(lines.cycleAr, "ربع سنوي");
  assert.match(lines.untilAr, /^سارية حتى .*٢٠٢٧/);
  const open = memberPlanLines({ kind: "plan", planId: "firm-basic", tier: "corp", endsAt: null, billing: null, orderId: null }, "firm", null);
  assert.equal(open.untilAr, "سارية دون تاريخ انتهاء");
  assert.equal(open.cycleAr, null);
  const unknown = memberPlanLines({ kind: "plan", planId: "legacy-x", tier: "pro", endsAt: null, billing: "weird", orderId: null }, "lawyer", "advocate");
  assert.ok(unknown.nameAr.length > 0 && unknown.nameAr !== "legacy-x", "an id outside the book is named after the account's own family");
  assert.equal(unknown.cycleAr, null);
});

test("the failed-read note is quiet and claims nothing about the plan", () => {
  assert.match(MEMBER_PLAN_READ_FAILED_AR, /تعذّر/);
  assert.doesNotMatch(MEMBER_PLAN_READ_FAILED_AR, /لا (توجد|يوجد) باقة|لا باقة/);
});

// ── review M2: a firm bundle is recorded as its office plan; the order says which ──

test("review M2: a firm-basic / firm-enterprise row written by an order is resolved through that order's item", () => {
  const rows = [row("firm-basic", "corp", NOW + 90 * DAY, "quarterly", { order_id: "o-1" })];
  const read = memberPlanFromRows({ data: rows, error: null }, NOW);
  assert.equal(read.kind === "plan" && read.orderId, "o-1");
  assert.equal(bundleOrderToRead(read), "o-1", "a plan a firm bundle grants: read its order");
  assert.equal(bundleOrderToRead(memberPlanFromRows({ data: [row("lawyer-pro", "pro", NOW + DAY, "yearly", { order_id: "o-2" })], error: null }, NOW)), null, "no bundle grants lawyer-pro");
  assert.equal(bundleOrderToRead(memberPlanFromRows({ data: [row("firm-basic", "corp", NOW + DAY)], error: null }, NOW)), null, "a staff grant has no order");
  const bundle = withBundleOrder(read, "firm-bundle-5");
  assert.equal(bundle.kind === "plan" && bundle.planId, "firm-bundle-5");
  assert.match(memberPlanLines(bundle as Extract<MemberPlanRead, { kind: "plan" }>, "firm", null).nameAr, /مقعد مكتبة واحد بالاسم/);
  for (const other of ["firm-basic", "firm-bundle-15", "lawyer-bundle", null, 42]) {
    const same = withBundleOrder(read, other);
    assert.equal(same.kind === "plan" && same.planId, "firm-basic", `${String(other)} is not this row's bundle`);
  }
  // the bundle it holds is its own card, not an upgrade; the plain office plan is below it
  const firm = ["firm-basic", "firm-bundle-5", "firm-enterprise", "firm-bundle-15"].map((id) => ({ id }));
  const split = splitMemberPlans(firm, bundle);
  assert.deepEqual(ids(split.lower), ["firm-basic"]);
  assert.deepEqual(ids(split.shown), ["firm-bundle-5", "firm-enterprise", "firm-bundle-15"]);
});

const view = (planRead: MemberPlanRead, over: Partial<MemberView> = {}): MemberView => ({ plan: planRead, library: null, held: [], ...over });

test("review M2: a same-level firm bundle says when its period and named seat start (after the plan running now)", () => {
  const ends = "2027-03-18T09:00:00.000Z";
  const basic = view(plan("firm-basic", "corp", ends));
  const mark = memberCardMark("firm-bundle-5", basic, "open");
  assert.match(mark.memberNote ?? "", /تبدأ مدتها ومقعد المكتبة بالاسم بعد انتهاء باقتك الحالية في .*٢٠٢٧/);
  assert.equal(mark.unavailableLabel, undefined);
  assert.equal(memberCardMark("firm-bundle-15", basic, "open").memberNote, undefined, "a higher level starts now: no line");
  assert.equal(memberCardMark("firm-bundle-5", view(plan("firm-basic", "corp")), "open").memberNote, undefined, "no end date: no date to state");
  const own = memberCardMark("firm-bundle-5", view(plan("firm-bundle-5", "corp", ends)), "open");
  assert.match(own.memberNote ?? "", /^باقتك الحالية/);
  assert.match(own.memberNote ?? "", /سارية حتى .*٢٠٢٧\. إن جدّدتها الآن تبدأ المدة الجديدة بعد انتهائها، ومعها مقعد المكتبة بالاسم\.$/);
});

test("owner v10 (R30 Q10): a paid plain plan — its bundle's card says it starts the day it is paid, with the rest of the plan off the price", () => {
  const end = NOW + 90 * DAY;
  const of = (r: Record<string, unknown>, order: unknown) => withPaidPlanOrder(memberPlanFromRows({ data: [r], error: null }, NOW), order);
  const basic = { ...row("firm-basic", "corp", end, "yearly", { order_id: "o-1" }), current_period_start: new Date(NOW - DAY).toISOString() };
  const paid = { item_id: "firm-basic", status: "paid", live: true };
  const note = (read: MemberPlanRead, card = "firm-bundle-5") => memberCardMark(card, view(read), "open").memberNote;
  assert.equal(note(of(basic, paid)), `إن اشتريتها الآن تبدأ مدتها ومقعد المكتبة بالاسم من يوم الدفع، ويُخصم المتبقي من باقتك الحالية من السعر. وإن غطّى المتبقي سعر المدة التي تختارها كاملًا فلا يُخصم شيء، وتبدأ بعد انتهاء باقتك الحالية في ${billingDateAr(new Date(end).toISOString())}.`);
  const big = { ...basic, plan_id: "firm-enterprise", tier: "enterprise" };
  assert.match(note(of(big, { ...paid, item_id: "firm-enterprise" }), "firm-bundle-15") ?? "", /من يوم الدفع، ويُخصم المتبقي/);
  assert.equal(note(of(basic, paid), "firm-bundle-15"), undefined, "a higher level: unchanged, no line");
  // not paid for this very plan, or not for real money: the server credits nothing, so the card keeps the waiting line
  for (const o of [null, { ...paid, live: false }, { ...paid, live: null }, { ...paid, status: "refunded" }, { ...paid, item_id: "firm-enterprise" }])
    assert.match(note(of(basic, o)) ?? "", /بعد انتهاء باقتك الحالية في/, JSON.stringify(o));
  // renewed early: the running period may be one the server cannot credit, so the card promises neither
  const next = { ...basic, current_period_start: new Date(NOW + 30 * DAY).toISOString() };
  assert.match(note(of(next, paid)) ?? "", /^إن اشتريتها الآن يظهر في صفحة الدفع ما يُخصم من باقتك الحالية\. إن وُجد الخصم بدأت الباقة ومقعد المكتبة بالاسم من يوم الدفع، وإلا بدآ بعد انتهاء باقتك الحالية في .+\.$/);
  // the bundle itself is a renewal, as before
  const own = withPaidPlanOrder(withBundleOrder(memberPlanFromRows({ data: [basic], error: null }, NOW), "firm-bundle-5"), { ...paid, item_id: "firm-bundle-5" });
  assert.match(note(own) ?? "", /إن جدّدتها الآن تبدأ المدة الجديدة بعد انتهائها/);
  const hook = readFileSync(new URL("./useMemberPlan.ts", import.meta.url), "utf8");
  assert.match(hook, /\.select\("plan_id, tier, status, current_period_start, current_period_end, billing_cycle, metadata"\)/);
  assert.match(hook, /\.select\("item_id, status, live"\)/);
  assert.match(hook, /withPaidPlanOrder\(withBundleOrder\(plan, [^\n]+\), order\.data\)/);
});

test("review M1: the member's own card says it is his plan and that a renewal starts after it ends", () => {
  const ends = "2027-03-18T09:00:00.000Z";
  assert.match(memberCardMark("lawyer-pro", view(plan("lawyer-pro", "pro", ends)), "unknown").memberNote ?? "", /^باقتك الحالية، سارية حتى .*٢٠٢٧\. إن جدّدتها الآن تبدأ المدة الجديدة بعد انتهائها/);
  assert.equal(memberCardMark("lawyer-pro", view(plan("lawyer-pro", "pro")), "unknown").memberNote, "باقتك الحالية.");
  assert.deepEqual(memberCardMark("lawyer-bundle", view(plan("lawyer-pro", "pro", ends)), "unknown"), {}, "another lawyer card: nothing");
  assert.deepEqual(memberCardMark("lawyer-pro", view({ kind: "failed" }), "unknown"), {});
});

test("review L3: the bundle cards have no buy button when checkout would refuse; the seats' own sale state decides", () => {
  const none = view({ kind: "none" });
  assert.equal(memberCardMark("firm-bundle-5", none, "unavailable").unavailableLabel, "غير متاح بعد");
  assert.equal(memberCardMark("firm-bundle-15", none, "owner-only").unavailableLabel, "يشتريها حساب المكتب وحده");
  for (const state of ["open", "unknown", "not-manager"] as const) assert.equal(memberCardMark("firm-bundle-5", none, state).unavailableLabel, undefined, state);
  assert.equal(memberCardMark("firm-basic", none, "unavailable").unavailableLabel, undefined, "the office plan does not need the seat SQL");
});

test("review L5: a plan paid and held for the licence: «قيد التوثيق», no buy button for the same plan", () => {
  const held = view({ kind: "none" }, { held: ["lawyer-pro"] });
  const mark = memberCardMark("lawyer-pro", held, "unknown");
  assert.equal(mark.unavailableLabel, "قيد التوثيق");
  assert.match(mark.memberNote ?? "", /^باقتك الحالية — قيد التوثيق/);
  assert.deepEqual(memberCardMark("lawyer-bundle", held, "unknown"), {}, "another plan stays on sale");
  assert.deepEqual(heldPlansFromRows({ data: [{ item_id: "lawyer-pro" }, { item_id: "lawyer-pro" }, { item_id: "nope" }, { item_id: 5 }], error: null }), ["lawyer-pro"]);
  assert.deepEqual(heldPlansFromRows({ data: null, error: { code: "PGRST202" } }), []);
});

test("review L5: a library-only member gets «باقتك الحالية» from his own library grants (the chain's end)", () => {
  const g = (plan_ref: string, s: number, e: number, revoked_at: string | null = null) => ({ id: plan_ref + s, plan_ref, source: "purchase", starts_at: new Date(NOW + s * DAY).toISOString(), ends_at: new Date(NOW + e * DAY).toISOString(), revoked_at });
  const line = memberLibraryFromRows({ data: [g("lib-q1", -10, 80), g("lib-annual", 80, 445)], error: null }, NOW);
  assert.ok(line && line !== "failed");
  assert.equal(line.nameAr, "المكتبة القانونية — ربع سنوي");
  assert.match(line.untilAr, /^سارية حتى .*٢٠٢٨/, "the end of the stacked chain");
  const trial = memberLibraryFromRows({ data: [g("lib-trial", -1, 29)], error: null }, NOW);
  assert.ok(trial && trial !== "failed");
  assert.equal(trial.nameAr, "المكتبة القانونية");
  assert.equal(memberLibraryFromRows({ data: [g("lib-q1", -100, -10), g("lib-q2", -1, 100, "2026-12-01T00:00:00Z")], error: null }, NOW), null, "ended or revoked: none");
  assert.equal(memberLibraryFromRows({ data: [g("lib-q1", 10, 100)], error: null }, NOW), null, "only a later grant: not current");
  assert.equal(memberLibraryFromRows({ data: null, error: { message: "x" } }, NOW), "failed");
});

test("review L5: the block's lines — the plan, else a library-only member's pass; then the library beside an office plan, then the held plans", () => {
  const lib = { nameAr: "المكتبة القانونية — ربع سنوي", untilAr: "سارية حتى ١٨‏/٠٣‏/٢٠٢٧" };
  const libOnly = memberBlockLines({ plan: { kind: "none" }, library: lib, held: [] }, "lawyer", "advocate");
  assert.deepEqual(libOnly.main, { nameAr: lib.nameAr, cycleAr: null, untilAr: lib.untilAr });
  assert.deepEqual(libOnly.extra, []);
  const office = memberBlockLines({ plan: plan("lawyer-pro", "pro"), library: lib, held: [] }, "lawyer", "advocate");
  assert.equal(office.main?.nameAr, "إدارة المكتب");
  assert.deepEqual(office.extra, ["المكتبة القانونية — ربع سنوي، سارية حتى ١٨‏/٠٣‏/٢٠٢٧"]);
  const bundle = memberBlockLines({ plan: plan("lawyer-bundle", "pro"), library: lib, held: [] }, "lawyer", "advocate");
  assert.deepEqual(bundle.extra, [], "the bundle's own library: not stated twice");
  const held = memberBlockLines({ plan: { kind: "none" }, library: null, held: ["lawyer-pro"] }, "lawyer", "advocate");
  assert.equal(held.main, null);
  assert.deepEqual(held.extra, ["باقتك الحالية — قيد التوثيق: إدارة المكتب. تُفعَّل بعد اعتماد التوثيق، وتبدأ مدتها يوم الاعتماد."]);
  assert.deepEqual(memberBlockLines({ plan: { kind: "none" }, library: null, held: [] }, "lawyer", "advocate"), { main: null, extra: [] });
  assert.deepEqual(memberBlockLines({ plan: { kind: "failed" }, library: lib, held: [] }, "lawyer", "advocate").main, null, "a failed plan read claims no plan, not even the library's");
});
