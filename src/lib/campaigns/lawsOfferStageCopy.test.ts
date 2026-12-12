/**
 * l28 Track O — what /laws-offer and /laws-offer-terms say in each stage
 * (lawsOfferStageCopy.ts; owner's 3-stage HTML spec, 6 Dec 2026).
 *
 *   - legacy: nothing (null) — the page renders exactly as before l28;
 *   - free with the start set: the price-rise line and the countdown label,
 *     the owner's words once stage 1 has begun, the dated line before it;
 *   - paid150 / paid300: the owner's hero, CTA, countdown label (paid150
 *     only), FAQ and terms words; every amount from the price book and the
 *     VAT rule, never typed; no «مجاناً بالكامل», «٠ ر.س» or LAWYER30;
 *   - the paid card's view per viewer, from the SQL gate the viewer route
 *     returns (the gate checkout asks);
 *   - an exclusive end (ends_at = 20 Dec 00:00 Riyadh) names 19 Dec as the
 *     last day.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/campaigns/lawsOfferStageCopy.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";

import { PAYABLE_ITEMS, type PayableItem } from "../payments/catalog.ts";
import { lawsOfferSaving } from "./lawsOfferV4.ts";
import { lawsOfferStageAt, lawsOfferStageBetween, LAWS_OFFER_ITEM_ID } from "./lawsOfferStage.ts";
import {
  LAWS_OFFER_CHECKOUT_HREF,
  LAWS_OFFER_FAQ_PRICE_Q,
  LAWS_OFFER_PAID_PAGE_AR,
  LAWS_OFFER_REFRESH_DELAY_MS,
  LAWS_OFFER_REFRESH_RETRY_MS,
  LAWS_OFFER_REFRESH_TRIES,
  LAWS_OFFER_VIDEO_CARD_AT_S,
  lawsOfferZeroRetry,
  LAWS_OFFER_VIEWER_ENDPOINT,
  stopPaidVideoForCard,
  freeCountdownLabel,
  lastInstantMs,
  lawsOfferGateWire,
  lawsOfferFreeStageCopy,
  lawsOfferPaidCopy,
  lawsOfferPaidPrice,
  lawsOfferPaidViewFor,
  sarFixedAr,
  viewerLawsOfferGate,
  type LawsOfferPaidCopy,
} from "./lawsOfferStageCopy.ts";
import { lawsOfferTermsItems, lawsOfferTermsTitle, LAWS_OFFER_TERMS_TITLE } from "./lawsOfferTerms.ts";
import { LAWS_OFFER_PENDING_AR } from "./lawsOfferCheckout.ts";
import { buildLibraryOfferJsonLd } from "../publicSeo/structuredData.ts";

const START = Date.parse("2026-12-10T00:00:00+03:00");
const SAVING = lawsOfferSaving();

/** Every string inside a copy object, flattened. */
function allStrings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(allStrings);
  if (v && typeof v === "object") return Object.values(v).flatMap(allStrings);
  return [];
}

function paid(stage: "paid150" | "paid300", vatPercent = 15, catalog?: Readonly<Record<string, PayableItem>>): LawsOfferPaidCopy {
  const c = lawsOfferPaidCopy({
    stage,
    vatPercent,
    saving: SAVING,
    stageLastDayAr: stage === "paid150" ? "١٨ يناير ٢٠٢٧" : null,
    ...(catalog ? { catalog } : {}),
  });
  assert.ok(c, `${stage}: copy expected`);
  return c;
}

test("sarFixedAr: always two decimals, grouped (the owner's «٣٤٥٫٠٠»)", () => {
  assert.equal(sarFixedAr(17_250), "١٧٢٫٥٠");
  assert.equal(sarFixedAr(34_500), "٣٤٥٫٠٠");
  assert.equal(sarFixedAr(15_000), "١٥٠٫٠٠");
  assert.equal(sarFixedAr(269_900), "٢٬٦٩٩٫٠٠");
});

test("lastInstantMs: an exclusive end names the day before it; 23:59:59 ends keep their day", () => {
  const free = lawsOfferStageAt(START, START).endsAt!;
  assert.equal(free, "2026-12-19T21:00:00.000Z");
  assert.equal(lastInstantMs(free), Date.parse(free) - 1);
  assert.equal(new Date(lastInstantMs(free) + 3 * 3_600_000).toISOString().slice(0, 10), "2026-12-19");
  assert.equal(new Date(lastInstantMs("2027-01-31T23:59:59+03:00") + 3 * 3_600_000).toISOString().slice(0, 10), "2027-01-31");
  assert.ok(Number.isNaN(lastInstantMs(null)));
  assert.ok(Number.isNaN(lastInstantMs("soon")));
});

