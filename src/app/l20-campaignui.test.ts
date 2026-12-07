/**
 * Batch l20, builder «campaignui» (LAWYER30 spec v3.4, owner package of
 * 28 Nov 2026): the wiring of /laws-offer, the guest popup, the countdown
 * route and the conflict map, read at source level (the pages are .tsx and
 * import Next, which `node --test` cannot load).
 *
 * Negative controls (run by hand, 2026-11-29, each reverted):
 *   - a third `<GuestOfferPopup />` (e.g. in src/app/founder/page.tsx) → the
 *     «mounted on / and /laws only» test fails;
 *   - the offline preview's «https://nezamy.sa/register/…» link or a typed
 *     «١٬١٩٩» pasted into /laws-offer → the «nothing copied» test fails;
 *   - `/laws-offer` removed from sitemap.ts → the sitemap test fails
 *     (l20 fixer, review F4: the rule is now the opposite — an ad landing
 *     page, noindex, never in the sitemap; putting it back fails the test).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l20-campaignui.test.ts
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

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

const OFFER_FILES = ["app/laws-offer/page.tsx", "app/laws-offer/_components/LawsOfferStatus.tsx"];

test("/laws-offer: nothing copied from the offline preview — no script, handler string, external link or typed price", () => {
  for (const rel of OFFER_FILES) {
    // l21 (owner v4.5, 07 §1 item ٦): the one allowed script is the page's own
    // Product + Offer JSON-LD, printed through serializeJsonLd as /founder does;
    // and the one allowed .mp4 is the owner's hero video (P-06), now delivered.
    const src = code(rel)
      .replace('<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />', "")
      .replace('const HERO_VIDEO_SRC = "/media/laws-offer/library-researcher-v2-16x9-720p.mp4";', ""); // l24: the owner's new cut, new name
    assert.doesNotMatch(src, /<script|dangerouslySetInnerHTML/, `${rel}: no script`);
    assert.doesNotMatch(src, /\son[a-z]+="/, `${rel}: no inline HTML handler`);
    assert.doesNotMatch(src, /https?:\/\/|wa\.me|target="_blank"|fonts\.googleapis/, `${rel}: no external link`);
    assert.doesNotMatch(src, /١٬١٩٩|1,199|1199|١٬٣٧٨|1,378|1378|١٧٩٫٨٥|179\.85/, `${rel}: lib-m1's price only from the book`);
    assert.doesNotMatch(src, /LAWYER90|lib90|٩٠ يوماً/, `${rel}: no 90-day leftovers`);
    assert.doesNotMatch(src, /٥٬١٠٠|5,100|\+٣٠ قسماً|١٣٤٣/, `${rel}: no unsourced figure (owner ٢٥٩)`);
    assert.doesNotMatch(src, /أ\. سارة|أ\. عبد الله|qr-|logo\.png|\.mp4/, `${rel}: no preview names, QR, logo or missing video`);
    assert.doesNotMatch(src, /تلقائياً من بيانات الرخصة|رمز تحقق على بريدك/, `${rel}: no «automatic licence check» claim`);
  }
  const page = code("app/laws-offer/page.tsx");
  assert.match(page, /const PLANS = libraryPlanPrices\(\);/);
  assert.match(page, /const TRIAL = trialPlanPrice\(\);/);
  assert.match(page, /<LawsOfferStatus \/>/);
  assert.match(page, /path: "\/laws-offer"/);
  assert.doesNotMatch(page, /^\s*["']use client["']/m, "the page itself is server-rendered");
});

test("/laws-offer: the owner's real screenshots exist and each is used", () => {
  const page = code("app/laws-offer/page.tsx");
  const used = [...page.matchAll(/src: "(\/media\/laws-offer\/[^"]+\.png)"/g)].map((m) => m[1]);
  assert.equal(used.length, 7);
  for (const src of used) {
    const p = join(ROOT, "public", src);
    assert.ok(existsSync(p), src);
    assert.ok(statSync(p).size < 400_000, `${src}: a web-sized capture`);
  }
});

test("/laws-offer: the refusal, the activation link and the states come from libraryTrialOffer.ts", () => {
  const status = code("app/laws-offer/_components/LawsOfferStatus.tsx");
  for (const s of [
    "{ARTICLE_18_REFUSAL_AR}",
    "href={LIBRARY_TRIAL_ACTIVATE_HREF}",
    "href={LICENCE_VERIFY_HREF}",
    "href={LIBRARY_TRIAL_REGISTER_HREF}",
    "pricingHrefForAccount(userType, practiceKind)",
    // l20 fixer (review F6): a signed-in viewer's state is the server's (GET /api/v1/library/trial)
    "lawsOfferViewForViewer(viewer, campaignState)",
    "fetch(LIBRARY_TRIAL_VIEWER_ENDPOINT,",
    "parseLibraryTrialViewer(res.ok,",
    "{LIBRARY_TRIAL_REDEEMED_AR}",
    'lawsOfferView({ audience: "guest", campaign: campaignState, libraryOpen: null })',
    "{CAMPAIGN_ENDED_AR}",
  ]) {
    assert.ok(status.includes(s), s);
  }
});

test("T-LIB30-09 / -10: the guest popup is mounted on / and /laws only, guests only, once per session", () => {
  const mounts = files(SRC).filter((p) => /^\s*<GuestOfferPopup \/>/m.test(readFileSync(p, "utf8")));
  const rel = mounts.map((p) => p.slice(SRC.length).replace(/\\/g, "/")).sort();
  assert.deepEqual(rel, ["app/laws/(index)/layout.tsx", "app/page.tsx"]);
  const popup = code("components/marketing/GuestOfferPopup.tsx");
  assert.ok(popup.includes("guestPopupAllowedOnPath(pathname) && !userLoading && !isLoggedIn"));
  assert.ok(popup.includes('campaign?.state === "live"'));
  assert.ok(popup.includes("window.sessionStorage"));
  assert.equal(popup.includes("localStorage"), false, "once per SESSION");
  assert.ok(popup.includes('role="dialog"') && popup.includes('aria-modal="true"'));
  assert.ok(popup.includes("href={LAWS_OFFER_PATH}"));
  assert.doesNotMatch(popup, /founder|المؤسس/i, "one offer per popup: never the founder offer with the library");
});

test("T-LIB30-06: the countdown renders nothing on the server and counts on the server's clock", () => {
  const cd = code("components/marketing/CampaignCountdown.tsx");
  assert.ok(cd.includes("useState<CountdownParts | null>(null)"));
  assert.ok(cd.includes("if (!parts) return null;"));
  assert.ok(cd.includes("countdownParts(endsAt, Date.now(), offsetMs)"));
  const hook = code("components/marketing/useLibraryTrial.ts");
  assert.ok(hook.includes('clockOffsetMs(reply.serverNow, receivedAt, res.headers.get("age"))'));
});

test("the countdown route: public, per request, never an error status, the campaign builder's table", () => {
  const route = code("app/api/v1/campaigns/library-trial/route.ts");
  assert.match(route, /export const dynamic = "force-dynamic";/);
  assert.match(route, /"Cache-Control": "public, max-age=10"/);
  // l20 fixer (review F4): the read moved to the shared reader (also /laws-offer's)
  assert.ok(route.includes("answer(await readLibraryTrialCampaign(now), now)"));
  const reader = code("lib/campaigns/libraryTrialCampaignServer.ts");
  assert.ok(reader.includes('.from("verified_library_trial_campaign")'));
  assert.ok(reader.includes(".eq(\"slug\", LIBRARY_TRIAL_CAMPAIGN_SLUG)"));
  // l28 fix round 1 (review I3): in the paid stages the row reads as ended whatever it says
  assert.ok(reader.includes("libraryTrialFromRow(libraryTrialRowForStage(data, info.stage), now.getTime())"));
  assert.ok(reader.includes('import "server-only";'));
  assert.doesNotMatch(route, /status: 5\d\d|status: 4\d\d/, "a banner is never worth an error");
  assert.doesNotMatch(route, /requireApiUser|auth\.getUser/, "public: it reads no session");
});

test("conflict map: /founder never mentions the free month; /laws-offer is an ad landing page — noindex, not in the sitemap (l20 fixer, F4)", () => {
  const founder = code("app/founder/page.tsx");
  assert.doesNotMatch(founder, /LAWYER30|الشهر المجاني|شهر مجاناً|GuestOfferPopup/);
  const sitemap = code("app/sitemap.ts");
  assert.equal(sitemap.includes('"/laws-offer"'), false, "never in the sitemap");
  const page = code("app/laws-offer/page.tsx");
  assert.equal((page.match(/noIndex: true/g) ?? []).length, 2, "noindex in both states");
});

test("l20 fixer (review F4): /laws-offer reads the campaign on the server and presents no offer unless it is live", () => {
  const page = code("app/laws-offer/page.tsx");
  assert.match(page, /export const dynamic = "force-dynamic";/);
  assert.doesNotMatch(page, /export const revalidate|dynamicParams|generateStaticParams/, "no ISR");
  assert.ok(page.includes("const loadCampaign = cache(() => readLibraryTrialCampaign(new Date()));"));
  // l21: the live campaign is kept (its end feeds the JSON-LD); same gate
  assert.match(page, /const campaign = await loadCampaign\(\);\s+if \(campaign\?\.state !== "live"\) return <OfferUnavailable \/>;/);
  // the unavailable state: the honest sentence, a link to /pricing, and nothing of the offer
  const start = page.indexOf("function OfferUnavailable()");
  assert.ok(start > 0);
  const closed = page.slice(start);
  assert.ok(closed.includes("العرض غير متاح حالياً"));
  assert.ok(closed.includes('href="/pricing"'));
  assert.doesNotMatch(closed, /LIBRARY_TRIAL_COUPON|LawsOfferStatus|\bTRIAL\b|مجاناً|كوبون|CampaignCountdown/);
  // negative control: the live page still carries the offer
  const livePart = page.slice(page.indexOf("export default async function LawsOfferPage()"), start);
  assert.ok(livePart.includes("<LawsOfferStatus />") && livePart.includes("{LIBRARY_TRIAL_COUPON}"));
});
test("l20 re-review N2: /laws-offer carries private, no-store (and noindex) in next.config, so no cache in front of Next keeps one viewer's state", () => {
  const cfg = read("../next.config.ts");
  const at = cfg.indexOf('source: "/laws-offer"');
  // negative control: before the fix the source was absent (at === -1)
  assert.ok(at > 0, "a header rule for /laws-offer");
  const rule = cfg.slice(at, at + 400);
  assert.match(rule, /Cache-Control", value: "private, no-store, max-age=0"/);
  assert.match(rule, /X-Robots-Tag", value: "noindex/);
});
