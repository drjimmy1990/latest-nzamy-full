/**
 * l28 Track O — the /laws-offer surfaces per stage (wiring). The words are
 * tested in src/lib/campaigns/lawsOfferStageCopy.test.ts; the pages are .tsx
 * and import Next, so their wiring is read as source (as l20–l24's tests do):
 *
 *   - /laws-offer reads the stage on the server BEFORE the campaign row; a
 *     paid stage renders the paid page (never «العرض غير متاح» because the
 *     LAWYER30 row has ended), with no LAWYER30, no «مجاناً» and no «٠ ر.س»;
 *   - the free stage adds the price-rise line; legacy is unchanged;
 *   - the paid card asks the checkout gate through the viewer route, its CTA
 *     goes to /checkout?item=laws-offer&billing=once, it never shows «closed»;
 *   - countdowns: the free label and the paid150 countdown come from the
 *     stage API on the client; at zero the page re-renders on the server;
 *   - an exclusive end names the day before it (countdown, FAQ, terms);
 *   - /laws-offer-terms says the paid stage's terms and is never cached;
 *   - the video's free closing card is covered in the paid stages.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l28-laws-offer-stages.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");
const readRoot = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
/** Source without comments. */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const PAGE = "app/laws-offer/page.tsx";
const PAID_STATUS = "app/laws-offer/_components/LawsOfferPaidStatus.tsx";
const STATUS = "app/laws-offer/_components/LawsOfferStatus.tsx";
const VIDEO = "app/laws-offer/_components/LawsOfferVideo.tsx";
const COUNTDOWN = "components/marketing/CampaignCountdown.tsx";
const STAGE_HOOK = "components/marketing/useLawsOfferStage.ts";
const ZERO_HOOK = "components/marketing/useLawsOfferZeroRefresh.ts";

function pageParts() {
  const page = code(PAGE);
  const start = page.indexOf("export default async function LawsOfferPage()");
  const paidAt = page.indexOf("function PaidOfferPage(");
  const closedAt = page.indexOf("function OfferUnavailable()");
  assert.ok(start > 0 && paidAt > start && closedAt > paidAt, "PaidOfferPage sits between the live page and the closed one");
  return { page, live: page.slice(start, paidAt), paid: page.slice(paidAt, closedAt) };
}

test("/laws-offer reads the stage first; a paid stage renders the paid page before the campaign row is read", () => {
  const { page, live } = pageParts();
  assert.ok(page.includes("const loadStage = cache(() => readLawsOfferStage(new Date()));"));
  assert.ok(page.includes('import { readLawsOfferStage, readLawsOfferVatPercent } from "@/lib/campaigns/lawsOfferServer";'));
  const stageAt = live.indexOf("await loadPaid()");
  const campaignAt = live.indexOf("await loadCampaign()");
  assert.ok(stageAt > 0 && campaignAt > stageAt, "stage before campaign");
  assert.match(live, /const paid = await loadPaid\(\);\s+if \(paid\) return <PaidOfferPage paid=\{paid\}/);
  // still: a legacy/free page with the row closed shows «غير متاح»
  assert.match(live, /const campaign = await loadCampaign\(\);\s+if \(campaign\?\.state !== "live"\) return <OfferUnavailable \/>;/);
  assert.ok(page.includes("lawsOfferPaidCopy({"), "the paid words from the copy module");
  assert.ok(page.includes("stageLastDayAr: riyadhDateAr(lastInstantMs(info.endsAt))"), "paid150's last day = end − 1 ms");
});

test("the paid page: no coupon, no «free», no 0 SAR; its own card, video cover, FAQ, terms link, pulse and JSON-LD", () => {
  const { paid } = pageParts();
  for (const banned of [
    "LIBRARY_TRIAL_COUPON",
    "FREE_MAIN_AR",
    "FREE_HEADLINE_AR",
    "FREE_NO_PAY_AR",
    "<LawsOfferStatus",
    "PULSE.",
    "LAWYER30",
    "مجاناً",
    "٠ ر.س",
    "٠٫٠٠",
    "بلا بطاقة",
    "OFFER_DESCRIPTION",
    // fix round 1 (review M2): «ولفترة محدودة قبل اكتمال العدد» is false scarcity in the paid stages
    "LAWS_OFFER_BANNER_AR",
  ]) {
    assert.equal(paid.includes(banned), false, `paid page: ${banned}`);
  }
  for (const s of [
    "<LawsOfferPaidStatus",
    "<LawsOfferVideo",
    "{paid.priceAr}",
    "{paid.totalLineAr}",
    "{paid.headlineAr}",
    "{paid.leadAr}",
    "{paid.stepAr.title}",
    "LAWS_OFFER_PAID_PAGE_AR.memoChip",
    "{LAWS_OFFER_PAID_PAGE_AR.eyebrow}",
    "LAWS_OFFER_PAID_PAGE_AR.planBadge",
    "href={LAWS_OFFER_TERMS_PATH}",
    '<PulseCard targetId="activate" offerActive title={paid.pulse.title}',
    "<OfferJsonLd jsonLd={jsonLd} />",
    "paid: { netHalalas: paid.price.netHalalas, nameAr: paid.jsonLdNameAr }",
    "{faq.map(({ q, a }) => (",
  ]) {
    assert.ok(paid.includes(s), `paid page: ${s}`);
  }
  assert.doesNotMatch(paid, /text-gray-(100|200)\b/, "dark-mode trap");
});

