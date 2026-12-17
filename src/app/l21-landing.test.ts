/**
 * Batch l21, builder «landing» (owner package v4.5 of 1 Dec 2026): /laws-offer
 * v4, /laws-offer-terms, /founder (V5 video, no dates, the banner, the 6 + 1
 * bridge), /about (P-09), the shared pulse card and its scroll rule, and the
 * zero-tech-leak sweep (TC-29). Pure modules are loaded; the pages are .tsx
 * and import Next, so they are read at source level.
 *
 * Negative controls (run by hand, 2026-12-01, each reverted):
 *   - `lawsOfferSaving` adding the 50 welcome points → the «٢٬٦٩٩» test fails (2,749);
 *   - pulseRules.ts `PULSE_IDLE_MS = 0` → «hidden at once while scrolling» fails;
 *   - «يدوياً» put back into DraftPreStep's chip, or «Gemini» into a /laws-offer
 *     string → the TC-29 sweep names the file and line;
 *   - «١٧ ديسمبر» typed into WindowLine.tsx → the /founder «no dates» test fails;
 *   - `initial={{ opacity: 0, y: 24 }}` back on an /about team card → P-09 fails;
 *   - `<SampleMemos />` moved above `if (campaign?.state !== "live")` into
 *     OfferUnavailable → the «live branch only» test fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l21-landing.test.ts
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  FOUNDER_BANNER_AR,
  FOUNDER_MEMO_BRIDGE,
  FOUNDER_WINDOW_LINE_AR,
  FREE_MEMO_HREF,
  LAWS_OFFER_BANNER_AR,
  SAMPLES_NOTE_AR,
  founderPulseText,
  freeMemoKinds,
  lawsOfferPulseCopy,
  lawsOfferSaving,
  licenceStepCopy,
} from "../lib/campaigns/lawsOfferV4.ts";
import { lawsOfferTermsItems } from "../lib/campaigns/lawsOfferTerms.ts";
import { guestPopupAllowedOnPath, libraryTrialViewerFounderSeat, LAWS_OFFER_FOUNDER_MEMO_AR } from "../lib/campaigns/libraryTrialOffer.ts";
import { PULSE_FIRST_DELAY_MS, PULSE_IDLE_MS, pulseDecision } from "../lib/founder/pulseRules.ts";
import { buildLibraryOfferJsonLd, riyadhDay } from "../lib/publicSeo/structuredData.ts";
import { PAYABLE_ITEMS } from "../lib/payments/catalog.ts";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");
/** Without comments: only what can reach the page counts. */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
  });
}
const relOf = (p: string) => p.slice(SRC.length).replace(/\\/g, "/").replace(/^\//, "");

// ── the numbers ─────────────────────────────────────────────────────────────

test("«وفّر حتى ٢٬٦٩٩ ر.س» = lib-m1 (1,199) + the dearest of the seven kinds (1,500), from the books", () => {
  const s = lawsOfferSaving();
  assert.ok(s, "lib-m1 is sold");
  assert.equal(s.librarySar, 1199);
  assert.equal(s.memoMaxSar, 1500);
  assert.equal(s.memoMinSar, 200);
  assert.equal(s.totalSar, 2699, "the owner's figure; the 50 welcome points are a separate line");
  assert.equal(s.totalAr, "٢٬٦٩٩");
  assert.equal(s.libraryAr, "١٬١٩٩");
  assert.equal(s.libraryTotalAr, "١٬٣٧٨٫٨٥");
  // negative control: without lib-m1 in the book the page names no amount
  const noM1 = Object.fromEntries(Object.entries(PAYABLE_ITEMS).filter(([id]) => id !== "lib-m1"));
  assert.equal(lawsOfferSaving(noM1), null);
});

test("the free memo: the owner's seven kinds, priced from draftKinds.ts", () => {
  const kinds = freeMemoKinds();
  assert.deepEqual(
    kinds.map((k) => [k.label, k.price]),
    [
      ["صحيفة دعوى", 200],
      ["مذكرة جوابية/رد", 500],
      ["مذكرة تكميلية", 500],
      ["مذكرة ختامية", 500],
      ["استئناف", 800],
      ["نقض", 1500],
      ["التماس إعادة نظر", 1500],
    ],
  );
  assert.equal(FREE_MEMO_HREF, "/ai/draft?use=free-memo");
});

test("the owner's banners, word for word; /founder's with the manifest cap and no date", () => {
  assert.equal(LAWS_OFFER_BANNER_AR, "⚖️ للمحامي المرخّص فقط · ولفترة محدودة قبل اكتمال العدد");
  // l21 fixer (review L6): /founder carries the owner's sentence word for word, the same as /laws-offer
  assert.equal(FOUNDER_BANNER_AR, "⚖️ للمحامي المرخّص فقط · ولفترة محدودة قبل اكتمال العدد");
  assert.equal(SAMPLES_NOTE_AR, "المقصود بالعرض مستوى البناء والتأصيل. يراجع المحامي كل مذكرة ويعتمدها قبل تقديمها.");
  for (const line of [FOUNDER_WINDOW_LINE_AR, founderPulseText("مقعدان", false), founderPulseText(null, true), founderPulseText(null, false)]) {
    assert.ok(line.includes("١٬٠٩٦"), line);
    assert.doesNotMatch(line, /ديسمبر|مارس|شهر/, line);
  }
});

test("the licence step promises the automatic check only when the operator switched it on", () => {
  const off = licenceStepCopy(false);
  assert.doesNotMatch(`${off.title} ${off.text} ${off.badge}`, /آلي/);
  const on = licenceStepCopy(true);
  assert.ok(on.badge === "التحقق الآلي من الرخصة" && on.text.includes("التحقق الآلي من الرخصة"));
  const page = code("app/laws-offer/page.tsx");
  assert.ok(page.includes("licenceStepCopy(signup.ai && signup.instantApproval)"));
  assert.ok(page.includes("readSignupProviderConfig(process.env)"));
  assert.doesNotMatch(page, /تراجع الإدارة الرخصة/, "the l20 line is replaced by licenceStepCopy");
});

// ── /laws-offer ─────────────────────────────────────────────────────────────

test("/laws-offer v4: everything new is in the LIVE branch only; the closed page stays offer-free", () => {
  const page = code("app/laws-offer/page.tsx");
  const start = page.indexOf("export default async function LawsOfferPage()");
  const closedAt = page.indexOf("function OfferUnavailable()");
  assert.ok(start > 0 && closedAt > start);
  const live = page.slice(start, closedAt);
  const closed = page.slice(closedAt);
  assert.match(live, /const campaign = await loadCampaign\(\);\s+if \(campaign\?\.state !== "live"\) return <OfferUnavailable \/>;/);
  for (const s of [
    "{LAWS_OFFER_BANNER_AR}",
    // l24 (owner item ١١ place ٢): the value follows the free h1 as «بدلاً من حتى ~~…~~», never as the headline
    "{INSTEAD_OF_AR} <s>{SAVING.totalAr} ر.س</s>",
    "href={FREE_MEMO_HREF}",
    "{MEMO_KINDS.map(",
    "<SampleMemos />",
    "{SAMPLES_NOTE_AR}",
    "<LibraryGifs />",
    '<PulseCard targetId="activate" offerActive',
    'preload="none"',
    "poster={HERO_POSTER_SRC}",
    "href={LAWS_OFFER_TERMS_PATH}",
    "serializeJsonLd(jsonLd)",
  ]) {
    assert.ok(live.includes(s), `live: ${s}`);
  }
  for (const s of ["SampleMemos", "LibraryGifs", "PulseCard", "FREE_MEMO_HREF", "<video", "jsonLd", "SAVING", "LAWS_OFFER_BANNER_AR"]) {
    assert.equal(closed.includes(s), false, `closed: ${s}`);
  }
  // the samples are imported from /founder, never a second (possibly shortened) copy
  assert.ok(page.includes('import { SampleMemos } from "@/app/founder/_components/SampleMemos";'));
  const markupDefs = files(SRC).filter((p) => /export const (APPEAL|CASSATION)_MEMO_HTML/.test(readFileSync(p, "utf8")));
  assert.deepEqual(markupDefs.map(relOf), ["app/founder/_components/memoMarkup.ts"]);
  const markup = read("app/founder/_components/memoMarkup.ts");
  assert.equal((markup.match(/class="rd"/g) ?? []).length, 23, "every black bar of the owner's samples (§12.3)");
});

test("/laws-offer: the owner's 16:9 video and its poster exist; the GIFs are the founder's", () => {
  const page = code("app/laws-offer/page.tsx");
  const video = /HERO_VIDEO_SRC = "([^"]+)"/.exec(page)?.[1];
  const poster = /HERO_POSTER_SRC = "([^"]+)"/.exec(page)?.[1];
  // l24 (owner replies 1–2 Dec, item ١١ ج): the owner's new cut under a new name (the CDN keeps a cached copy of the old one)
  assert.equal(video, "/media/laws-offer/library-researcher-v2-16x9-720p.mp4");
  assert.equal(poster, "/media/laws-offer/library-researcher-poster-16x9.jpg");
  for (const [src, max] of [[video!, 8_000_000], [poster!, 200_000]] as const) {
    const p = join(ROOT, "public", src);
    assert.ok(existsSync(p), src);
    assert.ok(statSync(p).size < max, `${src}: a web size`);
  }
  for (const gif of ["library-search-desktop.gif", "library-search.gif", "smart-search-desktop.gif"]) {
    assert.ok(existsSync(join(ROOT, "public", "founder", gif)), gif);
  }
});