test("lawsOfferPaidPrice: paid stages from the book + VAT; free and legacy have no price", () => {
  assert.equal(lawsOfferPaidPrice("legacy", 15), null);
  assert.equal(lawsOfferPaidPrice("free", 15), null);
  assert.deepEqual(lawsOfferPaidPrice("paid150", 15), {
    stage: "paid150",
    netHalalas: 15_000,
    totalHalalas: 17_250,
    vatPercent: 15,
    netAr: "١٥٠",
    totalAr: "١٧٢٫٥٠",
    vatAr: "١٥",
  });
  assert.equal(lawsOfferPaidPrice("paid300", 15)?.totalAr, "٣٤٥٫٠٠");
  assert.equal(lawsOfferPaidPrice("paid150", 0)?.totalHalalas, 15_000);
  assert.equal(lawsOfferPaidPrice("paid150", 0)?.vatPercent, 0);
});

test("free stage, start set and reached (l30): the dated line from the settings, never a stage length (fix round 1, review M3: «+ الضريبة» with VAT)", () => {
  // owner package v3 12-11: free until 31 Dec 2026 — the free end is the stored paid150 start, not start + 10 days
  const info = lawsOfferStageBetween(START, Date.parse("2027-01-01T00:00:00+03:00"), null, START + 3_600_000);
  const c = lawsOfferFreeStageCopy(info, START + 3_600_000, "٣١ ديسمبر ٢٠٢٦", 15);
  assert.deepEqual(c, {
    heroLineAr: "المرحلة الترحيبية الأولى: سارٍ مجاناً حتى نهاية يوم ٣١ ديسمبر ٢٠٢٦ بتوقيت الرياض — يرتفع السعر بعدها تلقائياً إلى ١٥٠ ر.س + الضريبة",
    countdownLabelAr: "المرحلة ١ (مجاناً): فعّل قبل انتهاء العدّاد — يرتفع السعر بعدها إلى ١٥٠ ر.س + الضريبة",
    faq: {
      q: "كم سعر الباقة الترحيبية ومدة المرحلة الحالية؟",
      // N-07 (owner package v3): the 300 date is not decided — 300 comes on a date announced later
      a: "العرض اليوم بـ ٠ ر.س حتى نهاية يوم ٣١ ديسمبر ٢٠٢٦ بتوقيت الرياض، ثم ١٥٠ ر.س قبل الضريبة، ثم ٣٠٠ ر.س قبل الضريبة في موعد يُعلن لاحقاً. والعرض مرة واحدة لكل محامٍ مرخّص، دون تجديد تلقائي.",
    },
  });
  assert.doesNotMatch(c!.faq.a, /يثبت السعر/);
  // VAT 0 (before the VAT number is saved, test mode): no VAT wording on the price-rise line
  const noVat = lawsOfferFreeStageCopy(info, START + 3_600_000, "٣١ ديسمبر ٢٠٢٦", 0)!;
  assert.equal(noVat.heroLineAr, "المرحلة الترحيبية الأولى: سارٍ مجاناً حتى نهاية يوم ٣١ ديسمبر ٢٠٢٦ بتوقيت الرياض — يرتفع السعر بعدها تلقائياً إلى ١٥٠ ر.س");
  assert.equal(noVat.countdownLabelAr, "المرحلة ١ (مجاناً): فعّل قبل انتهاء العدّاد — يرتفع السعر بعدها إلى ١٥٠ ر.س");
  assert.doesNotMatch(noVat.heroLineAr + noVat.countdownLabelAr, /الضريبة/);
  assert.doesNotMatch(allStrings(c).join("\n") + allStrings(noVat).join("\n"), /١٠ أيام|لمدة شهر واحد/);
});

