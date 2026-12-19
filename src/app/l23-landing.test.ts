/**
 * Batch l23, builder «landing» (owner replies of 1 Dec 2026, file 01 §١ items
 * ١, ٣ and ٤): «مجاناً» very large on /laws-offer, the founder window to
 * 31 Jan 2027, the clean v6 poster/video, and /founder's joined / left seats
 * from the founder counter (display only — the seat cap stays the real seats).
 * Pure modules are loaded; the pages are .tsx and import Next, so they are
 * read at source level (comments stripped).
 *
 * Negative controls (run by hand, 2026-12-03, each reverted — see the report
 * D:\nzwt\reports\l23-landing.md):
 *   - founderSeatsShown falling back to the real seats when the counter is
 *     missing (`if (!valid) return { joined: null, left: real.seatsLeft, … }`)
 *     → «never ١٬٠٩٦ من ١٬٠٩٦» fails;
 *   - the hero's FREE_HEADLINE_AR line removed from /laws-offer → «three
 *     places» fails (l24: the hero line is FREE_MAIN_AR inside the h1 now;
 *     removing that span fails the same test — D:\nzwt\reports\l24-offer.md);
 *   - FOUNDER_ACTIVATE button back to the memo wording for a founder-seat
 *     holder → «no memo promised to a founder-seat holder» fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l23-landing.test.ts
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  FREE_ACTIVATE_CTA_AR,
  FREE_ACTIVATE_CTA_FOUNDER_AR,
  FREE_HEADLINE_AR,
  FREE_HEADLINE_CLASS,
} from "../lib/campaigns/lawsOfferV4.ts";
import { LIBRARY_TRIAL_ACTIVATE_HREF, LIBRARY_TRIAL_COUPON } from "../lib/campaigns/libraryTrialOffer.ts";
import { FOUNDER_TERMS_ITEMS, FOUNDER_TERMS_VERSION } from "../lib/founder/founderTerms.ts";
import { FOUNDER_FALLBACK_ENDS_AT_EXCLUSIVE } from "../lib/founder/landingCopy.ts";
import { founderCounterNeverDown, founderSeatsShown, parseLibraryCounter } from "../lib/marketing/libraryCounter.ts";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");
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

// ── §١ item ١: «مجاناً» very large on /laws-offer ───────────────────────────

test("the owner's words, exactly; very large and black-weight", () => {
  assert.equal(FREE_HEADLINE_AR, "مجاناً بالكامل — ٠ ر.س · بلا بطاقة بنكية ولا تجديد تلقائي");
  assert.equal(FREE_ACTIVATE_CTA_AR, "فعّل شهرك ومذكرتك المجانية الآن — ٠ ر.س بلا بطاقة");
  for (const c of ["text-3xl", "sm:text-4xl", "font-black"]) assert.ok(FREE_HEADLINE_CLASS.split(" ").includes(c), c);
  assert.doesNotMatch(FREE_HEADLINE_CLASS, /text-gray-|whitespace-nowrap/, "no dark-mode trap, and it wraps on a phone");
});

test("true as written: LAWYER30 on lib-m1 bought once (nothing renews), activated at 0 SAR without a card", () => {
  assert.ok(LIBRARY_TRIAL_ACTIVATE_HREF.startsWith("/checkout?item=lib-m1&"));
  assert.ok(LIBRARY_TRIAL_ACTIVATE_HREF.includes("billing=once"), "one payment period, no renewal");
  assert.ok(LIBRARY_TRIAL_ACTIVATE_HREF.includes(`coupon=${LIBRARY_TRIAL_COUPON}`));
  const core = read("lib/payments/checkoutCore.ts");
  assert.ok(core.includes("{ status: 201; body: { trialActivation: LibraryTrialActivation } }"), "the free month's own 0-SAR path, no payment intent");
  assert.ok(read("lib/library/libraryTrialCore.ts").includes('export const LIBRARY_TRIAL_BILLING = "once";'));
});

test("three places: the hero (l24: the h1's first line), the free-memo box, the activation card", () => {
  const page = code("app/laws-offer/page.tsx");
  const h1Start = page.indexOf('<h1 id="laws-offer-h1">');
  const h1End = page.indexOf("</h1>");
  const hero = page.indexOf('data-free-headline="hero"');
  // l24 (owner replies 1–2 Dec, item ١١ place ٢): the free line moved INTO the h1, before the offer's words
  assert.ok(h1Start > 0 && hero > h1Start && hero < h1End && h1End < page.indexOf("<LawsOfferStatus />"), "the h1's first line, in the hero");
  assert.ok(page.slice(hero, hero + 200).includes("{FREE_MAIN_AR}"));
  assert.ok(page.slice(h1End, h1End + 200).includes("{FREE_NO_PAY_AR}"), "«بلا بطاقة بنكية ولا تجديد تلقائي» right under it");
  const memoSection = page.slice(page.indexOf('id="free-memo"'), page.indexOf('id="samples"'));
  assert.ok(memoSection.includes('data-free-headline="memo"') && memoSection.includes("{FREE_HEADLINE_AR}"), "the free-memo box");
  assert.ok(memoSection.includes("مجاناً ٠ ر.س"), "each kind's badge says «مجاناً ٠ ر.س»");
  // light section: a dark text colour in light mode AND a light one in dark mode
  const memoLine = memoSection.slice(memoSection.indexOf('data-free-headline="memo"'), memoSection.indexOf("{FREE_HEADLINE_AR}"));
  assert.ok(memoLine.includes("text-[#0B3D2E]") && memoLine.includes("dark:text-[#E6CD8E]"), "readable in both themes");
  assert.equal(page.split("{FREE_HEADLINE_AR}").length, 2, "once in the page (the memo box); since l24 the hero says it in the h1 + the line under it");

  const status = code("app/laws-offer/_components/LawsOfferStatus.tsx");
  const activate = status.indexOf('data-free-headline="activate"');
  assert.ok(activate > 0 && status.slice(activate, activate + 150).includes("{FREE_HEADLINE_AR}"));
  assert.ok(
    status.includes('{(shown === "guest" || shown === "pending" || shown === "eligible") && ('),
    "only while the offer is open to this viewer — never beside «انتهت الموجة» or the Article 18 refusal",
  );
  for (const f of ["app/laws-offer/page.tsx", "app/laws-offer/_components/LawsOfferStatus.tsx"]) {
    assert.doesNotMatch(code(f), /text-gray-(100|200)\b/, `${f}: dark-mode trap`);
  }
});

test("the activation button: the owner's words; no memo promised to a founder-seat holder", () => {
  const status = code("app/laws-offer/_components/LawsOfferStatus.tsx");
  assert.ok(status.includes("{founderSeat ? FREE_ACTIVATE_CTA_FOUNDER_AR : FREE_ACTIVATE_CTA_AR} ←"));
  assert.doesNotMatch(FREE_ACTIVATE_CTA_FOUNDER_AR, /مذكر/, "a founder seat earns no free-memo credit (20261220_20)");
  assert.ok(FREE_ACTIVATE_CTA_FOUNDER_AR.includes("٠ ر.س بلا بطاقة"));
  const button = status.slice(status.indexOf("<Link href={LIBRARY_TRIAL_ACTIVATE_HREF}"), status.indexOf("FREE_ACTIVATE_CTA_AR} ←"));
  assert.ok(button.includes("text-lg") && button.includes("sm:text-xl") && button.includes("font-black"), "large on the button too");
  assert.ok(button.includes("w-full") && button.includes("text-center"), "wraps inside a phone-width card");
});

// ── §١ item ٣: the window to 31 Jan 2027 ────────────────────────────────────

test("/founder-terms item ٢ «المدة»: the owner's sentence word for word", () => {
  const duration = FOUNDER_TERMS_ITEMS.find((i) => i.title === "٢. المدة");
  assert.deepEqual(duration?.paragraphs, [
    "نافذة العرض من 18 نوفمبر 2026 حتى 31 يناير 2027 بتوقيت الرياض، أو اكتمال 1096 مقعداً أيهما أسبق.",
  ]);
  // l23 kept 2026-11-22 (an extension in the buyer's favour); owner v10 raised it for the point-pack rule (founderTerms.test.ts)
  assert.equal(FOUNDER_TERMS_VERSION, "2026-12-19");
});

test("the fallback window ends with the DB's: 31 Jan 2027 included (exclusive 1 Feb 00:00 Riyadh)", () => {
  assert.equal(FOUNDER_FALLBACK_ENDS_AT_EXCLUSIVE, "2027-02-01T00:00:00+03:00");
  const sql = readFileSync(join(ROOT, "supabase", "migrations", "20261223_10_l23_landing_founder_window.sql"), "utf8");
  assert.ok(sql.includes(`'{"ends_on": "2027-01-31"}'`), "the same last day in the setting");
  // the narrow predicate the Docker test's W2 replays: the 18 Nov campaign only, a later end never shortened
  for (const s of [
    "and s.value ->> 'starts_on' = '2026-11-18'",
    "and (s.value ->> 'ends_on') < '2027-01-31';",
    "begin;",
    "commit;",
    "raise notice 'l23_landing 20261223_10 verify: OK",
  ]) {
    assert.ok(sql.includes(s), s);
  }
  const counter = readFileSync(join(ROOT, "supabase", "migrations", "20261223_11_l23_landing_founder_counter.sql"), "utf8");
  assert.ok(counter.includes(`'{"base_offset": 38, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150}'::jsonb`));
  assert.ok(counter.includes(`'{"base_offset": 71, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150}'::jsonb`));
  const counterCode = counter.replace(/--.*$/gm, "");
  assert.doesNotMatch(counterCode, /founder_reserve_seat|founder_seat_summary|create (or replace )?function/i, "settings only: no function and no seat logic touched");
});

test("no old end date anywhere on /founder, /founder-terms or /laws-offer", () => {
  const dirs = ["app/founder", "app/founder-terms", "app/laws-offer", "app/laws-offer-terms"];
  const old = /17 ديسمبر|١٧ ديسمبر|18 ديسمبر|١٨ ديسمبر|31 مارس|٣١ مارس|مارس 2027|مارس ٢٠٢٧|شهر واحد فقط|2026-12-17|2026-12-18/;
  for (const d of dirs) {
    for (const p of files(join(SRC, d))) {
      const rel = p.slice(SRC.length).replace(/\\/g, "/");
      assert.doesNotMatch(code(rel), old, rel);
    }
  }
  for (const rel of ["lib/founder/founderTerms.ts", "lib/founder/landingCopy.ts", "lib/campaigns/lawsOfferV4.ts"]) {
    assert.doesNotMatch(code(rel), old, rel);
  }
});

// ── §١ item ٤: /founder's joined / left from the founder counter ───────────

test("س٢٥: joined = the counter, left = cap − the same count («٣٨ منضماً / ١٬٠٥٨ متبقياً»)", () => {
  const real = { seatsLeft: 1096, seatsTotal: 1096 };
  assert.deepEqual(founderSeatsShown({ count: 38, cap: 1096 }, real), { joined: 38, left: 1058, total: 1096 });
  // after the crossover the counter IS the real count (never down): the same rule
  assert.deepEqual(founderSeatsShown({ count: 212, cap: 1096 }, { seatsLeft: 884, seatsTotal: 1096 }), { joined: 212, left: 884, total: 1096 });
});

test("س٢٥: never «١٬٠٩٦ من ١٬٠٩٦» — every valid counter leaves fewer seats than the cap, and no counter hides the line", () => {
  for (let count = 1; count <= 1096; count++) {
    const s = founderSeatsShown({ count, cap: 1096 }, { seatsLeft: 1096, seatsTotal: 1096 });
    assert.ok(s && s.left < s.total && s.joined === count && s.joined + s.left === s.total, String(count));
  }
  // no number from the counter → hidden, never the real «١٬٠٩٦ من ١٬٠٩٦»
  assert.equal(founderSeatsShown(null, { seatsLeft: 1096, seatsTotal: 1096 }), null);
  assert.equal(founderSeatsShown(parseLibraryCounter({ founder: null }).founder, { seatsLeft: 1096, seatsTotal: 1096 }), null);
  // the live answer of 1 Dec («founder»: null while the count was 0) hides too
  assert.equal(founderSeatsShown(parseLibraryCounter({ library: { count: 71 }, founder: { count: 0, cap: 1096 } }).founder, { seatsLeft: 1096, seatsTotal: 1096 }), null);
});

test("the real seats still rule: sold out → 0 left; a live reservation is never shown as free", () => {
  assert.deepEqual(founderSeatsShown({ count: 900, cap: 1096 }, { seatsLeft: 0, seatsTotal: 1096 }), { joined: 900, left: 0, total: 1096 });
  assert.deepEqual(founderSeatsShown(null, { seatsLeft: 0, seatsTotal: 1096 }), { joined: null, left: 0, total: 1096 });
  // 60 seats held by unpaid reservations: the counter (38) would leave 1058, the real seats only 1036
  assert.deepEqual(founderSeatsShown({ count: 38, cap: 1096 }, { seatsLeft: 1036, seatsTotal: 1096 }), { joined: 38, left: 1036, total: 1096 });
  // unknown real seats (paused read): the counter alone
  assert.deepEqual(founderSeatsShown({ count: 40, cap: 1096 }, { seatsLeft: null, seatsTotal: null }), { joined: 40, left: 1056, total: 1096 });
});

test("س٢٦: on an open page the number never goes down (a stale cached reply is ignored; a failed read keeps it)", () => {
  const a = { count: 41, cap: 1096 };
  assert.deepEqual(founderCounterNeverDown(a, { count: 39, cap: 1096 }), a);
  assert.deepEqual(founderCounterNeverDown(a, { count: 43, cap: 1096 }), { count: 43, cap: 1096 });
  assert.deepEqual(founderCounterNeverDown(a, null), a);
  assert.deepEqual(founderCounterNeverDown(null, a), a);
});

test("display only: the hero meter and the pulse read `seats`; the phase and the join button read the real seats", () => {
  const meter = code("app/founder/_components/HeroMeter.tsx");
  assert.ok(meter.includes("const { view, seats } = useFounderWindow();"));
  assert.doesNotMatch(meter, /view\.seatsLeft|view\.seatsTotal/);
  assert.ok(meter.includes("المنضمون:") && meter.includes("المقاعد المتبقية:"));
  const pulse = code("app/founder/_components/PulsePopup.tsx");
  assert.ok(pulse.includes("countPhraseAr(shown.left, SEATS)"));
  const provider = code("app/founder/_components/FounderWindowProvider.tsx");
  assert.ok(provider.includes("founderSeatsShown(counter, { seatsLeft: view.seatsLeft, seatsTotal: view.seatsTotal })"));
  assert.ok(provider.includes("const view = nowMs === null ? LOADING.view : founderPhase(read, nowMs);"), "the phase is the real window");
  const joinButton = code("app/founder/_components/JoinButton.tsx");
  assert.doesNotMatch(joinButton, /seats\b|libraryCounter|library-counter/, "the button never sees the counter");
  // nothing that reserves or sells a seat reads the counter
  for (const dir of ["app/api/v1/payments", "lib/payments", "app/checkout"]) {
    for (const p of files(join(SRC, dir))) {
      const rel = p.slice(SRC.length).replace(/\\/g, "/");
      assert.doesNotMatch(read(rel), /library_counter|libraryCounter|library-counter/, rel);
    }
  }
});