test("buildLibraryOfferJsonLd: 0.00 SAR with the coupon, the list price from the book, valid to the campaign's last Riyadh day", () => {
  assert.equal(riyadhDay("2026-12-31T23:59:59+03:00"), "2026-12-31");
  assert.equal(riyadhDay("2026-11-30T21:00:00Z"), "2026-12-01");
  const ld = buildLibraryOfferJsonLd({ description: "وصف", couponCode: "LAWYER30", endsAt: "2026-12-31T23:59:59+03:00" }) as Record<string, any>;
  assert.equal(ld["@type"], "Product");
  assert.equal(ld.offers.price, "0.00");
  assert.equal(ld.offers.priceCurrency, "SAR");
  assert.equal(ld.offers.priceValidUntil, "2026-12-31");
  assert.equal(ld.offers.priceSpecification[1].priceType, "https://schema.org/ListPrice");
  assert.equal(ld.offers.priceSpecification[1].price, "1199.00");
  assert.equal("availability" in ld.offers, false);
  // negative control: no readable end → no JSON-LD rather than a guessed date
  assert.equal(buildLibraryOfferJsonLd({ description: "وصف", couponCode: "LAWYER30", endsAt: "soon" }), null);
});

test("/laws-offer-terms: public, noindex, dynamic, dates from the campaign row; the owner's items, no invented charge", () => {
  const page = code("app/laws-offer-terms/page.tsx");
  assert.match(page, /export const dynamic = "force-dynamic";/);
  assert.match(page, /noIndex: true/);
  assert.doesNotMatch(page, /revalidate|dynamicParams|generateStaticParams/);
  assert.ok(page.includes("readLibraryTrialCampaign(new Date())"));
  assert.equal(code("app/sitemap.ts").includes("/laws-offer-terms"), false, "an ad offer's terms: not in the sitemap");
  const items = lawsOfferTermsItems({ startsOnAr: "١ ديسمبر ٢٠٢٦", endsOnAr: "٣١ ديسمبر ٢٠٢٦", saving: lawsOfferSaving() });
  const text = items.flatMap((i) => [i.title, ...i.paragraphs]).join("\n");
  for (const s of ["المادة ١٨", "٣١ ديسمبر ٢٠٢٦", "٣٠ يوماً كاملة من لحظة تفعيلك", "مراجعة ثانية مجانية", "التماس إعادة نظر", "لا نطلب بطاقتك البنكية", "يراجع المحامي كل مذكرة ويعتمدها"]) {
    assert.ok(text.includes(s), s);
  }
  assert.doesNotMatch(text, /١٠ نقاط|10 نقاط|بحث حي/, "no live-search charge exists in the code");
  const unknown = lawsOfferTermsItems({ startsOnAr: null, endsOnAr: null, saving: null }).flatMap((i) => i.paragraphs).join("\n");
  assert.ok(unknown.includes("تُعلن مدة الحملة في صفحة العرض"));
  assert.doesNotMatch(unknown, /١٬١٩٩/, "no typed price when the book does not sell lib-m1");
});