test("free stage before the start (free since 1 Dec): dated, never «١٠ أيام فقط» (the count shows more)", () => {
  const now = Date.parse("2026-12-07T12:00:00+03:00");
  const c = lawsOfferFreeStageCopy(lawsOfferStageAt(START, now), now, "١٩ ديسمبر ٢٠٢٦", 15);
  assert.ok(c);
  assert.equal(c.heroLineAr, "المرحلة الترحيبية الأولى: سارٍ مجاناً حتى نهاية يوم ١٩ ديسمبر ٢٠٢٦ بتوقيت الرياض — يرتفع السعر بعدها تلقائياً إلى ١٥٠ ر.س + الضريبة");
  assert.equal(c.countdownLabelAr, "المرحلة ١ (مجاناً): فعّل قبل انتهاء العدّاد — يرتفع السعر بعدها إلى ١٥٠ ر.س + الضريبة");
  assert.doesNotMatch(c.heroLineAr + c.countdownLabelAr + c.faq.a, /١٠ أيام/);
  assert.match(c.faq.a, /^العرض اليوم بـ ٠ ر\.س حتى نهاية يوم ١٩ ديسمبر ٢٠٢٦ بتوقيت الرياض، ثم ١٥٠ ر\.س/);
  // no readable day → no date, still no «١٠ أيام»
  const undated = lawsOfferFreeStageCopy(lawsOfferStageAt(START, now), now, null, 15);
  assert.equal(undated?.heroLineAr, "المرحلة الترحيبية الأولى: سارٍ مجاناً لفترة محدودة — يرتفع السعر بعدها تلقائياً إلى ١٥٠ ر.س + الضريبة");
});

test("free-stage copy: none in legacy (empty key) or in a paid stage", () => {
  assert.equal(lawsOfferFreeStageCopy(lawsOfferStageAt(null, START), START, null, 15), null);
  const later = START + 11 * 86_400_000;
  assert.equal(lawsOfferFreeStageCopy(lawsOfferStageAt(START, later), later, null, 15), null);
});

test("the free line's «١٥٠» is the book's paid150 price, not typed", () => {
  const book = { ...PAYABLE_ITEMS, [LAWS_OFFER_ITEM_ID]: { ...PAYABLE_ITEMS[LAWS_OFFER_ITEM_ID]!, stagePrices: { paid150: 17_500, paid300: 30_000 } } };
  const c = lawsOfferFreeStageCopy(lawsOfferStageAt(START, START), START, "١٩ ديسمبر ٢٠٢٦", 15, book);
  assert.match(c!.heroLineAr, /إلى ١٧٥ ر\.س \+ الضريبة$/);
  assert.equal(paid("paid150", 15, book).priceAr, "١٧٥ ر.س");
  assert.equal(paid("paid150", 15, book).totalLineAr, "(٢٠١٫٢٥ ر.س شاملة الضريبة ١٥٪) · لمرة واحدة");
});

test("paid150: the owner's stage-2 words, amounts from the book and VAT", () => {
  const c = paid("paid150");
  assert.equal(c.stage, "paid150");
  assert.equal(c.priceAr, "١٥٠ ر.س");
  assert.equal(c.totalLineAr, "(١٧٢٫٥٠ ر.س شاملة الضريبة ١٥٪) · لمرة واحدة");
  assert.deepEqual(c.value, { prefixAr: "بدلاً من حتى", amountAr: "٢٬٦٩٩ ر.س", struck: true });
  assert.equal(c.badgeAr, null);
  assert.equal(c.headlineAr, "احصل على شهر في المكتبة القانونية + مذكرة قانونية متكاملة بـ ١٥٠ ر.س فقط");
  // l30: the stage's end is the admin's paid300 date (here a set one), never a typed length
  assert.equal(
    c.leadAr,
    "عرض المرحلة الثانية حتى نهاية يوم ١٨ يناير ٢٠٢٧ بتوقيت الرياض، ويُمنح لمرة واحدة فقط عند التسجيل للمحامي المرخّص قبل تثبيت السعر النهائي على ٣٠٠ ر.س.",
  );
  assert.equal(c.countdownLabelAr, "المرحلة ٢ (سعر ١٥٠ ر.س): متبقٍ على التثبيت الدائم بسعر ٣٠٠ ر.س");
  assert.equal(c.ctaAr, "اشترك بالعرض الترحيبي (١٥٠ ر.س) الآن");
  assert.equal(c.ctaHref, LAWS_OFFER_CHECKOUT_HREF);
  assert.equal(LAWS_OFFER_CHECKOUT_HREF, "/checkout?item=laws-offer&billing=once");
});

