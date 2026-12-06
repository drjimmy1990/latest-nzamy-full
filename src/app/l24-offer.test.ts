/**
 * Batch l24, builder «offer» (owner replies of 1–2 Dec 2026, file 01 item ١١
 * and س٢): «مجاناً بالكامل — ٠ ر.س» FIRST and biggest in the nine places,
 * the free memo named only to whom it is really given (never a founder-seat
 * holder — 20261220_20 gives him no credit), a /laws-offer status card that
 * can never hang on «جارٍ التحقق…», LAWYER30 to 31 Jan 2027 (20261224_10),
 * and the owner's new hero video under a new name.
 * Pure modules are loaded; the pages are .tsx and import Next, so they are
 * read at source level (comments stripped).
 *
 * Negative controls (run by hand, 2026-12-03, each reverted — see the report
 * D:\nzwt\reports\l24-offer.md):
 *   - lawsCounterCta naming the memo for every signed-in lawyer
 *     (`const memo = true`) → «the /laws link» fails;
 *   - the seat read taking a missing field as «no seat», or the route
 *     omitting founderSeat when it found none → «the /laws link» fails;
 *   - day0NamesFreeMemo without the founder check → «day 0» fails;
 *   - lawsOfferShownView keeping "loading" after the timeout → «never hangs» fails;
 *   - the h1's free span moved under the offer's words → «/laws-offer h1» fails;
 *   - the popup badge moved under the title → «the popup» fails;
 *   - the checkout's done text without its free lead → «checkout» fails;
 *   - 20261224_10's new end typed as 2026-12-31 → «the SQL» fails;
 *   - the JSON-LD name back to the l21 wording → «JSON-LD» fails;
 *   - l23's control re-run (the hero free line removed) → l23 «three places» fails.
 * Script + log: D:\nzwt\reports\l24-offer-negatives.log.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l24-offer.test.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  FREE_HEADLINE_AR,
  FREE_MAIN_AR,
  FREE_NO_PAY_AR,
  FREE_SUB_AR,
  HERO_FREE_CLASS,
  HERO_OFFER_CLASS,
  INSTEAD_OF_AR,
  lawsOfferPulseCopy,
  lawsOfferSaving,
} from "../lib/campaigns/lawsOfferV4.ts";
import {
  LAWS_OFFER_READ_TIMEOUT_MS,
  LAWS_OFFER_RETRY_AR,
  LAWS_OFFER_STATUS_TIMEOUT_MS,
  guestPopupCopy,
  lawsOfferShownView,
  libraryTrialViewerFounderSeatRead,
  type LawsOfferView,
} from "../lib/campaigns/libraryTrialOffer.ts";
import { TRIAL_DONE_FREE_LEAD_AR, TRIAL_FREE_MEMO_LINE_AR, parseTrialActivation, trialActivationDoneAr } from "../lib/payments/checkoutView.ts";
import { libraryTrialReplyFromAnswer } from "../lib/library/libraryTrialCore.ts";
import { freeMemoRangeAr } from "../lib/membership/freeMemo.ts";
import {
  TRIAL_FOLLOWUP_COPY,
  TRIAL_FOLLOWUP_DAY0_MEMO,
  day0NamesFreeMemo,
  planTrialFollowups,
  type TrialFollowupRow,
} from "../lib/library/libraryTrialFollowups.ts";
import { LAWS_CTA_PLANS, lawsCounterCta } from "../lib/marketing/libraryCounter.ts";
import { LIBRARY_OFFER_JSONLD_NAME, buildLibraryOfferJsonLd } from "../lib/publicSeo/structuredData.ts";
import { libraryEndsAtAr } from "../lib/libraryAccess.ts";
import { lawsOfferDurationAnswerAr } from "../lib/campaigns/lawsOfferV4.ts";
import { riyadhDateAr } from "../lib/founder/founderWindow.ts";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");
const readRoot = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/** The largest pixel size named in a Tailwind class list («text-[60px]» → 60). */
function largestPx(cls: string): number {
  return Math.max(...[...cls.matchAll(/text-\[(\d+)px\]/g)].map((m) => Number(m[1])));
}