// ── the pulse card (TC-29, second half) ─────────────────────────────────────

test("TC-29 PulsePopup: hidden AT ONCE while scrolling, back only after 2.5 s still — on /laws-offer and /founder", () => {
  const settled = PULSE_FIRST_DELAY_MS + 60_000;
  const base = { mountedAt: 0, dismissedAt: null, joinInView: false, offerActive: true, narrow: false };
  assert.equal(pulseDecision({ ...base, now: settled, lastScrollAt: null }).visible, true, "shown while still");
  // a scroll event at `settled` hides it at that same instant
  assert.deepEqual(pulseDecision({ ...base, now: settled, lastScrollAt: settled }), { visible: false, recheckAt: settled + PULSE_IDLE_MS });
  assert.equal(pulseDecision({ ...base, now: settled + PULSE_IDLE_MS - 1, lastScrollAt: settled }).visible, false);
  assert.equal(pulseDecision({ ...base, now: settled + PULSE_IDLE_MS, lastScrollAt: settled }).visible, true);
  assert.equal(PULSE_IDLE_MS, 2_500);
  // the one card both pages render feeds every scroll into the rules
  const card = code("components/marketing/PulseCard.tsx");
  assert.ok(card.includes('window.addEventListener("scroll", onScroll, { passive: true });'));
  assert.match(card, /const onScroll = \(\) => \{\s+const t = performance\.now\(\);\s+setLastScrollAt\(t\);\s+setNow\(t\);/);
  assert.ok(card.includes("pulseDecision({ now, mountedAt, lastScrollAt, dismissedAt, joinInView: targetInView, offerActive, narrow })"));
  assert.ok(card.includes("useSyncExternalStore(subscribeWidth, narrowNow, () => true)"), "phones: never");
  assert.ok(code("app/founder/_components/PulsePopup.tsx").includes("<PulseCard"));
  assert.ok(code("app/laws-offer/page.tsx").includes('<PulseCard targetId="activate"'));
  const pulseCopy = lawsOfferPulseCopy(lawsOfferSaving());
  assert.ok(pulseCopy.text.includes("٢٬٦٩٩"));
});

// ── /founder ────────────────────────────────────────────────────────────────

const FOUNDER_FILES = [
  "app/founder/page.tsx",
  ...readdirSync(join(SRC, "app/founder/_components")).filter((n) => /\.tsx?$/.test(n)).map((n) => `app/founder/_components/${n}`),
];

test("/founder: the owner's 16:9 video + poster (l23: the clean v6 under new names); the old cuts stay (unused)", () => {
  const page = code("app/founder/page.tsx");
  assert.ok(page.includes('const PROMO_VIDEO_SRC = "/media/founder/founder-promo-v6-16x9-720p.mp4";'));
  assert.ok(page.includes('const PROMO_POSTER_SRC = "/media/founder/founder-video-poster-v6-16x9.jpg";'));
  assert.ok(page.includes("width={1280}") && page.includes("height={720}") && page.includes("aspect-video"));
  assert.ok(page.includes('preload="none"'));
  for (const f of ["founder-promo-v6-16x9-720p.mp4", "founder-video-poster-v6-16x9.jpg", "founder-promo-9x16-720p.mp4", "promo-whatsapp-720p.mp4"]) {
    assert.ok(existsSync(join(ROOT, "public", "media", "founder", f)), f);
  }
  // l23: the dated v5 files are gone (owner §١ item ٣: «استبدلهما»)
  for (const f of ["founder-promo-v5-16x9-720p.mp4", "founder-video-poster-v5-16x9.jpg"]) {
    assert.ok(!existsSync(join(ROOT, "public", "media", "founder", f)), `${f} is removed`);
  }
  assert.ok(statSync(join(ROOT, "public/media/founder/founder-promo-v6-16x9-720p.mp4")).size < 13_500_000);
});

// l26 (owner ٣٨, package of 4 Dec 2026): the old-name poster video-poster.jpg —
// still behind links sent out before l21 — printed the expired window «١ نوفمبر
// ٢٠٢٦ – ٢٥ يناير ٢٠٢٧». The owner's clean poster (founder-video-poster-v5-16x9.jpg
// in his package: the same bytes as our v6, 2,996 SAR and 1,096 seats, no date)
// replaces it under the OLD name, so the dated v5 file name never comes back.
test("l26: /media/founder/video-poster.jpg is the owner's clean poster (the v6 bytes) under its old name", () => {
  const dir = join(ROOT, "public", "media", "founder");
  assert.ok(
    readFileSync(join(dir, "video-poster.jpg")).equals(readFileSync(join(dir, "founder-video-poster-v6-16x9.jpg"))),
    "video-poster.jpg is the clean 16:9 poster",
  );
  assert.ok(!existsSync(join(dir, "founder-video-poster-v5-16x9.jpg")), "no v5 file name");
});

test("/founder: no expired date, no «شهر واحد فقط», the banner with ١٬٠٩٦, the 50-point gate still gone", () => {
  for (const rel of FOUNDER_FILES) {
    const src = code(rel);
    assert.doesNotMatch(src, /17 ديسمبر|١٧ ديسمبر|31 مارس|٣١ مارس|مارس 2027|مارس ٢٠٢٧|شهر واحد فقط|لمدة شهر فقط/, rel);
    assert.doesNotMatch(src, /windowLineAr/, `${rel}: the dated window line is not printed`);
  }
  const page = code("app/founder/page.tsx");
  assert.ok(page.includes("{FOUNDER_BANNER_AR}"));
  assert.ok(page.includes("<HeroMeter />"), "the live countdown to the server's real end stays");
  assert.doesNotMatch(page, /(?<![٠-٩0-9])(?:٥٠|50) نقطة/, "no 50-point condition (l20 L20-02 / ٢٤٥)");
  assert.ok(page.includes("دون شرط رصيد نقاط"));
});

test("/founder: no LAWYER30 banner; the 6 + 1 bridge only for a lawyer whose library offer runs or was used", () => {
  const page = code("app/founder/page.tsx");
  assert.doesNotMatch(page, /LAWYER30|GuestOfferPopup|LIBRARY_TRIAL_COUPON|LawsOfferStatus|CampaignCountdown/);
  assert.equal(guestPopupAllowedOnPath("/founder"), false);
  assert.ok(page.includes("<FounderMemoBridge />"));
  const bridge = code("app/founder/_components/FounderMemoBridge.tsx");
  assert.ok(bridge.includes("fetch(LIBRARY_TRIAL_VIEWER_ENDPOINT,"));
  assert.ok(bridge.includes('setShow(v === "trial_active" || v === "redeemed")'));
  assert.ok(bridge.includes("if (loading || !isLoggedIn) return;"));
  assert.ok(bridge.includes("if (!show) return null;"));
  assert.ok(FOUNDER_MEMO_BRIDGE.title.includes("٦ + ١ = ٧"));
  assert.ok(FOUNDER_MEMO_BRIDGE.text.includes("ستة أعمال") && FOUNDER_MEMO_BRIDGE.text.includes("١٣ شهراً"));
  // founderCampaignCopy rule: the library is a year from activation, never «٣٦٥ يوماً» on /founder
  assert.doesNotMatch(FOUNDER_MEMO_BRIDGE.text, /٣٦٥/);
});

// ── /about (P-09) ───────────────────────────────────────────────────────────

test("P-09 /about: the team and the timeline are drawn by the server (no initial opacity 0)", () => {
  const src = code("app/about/page.tsx");
  const team = src.slice(src.indexOf("فريق القيادة"), src.indexOf("رحلتنا عبر الزمن"));
  const timeline = src.slice(src.indexOf("رحلتنا عبر الزمن"), src.lastIndexOf("<section", src.indexOf("شركاؤنا الاستراتيجيون")));
  const teamBlock = src.slice(src.lastIndexOf("<section", src.indexOf("فريق القيادة")), src.indexOf("رحلتنا عبر الزمن"));
  assert.ok(team.length > 100 && timeline.length > 100);
  for (const [name, block] of [["team", teamBlock], ["timeline", timeline]] as const) {
    assert.doesNotMatch(block, /initial=\{\{\s*opacity:\s*0/, name);
    assert.match(block, /initial=\{false\}/, name);
  }
  // l21 fixer (correctness L10): mission, vision, values, partners and the CTA too — nothing starts hidden
  assert.doesNotMatch(src, /initial=\{\{\s*opacity:\s*0/);
  assert.doesNotMatch(src, /opacity:\s*0[,\s}]/);
});

// ── TC-29: zero internal tech leaks ─────────────────────────────────────────

/** String literals (without `${…}` code) and JSX text of one line. */
const STR = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
const AR = /[؀-ۿ]/;
const stripLine = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1")
    .split("\n");

function visibleArabic(rel: string): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  stripLine(readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n")).forEach((l, i) => {
    for (const m of l.matchAll(STR)) {
      const t = m[0].replace(/\$\{[^}]*\}/g, "");
      if (AR.test(t)) out.push({ line: i + 1, text: t });
    }
    const jsx = l.replace(STR, "");
    if (/\.tsx$/.test(rel) && AR.test(jsx)) out.push({ line: i + 1, text: jsx });
  });
  return out;
}

/** Shared components only the admin area mounts (grep: their one importer is under app/dashboard/admin). */
const ADMIN_ONLY = new Set(["components/marketplace/PrioritySettingsBox.tsx"]);
/** Customer / lawyer-facing code: everything but the admin area and the tests. */
const CUSTOMER_FILES = files(SRC)
  .map(relOf)
  .filter((r) => !/^app\/(dashboard\/admin|api\/v1\/admin)\//.test(r) && !/^components\/admin\//.test(r) && !ADMIN_ONLY.has(r));

/** The owner's hard list (03 §6, 07 §3 item ١): never in customer/lawyer text, e-mail or WhatsApp. */
const HARD = /Gemini|gemini-2\.5|الصائغ\s*v2|lib-m1|partner_ops|\bn8n\b|المراجعة التشغيلية|Email OTP|pending_manual_fulfillment/i;
/** Where a hard term is not ours to hide, with the reason. */
const HARD_ALLOW: Record<string, string> = {
  // the anti-scraping clause names OUTSIDE agents a scraper might use (Claude, ChatGPT, Gemini…), not a tool of ours
  "lib/founder/founderTerms.ts": "Gemini",
  // the assistant's guard: Arabic regex fragments that REFUSE questions about the stack, never printed
  "lib/ai/extractionGuard.ts": "n8n|Gemini",
};

test("TC-29: no internal tech name in any customer/lawyer-facing Arabic text (pages, components, e-mail, WhatsApp copy)", () => {
  assert.ok(CUSTOMER_FILES.length > 500, "the sweep covers the app");
  const leaks: string[] = [];
  for (const rel of CUSTOMER_FILES) {
    for (const { line, text } of visibleArabic(rel)) {
      const m = HARD.exec(text);
      if (!m) continue;
      if (HARD_ALLOW[rel] && new RegExp(HARD_ALLOW[rel], "i").test(m[0])) continue;
      leaks.push(`${rel}:${line}: ${m[0]}`);
    }
  }
  assert.deepEqual(leaks, []);
  // negative control: the scanner sees a leak in a literal and in JSX text
  const probe = 'const a = "يتحقق Gemini من الرخصة";\n<p>تنفيذ يدوياً عبر n8n</p>';
  const seen = stripLine(probe).flatMap((l) => [...l.matchAll(STR)].map((m) => m[0]).concat([l.replace(STR, "")]));
  assert.ok(seen.some((t) => HARD.test(t) && AR.test(t)));
});

// ── TC-29, Latin half (l21 fixer, review caveat) ────────────────────────────
// The Arabic scan above reads only strings with Arabic letters, so an
// English-only customer string («Powered by Gemini», a "Verify with Email OTP"
// button) would pass unseen. This one reads what a customer sees in Latin:
// JSX text and the visible props (title / placeholder / aria-label / alt /
// label / description) of every customer .tsx, and every sentence-like
// literal (two Latin words or more) of the customer code — never a log line
// or a thrown error (server-side, not shown).
const JSX_TEXT = />([^<>{}]+)</g;
const VISIBLE_PROP = /\b(?:title|placeholder|aria-label|alt|label|description)=["']([^"']+)["']/g;
const LATIN_SENTENCE = /[A-Za-z]{2,}\s+[A-Za-z]{2,}/;
const SERVER_ONLY_LINE = /\bconsole\.(?:log|info|warn|error|debug)\(|\bnew Error\(|\bthrow\b/;

function visibleLatin(rel: string): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  const tsx = /\.tsx$/.test(rel);
  stripLine(readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n")).forEach((l, i) => {
    if (SERVER_ONLY_LINE.test(l)) return;
    if (tsx) {
      for (const m of l.replace(STR, '""').matchAll(JSX_TEXT)) if (!/[=;()]/.test(m[1])) out.push({ line: i + 1, text: m[1] });
      for (const m of l.matchAll(VISIBLE_PROP)) out.push({ line: i + 1, text: m[1] });
    }
    for (const m of l.matchAll(STR)) {
      const t = m[0].slice(1, -1).replace(/\$\{[^}]*\}/g, "");
      // a "[tag] …" literal is a server log line (often on the line after `console.error(`)
      if (!AR.test(t) && LATIN_SENTENCE.test(t) && !/^\s*\[[^\]]+\]/.test(t)) out.push({ line: i + 1, text: t });
    }
  });
  return out;
}