test("paid300: the owner's stage-3 words, fixed price, no countdown", () => {
  const c = paid("paid300");
  assert.equal(c.priceAr, "٣٠٠ ر.س");
  assert.equal(c.totalLineAr, "(٣٤٥٫٠٠ ر.س شاملة الضريبة ١٥٪) · سعر ثابت عند التسجيل");
  assert.deepEqual(c.value, { prefixAr: "قيمة منفردة حتى", amountAr: "٢٬٦٩٩ ر.س", struck: false });
  assert.equal(c.badgeAr, "السعر الترحيبي الثابت (متاح لمرة واحدة عند التسجيل لكل محامٍ مرخّص جديد)");
  assert.equal(c.headlineAr, "الباقة الترحيبية للمحامي الجديد: مذكرة قانونية + شهر كامل بالمكتبة بـ ٣٠٠ ر.س");
  assert.equal(
    c.leadAr,
    "عرض ثابت لمرة واحدة فقط عند التسجيل للمحامي المرخّص: تشمل صياغة مذكرة كاملة عبر الصائغ القانوني + اشتراك ٣٠ يوماً في المكتبة القانونية بلا تجديد تلقائي.",
  );
  assert.equal(c.countdownLabelAr, null);
  assert.equal(c.ctaAr, "فعّل الباقة الترحيبية (٣٠٠ ر.س) الآن");
  assert.equal(c.ctaHref, LAWS_OFFER_CHECKOUT_HREF);
});

test("paid copy never says free, ٠ ر.س, LAWYER30 or the old 31-Jan end", () => {
  for (const stage of ["paid150", "paid300"] as const) {
    const text = [...allStrings(paid(stage)), ...allStrings(LAWS_OFFER_PAID_PAGE_AR)].join("\n");
    assert.doesNotMatch(text, /مجاناً بالكامل/, stage);
    assert.doesNotMatch(text, /(^|[^٠-٩])٠ ر\.س/, stage);
    assert.doesNotMatch(text, /٠٫٠٠/, stage);
    assert.doesNotMatch(text, /LAWYER30/, stage);
    assert.doesNotMatch(text, /بلا بطاقة|دون بطاقة|بدون بطاقة/, stage);
    assert.doesNotMatch(text, /٣١ يناير/, stage);
  }
});

test("paid150 with no paid300 date set (l30, owner package v3 12-11): no end date, no stage length, no countdown", () => {
  const c = lawsOfferPaidCopy({ stage: "paid150", vatPercent: 15, saving: SAVING, stageLastDayAr: null });
  assert.ok(c);
  assert.equal(
    c.leadAr,
    "عرض المرحلة الثانية، ويُمنح لمرة واحدة فقط عند التسجيل للمحامي المرخّص قبل تثبيت السعر النهائي على ٣٠٠ ر.س في موعد يُعلن لاحقاً.",
  );
  assert.equal(c.countdownLabelAr, null);
  const text = allStrings(c).join("\n");
  assert.doesNotMatch(text, /حتى نهاية يوم|لمدة شهر واحد|متبقٍ على التثبيت/);
  assert.match(text, /٣٠٠ ر\.س/); // the fixed price is still named, without a date
});

// N-07 fix pass F3 (owner package v3): with no paid300 date, 300 comes «في موعد يُعلن لاحقاً» — never an
// undated «then 300» that lapses on 1 Jan; with the date set, the dated wording stays.
test("paid150 with no paid300 date: the lead, the price FAQ and the terms say 300 comes on a date announced later", () => {
  const c = lawsOfferPaidCopy({ stage: "paid150", vatPercent: 15, saving: SAVING, stageLastDayAr: null });
  assert.ok(c);
  const price = c.faq.find((x) => x.q === LAWS_OFFER_FAQ_PRICE_Q);
  assert.ok(price);
  assert.equal(
    price.a,
    "في المرحلة الحالية ١٥٠ ر.س قبل الضريبة (١٧٢٫٥٠ ر.س شاملة ضريبة القيمة المضافة ١٥٪) تُدفع مرة واحدة، ثم يثبت السعر على ٣٠٠ ر.س قبل الضريبة في موعد يُعلن لاحقاً للمحامي المرخّص عند تسجيله. ويسري عليك السعر الظاهر في صفحة الدفع وقت الشراء.",
  );
  assert.equal(
    c.termsPriceAr,
    "سعر العرض في المرحلة الحالية ١٥٠ ر.س قبل الضريبة (١٧٢٫٥٠ ر.س شاملة ضريبة القيمة المضافة ١٥٪)، ثم ٣٠٠ ر.س قبل الضريبة في موعد يُعلن لاحقاً. يسري عليك السعر الظاهر في صفحة الدفع وقت الشراء.",
  );
  // no string of the stage names 300 without «في موعد يُعلن لاحقاً»
  for (const t of allStrings(c).filter((x) => /٣٠٠ ر\.س/.test(x))) assert.match(t, /٣٠٠ ر\.س[^.]*في موعد يُعلن لاحقاً/, t);
});

