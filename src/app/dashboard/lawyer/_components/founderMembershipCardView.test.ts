import assert from "node:assert/strict";
import test from "node:test";
import { FOUNDER_CAMPAIGN_COPY } from "../../../../lib/pricing/campaigns.ts";
import { FOUNDER_CONSULTANT_NOTE, type FounderOffer } from "../../../../lib/pricing/founderCard.ts";
import {
  FOUNDER_DASHBOARD_TITLE,
  founderDashboardCardView,
  type FounderDashboardInput,
} from "./founderMembershipCardView.ts";

const MEMBER = {
  member: true,
  endsAt: "2027-11-01T20:59:00.000Z",
  credits: {
    drafting_work: { total: 6, remaining: 4 },
    independent_output: { total: 1, remaining: 1 },
  },
  libraryUntil: "2027-11-01T20:59:00.000Z",
};

const NOT_MEMBER = {
  member: false,
  endsAt: null,
  credits: { drafting_work: { total: 0, remaining: 0 }, independent_output: { total: 0, remaining: 0 } },
  libraryUntil: null,
};

const OPEN: FounderOffer = { state: "open", seatsLeft: 900, capacity: 1096 };

const base = (over: Partial<FounderDashboardInput> = {}): FounderDashboardInput => ({
  userLoading: false,
  userType: "lawyer",
  practiceKind: "advocate",
  membership: NOT_MEMBER,
  verification: "verified",
  offer: OPEN,
  priced: true,
  ...over,
});

// ── the member card ─────────────────────────────────────────────────────────

test("a member sees the brief's lines, Riyadh date, Arabic-Indic digits", () => {
  const v = founderDashboardCardView(base({ membership: MEMBER }));
  assert.equal(v.kind, "member");
  if (v.kind !== "member") return;
  assert.equal(FOUNDER_DASHBOARD_TITLE, "عضويتي المؤسسة");
  assert.equal(v.title, "عضويتي المؤسسة");
  assert.deepEqual(v.lines, [
    "عضو مؤسس حتى ١ نوفمبر ٢٠٢٧",
    "أعمال الصائغ: متبقٍ ٤ من ٦",
    "المخرج المستقل: ١ من ١",
    "المكتبة حتى ١ نوفمبر ٢٠٢٧",
    // The global constraint's only allowed form of the ERP line; it opens
    // with the brief's «إدارة المكتب: قريبًا».
    "إدارة المكتب: قريبًا — ضمن مدة العضوية المحسوبة من التفعيل",
  ]);
  assert.equal(v.note, null);
});

test("owner ٨ / ١٥ / ١٨: the library assistant's founder points show as «نقاط مساعد المكتبة الذكي», after the credits; hidden when the seat has none", () => {
  const v = founderDashboardCardView(base({ membership: { ...MEMBER, libraryPoints: { total: 100, remaining: 85 } } }));
  assert.equal(v.kind, "member");
  if (v.kind !== "member") return;
  assert.equal(v.lines[3], "نقاط مساعد المكتبة الذكي: متبقٍ ٨٥ من ١٠٠ نقطة");
  assert.equal(v.lines[4], "المكتبة حتى ١ نوفمبر ٢٠٢٧");
  const zero = founderDashboardCardView(base({ membership: { ...MEMBER, libraryPoints: { total: 100, remaining: 0 } } }));
  assert.ok(zero.kind === "member" && zero.lines.includes("نقاط مساعد المكتبة الذكي: متبقٍ ٠ من ١٠٠ نقطة"));
  for (const libraryPoints of [undefined, null, { total: 0, remaining: 0 }, { total: "100", remaining: 5 }, { total: 100, remaining: -5 }]) {
    const none = founderDashboardCardView(base({ membership: { ...MEMBER, libraryPoints } }));
    assert.ok(none.kind === "member" && !none.lines.some((l) => l.startsWith("نقاط مساعد")), JSON.stringify(libraryPoints));
  }
});

test("the end date is the Riyadh calendar day, not the UTC one", () => {
  // 21:30 UTC on 1 Nov is 00:30 on 2 Nov in Riyadh.
  const v = founderDashboardCardView(
    base({ membership: { ...MEMBER, endsAt: "2027-11-01T21:30:00Z", libraryUntil: null } }),
  );
  assert.equal(v.kind, "member");
  if (v.kind === "member") assert.equal(v.lines[0], "عضو مؤسس حتى ٢ نوفمبر ٢٠٢٧");
});