/** Where a hard term in Latin text is not ours to hide, with the reason. */
const LATIN_ALLOW: Record<string, string> = {
  // the English anti-scraping clause of the terms names OUTSIDE agents (Claude, ChatGPT, Gemini…), not a tool of ours
  "app/terms/page.tsx": "Gemini",
};

test("TC-29 (Latin): no internal tech name in English customer-facing text either (JSX text, visible props, sentences)", () => {
  const leaks: string[] = [];
  for (const rel of CUSTOMER_FILES) {
    for (const { line, text } of visibleLatin(rel)) {
      const m = HARD.exec(text);
      if (!m) continue;
      if (LATIN_ALLOW[rel] && new RegExp(LATIN_ALLOW[rel], "i").test(m[0])) continue;
      leaks.push(`${rel}:${line}: ${m[0]}`);
    }
  }
  assert.deepEqual(leaks, []);
  // negative control: each Latin form the scan must see, and what it must not flag
  const probe = (src: string) =>
    stripLine(src).flatMap((l) => {
      if (SERVER_ONLY_LINE.test(l)) return [];
      const seen = [...l.replace(STR, '""').matchAll(JSX_TEXT)].map((m) => m[1]).filter((t) => !/[=;()]/.test(t));
      seen.push(...[...l.matchAll(VISIBLE_PROP)].map((m) => m[1]));
      seen.push(...[...l.matchAll(STR)].map((m) => m[0].slice(1, -1)).filter((t) => !AR.test(t) && LATIN_SENTENCE.test(t) && !/^\s*\[[^\]]+\]/.test(t)));
      return seen.filter((t) => HARD.test(t));
    });
  assert.ok(probe("<p>Powered by Gemini</p>").length > 0, "JSX text");
  assert.ok(probe('<input placeholder="Verify with Email OTP" />').length > 0, "a visible prop");
  assert.ok(probe('const note = "sent through n8n to you";').length > 0, "a sentence literal");
  assert.ok(probe('<span title="lib-m1">x</span>').length > 0, "a title");
  assert.equal(probe('if (role === "partner_ops") return null;').length, 0, "a single-token code value is not text");
  assert.equal(probe('console.error("n8n dispatch failed", e);').length, 0, "a log line is not shown");
  assert.equal(probe('throw new Error(`Gemini returned ${n} rows`);').length, 0, "a thrown error is not shown");
  assert.equal(probe('    "[contact POST] n8n dispatch failed:",').length, 0, "a tagged log line on its own line is not shown");
});