test("paid150 with the paid300 date set: the dated wording, never «يُعلن لاحقاً»", () => {
  const c = paid("paid150");
  for (const t of [c.leadAr, c.termsPriceAr, ...c.faq.map((x) => x.a)].filter((x) => /٣٠٠ ر\.س/.test(x))) {
    assert.match(t, /حتى نهاية يوم ١٨ يناير ٢٠٢٧ بتوقيت الرياض/, t);
    assert.doesNotMatch(t, /يُعلن لاحقاً/, t);
  }
});

test("paid copy with no saving names no value; VAT 0 names no percentage", () => {
  const c = lawsOfferPaidCopy({ stage: "paid150", vatPercent: 15, saving: null, stageLastDayAr: null });
  assert.equal(c?.value, null);
  const z = paid("paid150", 0);
  assert.equal(z.totalLineAr, "(المبلغ النهائي ١٥٠٫٠٠ ر.س) · لمرة واحدة");
  assert.doesNotMatch(allStrings(z).join("\n"), /١٥٪/);
});

test("lawsOfferPaidCopy: null outside the paid stages", () => {
  for (const stage of ["legacy", "free"] as const) {
    assert.equal(lawsOfferPaidCopy({ stage, vatPercent: 15, saving: SAVING, stageLastDayAr: null }), null);
  }
});

test("paid FAQ: the price and stage, once per lawyer (per account, never «رقم الهوية»), no renewal", () => {
  const f150 = paid("paid150").faq;
  const price150 = f150.find((x) => x.q === "كم سعر الباقة الترحيبية ومدة المرحلة الحالية؟");
  assert.ok(price150);
  assert.match(price150.a, /١٥٠ ر\.س قبل الضريبة \(١٧٢٫٥٠ ر\.س شاملة ضريبة القيمة المضافة ١٥٪\)/);
  assert.match(price150.a, /حتى نهاية يوم ١٨ يناير ٢٠٢٧ بتوقيت الرياض/);
  assert.match(price150.a, /٣٠٠ ر\.س قبل الضريبة/);
  const once = f150.find((x) => x.q === "هل يمكن الاستفادة من العرض أكثر من مرة؟");
  assert.ok(once);
  assert.match(once.a, /^لا\./);
  assert.doesNotMatch(once.a, /الهوية/);
  const renew = f150.find((x) => x.q === "هل يوجد تجديد تلقائي بعد انتهاء الشهر؟");
  assert.match(renew!.a, /^لا\./);

  const price300 = paid("paid300").faq.find((x) => x.q === "كم سعر الباقة الترحيبية ومدة المرحلة الحالية؟");
  assert.match(price300!.a, /٣٠٠ ر\.س قبل الضريبة \(٣٤٥٫٠٠ ر\.س شاملة ضريبة القيمة المضافة ١٥٪\)/);
  assert.doesNotMatch(price300!.a, /١٥٠/);
});

test("the paid card's view per viewer: the gate checkout asks, never a guess", () => {
  const base = { userLoading: false, signedIn: true, timedOut: false };
  assert.equal(lawsOfferPaidViewFor({ ...base, userLoading: true, gate: "loading" }), "loading");
  assert.equal(lawsOfferPaidViewFor({ ...base, userLoading: true, gate: "loading", timedOut: true }), "retry");
  assert.equal(lawsOfferPaidViewFor({ ...base, signedIn: false, gate: "loading" }), "guest");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: "loading" }), "loading");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: "loading", timedOut: true }), "retry");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: null }), "retry");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: true, stage: "paid150" } }), "eligible");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "not_advocate_lawyer" } }), "ineligible");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "license_verification_required" } }), "verify");
  assert.equal(
    lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "license_verification_required", verificationStatus: "pending" } }),
    "verify_pending",
  );
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "already_claimed" } }), "claimed");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "library_active" } }), "active");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "something_new" } }), "retry");
  // fix round 1 (review I2a): a PAID pending order → «قيد المعالجة»; his own OPEN order is checkout's to supersede → the buy button
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "order_pending", orderStatus: "paid", stage: "paid150" } }), "pending");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "order_pending", orderStatus: "initiated", stage: "paid150" } }), "eligible");
  assert.equal(lawsOfferPaidViewFor({ ...base, gate: { ok: false, error: "order_pending", orderStatus: "created" } }), "pending");
  assert.equal(LAWS_OFFER_PAID_PAGE_AR.pending, LAWS_OFFER_PENDING_AR);
});