// ── the owner's words ───────────────────────────────────────────────────────

test("the owner's words: «مجاناً بالكامل — ٠ ر.س» and its line, one source for every place", () => {
  assert.equal(FREE_MAIN_AR, "مجاناً بالكامل — ٠ ر.س");
  assert.equal(FREE_SUB_AR, "بلا بطاقة بنكية ولا تجديد تلقائي");
  assert.equal(FREE_HEADLINE_AR, `${FREE_MAIN_AR} · ${FREE_SUB_AR}`, "l23's one-line form is the same two halves");
  assert.equal(FREE_NO_PAY_AR, "لا تدفع ريالاً واحداً · بلا بطاقة بنكية ولا تجديد تلقائي");
  assert.equal(INSTEAD_OF_AR, "بدلاً من حتى");
});

// ── place ١: the guest popup ────────────────────────────────────────────────

test("the popup: the free badge FIRST and biggest, the title clear of the ×, the value only struck through", () => {
  const priced = guestPopupCopy({ totalAr: "٢٬٦٩٩" }, 30);
  assert.equal(priced.badge, FREE_MAIN_AR);
  assert.equal(priced.badgeSub, FREE_SUB_AR);
  assert.equal(priced.title, "⚖️ هدية المحامي المرخّص — شهر مكتبة + مذكرة مجانية (٠ ر.س)");
  assert.equal(priced.cta, "فعّل الشهر والمذكرة مجاناً (٠ ر.س) ←");
  assert.ok(priced.body.includes("+ صياغة مذكرة قانونية مجانية لأي نوع +"));
  assert.ok(priced.body.includes("١٠ أسئلة ترحيبية") && priced.body.includes("LAWYER30"));
  assert.doesNotMatch(priced.title + priced.badge + priced.body + priced.cta, /١٬١٩٩|وفّر/, "the old figure and «وفّر» are gone");

  const popup = code("components/marketing/GuestOfferPopup.tsx");
  assert.ok(popup.includes("guestPopupCopy(lawsOfferSaving(), live.trialDays)"), "the saving from lawsOfferSaving, as the owner asked");
  assert.doesNotMatch(popup, /trialPlanPrice/, "the lib-m1-only ١٬١٩٩ read is gone");
  const badge = popup.indexOf('data-free-badge="popup"');
  const title = popup.indexOf('id="guest-offer-title"');
  assert.ok(badge > 0 && title > badge, "the badge comes before the title");
  assert.ok(popup.slice(badge, badge + 60).includes('className="pe-10"'), "the badge keeps clear of the ×");
  assert.match(popup.slice(title, title + 120), /className="[^"]*\bpe-10\b/, "the title keeps clear of the × (the owner's screenshot)");
  const badgeLine = popup.slice(badge, title);
  assert.ok(badgeLine.includes("text-[28px]") && badgeLine.includes("font-black"), "the biggest text in the popup");
  assert.ok(popup.includes("{copy.insteadOf.lead} <s>{copy.insteadOf.amount}</s>"));
  assert.doesNotMatch(popup, /text-gray-(100|200)\b/, "dark-mode trap");
});

// ── place ٢: /laws-offer h1 and the pulse card ──────────────────────────────