test("no library coverage drops the library line, never a placeholder", () => {
  const v = founderDashboardCardView(base({ membership: { ...MEMBER, libraryUntil: null } }));
  assert.equal(v.kind, "member");
  if (v.kind !== "member") return;
  assert.equal(v.lines.length, 4);
  assert.ok(!v.lines.some((l) => l.startsWith("المكتبة")));
  // An unparseable library date is dropped the same way.
  const bad = founderDashboardCardView(base({ membership: { ...MEMBER, libraryUntil: "soon" } }));
  assert.ok(bad.kind === "member" && !bad.lines.some((l) => l.startsWith("المكتبة")));
});

test("nothing left still shows the line, with ٠", () => {
  const v = founderDashboardCardView(
    base({
      membership: {
        ...MEMBER,
        credits: { drafting_work: { total: 6, remaining: 0 }, independent_output: { total: 1, remaining: 0 } },
      },
    }),
  );
  assert.ok(v.kind === "member");
  if (v.kind !== "member") return;
  assert.equal(v.lines[1], "أعمال الصائغ: متبقٍ ٠ من ٦");
  assert.equal(v.lines[2], "المخرج المستقل: ٠ من ١");
});

test("a member's card shows whatever the sale and verification state", () => {
  for (const offer of [null, { state: "closed" } as FounderOffer, { state: "unavailable" } as FounderOffer]) {
    for (const verification of ["loading", "unknown", "unverified"] as const) {
      const v = founderDashboardCardView(base({ membership: MEMBER, offer, verification, priced: false }));
      assert.equal(v.kind, "member");
    }
  }
});

test("a consultant member is told the drafter and the simulator are not his (R19)", () => {
  const v = founderDashboardCardView(base({ membership: MEMBER, practiceKind: "consultant" }));
  assert.ok(v.kind === "member");
  if (v.kind === "member") assert.equal(v.note, FOUNDER_CONSULTANT_NOTE);
});

test("a malformed member reply renders nothing, never a broken card", () => {
  const broken: unknown[] = [
    { ...MEMBER, endsAt: null },
    { ...MEMBER, endsAt: "not a date" },
    { ...MEMBER, credits: null },
    { ...MEMBER, credits: { ...MEMBER.credits, drafting_work: { total: 6, remaining: -1 } } },
    { ...MEMBER, credits: { independent_output: { total: 1, remaining: 1 } } },
    { ...MEMBER, member: "true" },
  ];
  for (const membership of broken) {
    assert.deepEqual(founderDashboardCardView(base({ membership })), { kind: "none" }, JSON.stringify(membership));
  }
});

// l20 (LAWYER30 spec v3.4 §7.2 item ١): a seat activated after l20 has no
// independent output (total 0, or no row at all) — the card still shows,
// without that line. Negative control: the base view (`if (!works || !output)
// return NONE` and an unconditional line) renders «المخرج المستقل: ٠ من ٠»
// for the first case and nothing at all for the second.
test("l20: a new founder seat (no independent output) keeps its card, without the output line", () => {
  for (const credits of [
    { drafting_work: { total: 6, remaining: 6 }, independent_output: { total: 0, remaining: 0 } },
    { drafting_work: { total: 6, remaining: 6 } },
    { drafting_work: { total: 6, remaining: 6 }, independent_output: { total: "1", remaining: 1 } },
  ]) {
    const v = founderDashboardCardView(base({ membership: { ...MEMBER, credits } }));
    assert.ok(v.kind === "member", JSON.stringify(credits));
    if (v.kind !== "member") return;
    assert.equal(v.lines[1], "أعمال الصائغ: متبقٍ ٦ من ٦");
    assert.ok(!v.lines.some((l) => l.includes("المخرج المستقل")), JSON.stringify(v.lines));
  }
});

// ── loading and failed membership reads ─────────────────────────────────────

test("membership still loading renders nothing", () => {
  assert.deepEqual(founderDashboardCardView(base({ membership: undefined })), { kind: "none" });
});

test("a failed membership read never falls through to the invite", () => {
  // 401 / 503 bodies, a network failure (null), a malformed reply.
  for (const membership of [
    { error: "تعذّر تحميل عضويتك الآن — حاول بعد قليل" },
    { error: "سجّل الدخول لعرض عضويتك" },
    null,
    "oops",
    [],
    {},
  ]) {
    assert.deepEqual(founderDashboardCardView(base({ membership })), { kind: "none" }, JSON.stringify(membership));
  }
});

// ── the invite ──────────────────────────────────────────────────────────────