test("the paid card asks the viewer route for the gate explicitly (other callers pay no extra RPC)", () => {
  assert.equal(LAWS_OFFER_VIEWER_ENDPOINT, "/api/v1/library/trial?lawsOffer=1");
});

test("viewerLawsOfferGate: the viewer route's `lawsOffer` field, parsed as checkout parses it", () => {
  assert.deepEqual(viewerLawsOfferGate(true, { state: "closed", lawsOffer: { ok: true, stage: "paid300" } }), { ok: true, stage: "paid300" });
  assert.deepEqual(viewerLawsOfferGate(true, { lawsOffer: { ok: false, error: "already_claimed" } }), { ok: false, error: "already_claimed" });
  assert.equal(viewerLawsOfferGate(true, { state: "closed" }), null);
  assert.equal(viewerLawsOfferGate(false, { lawsOffer: { ok: true, stage: "paid150" } }), null);
  assert.equal(viewerLawsOfferGate(true, { lawsOffer: { ok: true, stage: "soon" } }), null);
});

test("terms: legacy and free unchanged; paid names the price, payment once, and no coupon or card promise", () => {
  const legacy = lawsOfferTermsItems({ startsOnAr: "١ ديسمبر ٢٠٢٦", endsOnAr: "١٩ ديسمبر ٢٠٢٦", saving: SAVING });
  assert.deepEqual(lawsOfferTermsItems({ startsOnAr: "١ ديسمبر ٢٠٢٦", endsOnAr: "١٩ ديسمبر ٢٠٢٦", saving: SAVING, paid: null }), legacy);
  assert.equal(lawsOfferTermsTitle(null), LAWS_OFFER_TERMS_TITLE);

  for (const stage of ["paid150", "paid300"] as const) {
    const c = paid(stage);
    const items = lawsOfferTermsItems({ startsOnAr: null, endsOnAr: null, saving: SAVING, paid: c });
    const text = items.flatMap((i) => [i.title, ...i.paragraphs]).join("\n");
    assert.doesNotMatch(text, /LAWYER30|٠٫٠٠|بلا بطاقة|لا نطلب بطاقتك/, stage);
    assert.match(text, new RegExp(`${c.priceAr} قبل الضريبة`), stage);
    assert.match(text, /دفعة واحدة/, stage);
    assert.match(text, /لا تُطبَّق أكواد الخصم/, stage);
    assert.match(text, /٣٠ يوماً كاملة من لحظة الدفع/, stage);
    assert.doesNotMatch(lawsOfferTermsTitle(c), /LAWYER30/, stage);
    // the same sections, in the same order
    assert.deepEqual(items.map((i) => i.id), legacy.map((i) => i.id), stage);
  }
  const t150 = lawsOfferTermsItems({ startsOnAr: null, endsOnAr: null, saving: SAVING, paid: paid("paid150") })
    .flatMap((i) => i.paragraphs)
    .join("\n");
  assert.match(t150, /حتى نهاية يوم ١٨ يناير ٢٠٢٧ بتوقيت الرياض/);
});

test("JSON-LD: paid stages price the offer at the stage's net, no coupon; legacy/free unchanged", () => {
  const free = buildLibraryOfferJsonLd({ description: "وصف", couponCode: "LAWYER30", endsAt: "2026-12-19T21:00:00.000Z" }) as Record<string, any>;
  assert.equal(free.offers.price, "0.00");
  // an exclusive end names the day before it
  assert.equal(free.offers.priceValidUntil, "2026-12-19");

  const c150 = paid("paid150");
  const ld150 = buildLibraryOfferJsonLd({
    description: "وصف",
    couponCode: "LAWYER30",
    endsAt: "2027-01-18T21:00:00.000Z",
    paid: { netHalalas: c150.price.netHalalas, nameAr: c150.jsonLdNameAr },
  }) as Record<string, any>;
  assert.equal(ld150.offers.price, "150.00");
  assert.equal(ld150.offers.priceValidUntil, "2027-01-18");
  assert.equal(ld150.name, "عرض المكتبة القانونية والمذكرة — للمحامي المرخّص (١٥٠ ر.س)");
  assert.doesNotMatch(JSON.stringify(ld150), /LAWYER30|"0\.00"/);
  assert.equal(ld150.offers.priceSpecification[0].price, "150.00");

  const c300 = paid("paid300");
  const ld300 = buildLibraryOfferJsonLd({
    description: "وصف",
    couponCode: "LAWYER30",
    endsAt: null,
    paid: { netHalalas: c300.price.netHalalas, nameAr: c300.jsonLdNameAr },
  }) as Record<string, any>;
  assert.equal(ld300.offers.price, "300.00");
  assert.equal("priceValidUntil" in ld300.offers, false);
});

