/**
 * founderPlanCards.test.ts — release 30 track A, item 7 (owner v9, file 10
 * §2–4): the client and company founder cards, their landing button, and the
 * choice kept through sign-in, sign-up and checkout.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { FOUNDER_PLAN_CAMPAIGN_IDS, type FounderPlanCampaignId } from "../membership/founderCampaigns.ts";
import { nextFromSearch, signupFormForNext, signupHrefForNext } from "../auth/signupNext.ts";
import { CORPORATE_SIDEBAR, isVisibleBusinessRoute } from "../../constants/navigation.sidebars.business.ts";
import { PAYABLE_ITEMS } from "../payments/catalog.ts";
import { checkoutCarry } from "../payments/checkoutCarry.ts";
import { checkoutItemNotes, parseCheckoutQuery } from "../payments/checkoutView.ts";
import {
  FOUNDER_PLAN_CARDS,
  founderClientTopupLines,
  founderPlanCheckoutPath,
  founderPlanCta,
  founderPlanEndsLine,
  founderPlanFromNext,
  founderPlanOffersFromApi,
  founderPlanOffersToApi,
  founderPlanPriceRows,
  founderPlanSeatsLine,
  type FounderPlanCtaState,
} from "./founderPlanCards.ts";

const CLIENT = "client-founder-2026" as const;
const COMPANY = "business-founder-2026" as const;
const ON = { disabled: false, provider: "moyasar", loading: false };
const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const open = { state: "open", seatsLeft: 9, capacity: 9, endsOn: "2027-01-25" } as const;
const base: FounderPlanCtaState = { offer: open, sessionLoading: false, signedIn: true, userType: "individual", member: false, gateway: ON };
const cta = (id: FounderPlanCampaignId, over: Partial<FounderPlanCtaState> = {}) => founderPlanCta(id, { ...base, ...over });

test("the prices: before VAT, the VAT, the total, and what they replace (file 10 §0)", () => {
  const c = FOUNDER_PLAN_CARDS[CLIENT];
  assert.deepEqual([c.priceAr, c.vatAr, c.totalAr, c.referenceAr, c.referenceTotalAr], ["٢٩٦", "٤٤٫٤٠", "٣٤٠٫٤٠", "٣٦٥", "٤١٩٫٧٥"]);
  const b = FOUNDER_PLAN_CARDS[COMPANY];
  assert.deepEqual([b.priceAr, b.vatAr, b.totalAr, b.referenceAr], ["٢١٬٠٩٦", "٣٬١٦٤٫٤٠", "٢٤٬٢٦٠٫٤٠", "٢٤٬٩٨٨"]);
  assert.match(src("constants/pricing/pricing.companies.ts"), /id: "biz-sm-pro", name: "احترافية"[^}]*priceYearly: "٢٤,٩٨٨"/, "the reference is the public price of the same plan");
  assert.equal(c.titleAr, "باقة العميل المؤسس — نظامي");
  assert.equal(b.titleAr, "باقة الشركة المؤسسة — نظامي");
  assert.deepEqual([c.badgeAr, b.badgeAr], ["عميل مؤسس", "شركة مؤسسة"]);
  assert.deepEqual([c.audience, b.audience], ["individuals", "companies"]);
  assert.deepEqual([c.href, b.href], ["/founder/client", "/founder/business"]);
});

test("the copy: what the year gives, the 15 %, the continuity; nothing that is not built, nothing from the old offer", () => {
  const all = [...FOUNDER_PLAN_CAMPAIGN_IDS.map((id) => JSON.stringify(FOUNDER_PLAN_CARDS[id])), src("app/founder/client/page.tsx"), src("app/founder/business/page.tsx"), src("app/founder/_components/FounderPlanLanding.tsx")].join("\n");
  const shown = all.split("\n").filter((l) => !/^\s*(\*|\/\*|\/\/|\{\/\*)/.test(l)).join("\n");
  for (const old of ["الحماية القانونية", "١٢ استشارة", "12 استشارة", "١٠ آلاف", "10 آلاف", "٩٠ يوماً", "90 يوماً", "٢٣ ديسمبر", "23 ديسمبر", "ربعي", "QR", "بروشور"]) assert.ok(!shown.includes(old), old);
  for (const word of ["تأمين", "تغطية", "تعويض", "n8n", "SQL"]) assert.ok(!shown.includes(word), word);
  const c = FOUNDER_PLAN_CARDS[CLIENT].benefitsAr.join("\n");
  assert.match(c, /٦٠ سؤالاً/);
  assert.match(c, /٥ عقود مبسّطة .*\(قيد التفعيل\)/, "the simplified drafter is still «قيد التفعيل» on /pricing");
  assert.match(c, /دون نصوص المواد/);
  assert.match(c, /محامٍ مرخّص/);
  const b = FOUNDER_PLAN_CARDS[COMPANY].benefitsAr.join("\n");
  assert.match(b, /إدارة قانونية/);
  assert.match(JSON.stringify(FOUNDER_PLAN_CARDS[COMPANY].scopeAr), /ورشة التهيئة/, "owner v10: in its own part of the card (scopeAr)");
  for (const id of FOUNDER_PLAN_CAMPAIGN_IDS) {
    assert.match(FOUNDER_PLAN_CARDS[id].benefitsAr.join("\n"), /خصم ١٥٪ قبل الضريبة/);
    assert.match(FOUNDER_PLAN_CARDS[id].continuityAr, /٧ أيام/);
    assert.match(FOUNDER_PLAN_CARDS[id].continuityAr, /لا تعود/);
  }
});

test("owner v10 (A 2.4): the company card says what works today, what the workshop delivers and what is coming; nothing unbuilt is sold as working", () => {
  const c = FOUNDER_PLAN_CARDS[COMPANY];
  assert.deepEqual(c.scopeAr.map((g) => g.titleAr), ["يعمل اليوم", "في ورشة التهيئة", "قريباً"]);
  const [today, workshop, soon] = c.scopeAr;
  // each «works today» line is a section of the company dashboard that is open now, never one marked «قيد التفعيل»
  const open = new Map(CORPORATE_SIDEBAR.flatMap((g) => g.items).filter((i) => !i.liveToolId).map((i) => [i.href, i.label]));
  const SECTIONS: Array<[RegExp, string]> = [
    [/^خزنة وثائق الشركة/, "/dashboard/business/documents"],
    [/^القضايا والطلبات/, "/dashboard/business/cases"],
    [/^المواعيد/, "/dashboard/business/hearings"],
    [/^العقود/, "/dashboard/business/contracts"],
    [/^إدارة الفريق/, "/dashboard/business/team"],
    [/^التفويض/, "/dashboard/business/delegations"],
    [/^مقاعد المكتبة القانونية/, "/dashboard/business/library-seats"],
  ];
  assert.equal(today.linesAr.length, SECTIONS.length);
  SECTIONS.forEach(([words, href], i) => {
    assert.match(today.linesAr[i], words);
    assert.ok(open.has(href), href);
    assert.ok(isVisibleBusinessRoute(href), href);
  });
  assert.match(today.linesAr.join("\n"), /العقود التي ربطها محاميك بحسابك/, "not a company-wide contract manager");
  // a seat may be bought by any company, but opens for these holders only (library_seat_holder_ok, 20270119_60)
  assert.match(today.linesAr.join("\n"), /مقاعد المكتبة القانونية[^\n]*لمحامٍ أو مستشار قانوني[^\n]*إدارتها القانونية بعد التحقق منها[^\n]*بسعر مستقل عن الباقة/);
  // «قريباً» = what /pricing marks «قريباً» on the same plan; none of it among what works or what the workshop hands over
  const pricing = src("constants/pricing/pricing.companies.ts");
  const plan = pricing.slice(pricing.indexOf('id: "biz-sm-pro"'), pricing.indexOf('id: "biz-sm-full"'));
  const unbuilt = ["أدوات الذكاء الاصطناعي", "مراجعة", "استشارات محامٍ متخصص", "Kanban", "سوق المهنيين", "عقود الموظفين", "ترافع"];
  for (const word of unbuilt) {
    assert.ok(plan.split("\n").some((l) => l.includes(word) && l.includes("قريباً")), `${word}: still «قريباً» on /pricing`);
    assert.ok(`${soon.shortAr}\n${soon.linesAr.join("\n")}`.includes(word), word);
    for (const g of [today, workshop]) assert.ok(!`${g.shortAr}\n${g.linesAr.join("\n")}`.includes(word), `${g.titleAr}: ${word}`);
  }
  assert.match(soon.linesAr.join("\n"), /دون موعد محدد/);
  // the owner's brochure: numbers and features that do not exist are said nowhere (the founders' notes channel left
  // this list with owner v10, 19 Dec 2026, A 2.27: it exists — /founder-notes, founderNotes.test.ts)
  const page = src("app/founder/business/page.tsx");
  for (const word of ["جيجا", "GB", "١٥ مهمة", "رادار", "الامتثال", "الالتزامات", "تنبيهات"]) assert.ok(!`${JSON.stringify(c)}${page}`.includes(word), word);
  assert.deepEqual(FOUNDER_PLAN_CARDS[CLIENT].scopeAr, [], "the client plan has no workshop");
  // both screens draw the groups
  assert.match(src("app/founder/_components/FounderPlanLanding.tsx"), /card\.scopeAr\.map\(/);
  assert.match(src("components/pricing/FounderPlanOfferRow.tsx"), /card\.scopeAr\.map\(/);
});

test("owner v10 (R30 Q6): the company reads 15 % AND the bonus points — card, questions, checkout; the client founder's words are unchanged", () => {
  const business = FOUNDER_PLAN_CARDS[COMPANY].benefitsAr.join("\n");
  assert.match(business, /خصم ١٥٪ قبل الضريبة على شحن النقاط مع نقاط المكافأة معاً/);
  assert.doesNotMatch(FOUNDER_PLAN_CARDS[CLIENT].benefitsAr.join("\n"), /نقاط المكافأة/);
  assert.match(src("app/founder/business/page.tsx"), /خصم ١٥٪ ونقاط المكافأة معاً/);
  assert.doesNotMatch(src("app/founder/client/page.tsx"), /نقاط المكافأة معاً/);
  const notes = (id: string) => checkoutItemNotes(PAYABLE_ITEMS[id], { billing: "yearly" }).join("\n");
  assert.match(notes(COMPANY), /على شحن النقاط مع نقاط المكافأة معاً/);
  assert.match(notes(CLIENT), /خصم ١٥٪ قبل الضريبة على شحن النقاط والخدمات الإضافية/);
});

test("owner v10 (A 6.4): while the sale is paused the last day still shows when one is set; the seats do not", () => {
  const paused = founderPlanOffersFromApi({ plans: { [COMPANY]: { state: "paused", seatsLeft: 9, capacity: 9, endsOn: "2027-01-31" } } })[COMPANY];
  assert.equal(founderPlanEndsLine(paused), "آخر يوم في الحملة: ٣١ يناير ٢٠٢٧");
  assert.equal(founderPlanSeatsLine(paused), null);
  assert.equal(founderPlanCta(COMPANY, { ...base, userType: "corporate", offer: paused }).labelAr, "البيع غير مفتوح حالياً");
  assert.equal(founderPlanEndsLine({ ...paused, endsOn: null }), null);
  for (const state of ["closed", "pre", "full", "ended", "unavailable"] as const) assert.equal(founderPlanEndsLine({ ...paused, state }), null, state);
});

test("the cancelled September offer is said nowhere on the site (file 10 §1)", () => {
  // the name stays only as the historical tier / plan of someone who already holds it, and in comments
  const HISTORY = new Set(["hooks/featureAccess.ts", "hooks/userPermissions.ts", "lib/pricing/priceBook.ts", "constants/pricing/pricing.types.ts"]);
  const root = new URL("../../", import.meta.url);
  const found = readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => /\.(ts|tsx|json)$/.test(f) && !f.includes(".test.") && !HISTORY.has(f))
    .filter((f) => /عضوية الحماية القانونية|(12|١٢) استشارة (مبدئية|في السنة|سنوي)|(10,000|١٠٬٠٠٠|10 آلاف|١٠ آلاف) ر\.س للقضية|(23|٢٣) ديسمبر/.test(readFileSync(new URL(f.split("/").map(encodeURIComponent).join("/"), root), "utf8")));
  assert.deepEqual(found, []);
});

test("the offer from the server: only a known open state sells; a failed read is not an ended campaign", () => {
  const seats = (state: string, left = 3) => ({ campaignId: CLIENT, state, capacity: 496, active: 1, reserved: 0, seatsLeft: left, testSeats: 4, lapsed: 0, manual: 1, startsOn: "2026-12-17", endsOn: "2027-01-25" });
  const body = founderPlanOffersToApi({ [CLIENT]: seats("open"), [COMPANY]: { ...seats("full", 0), campaignId: COMPANY } } as never);
  assert.deepEqual(body.plans?.[CLIENT], { state: "open", seatsLeft: 3, capacity: 496, endsOn: "2027-01-25" }, "no internal count leaves the server");
  const read = founderPlanOffersFromApi(JSON.parse(JSON.stringify(body)));
  assert.equal(read[CLIENT].state, "open");
  assert.equal(read[COMPANY].state, "full");
  for (const bad of [null, {}, { plans: null }, { plans: { [CLIENT]: { state: "sale" } } }, { plans: { [CLIENT]: { state: "open", seatsLeft: 0, capacity: 9 } } }]) {
    assert.equal(founderPlanOffersFromApi(bad)[CLIENT].state, "unavailable", JSON.stringify(bad));
  }
  assert.equal(founderPlanSeatsLine(read[CLIENT]), "المقاعد المتبقية: ٣ من ٤٩٦");
  assert.equal(founderPlanSeatsLine(read[COMPANY]), null);
});

test("the button: a closed, paused, full or over sale says so and never sells", () => {
  for (const [state, words] of [["full", /اكتملت المقاعد/], ["ended", /انتهى العرض/], ["pre", /لم يبدأ/], ["paused", /غير مفتوح/], ["closed", /غير متاح/], ["unavailable", /تعذّر/]] as const) {
    for (const signedIn of [true, false]) {
      const c = cta(CLIENT, { offer: { ...open, state }, signedIn });
      assert.equal(c.kind, "closed", state);
      assert.match(c.labelAr, words);
      assert.equal("href" in c, false);
    }
  }
  assert.equal(cta(CLIENT, { offer: null }).kind, "loading");
  assert.equal(cta(CLIENT, { offer: { ...open, state: "full" }, member: true }).kind, "member", "his status, whatever the sale does");
  assert.equal(cta(CLIENT, { gateway: { disabled: true, provider: null, loading: false } }).kind, "closed");
  assert.equal(cta(CLIENT, { gateway: { ...ON, loading: true } }).kind, "loading");
  assert.equal(cta(CLIENT, { member: "loading" }).kind, "loading");
});

test("the button: guest, the wrong account type, the buyer", () => {
  const guest = cta(CLIENT, { signedIn: false, userType: null });
  assert.equal(guest.kind, "guest");
  for (const t of ["corporate", "lawyer", "firm", "provider", "micro", null]) {
    const c = cta(CLIENT, { userType: t });
    assert.equal(c.kind, "closed", String(t));
    assert.match(c.labelAr, /حسابات الأفراد/);
  }
  assert.match(cta(COMPANY).labelAr, /حسابات الشركات/);
  const buy = cta(COMPANY, { userType: "corporate" });
  assert.equal(buy.kind, "checkout");
  assert.equal(buy.kind === "checkout" && buy.href, founderPlanCheckoutPath(COMPANY));
});

test("campaign and returnTo survive sign-in, sign-up and checkout, whole", () => {
  for (const id of FOUNDER_PLAN_CAMPAIGN_IDS) {
    const path = founderPlanCheckoutPath(id);
    const card = FOUNDER_PLAN_CARDS[id];
    const url = new URL(path, "https://x.invalid");
    assert.deepEqual([...url.searchParams], [["item", id], ["billing", "yearly"], ["campaign", id], ["returnTo", card.href]]);
    assert.equal(parseCheckoutQuery(id, "yearly").ok, true);
    const c = cta(id, { signedIn: false });
    assert.ok(c.kind === "guest");
    // the sign-in link, and the sign-up form of the one account type the plan is sold to
    const login = new URL(c.href, "https://x.invalid");
    assert.equal(login.pathname, "/login");
    assert.equal(nextFromSearch(login.search), path);
    const register = new URL(c.registerHref, "https://x.invalid");
    assert.equal(register.pathname, "/register/client");
    assert.equal(register.searchParams.get("type"), id === CLIENT ? "individual" : "company");
    assert.equal(nextFromSearch(register.search), path);
    assert.equal(signupHrefForNext(path), c.registerHref);
    assert.deepEqual(signupFormForNext(path), { form: "client", type: id === CLIENT ? "individual" : "company" });
    // /checkout reads them back and writes them into its own sign-in redirect
    assert.deepEqual(checkoutCarry({ campaign: id, returnTo: card.href }), { campaign: id, returnTo: card.href, query: `&campaign=${id}&returnTo=${encodeURIComponent(card.href)}` });
  }
  assert.equal(founderPlanFromNext(founderPlanCheckoutPath(CLIENT)), CLIENT);
  for (const other of [null, "/checkout?item=ind-ai&billing=yearly", "/founder/client", "https://x.example/checkout?item=client-founder-2026"]) assert.equal(founderPlanFromNext(other), null);
});

test("returnTo stays on this site, and never opens a sign-in page or another checkout", () => {
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)", "/login?next=/x", "/register", "/checkout?item=ind-ai", "/verify-phone", "", undefined, ["/founder/client", "/x"], `/${"a".repeat(400)}`]) {
    assert.deepEqual(checkoutCarry({ returnTo: bad as never }), { campaign: null, returnTo: null, query: "" }, String(bad));
  }
  for (const bad of ["a b", "<x>", "x".repeat(80), "a&b=c"]) assert.equal(checkoutCarry({ campaign: bad }).campaign, null, bad);
  const page = src("app/checkout/page.tsx");
  assert.match(page, /const carry = checkoutCarry\(sp\);/);
  assert.match(page, /\$\{carry\.query\}`;/, "the sign-in redirect keeps them");
  assert.doesNotMatch(page, /carry\.campaign/, "the campaign in a link decides nothing: the item does");
});

test("review H1 / L6 / M2: the questions say what happens when the hold runs out, who holds a free smart plan, and a sale not open", () => {
  for (const p of ["client", "business"]) {
    const page = src(`app/founder/${p}/page.tsx`);
    assert.match(page, /جدّدنا الحجز أولاً، فإن لم يبقَ مقعد متاح توقّف الدفع ولم يُخصم منك شيء/, p);
    assert.match(page, /يُردّ المبلغ كاملاً/, p);
  }
  assert.match(src("app/founder/client/page.tsx"), /في آخر ٧ أيام منها/);
  const paused = founderPlanCta(CLIENT, { ...base, offer: { ...open, state: "paused" } });
  assert.equal(paused.labelAr, "البيع غير مفتوح حالياً", "true before the first opening and after a pause alike");
});

test("review L5: the price card adds VAT the way checkout does — the live setting, never a guess below the real total", () => {
  for (const id of FOUNDER_PLAN_CAMPAIGN_IDS) {
    const c = FOUNDER_PLAN_CARDS[id];
    const withVat = [["ضريبة القيمة المضافة ١٥٪", `${c.vatAr} ر.س`], ["الإجمالي شاملاً الضريبة", `${c.totalAr} ر.س`], ["المدة", "سنة من تاريخ التفعيل"]];
    assert.deepEqual(founderPlanPriceRows(id, true), withVat, id);
    assert.deepEqual(founderPlanPriceRows(id, null), withVat, `${id}: unknown keeps the larger figure`);
    assert.deepEqual(founderPlanPriceRows(id, false), [
      ["ضريبة القيمة المضافة", "لا تُضاف قبل إدخال الرقم الضريبي"],
      ["الإجمالي", `${c.priceAr} ر.س`],
      ["المدة", "سنة من تاريخ التفعيل"],
    ], id);
  }
  const landing = src("app/founder/_components/FounderPlanLanding.tsx");
  assert.match(landing, /<FounderPlanPriceRows id=\{id\} \/>/);
  assert.doesNotMatch(landing, /ضريبة القيمة المضافة ١٥٪/);
  assert.match(src("app/founder/_components/FounderPlanJoin.tsx"), /founderPlanPriceRows\(id, useVatRegistered\(\)\)/);
});

test("the pages, the route and the sign-up step", () => {
  for (const p of ["client", "business"]) {
    const page = src(`app/founder/${p}/page.tsx`);
    assert.match(page, /buildMetadata\(/);
    assert.match(page, new RegExp(`path: "/founder/${p}"`));
    assert.match(src("app/sitemap.ts"), new RegExp(`url: "/founder/${p}"`));
  }
  const route = src("app/api/v1/campaigns/founder-plans/route.ts");
  assert.match(route, /force-dynamic/);
  assert.match(route, /readFounderPlanSeats\(/);
  assert.match(src("app/register/client/page.tsx"), /founderPlanFromNext\(/, "the plans step says the founder choice is kept");
});

// Owner v11 (20 Dec 2026, Q4): the page said 15 % on top-ups in one line and 5 % on the
// 100 pack in the next. Checkout gives a client founder 15 % on it (decideTopupTerms):
// the 5 % is the ordinary yearly subscriber's.
test("the client founder's two packs are shown at what checkout charges him", () => {
  const offers = { bonus: { "topup-100": 0, "topup-250": 20 }, annual: { "ind-ai": { "topup-100": 5, "topup-250": 15 } } };
  assert.deepEqual(founderClientTopupLines(offers), [
    "شحن ١٠٠ (١٠٠ نقطة)، بخصم ١٥٪ قبل الضريبة",
    "شحن ٢٥٠ — ٣٠٠ نقطة (منها ٥٠ نقطة مكافأة)، بخصم ١٥٪ قبل الضريبة",
  ]);
  // The founder's discount stands alone when it is worth more than the bonus, which then goes.
  assert.deepEqual(founderClientTopupLines({ bonus: { "topup-100": 10 }, annual: {} })[0], "شحن ١٠٠ (١٠٠ نقطة)، بخصم ١٥٪ قبل الضريبة");
  // A bonus worth more than the discount: the points, and no percent.
  assert.deepEqual(founderClientTopupLines({ bonus: { "topup-100": 40 }, annual: {} })[0], "شحن ١٠٠ — ١٤٠ نقطة (منها ٤٠ نقطة مكافأة)");
  assert.deepEqual(founderClientTopupLines(null), []);
});