test("/laws-offer h1: «مجاناً بالكامل — ٠ ر.س» is the h1's first line and the biggest; the value follows struck through", () => {
  const page = code("app/laws-offer/page.tsx");
  const h1 = page.slice(page.indexOf('<h1 id="laws-offer-h1">'), page.indexOf("</h1>"));
  const free = h1.indexOf('data-free-headline="hero"');
  const offer = h1.indexOf("{HERO_OFFER_CLASS}");
  assert.ok(free > 0 && offer > free, "the free line before the offer's words, inside the h1");
  assert.ok(h1.slice(free, free + 150).includes("{FREE_MAIN_AR}"));
  assert.doesNotMatch(h1, /وفّر|SAVING/, "no saving inside the h1");
  assert.ok(largestPx(HERO_FREE_CLASS) > largestPx(HERO_OFFER_CLASS), "the free line is bigger than the offer's words");
  assert.ok(HERO_FREE_CLASS.split(" ").includes("font-black"));
  const after = page.slice(page.indexOf("</h1>"), page.indexOf("<LawsOfferStatus />"));
  assert.ok(after.indexOf("{FREE_NO_PAY_AR}") < after.indexOf("{INSTEAD_OF_AR} <s>{SAVING.totalAr} ر.س</s>"), "«لا تدفع ريالاً واحداً» before «بدلاً من حتى»");
  assert.doesNotMatch(page, /وفّر حتى \$\{SAVING/, "the old «وفّر حتى …» h1 is gone");
});

test("the pulse card: the title is «مجاناً بالكامل — ٠ ر.س»; the value only as «بدلاً من حتى»", () => {
  const saving = lawsOfferSaving();
  const p = lawsOfferPulseCopy(saving);
  assert.equal(p.title, FREE_MAIN_AR);
  assert.ok(p.text.includes("لا تدفع ريالاً واحداً") && p.text.includes("بلا بطاقة بنكية"));
  assert.ok(p.text.includes("صياغة مذكرة قانونية مجانية لأي نوع"));
  if (saving) assert.ok(p.text.includes(`${INSTEAD_OF_AR} ${saving.totalAr} ر.س`));
  assert.ok(p.cta.includes("٠ ر.س"));
  const none = lawsOfferPulseCopy(null);
  assert.doesNotMatch(none.text, /[١-٩]/, "no amount without a sold lib-m1");
});

// ── place ٣: the checkout's done text ───────────────────────────────────────

test("checkout: «تم التفعيل مجاناً بالكامل (٠ ر.س)» first; the memo's value only with the memo", () => {
  const answer = {
    ok: true, redemption_id: "33333333-3333-4333-8333-333333333333", starts_at: "2026-12-05T08:00:00.000Z", ends_at: "2027-01-04T08:00:00.000Z",
    trial_days: 30, free_questions_left: 10, fallback_points: 0, campaign: "library_30d_launch_v3", coupon_code: "LAWYER30", plan_ref: "lib-m1",
  };
  const ctx = { userType: "lawyer", labelAr: "المكتبة القانونية — شهري", listNet: 119_900 };
  const memo = trialActivationDoneAr(parseTrialActivation(libraryTrialReplyFromAnswer({ ...answer, free_memo: true }, ctx).body)!);
  assert.equal(TRIAL_DONE_FREE_LEAD_AR, "تم التفعيل مجاناً بالكامل (٠ ر.س)");
  assert.ok(memo[0].startsWith(`${TRIAL_DONE_FREE_LEAD_AR}: «`), memo[0]);
  assert.equal(memo[1], `وفّرت ١٬١٩٩ ر.س قبل الضريبة لشهر المكتبة، ومعه مذكرة قانونية مجانية قيمتها ${freeMemoRangeAr()} ر.س بحسب نوعها.`);
  assert.equal(freeMemoRangeAr(), "٢٠٠–١٬٥٠٠", "the owner's range");
  assert.ok(memo.includes(TRIAL_FREE_MEMO_LINE_AR));
  // a founder seat: no memo credit → the month alone, the lead still free
  const founder = trialActivationDoneAr(parseTrialActivation(libraryTrialReplyFromAnswer({ ...answer, free_memo: false, free_memo_reason: "founder" }, ctx).body)!);
  assert.ok(founder[0].startsWith(TRIAL_DONE_FREE_LEAD_AR));
  assert.equal(founder[1], "وفّرت ١٬١٩٩ ر.س قبل الضريبة.");
  assert.doesNotMatch(founder.join("\n"), /مذكر/, "no memo promised to a founder-seat holder");
});

// ── place ٤: the day-0 notice ───────────────────────────────────────────────

test("day 0: opens with «مجاناً بالكامل — ٠ ر.س»; names the memo only for a credit holder who is not a founder member", () => {
  const now = new Date("2026-12-05T10:00:00Z");
  const row = (id: string, user: string): TrialFollowupRow => ({
    id, user_id: user, granted_starts_at: "2026-12-05T09:00:00Z", granted_ends_at: "2027-01-04T09:00:00Z", followups_stopped_at: null,
  });
  const rows = [row("r1", "u-memo"), row("r2", "u-founder"), row("r3", "u-none")];
  const base = { now, sent: new Set<string>(), founderSaleOpen: true };
  const out = planTrialFollowups(rows, { ...base, founders: new Set(["u-founder"]), freeMemo: new Set(["u-memo", "u-founder"]) });
  const by = Object.fromEntries(out.map((n) => [n.userId, n]));
  assert.equal(out.length, 3);
  assert.equal(by["u-memo"].title, TRIAL_FOLLOWUP_DAY0_MEMO.title);
  assert.ok(by["u-memo"].body.includes("ومعها مذكرة قانونية مجانية لأي نوع من «الصائغ القانوني» خلال ٣٠ يوماً"));
  assert.equal(by["u-founder"].title, TRIAL_FOLLOWUP_COPY.day0.title, "a founder member: the month alone");
  assert.equal(by["u-none"].title, TRIAL_FOLLOWUP_COPY.day0.title);
  for (const n of out) assert.ok(n.title.startsWith(FREE_MAIN_AR), n.title);
  assert.doesNotMatch(TRIAL_FOLLOWUP_COPY.day0.body, /مذكر/);
  // a failed credit read: nobody is told about a memo
  const failed = planTrialFollowups(rows, { ...base, founders: new Set(), freeMemo: undefined });
  assert.ok(failed.every((n) => n.title === TRIAL_FOLLOWUP_COPY.day0.title));
  assert.equal(day0NamesFreeMemo("u-founder", { founders: new Set(["u-founder"]), freeMemo: new Set(["u-founder"]) }), false);
  // the cron reads the real credits, and a failed read fails closed
  const cron = code("app/api/v1/cron/library-trial-followups/route.ts");
  assert.ok(cron.includes('.eq("source", FREE_MEMO_SOURCE)'));
  assert.ok(cron.includes("const freeMemo = memoRead ? memoHolders : undefined;"));
  assert.ok(cron.includes("planTrialFollowups(list, { now, sent, founders, founderSaleOpen, freeMemo })"));
});

// ── place ٥: the /laws link ─────────────────────────────────────────────────

test("the /laws link: «فعّل شهرك ومذكرتك المجانية (٠ ر.س)» — the memo only to a visitor or a lawyer read as no founder seat", () => {
  const memoText = "فعّل شهرك ومذكرتك المجانية (٠ ر.س) بكوبون LAWYER30";
  const monthText = "فعّل شهرك المجاني (٠ ر.س) بكوبون LAWYER30";
  assert.equal(lawsCounterCta(true, "LAWYER30", { signedIn: false, userType: null }).text, memoText);
  assert.equal(lawsCounterCta(true, "LAWYER30", { signedIn: true, userType: "lawyer", founderSeat: false }).text, memoText);
  for (const founderSeat of [true, null, undefined]) {
    assert.equal(lawsCounterCta(true, "LAWYER30", { signedIn: true, userType: "lawyer", founderSeat }).text, monthText, String(founderSeat));
  }
  assert.deepEqual(lawsCounterCta(true, "LAWYER30", { signedIn: true, userType: "individual", founderSeat: false }), LAWS_CTA_PLANS);
  assert.deepEqual(lawsCounterCta(false, "LAWYER30", { signedIn: false, userType: null }), LAWS_CTA_PLANS);
  // the seat as read: only an explicit false (a real read that found no seat) lets the memo be named
  assert.equal(libraryTrialViewerFounderSeatRead(true, { state: "eligible", campaign: {}, founderSeat: false }), false);
  assert.equal(libraryTrialViewerFounderSeatRead(true, { state: "verify", campaign: {}, founderSeat: true }), true);
  assert.equal(libraryTrialViewerFounderSeatRead(true, { state: "eligible", campaign: {} }), null, "the route's seat read failed");
  assert.equal(libraryTrialViewerFounderSeatRead(false, { state: "eligible", founderSeat: false }), null, "a 503");
  assert.equal(libraryTrialViewerFounderSeatRead(true, { state: "free_for_all", founderSeat: false }), null);
  assert.equal(libraryTrialViewerFounderSeatRead(true, { state: "eligible", founderSeat: "false" }), null);
  assert.equal(libraryTrialViewerFounderSeatRead(true, null), null);
  const route = code("app/api/v1/library/trial/route.ts");
  assert.ok(route.includes('.in("status", ["reserved", "pending_verification", "active"])'), "the seats 20261220_20 gives no memo");
  assert.ok(route.includes("...(!seat.error && Array.isArray(seat.data) ? { founderSeat: seat.data.length > 0 } : {}),"));
  const band = code("components/marketing/LibraryCounter.tsx");
  assert.ok(band.includes("window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS)"), "the seat read cannot hang");
  assert.ok(band.includes("return libraryTrialViewerFounderSeatRead(res.ok, await res.json().catch(() => null));"));
  assert.ok(band.includes(".catch(() => null)"), "a failed read → null → the month alone");
});

// ── place ٦: the status card never hangs ────────────────────────────────────

test("the status card never hangs on «جارٍ التحقق…»: a timeout, a failed read or an unknown answer → «أعد المحاولة»", () => {
  const ok = { timedOut: false, campaignFailed: false };
  assert.equal(lawsOfferShownView("loading", ok), "loading");
  assert.equal(lawsOfferShownView("loading", { ...ok, timedOut: true }), "retry");
  assert.equal(lawsOfferShownView("unknown", ok), "retry");
  assert.equal(lawsOfferShownView("not_running", { ...ok, campaignFailed: true }), "retry", "a failed campaign read is not «not running»");
  assert.equal(lawsOfferShownView("not_running", ok), "not_running");
  for (const v of ["guest", "pending", "eligible", "active", "ineligible", "redeemed", "closed"] as LawsOfferView[]) {
    assert.equal(lawsOfferShownView(v, { timedOut: true, campaignFailed: false }), v, `${v}: a settled answer stays`);
  }
  assert.ok(LAWS_OFFER_READ_TIMEOUT_MS > 0 && LAWS_OFFER_READ_TIMEOUT_MS < LAWS_OFFER_STATUS_TIMEOUT_MS && LAWS_OFFER_STATUS_TIMEOUT_MS <= 15_000);
  assert.doesNotMatch(LAWS_OFFER_RETRY_AR, /API|timeout|خطأ \d|HTTP/i, "no internal words");

  const status = code("app/laws-offer/_components/LawsOfferStatus.tsx");
  assert.ok(status.includes("window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS)"));
  assert.ok(status.includes("window.setTimeout(() => setTimedOutAttempt(attempt), LAWS_OFFER_STATUS_TIMEOUT_MS)"));
  assert.ok(status.includes("lawsOfferShownView(view, { timedOut: timedOutAttempt === attempt, campaignFailed: trial.failed })"));
  assert.ok(status.includes("useLibraryTrial(true, attempt)"));
  assert.ok(status.includes('{shown === "retry" && ('));
  assert.ok(status.includes("وتفعّل الشهر والمذكرة مجاناً (٠ ر.س) بكوبون"));
  assert.ok(status.includes("عرض المكتبة والمذكرة المجانية غير متاح للتفعيل الآن."));
  // the free headline FIRST — above the countdown
  const free = status.indexOf('data-free-headline="activate"');
  const countdown = status.indexOf("<CampaignCountdown");
  assert.ok(free > 0 && countdown > free, "«مجاناً» above the countdown");
  const hook = code("components/marketing/useLibraryTrial.ts");
  assert.ok(hook.includes("window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS)"));
  assert.ok(hook.includes('clockOffsetMs(reply.serverNow, receivedAt, res.headers.get("age"))'), "the l21 clock fix stays");
});

// ── place ٧: the JSON-LD product name ───────────────────────────────────────

test("JSON-LD: the owner's product name, price 0.00, valid to the campaign's last Riyadh day (31 Jan 2027 after 20261224_10)", () => {
  assert.equal(LIBRARY_OFFER_JSONLD_NAME, "عرض المكتبة القانونية والمذكرة المجانية — للمحامي المرخّص (٠ ر.س)");
  const ld = buildLibraryOfferJsonLd({ description: "وصف", couponCode: "LAWYER30", endsAt: "2027-01-31T23:59:59+03:00" }) as Record<string, any>;
  assert.equal(ld.name, LIBRARY_OFFER_JSONLD_NAME);
  assert.equal(ld.offers.price, "0.00");
  assert.equal(ld.offers.priceValidUntil, "2027-01-31");
});

// ── place ٨: the countdown follows the row ──────────────────────────────────

test("the countdown names «٣١ يناير ٢٠٢٧» once the row ends 2027-01-31 23:59:59 Riyadh — no date typed in the code", () => {
  assert.equal(libraryEndsAtAr("2027-01-31T20:59:59.000Z"), "٣١ يناير ٢٠٢٧");
  assert.equal(libraryEndsAtAr("2026-12-31T20:59:59.000Z"), "٣١ ديسمبر ٢٠٢٦");
  const cd = code("components/marketing/CampaignCountdown.tsx");
  // l28: the day named is the last one before an EXCLUSIVE end (ends_at − 1 ms); a 23:59:59 end keeps its day
  assert.ok(cd.includes("const until = Number.isFinite(last) ? libraryEndsAtAr(new Date(last).toISOString()) : null;"));
  for (const f of ["components/marketing/CampaignCountdown.tsx", "app/laws-offer/page.tsx", "app/laws-offer/_components/LawsOfferStatus.tsx", "components/marketing/GuestOfferPopup.tsx", "lib/campaigns/libraryTrialOffer.ts", "lib/campaigns/lawsOfferV4.ts"]) {
    assert.doesNotMatch(code(f), /٣١ ديسمبر|٣١ يناير|2026-12-31|2027-01-31/, `${f}: the end comes from the campaign row`);
  }
});

// ── س٢: LAWYER30 to 31 Jan 2027 ──────────────────────────────────────────────

test("the SQL: 20261224_10 extends only the 1 Dec LAWYER30 row, never shortens, verifies, and _verify ends with its block", () => {
  const sql = readRoot("supabase/migrations/20261224_10_l24_offer_lawyer30_jan31.sql");
  const body = sql.replace(/^\s*--.*$/gm, "");
  assert.match(body, /^\s*begin;/m);
  assert.match(body, /^commit;\s*$/m);
  assert.ok(body.includes("v_new  constant timestamptz := '2027-01-31 23:59:59+03';"));
  assert.match(
    body,
    /update public\.verified_library_trial_campaign c\s+set ends_at = v_new\s+where c\.slug = 'library_30d_launch_v3'\s+and c\.is_active\s+and c\.starts_at = '2026-12-01 00:00:00\+03'::timestamptz\s+and c\.ends_at < v_new;/,
    "only the open 1 Dec row, only its end, and never a shorter one",
  );
  assert.ok(body.includes("do $verify$") && body.includes("set local search_path = '';"), "verify under the prod search_path trap");
  assert.ok(body.includes("verify: OK"));
  assert.doesNotMatch(body, /\bdelete\b|\btruncate\b|\binsert into public\.verified_library_trial_campaign/i, "an update of one row only");
  const verify = readRoot("supabase/migrations/_verify.sql").trimEnd();
  // l24 integration: other l24 blocks (l24_admin) follow it, so the block is
  // pinned by its own markers, once, after every l21 block — not as the file's end.
  const open = verify.indexOf("-- >>> verify:l24_offer");
  const close = verify.indexOf("-- <<< verify:l24_offer");
  assert.ok(open > verify.lastIndexOf("-- <<< verify:l21_") && close > open, "the l24 block is closed and comes after the l21 blocks");
  assert.equal(verify.split("-- >>> verify:l24_offer").length, 2, "one l24_offer block");
  const block = verify.slice(open, close);
  assert.ok(block.includes("c.ends_at = '2027-01-31 23:59:59+03'::timestamptz"));
  assert.ok(verify.includes("c.ends_at in ('2026-12-31 23:59:59+03'::timestamptz, '2027-01-31 23:59:59+03'::timestamptz)"), "l21's check accepts the extension");
});

// ── the owner's new video ───────────────────────────────────────────────────

test("the hero video: the owner's new cut under a new name (a cached copy of the old name cannot be served); the old file is gone", () => {
  const page = code("app/laws-offer/page.tsx");
  assert.ok(page.includes('const HERO_VIDEO_SRC = "/media/laws-offer/library-researcher-v2-16x9-720p.mp4";'));
  const video = join(ROOT, "public/media/laws-offer/library-researcher-v2-16x9-720p.mp4");
  assert.ok(existsSync(video) && statSync(video).size < 8_000_000, "a web size");
  assert.equal(existsSync(join(ROOT, "public/media/laws-offer/library-researcher-16x9-720p.mp4")), false);
  assert.ok(existsSync(join(ROOT, "public/media/laws-offer/library-researcher-poster-16x9.jpg")), "the poster stays (its frame is unchanged)");
});

// ── l26: the FAQ's «كم مدة العرض؟» ─────────────────────────────────────────────

// Owner 4 Dec (file 01): a viewer the offer is not for (`ineligible`) sees no
// countdown, yet the answer said «يظهر عدّادها في أعلى الصفحة». It now names the
// campaign's last day from its row — riyadhDateAr(campaign.endsAt), as
// /laws-offer-terms does — and with no readable end it names no date at all.
test("l26: /laws-offer «كم مدة العرض؟» names the campaign's last Riyadh day from its row, never the countdown", () => {
  const endsOnAr = riyadhDateAr(Date.parse("2027-01-31T23:59:59+03:00"));
  assert.equal(endsOnAr, "٣١ يناير ٢٠٢٧");
  assert.equal(
    lawsOfferDurationAnswerAr(endsOnAr),
    "مدتان منفصلتان: الحملة نفسها لفترة محدودة تنتهي في نهاية يوم ٣١ يناير ٢٠٢٧ بتوقيت الرياض، أما أنت فتحصل على ٣٠ يوماً كاملة من لحظة تفعيلك لا من بداية الحملة.",
  );
  assert.equal(
    lawsOfferDurationAnswerAr(null),
    "مدتان منفصلتان: الحملة نفسها لفترة محدودة، أما أنت فتحصل على ٣٠ يوماً كاملة من لحظة تفعيلك لا من بداية الحملة.",
  );
  const page = code("app/laws-offer/page.tsx");
  assert.doesNotMatch(page, /عدّادها|يظهر عداد/, "the countdown is not there for every viewer");
  // l28: the row's end is exclusive since the stage-1 setter (20 Dec 00:00 Riyadh) — the day named is ends_at − 1 ms
  assert.ok(page.includes("const faq = lawsOfferFaq(riyadhDateAr(lastInstantMs(campaign.endsAt)));"), "built from the row the page read");
  assert.ok(page.includes("a: lawsOfferDurationAnswerAr(endsOnAr),"));
  assert.ok(page.includes("{faq.map(({ q, a }) => ("));
  assert.ok(!page.includes("{FAQ.map("), "no module-level FAQ left");
});