test("lawsOfferGateWire: the viewer route sends the gate in the SQL's own shape, read back unchanged", () => {
  const gates = [
    { ok: true as const, stage: "paid150" as const },
    { ok: false as const, error: "already_claimed" },
    { ok: false as const, error: "license_verification_required", verificationStatus: "pending" },
    { ok: false as const, error: "not_advocate_lawyer", userType: "individual" },
    // fix round 1 (review I2a)
    { ok: false as const, error: "order_pending", orderStatus: "paid", stage: "paid300" as const },
  ];
  for (const g of gates) {
    assert.deepEqual(viewerLawsOfferGate(true, { state: "closed", lawsOffer: lawsOfferGateWire(g) }), g);
  }
  assert.deepEqual(lawsOfferGateWire({ ok: false, error: "license_verification_required", verificationStatus: "pending" }), {
    ok: false,
    error: "license_verification_required",
    verification_status: "pending",
  });
});

test("freeCountdownLabel: from the stage API, only in the free stage and only when it counts to the same end", () => {
  const now = START + 3_600_000;
  // l30: the free end is the stored paid150 start (1 Jan 2027 00:00 Riyadh), the LAWYER30 row ends with it
  const reply = { stage: "free" as const, endsAt: "2026-12-31T21:00:00.000Z", net: 0, vatPercent: 15, total: 0, serverNow: new Date(now).toISOString() };
  assert.equal(
    freeCountdownLabel({ reply, campaignEndsAt: "2027-01-01T00:00:00+03:00", nowMs: now, lastDayAr: "٣١ ديسمبر ٢٠٢٦" }),
    "المرحلة ١ (مجاناً): فعّل قبل انتهاء العدّاد — يرتفع السعر بعدها إلى ١٥٠ ر.س + الضريبة",
  );
  // fix round 1 (review M3): the stage API's own VAT read — 0 → no VAT wording
  assert.equal(
    freeCountdownLabel({ reply: { ...reply, vatPercent: 0 }, campaignEndsAt: reply.endsAt, nowMs: now, lastDayAr: null }),
    "المرحلة ١ (مجاناً): فعّل قبل انتهاء العدّاد — يرتفع السعر بعدها إلى ١٥٠ ر.س",
  );
  const before = Date.parse("2026-12-07T12:00:00+03:00");
  assert.equal(
    freeCountdownLabel({ reply, campaignEndsAt: reply.endsAt, nowMs: before, lastDayAr: null }),
    "المرحلة ١ (مجاناً): فعّل قبل انتهاء العدّاد — يرتفع السعر بعدها إلى ١٥٠ ر.س + الضريبة",
  );
  // the campaign row counts to another end (edited by hand): no price-rise promise beside it
  assert.equal(freeCountdownLabel({ reply, campaignEndsAt: "2027-01-31T23:59:59+03:00", nowMs: now, lastDayAr: null }), null);
  assert.equal(freeCountdownLabel({ reply: null, campaignEndsAt: reply.endsAt, nowMs: now, lastDayAr: null }), null);
  assert.equal(
    freeCountdownLabel({ reply: { ...reply, stage: "legacy", endsAt: null }, campaignEndsAt: reply.endsAt, nowMs: now, lastDayAr: null }),
    null,
  );
});

test("at a stage's zero the page re-renders a little later (the server's clock may trail the estimate)", () => {
  assert.equal(LAWS_OFFER_REFRESH_DELAY_MS, 2_000);
});

