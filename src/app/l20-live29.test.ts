/**
 * Batch l20 (live29) — the owner's 29-Nov decisions file over seo4, and the
 * LIVE-29-03 hub fix. Each test names its negative control (the state of
 * ba7869f6, seo4, unless said otherwise).
 *
 *   T-POST-SEO-03  no «المستقل» / «وسيط» / «لا تقدم المنصة» on /, /contact,
 *                  /terms, /refund-policy, /llms.txt (the owner's live check);
 *   ٢٥٤            the online line names «ميسّر»; the card-data line is unchanged;
 *   ٢٤٣            the booking sentence is the approved one, untouched;
 *   ٢٦٤            the terms version stays, «آخر تحديث» moves, the next bump is written down;
 *   ٢٦٨            the elite plan's replacement is shown «قيد التفعيل», both parts;
 *   LIVE-29-03     a law's file index leaves its public name; the SQL view and
 *                  the code strip the same samples; the hub heading clears the navbar.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l20-live29.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CARD_DATA_AR, ONLINE_PAYMENT_AR, ONLINE_PAYMENT_EN, SAMA_GATEWAY_AR } from "../constants/feeCollection.ts";
import { CURRENT_TERMS_VERSION, TERMS_LAST_UPDATED_AR, TERMS_LAST_UPDATED_EN } from "../lib/legal/termsVersion.ts";
import { INTERMEDIARY_NOTICE_AR } from "../lib/marketplace/marketSettings.ts";
import { publicDocumentTitle, stripLawFileIndex, descriptionDocumentName } from "../lib/library/libraryMetadata.ts";
import { HUB_INTRO } from "../lib/library/libraryHubs.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** The code without its comments. */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/* ── T-POST-SEO-03 ───────────────────────────────────────────────────────── */

// Negative control: on ba7869f6 /terms («مقدمي الخدمة المستقلين») and
// legalIdentity.ts (CONTRACT_PARTIES_AR «مكتب المحاماة المستقل», printed on
// /refund-policy) fail.
test("T-POST-SEO-03: the five pages the owner checks carry no «المستقل», «وسيط» or «لا تقدم المنصة»", () => {
  for (const rel of [
    "./page.tsx",
    "../components/Footer.tsx",
    "./contact/page.tsx",
    "./terms/page.tsx",
    "./refund-policy/page.tsx",
    "../lib/publicSeo/llmsTxt.ts",
    "../constants/legalIdentity.ts",
    "../constants/feeCollection.ts",
    "../lib/payments/refundPolicy.ts",
  ]) {
    assert.doesNotMatch(code(rel), /المستقل|وسيط|لا تقدم المنصة/, rel);
  }
  assert.match(code("./terms/page.tsx"), /مقدمي الخدمة المنضمين إلى المنصة/);
});

/* ── ٢٦٥ — the exact sentence in all four places ─────────────────────────── */

// Negative control: on ba7869f6 every assertion fails (seo4 wrote «ولا تضمن المنصة نتيجة القضية»).
test("٢٦٥: the owner's sentence, word for word, in the notice, /terms §٦ and the re-accept summary", () => {
  const S = "لا تضمن المنصة نتيجة الطلب، ولا تُعدّ أميناً على أتعاب تُدفع خارجها";
  assert.equal(INTERMEDIARY_NOTICE_AR, `${S}.`);
  // Inside a clause it joins with «و»: «…، ولا تضمن المنصة نتيجة الطلب، ولا تُعدّ أميناً على أتعاب تُدفع خارجها.»
  assert.ok(read("./terms/page.tsx").includes(`، و${S}.",`), "/terms §٦ (AR)");
  assert.ok(read("../components/legal/TermsReacceptGate.tsx").includes(`، و${S}. للمتابعة`), "the re-accept summary (AR)");
  for (const rel of ["./terms/page.tsx", "../components/legal/TermsReacceptGate.tsx"]) {
    assert.doesNotMatch(read(rel), /نتيجة القضية/, rel);
  }
});

/* ── ٢٥٤ ─────────────────────────────────────────────────────────────────── */

// Negative control: on ba7869f6 the first two fail (the gateway was not named).
test("٢٥٤: the online-payment line names «ميسّر»; the card-data line is the approved one, unchanged", () => {
  assert.match(ONLINE_PAYMENT_AR, /عبر بوابة دفع مرخّصة هي «ميسّر»، ببطاقات مدى وفيزا وماستركارد\.$/);
  assert.match(ONLINE_PAYMENT_EN, /licensed payment gateway, Moyasar,/);
  assert.equal(
    CARD_DATA_AR,
    "تُدخَل بيانات البطاقة في نموذج بوابة الدفع المرخّصة نفسها، فلا تتلقى نظامي رقم البطاقة الكامل ولا رمز التحقق ولا تخزّنهما؛ وما يُحفظ لدى نظامي عند حفظ البطاقة رمزٌ تصدره البوابة مع نوع البطاقة وآخر أربعة أرقام منها وتاريخ انتهائها.",
  );
  assert.equal(SAMA_GATEWAY_AR, "ويكون الدفع الإلكتروني عبر بوابة الدفع «ميسّر» المرخّصة من البنك المركزي السعودي (SAMA).");
});

/* ── ٢٤٣ ─────────────────────────────────────────────────────────────────── */

test("٢٤٣: the consultation booking sentence is the approved one, on both screens (no «قيد التفعيل»)", () => {
  const S = "يتواصل معك فريق نظامي لتأكيد الموعد وإرسال رابط السداد عبر منصة نظامي (تُحصَّل الأتعاب للمنصة أولاً ثم تُحوَّل للمحامي)، ولا يُدفع أي مبلغ مباشرة خارج منصة نظامي.";
  for (const rel of ["./book/consultation/page.tsx", "./dashboard/client/consultation/new/page.tsx"]) {
    const src = read(rel);
    assert.ok(src.includes(S), rel);
    assert.doesNotMatch(src.slice(src.indexOf(S) - 40, src.indexOf(S) + S.length + 40), /قيد التفعيل/, rel);
  }
});