test("the paid page's metadata: its own title and description, noindex like the others", () => {
  const page = code(PAGE);
  const meta = page.slice(page.indexOf("export async function generateMetadata()"), page.indexOf("const PLANS ="));
  assert.ok(meta.includes("const paid = await loadPaid();"));
  assert.ok(meta.includes("paid ? paid.metaTitleAr"));
  assert.match(meta, /paid\s+\?\s+paid\.descriptionAr/);
  assert.equal((page.match(/noIndex: true/g) ?? []).length, 2, "noindex in both branches, the paid one included");
});

test("the free stage adds the price-rise line under «لا تدفع ريالاً واحداً»; legacy adds nothing", () => {
  const { live } = pageParts();
  // fix round 1 (review M3): the price-rise line follows the page's VAT read (readLawsOfferVatPercent)
  assert.ok(live.includes("const freeLine = lawsOfferFreeStageCopy(info, Date.now(), riyadhDateAr(lastInstantMs(info.endsAt)), await readLawsOfferVatPercent());"));
  const noPay = live.indexOf("{FREE_NO_PAY_AR}");
  const line = live.indexOf('data-stage-line="free"');
  assert.ok(noPay > 0 && line > noPay, "right after the free sub-line");
  assert.ok(live.includes("{freeLine && ("));
  // the FAQ's campaign end: the last day before the exclusive end
  assert.ok(live.includes("const faq = lawsOfferFaq(riyadhDateAr(lastInstantMs(campaign.endsAt)));"));
  // and the owner's «كم سعر الباقة الترحيبية…» first, once the start is set
  assert.ok(live.includes("if (freeLine) faq.unshift(freeLine.faq);"));
});