// fix round 1 (review M7): a refresh that lands while the server still renders
// the old stage is not the end — the stage API is read again, 3 s apart, at
// most 3 times, and the page refreshes once the server has moved on.
test("M7: after the zero refresh the stage API is re-read (3 tries, 3 s apart); a moved stage refreshes again", () => {
  assert.equal(LAWS_OFFER_REFRESH_RETRY_MS, 3_000);
  assert.equal(LAWS_OFFER_REFRESH_TRIES, 3);
  const at = (stage: "legacy" | "free" | "paid150" | "paid300") =>
    ({ stage, endsAt: null, net: 0, vatPercent: 15, total: 0, serverNow: "2026-12-20T00:00:05+03:00" });
  // the server has moved on: refresh (and keep the next try, in case that refresh is served stale)
  assert.deepEqual(lawsOfferZeroRetry("free", at("paid150"), 1), { refresh: true, next: true });
  assert.deepEqual(lawsOfferZeroRetry("paid150", at("paid300"), 2), { refresh: true, next: true });
  // still the old stage, or an unreadable answer: no refresh on a guess — read again while tries remain
  assert.deepEqual(lawsOfferZeroRetry("free", at("free"), 1), { refresh: false, next: true });
  assert.deepEqual(lawsOfferZeroRetry("free", null, 2), { refresh: false, next: true });
  // the last try: nothing is scheduled after it
  assert.deepEqual(lawsOfferZeroRetry("free", at("free"), LAWS_OFFER_REFRESH_TRIES), { refresh: false, next: false });
  assert.deepEqual(lawsOfferZeroRetry("free", at("paid150"), LAWS_OFFER_REFRESH_TRIES), { refresh: true, next: false });
});

test("the video's closing card (from 91.5 s, «مجاناً بالكامل — ٠ ر.س») is covered in the paid stages", () => {
  assert.equal(LAWS_OFFER_VIDEO_CARD_AT_S, 91.5);
});

// ── fix round 1 (review I1): the paid video never shows the «٠ ر.س» card ────

test("stopPaidVideoForCard: pauses, then leaves fullscreen (the standard API and iOS's own) — before the cover", async () => {
  const calls: string[] = [];
  const video = (over: Record<string, unknown> = {}) => ({
    paused: false,
    pause: () => calls.push("pause"),
    webkitDisplayingFullscreen: false,
    webkitExitFullscreen: () => calls.push("webkitExitFullscreen"),
    ...over,
  });
  const doc = (fullscreen: boolean, reject = false) => ({
    fullscreenElement: fullscreen ? {} : null,
    exitFullscreen: () => {
      calls.push("exitFullscreen");
      return reject ? Promise.reject(new Error("not allowed")) : Promise.resolve();
    },
  });

  stopPaidVideoForCard(video(), doc(true));
  assert.deepEqual(calls, ["pause", "exitFullscreen"]);

  calls.length = 0;
  stopPaidVideoForCard(video({ webkitDisplayingFullscreen: true }), doc(false));
  assert.deepEqual(calls, ["pause", "webkitExitFullscreen"], "iOS: the element's own fullscreen");

  calls.length = 0;
  stopPaidVideoForCard(video({ paused: true }), doc(false));
  // (length, not deepEqual with [] — that assertion would narrow `calls` to never[] for tsc)
  assert.equal(calls.length, 0, "already paused, not fullscreen: nothing to do (no InvalidStateError)");

  calls.length = 0;
  stopPaidVideoForCard(video({ pause: () => { calls.push("pause"); throw new Error("x"); } }), doc(true, true));
  assert.deepEqual(calls, ["pause", "exitFullscreen"], "a throwing pause still leaves fullscreen");
  await new Promise((r) => setTimeout(r, 0)); // a rejected exitFullscreen is swallowed (no unhandled rejection)

  calls.length = 0;
  stopPaidVideoForCard(video(), {});
  assert.deepEqual(calls, ["pause"], "a browser without the Fullscreen API");
});

// ── fix round 1 (review M2): the paid pages' eyebrow is the owner's spec, no false scarcity ──

test("LAWS_OFFER_PAID_PAGE_AR.eyebrow: «⚖️ للمحامي المرخّص فقط · لمرة واحدة فقط عند التسجيل», never «لفترة محدودة قبل اكتمال العدد»", () => {
  assert.equal(LAWS_OFFER_PAID_PAGE_AR.eyebrow, "⚖️ للمحامي المرخّص فقط · لمرة واحدة فقط عند التسجيل");
  assert.doesNotMatch(LAWS_OFFER_PAID_PAGE_AR.eyebrow, /لفترة محدودة|اكتمال العدد/);
});