/* ── ٢٦٤ ─────────────────────────────────────────────────────────────────── */

// Negative control: on ba7869f6 the date assertions fail (٢٢ نوفمبر) and the bump note is missing.
test("٢٦٤: no re-acceptance now — the version stays; «آخر تحديث» moves; the next bump is written where it happens", () => {
  assert.equal(CURRENT_TERMS_VERSION, "2026-11-22");
  assert.equal(TERMS_LAST_UPDATED_AR, "٣٠ نوفمبر ٢٠٢٦");
  assert.equal(TERMS_LAST_UPDATED_EN, "November 30, 2026");
  const v = read("../lib/legal/termsVersion.ts");
  assert.match(v, /THE NEXT BUMP \(owner ٢٦٤\): raise CURRENT_TERMS_VERSION — once — in the\n \* batch that publishes the first new financial clause, the ٢٣٤ commission/);
});

/* ── ٢٦٨ ─────────────────────────────────────────────────────────────────── */

// Negative control: on ba7869f6 the first assertion fails (the elite card still sold «خبير موثوق ✅» as live).
test("٢٦٨: the elite plan shows the owner's replacement, both parts marked «قيد التفعيل»; no secretary", () => {
  // (Source-level: pricing.providers.ts imports icons and @/ paths node cannot load.)
  const src = code("../constants/pricing/pricing.providers.ts");
  assert.ok(src.includes('const ELITE_MARKET_ALERTS_AR = "إشعارات فورية بطلبات السوق المطابقة لتخصصك ومدينتك (قيد التفعيل)";'));
  assert.ok(src.includes('const ELITE_BADGE_PROFILE_AR = "شارة موثّق معتمد وملف مهني موسّع (قيد التفعيل)";'));
  assert.ok(src.includes("platform: [ELITE_MARKET_ALERTS_AR, ELITE_BADGE_PROFILE_AR, null, null],"));
  assert.ok(src.includes("platform: [ELITE_MARKET_ALERTS_EN, ELITE_BADGE_PROFILE_EN, null, null],"));
  assert.match(src, /const ELITE_MARKET_ALERTS_EN = "[^"]+\(coming soon\)";/);
  assert.doesNotMatch(src, /سكرتير ذكي|Smart Sec|خبير موثوق|Trusted Expert/);
  // Still true: nothing notifies a lawyer of a new market request (the reason it is «قيد التفعيل»).
  assert.match(read("../../supabase/migrations/20261206_40_nzamy_priority_minutes.sql"), /nothing notifies them of a new market request today/);
});

/* ── LIVE-29-03 ──────────────────────────────────────────────────────────── */

const SAMPLES: Array<[string, string]> = [
  ["05 نظام مزاولة المهن الهندسية", "نظام مزاولة المهن الهندسية"],
  ["11 لائحة تنظيم العمل الداخلي برياض الاطفال", "لائحة تنظيم العمل الداخلي برياض الاطفال"],
  ["نظام المرافعات الشرعية", "نظام المرافعات الشرعية"],
  ["«نظام» العمل", "«نظام» العمل"],
  ["2030 رؤية", "2030 رؤية"],
  ["1446/02/08 قرار", "1446/02/08 قرار"],
  ["GACA CHECKLIST (GACA-AVSES-OPS-F090)", "GACA CHECKLIST (GACA-AVSES-OPS-F090)"],
  ["05 GACA annex", "05 GACA annex"],
];

// Negative control: without the strip in publicDocumentTitle the first two samples keep «05 » / «11 ».
test("LIVE-29-03: a law's file index leaves its public name — only an index before an Arabic word, never a number or a date", () => {
  for (const [raw, want] of SAMPLES) {
    assert.equal(stripLawFileIndex(raw), want, raw);
    assert.equal(publicDocumentTitle("law", { title: raw }), want, raw);
    assert.equal(publicDocumentTitle("law", { title: publicDocumentTitle("law", { title: raw }) }), want, "idempotent");
  }
  assert.equal(descriptionDocumentName("law", { title: "05 نظام مزاولة المهن الهندسية" }), "نظام مزاولة المهن الهندسية");
  // Other kinds are untouched.
  assert.equal(publicDocumentTitle("book", { title: "05 كتاب" }), "05 كتاب");
  // The SQL view strips and groups the same samples (its verify block lists them).
  const sql = read("../../supabase/migrations/20261215_72_live29_laws_hub_order.sql");
  for (const [raw, want] of SAMPLES) assert.ok(sql.includes(`('${raw}', '${want}', `), raw);
  assert.match(sql, /regexp_replace\(l\.title, '\^\[\[:space:\]\]\*0\?\[0-9\]\{1,2\}\[\[:space:\]\]\+\(\?=\[ء-يٱ-ۓ\]\)', ''\)/);
});

// Negative control: on ba7869f6 the section has no scroll margin and no top room.
test("LIVE-29-03: the hub under /laws starts below the navbar, with room and a rule; its intro says the order", () => {
  const hub = read("../components/library/LibraryHub.tsx");
  assert.match(hub, /underCatalogue \? "mt-8 scroll-mt-28 border-t border-zinc-200 pt-12 dark:border-white\/10" : ""/);
  assert.match(hub, /id=\{underCatalogue \? "laws-index" : undefined\}/);
  assert.match(HUB_INTRO.law, /والقوائم والملاحق الإنجليزية في آخرها/);
});