test("the paid card: the checkout gate via the viewer route, CTA to checkout, never «closed» or the coupon", () => {
  const s = code(PAID_STATUS);
  assert.match(s, /^\s*["']use client["']/m);
  for (const x of [
    "LAWS_OFFER_VIEWER_ENDPOINT",
    "viewerLawsOfferGate(",
    "lawsOfferPaidViewFor(",
    "href={ctaHref}",
    "useLawsOfferStage(",
    "LIBRARY_TRIAL_REGISTER_HREF",
    "LICENCE_VERIFY_HREF",
    "LAWS_OFFER_PAID_PAGE_AR.article18",
    "LAWS_OFFER_PAID_PAGE_AR.claimed",
    "LAWS_OFFER_PAID_PAGE_AR.active",
    // fix round 1 (review I2a): a paid order waiting for its grant — no second payment
    'view === "pending"',
    "LAWS_OFFER_PAID_PAGE_AR.pending",
    // fix round 1 (review M7): the zero refresh, re-read and retried (useLawsOfferZeroRefresh)
    "const refreshAtZero = useLawsOfferZeroRefresh();",
    'const onEnd = useCallback(() => refreshAtZero("paid150"), [refreshAtZero]);',
    "label={countdownLabelAr}",
  ]) {
    assert.ok(s.includes(x), `paid card: ${x}`);
  }
  // ARTICLE_18_REFUSAL_AR names «الشهر المجاني (LAWYER30)»: the paid card has its own
  for (const banned of ["ARTICLE_18_REFUSAL_AR", "CAMPAIGN_ENDED_AR", "LIBRARY_TRIAL_COUPON", "LAWYER30", "LIBRARY_TRIAL_ACTIVATE_HREF", "مجاناً", "useLibraryTrial("]) {
    assert.equal(s.includes(banned), false, `paid card: ${banned}`);
  }
  // the countdown only in paid150, and only from the stage API's own end
  assert.match(s, /stageReply\?\.stage === "paid150"/);
  assert.ok(s.includes("endsAt={stageReply.endsAt}"));
  assert.doesNotMatch(s, /text-gray-(100|200)\b/);
});

test("the free card: the price-rise label from the stage API; at zero the server re-renders the page", () => {
  const s = code(STATUS);
  assert.ok(s.includes("useLawsOfferStage("));
  assert.ok(s.includes("freeCountdownLabel({"));
  // fix round 1 (review M7): the label is worked out on every tick of the countdown (it flips at the
  // stage-1 start), not once at render
  assert.ok(s.includes("labelAt={freeLabelAt}"));
  assert.equal(s.includes("label={freeLabel ?? undefined}"), false);
  assert.match(s, /const freeLabelAt = useCallback\(\s*\(serverNowMs: number\) =>\s*liveEndsAt\s*\?\s*freeCountdownLabel\(\{ reply: stageReply, campaignEndsAt: liveEndsAt, nowMs: serverNowMs, lastDayAr: null \}\)/);
  // a little after zero, so a server a few hundred ms behind the estimate renders the NEXT stage, not the same tree;
  // then re-read and retried while the server still shows stage 1 (review M7)
  assert.ok(s.includes("const refreshAtZero = useLawsOfferZeroRefresh();"));
  assert.ok(s.includes('if (stageReply?.stage === "free") refreshAtZero("free");'));
  assert.equal(s.includes("router.refresh()"), false, "the free card refreshes only through the zero hook");
  // the owner-pinned l20–l24 wiring stays
  assert.ok(s.includes("{founderSeat ? FREE_ACTIVATE_CTA_FOUNDER_AR : FREE_ACTIVATE_CTA_AR} ←"));
});

test("the stage hook: the stage API, no-store, aborted after the read timeout, the server's clock offset", () => {
  const s = code(STAGE_HOOK);
  assert.match(s, /^\s*["']use client["']/m);
  for (const x of ["LAWS_OFFER_STAGE_ENDPOINT", 'cache: "no-store"', "parseLawsOfferStageReply(", "LAWS_OFFER_READ_TIMEOUT_MS", "clockOffsetMs("]) {
    assert.ok(s.includes(x), `hook: ${x}`);
  }
});

test("M7: the zero hook refreshes 2 s after zero, then re-reads the stage API 3 s apart (3 tries) and clears its timers on unmount", () => {
  const s = code(ZERO_HOOK);
  assert.match(s, /^\s*["']use client["']/m);
  for (const x of [
    "export function useLawsOfferZeroRefresh()",
    "LAWS_OFFER_REFRESH_DELAY_MS",
    "LAWS_OFFER_REFRESH_RETRY_MS",
    "LAWS_OFFER_STAGE_ENDPOINT",
    'cache: "no-store"',
    "parseLawsOfferStageReply(",
    "LAWS_OFFER_READ_TIMEOUT_MS",
    "const step = lawsOfferZeroRetry(from, reply, n);",
    "if (step.refresh) router.refresh();",
    "if (step.next) readAgain(n + 1);",
  ]) {
    assert.ok(s.includes(x), `zero hook: ${x}`);
  }
  // unmount (the next stage's card took over) stops everything: no timer, no read, no refresh
  assert.match(s, /return \(\) => \{\s*alive\.current = false;\s*for \(const t of timers\.current\) window\.clearTimeout\(t\);/);
  assert.ok(s.includes("if (!alive.current) return;"));
});

test("M7: CampaignCountdown works its label out on each tick (labelAt, on the server's clock)", () => {
  const s = code(COUNTDOWN);
  assert.ok(s.includes("labelAt?: (serverNowMs: number) => string | null;"));
  assert.ok(s.includes("setLiveLabel(labelAtRef.current ? labelAtRef.current(Date.now() + offsetMs) : null);"));
  assert.ok(s.includes("const shownLabel = liveLabel ?? label;"));
});

test("CampaignCountdown: an optional label and closed line; its date is the last day before an exclusive end", () => {
  const s = code(COUNTDOWN);
  assert.ok(s.includes("label?: string;"));
  assert.ok(s.includes("endedText?: string;"));
  assert.ok(s.includes("const last = lastInstantMs(endsAt);"));
  assert.ok(s.includes("const until = Number.isFinite(last) ? libraryEndsAtAr(new Date(last).toISOString()) : null;"));
  assert.ok(s.includes("{endedText ?? CAMPAIGN_ENDED_AR}"));
});

test("the video: the free closing card covered from 91.5 s and at the end, the controls left usable", () => {
  const s = code(VIDEO);
  assert.match(s, /^\s*["']use client["']/m);
  for (const x of ["holdPaidVideoAtStop", "onTimeUpdate=", "onEnded=", "pointer-events-none", 'preload="none"', "poster={poster}"]) {
    assert.ok(s.includes(x), `video: ${x}`);
  }
  // fix round 1 (review I1): a sibling cover is not drawn over native fullscreen / picture-in-picture —
  // the video is paused and fullscreen left BEFORE the cover; no PiP at all.
  // l28 N1 (changed on purpose): the trigger is now the stop before the card — holdPaidVideoAtStop
  // calls stopPaidVideoForCard and seeks back — no longer «currentTime >= 91.5 → closeCard». The N1
  // rules are pinned in l28-laws-offer-video-stop.test.ts.
  assert.ok(s.includes("disablePictureInPicture"));
  assert.match(s, /if \(!holdPaidVideoAtStop\(video, document\)\) return false;\s+unwatch\(\);\s+setCover\(true\);/);
  assert.ok(s.includes("onEnded={(e) => { hold(e.currentTarget); }}"));
  assert.doesNotMatch(s, /\.mp4|https?:\/\//, "the source comes from the page's one constant");
});

test("fix round 1 (review I3): both readers of the LAWYER30 row close it in the paid stages — the countdown route, the popup, the counter, /laws-offer, the signup status and the viewer route follow the STAGE", () => {
  const server = code("lib/campaigns/libraryTrialCampaignServer.ts");
  assert.ok(server.includes('import { readLawsOfferStage } from "@/lib/campaigns/lawsOfferServer";'));
  assert.ok(server.includes("readLawsOfferStage(now, supabase)"));
  assert.ok(server.includes("libraryTrialFromRow(libraryTrialRowForStage(data, info.stage), now.getTime())"));
  const viewer = code("app/api/v1/library/trial/route.ts");
  assert.ok(viewer.includes("readLawsOfferStage(now, admin)"));
  assert.ok(viewer.includes("((camp.data ?? []) as LibraryTrialCampaignRow[]).map((r) => libraryTrialRowForStage(r, info.stage))"));
  // the countdown route, /laws-offer and the signup status read through readLibraryTrialCampaign
  for (const f of ["app/api/v1/campaigns/library-trial/route.ts", "app/laws-offer/page.tsx", "app/api/v1/lawyer/signup-verification/status/route.ts"]) {
    assert.ok(code(f).includes("readLibraryTrialCampaign("), f);
    assert.doesNotMatch(code(f), /from\("verified_library_trial_campaign"\)/, `${f} reads the row only through readLibraryTrialCampaign`);
  }
});

test("the viewer route returns the checkout gate (lawsOffer) to a signed-in viewer, only when asked (?lawsOffer=1)", () => {
  const s = code("app/api/v1/library/trial/route.ts");
  assert.ok(s.includes("export async function GET(request: Request)"));
  assert.ok(s.includes('const wantsGate = new URL(request.url).searchParams.get("lawsOffer") === "1";'));
  assert.ok(s.includes("wantsGate ? readLawsOfferGate(admin, user.id).catch(() => null) : Promise.resolve(null)"));
  assert.ok(s.includes("...(gate ? { lawsOffer: lawsOfferGateWire(gate) } : {})"));
});

test("/laws-offer-terms: the paid stage's terms and title; the end day before an exclusive end; never cached", () => {
  const s = code("app/laws-offer-terms/page.tsx");
  for (const x of [
    "readLawsOfferStage(now)",
    "readLibraryTrialCampaign(new Date())",
    "lawsOfferPaidCopy({",
    "lawsOfferTermsTitle(paid)",
    "saving: SAVING, paid",
    "riyadhDateAr(lastInstantMs(campaign.endsAt))",
  ]) {
    assert.ok(s.includes(x), `terms: ${x}`);
  }
  const cfg = readRoot("next.config.ts");
  const at = cfg.indexOf('source: "/laws-offer-terms"');
  assert.ok(at > 0, "a headers entry for /laws-offer-terms");
  assert.ok(cfg.slice(at, at + 300).includes('{ key: "Cache-Control", value: "private, no-store, max-age=0" }'));
});

test("the stage API and the page share one VAT read (unknown → 15)", () => {
  const route = code("app/api/v1/campaigns/laws-offer-stage/route.ts");
  assert.ok(route.includes("await readLawsOfferVatPercent(admin)"));
  const server = code("lib/campaigns/lawsOfferServer.ts");
  assert.ok(server.includes("export async function readLawsOfferVatPercent("));
  assert.ok(server.includes("vatPercentFor(vat !== false)"));
});