test("a verified non-member lawyer, sale open: a one-line invite to the founder card", () => {
  // l26: the seats are the founder counter's (here 1,096 − 38, capped by the 900 really left).
  const v = founderDashboardCardView(base({ counter: { count: 38, cap: 1096 } }));
  assert.equal(v.kind, "invite");
  if (v.kind !== "invite") return;
  assert.equal(v.href, FOUNDER_CAMPAIGN_COPY.ctaHref);
  assert.equal(v.href, "/founder");
  assert.equal(v.linkLabel, FOUNDER_CAMPAIGN_COPY.ctaAr);
  assert.equal(v.text, "باقة المحامي المؤسس متاحة لحسابك الموثّق — المقاعد المتبقية: ٩٠٠ من ١٬٠٩٦");
  assert.ok(!v.text.includes("\n"));
});

test("each missing invite condition alone renders nothing", () => {
  const cases: [string, Partial<FounderDashboardInput>][] = [
    ["session loading", { userLoading: true }],
    ["firm", { userType: "firm" }],
    ["provider", { userType: "provider" }],
    ["admin", { userType: "admin" }],
    ["no user type", { userType: null }],
    ["unverified", { verification: "unverified" }],
    ["verification unknown", { verification: "unknown" }],
    ["verification loading", { verification: "loading" }],
    ["offer loading", { offer: null }],
    ["sale closed", { offer: { state: "closed" } }],
    ["campaign unreadable", { offer: { state: "unavailable" } }],
    ["no price", { priced: false }],
  ];
  for (const [name, over] of cases) {
    assert.deepEqual(founderDashboardCardView(base(over)), { kind: "none" }, name);
  }
});

test("the copy makes no superlative claim", () => {
  const v = founderDashboardCardView(base());
  const m = founderDashboardCardView(base({ membership: MEMBER }));
  const all = [JSON.stringify(v), JSON.stringify(m)].join(" ");
  assert.doesNotMatch(all, /الأفضل|الأوفر|الأكثر/);
});

// ── l26 (owner س٣٥, coordinator ruling): one founder counter on the dashboard too ──
// Negative control: on 7723ca0c the invite printed founderSeatsLine(offer.seatsLeft,
// offer.capacity) — the real «٩٠٠ من ١٬٠٩٦» beside /founder's counter number.

test("l26: the invite's seats are the /founder counter's; the invite itself still follows the real seats", () => {
  const counter = { count: 38, cap: 1096 };
  const real = { state: "open" as const, seatsLeft: 1096, capacity: 1096 };
  const v = founderDashboardCardView(base({ offer: real, counter }));
  assert.equal(v.kind, "invite");
  if (v.kind !== "invite") return;
  assert.equal(v.text, "باقة المحامي المؤسس متاحة لحسابك الموثّق — المقاعد المتبقية: ١٬٠٥٨ من ١٬٠٩٦");
  // Never more than the real seats left (a live reservation the counter does not count).
  const held = founderDashboardCardView(base({ counter }));
  assert.equal(held.kind === "invite" && held.text, "باقة المحامي المؤسس متاحة لحسابك الموثّق — المقاعد المتبقية: ٩٠٠ من ١٬٠٩٦");
  // No counter number (not read, or failed): the invite without a seat line, never the real seats.
  for (const none of [null, undefined]) {
    const w = founderDashboardCardView(base({ offer: real, counter: none }));
    assert.equal(w.kind === "invite" && w.text, "باقة المحامي المؤسس متاحة لحسابك الموثّق", String(none));
  }
  // Sold out / closed is the campaign's real answer: no invite whatever the counter says.
  for (const offer of [{ state: "closed" as const }, { state: "paused" as const }, { state: "unavailable" as const }]) {
    assert.deepEqual(founderDashboardCardView(base({ offer, counter })), { kind: "none" }, offer.state);
  }
});

test("l26: the dashboard card reads the founder counter once the sale is open, and hands it to the view", async () => {
  const { readFileSync } = await import("node:fs");
  const card = readFileSync(new URL("./FounderMembershipCard.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(card, /fetch\(LIBRARY_COUNTER_ENDPOINT/);
  assert.match(card, /parseLibraryCounter\(/);
  const open = card.indexOf('if (nextOffer.state !== "open") return;');
  assert.ok(open > 0 && card.indexOf("LIBRARY_COUNTER_ENDPOINT", open) > open, "read only for an open sale");
  assert.match(card, /founderDashboardCardView\(\{[\s\S]*?\bcounter,[\s\S]*?\}\)/);
  const view = readFileSync(new URL("./founderMembershipCardView.ts", import.meta.url), "utf8");
  assert.match(view, /founderCardSeatsLine\(input\.counter \?\? null, input\.offer\)/);
  assert.doesNotMatch(view, /founderSeatsLine\(/, "the real seats are never printed");
});
