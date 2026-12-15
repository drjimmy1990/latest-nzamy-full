/**
 * stagedOffers.wiring.test.ts — the staged offers card on the lawyer
 * dashboard and on «العروض» (owner package v3, N-07), and the founder cards'
 * call-site de-duplication. Source pins: these are client components with
 * Next / alias imports `node --test` cannot load; every decision they render
 * is campaignLadder.ts's (tested there).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/offers/stagedOffers.wiring.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");

const PAGE = code(read("app/dashboard/lawyer/page.tsx"));
const CARD = code(read("components/offers/StagedOffersCard.tsx"));
const HOOK = code(read("components/offers/useCampaignLadder.ts"));
const OFFERS = code(read("app/dashboard/offers/page.tsx"));

test("the dashboard reads the ladder once, for a lawyer session only, and shows the card above the founder notice", () => {
  assert.match(PAGE, /const ladder = useCampaignLadder\(!userLoading && userType === "lawyer"\);/);
  assert.match(PAGE, /<StagedOffersCard reply=\{ladder\} \/>/);
  assert.ok(PAGE.indexOf("<StagedOffersCard") < PAGE.indexOf("<FounderCampaignNotice"));
});

test("the founder cards step aside while loading and when the ladder shows the founder (fallback on failure)", () => {
  assert.match(PAGE, /const founderOwned = ladderOwnsFounder\(ladder\);/);
  assert.match(PAGE, /\{!founderOwned\.notice && \(\s*<FounderCampaignNotice/);
  assert.match(PAGE, /\{!founderOwned\.invite && \(\s*<FounderMembershipCard/);
  // no wait on the ladder: neither card is gated on its loading state
  assert.doesNotMatch(PAGE, /ladder !== undefined && [\s\S]{0,40}<Founder/);
});

test("the card renders only the pure view: nothing on loading / failure / no ladder, and «العروض» drops the offer-backed steps", () => {
  assert.match(CARD, /const view = ladderView\(visible\);/);
  assert.match(CARD, /if \(!view \|\| \(visible !== reply && visible\?\.applies && !visible\.steps\.length\)\) return null;/);
  assert.match(CARD, /visibleLadderItems\(view, variant\)/);
  assert.match(CARD, /if \(items\.length === 0 && !view\.fallback\) return null;/);
  // a button only where the step has one (eligible / step_required — never used or ended)
  assert.match(CARD, /step\.cta &&/);
});

test("«العروض» shows the same card above OffersList, read by the shared hook", () => {
  assert.match(OFFERS, /<StagedOffersSection \/>/);
  assert.ok(OFFERS.indexOf("<StagedOffersSection") < OFFERS.indexOf("<OffersList"));
  assert.match(CARD, /export function StagedOffersSection\(\)[\s\S]{0,200}useCampaignLadder\(true\)[\s\S]{0,200}variant="offers"/);
});

test("the hook: one shared request to the ladder route, aborted after a timeout; any failure is null (nothing shown)", () => {
  assert.match(HOOK, /inflight\?\.userId === userId/);
  assert.match(HOOK, /if \(inflight\?\.promise === promise\) inflight = null/);
  assert.match(HOOK, /fetch\(LADDER_ENDPOINT/);
  assert.match(HOOK, /cache: "no-store"/);
  assert.match(HOOK, /parseLadderReply\(await res\.json\(\)\)/);
  assert.match(HOOK, /if \(!res\.ok\) return null;/);
  assert.match(HOOK, /setTimeout\(\(\) => ctrl\.abort\(\), LADDER_TIMEOUT_MS\)/);
  assert.match(HOOK, /catch \{\s*return null;/);
});

test("the offers popup holds an offer whose ladder step is not the current one (founder while LAWYER30 is current) — before it is marked seen", () => {
  const POPUP = code(read("components/offers/OfferPopup.tsx"));
  assert.match(POPUP, /import \{ fetchCampaignLadder \} from "\.\/useCampaignLadder";/);
  assert.match(POPUP, /const ladder = ladderWanted\.current \? await fetchCampaignLadder\(userId\) : null;\s*if \(!live \|\| ladderHoldsPopup\(ladder, card\.id\)\) return;/);
  const hold = POPUP.indexOf("ladderHoldsPopup(");
  assert.ok(hold > POPUP.indexOf("if (!card) return;"), "the ladder is read only when a popup would show");
  assert.ok(hold < POPUP.indexOf("markSeen(reply.sessionKey)"), "a held popup is not marked seen and records no impression");
});

// ── fix pass F4: the cost for every account type ────────────────────────────

test("F4: the client surfaces import the copy-free view module, never the adapters (and their copy graph)", () => {
  const POPUP = code(read("components/offers/OfferPopup.tsx"));
  for (const [name, src] of [["page", PAGE], ["card", CARD], ["hook", HOOK], ["popup", POPUP]] as const) {
    assert.match(src, /from "@\/lib\/campaigns\/campaignLadderView";/, name);
    assert.doesNotMatch(src, /from "@\/lib\/campaigns\/campaignLadder";/, name);
  }
  const VIEW = read("lib/campaigns/campaignLadderView.ts");
  const imports = [...VIEW.matchAll(/^import[^"']*["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ["../offers/offerRules.ts"]);
  assert.doesNotMatch(VIEW, /Date\.now\s*\(|new Date\(\s*\)/);
});

test("F4: the popup reads the ladder only for a lawyer session (after the session loads) — never for other accounts", () => {
  const POPUP = code(read("components/offers/OfferPopup.tsx"));
  assert.match(POPUP, /const \{ userType, userId, loading: userLoading \} = useUser\(\);/);
  assert.match(POPUP, /!allowed \|\| userLoading \|\| !userId/);
  assert.match(POPUP, /ladderWanted\.current = userLoading \|\| userType === "lawyer";/);
  assert.equal((POPUP.match(/fetchCampaignLadder\(userId\)/g) ?? []).length, 1);
});