/** The campaign surfaces and the memo path: not even «يدوياً» (owner 03 §6). */
const CAMPAIGN_SURFACES = CUSTOMER_FILES.filter((r) =>
  /^(app\/laws-offer\/|app\/laws-offer-terms\/|app\/founder\/|app\/founder-terms\/|lib\/campaigns\/|components\/marketing\/|components\/draft\/DraftPreStep\.tsx)/.test(r),
);
/** «فريق … يدوياً» — how a service is fulfilled, anywhere a customer reads it (owner: «صياغة ومراجعة محكّمة…»). */
const TEAM_MANUAL = /فريق[^"'`]{0,60}يدوي|يدوي[^"'`]{0,20}(?:من|عبر) الفريق|الفريق يدوي|تدخّل يدوي/;

test("TC-29: «يدوياً» is gone from the campaign pages and the memo path, and no screen says the team works «manually»", () => {
  assert.ok(CAMPAIGN_SURFACES.includes("app/laws-offer/page.tsx") && CAMPAIGN_SURFACES.includes("app/founder/page.tsx"));
  const leaks: string[] = [];
  for (const rel of CAMPAIGN_SURFACES) {
    for (const { line, text } of visibleArabic(rel)) if (/يدوي/.test(text)) leaks.push(`${rel}:${line}`);
  }
  for (const rel of CUSTOMER_FILES) {
    for (const { line, text } of visibleArabic(rel)) if (TEAM_MANUAL.test(text)) leaks.push(`${rel}:${line}: team-manual`);
  }
  assert.deepEqual(leaks, []);
  // the l21 rewordings stay (each was a leak before)
  assert.ok(read("components/draft/DraftPreStep.tsx").includes('"صياغة محكّمة وفق منهجية الصائغ القانوني"'));
  // Owner package v3 (memo review): card B is the AI review now — «مراجعة محكّمة من فريق نظامي» gave way to this.
  assert.ok(read("components/draft/DraftPreStep.tsx").includes('"التحقق من المواد في المكتبة"'));
  for (const rel of ADMIN_ONLY) {
    const users = files(SRC).filter((p) => !/\.test\.ts$/.test(p) && readFileSync(p, "utf8").includes(rel.split("/").pop()!.replace(/\.tsx$/, "")) && relOf(p) !== rel);
    assert.ok(users.length > 0 && users.every((p) => /^app\/dashboard\/admin\//.test(relOf(p))), `${rel}: mounted by the admin area only`);
  }
  // negative control
  assert.ok(TEAM_MANUAL.test("سيراجع فريق نظامي بيانات الخطاب يدوياً"));
  assert.equal(TEAM_MANUAL.test("تعذّر النسخ تلقائياً — انسخ الرابط يدوياً."), false, "the user's own action is not a leak");
});

// l21 fixer (correctness L5). NEGATIVE CONTROL (run, FAILED as expected): the
// eligible paragraph back to the unconditional «ويُضاف لحسابك رصيد مذكرة…» → fails.
test("/laws-offer: a founder-seat holder is never promised the free memo credit — he gets the founder line", () => {
  assert.equal(libraryTrialViewerFounderSeat(true, { state: "eligible", founderSeat: true }), true);
  assert.equal(libraryTrialViewerFounderSeat(true, { state: "eligible" }), false);
  assert.equal(libraryTrialViewerFounderSeat(false, { founderSeat: true }), false);
  assert.equal(libraryTrialViewerFounderSeat(true, { founderSeat: "true" }), false);
  assert.ok(LAWS_OFFER_FOUNDER_MEMO_AR.includes("باقة المحامي المؤسس"));
  const root = fileURLToPath(new URL("..", import.meta.url));
  const status = readFileSync(join(root, "app", "laws-offer", "_components", "LawsOfferStatus.tsx"), "utf8");
  assert.ok(status.includes('{founderSeat ? <>. {LAWS_OFFER_FOUNDER_MEMO_AR}</> : "، ويُضاف لحسابك رصيد مذكرة قانونية مجانية واحدة."}'));
  // l23 (owner 1 Dec §١ item ١): the owner's button words; the founder-seat one still names no memo
  assert.ok(status.includes("{founderSeat ? FREE_ACTIVATE_CTA_FOUNDER_AR : FREE_ACTIVATE_CTA_AR} ←"));
  const route = readFileSync(join(root, "app", "api", "v1", "library", "trial", "route.ts"), "utf8");
  // r30 (owner v9, 16 Dec 2026): the lawyers' campaign only — the client and company seats are other campaigns of the same table
  assert.ok(route.includes('admin.from("founder_seats").select("id").eq("user_id", user.id).eq("campaign_id", "founder-2026").in("status", ["reserved", "pending_verification", "active"]).limit(1)'));
  // the same three statuses 20261220_20 refuses the credit for
  const sql = readFileSync(join(root, "..", "supabase", "migrations", "20261220_20_lawyer30_free_memo.sql"), "utf8");
  assert.ok(sql.includes("fs.status in ('reserved', 'pending_verification', 'active')"));
});
