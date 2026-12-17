/**
 * targetedOffers.test.ts — owner v9 OWN16-04 (16 Dec 2026): a special offer or a
 * grant for chosen accounts, labelled «منحة من الإدارة» on both sides.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ACCOUNTS_AUDIENCE,
  OFFER_AUDIENCE_KEYS,
  OFFER_AUDIENCE_LABELS_AR,
  OFFER_COLUMNS,
  TARGETED_LOCKED_AR,
  audienceKeyFor,
  isTargetedOffer,
  offerInputToColumns,
  offerMatchesViewer,
  offersFromApi,
  popupAllowedOnPath,
  type OfferRow,
} from "./offerRules.ts";
import {
  MANAGEMENT_TAG_AR,
  claimReply,
  couponGiftLineAr,
  giftLineAr,
  grantActionFor,
  managementPopupAllowedOnPath,
  parseTargetedOffer,
  pickManagementPopup,
  popupSeenKey,
  targetState,
  targetedCardDto,
} from "./targetedOffers.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");
const NOW = Date.parse("2026-12-17T09:00:00Z");
const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const REQ = "33333333-3333-4333-8333-333333333333";

const row = (over: Partial<OfferRow> = {}): OfferRow => ({
  id: "o1", slug: null, title: "هدية", body: "", media_url: null, media_kind: null, cta_label: "استلم", cta_href: "/laws",
  audience_account_types: [ACCOUNTS_AUDIENCE], audience_verification: "any", exclude_buyers: false, plan_ref: null, campaign_id: null,
  starts_at: null, ends_at: iso(NOW + 5 * DAY), seats_total: null, seats_used: 0, priority: 0, status: "active",
  dismiss_return_minutes: 525600, created_at: iso(NOW - DAY), updated_at: iso(NOW - DAY), ...over,
});

const body = (over: Record<string, unknown> = {}) => ({
  userIds: [U1], title: "هدية لك", body: "شكرًا لك", reason: "تعويض عن توقف الخدمة", endsAt: iso(NOW + 10 * DAY),
  gift: { kind: "library_days", amount: 15 }, requestId: REQ, ...over,
});

// ── who sees it ─────────────────────────────────────────────────────────────

test("no account type ever reads as «accounts»: an offer for chosen accounts matches nobody by type", () => {
  assert.equal(isTargetedOffer(row()), true);
  assert.equal(isTargetedOffer(row({ audience_account_types: ["lawyer"] })), false);
  for (const t of ["individual", "lawyer", "firm", "corporate", "provider", "micro", "government", "ngo", "admin", "accounts", "guest", null]) {
    for (const kind of [null, "consultant", "advocate"]) {
      const audience = audienceKeyFor(t, kind);
      assert.notEqual(audience as string | null, ACCOUNTS_AUDIENCE);
      assert.equal(offerMatchesViewer(row(), { audience, verified: true, boughtPlanRefs: new Set(), founderSeat: false }), false, String(t));
    }
  }
  assert.equal((OFFER_AUDIENCE_KEYS as readonly string[]).includes(ACCOUNTS_AUDIENCE), false, "the ordinary form cannot pick it");
});

test("the popup reaches the remaining account types only through an offer that names them", () => {
  for (const [type, label] of [["provider", "مزوّد خدمة"], ["micro", "منشأة صغيرة"], ["government", "جهة حكومية"], ["ngo", "جمعية خيرية"]] as const) {
    assert.equal(audienceKeyFor(type, null), type);
    assert.equal(OFFER_AUDIENCE_LABELS_AR[type], label);
    const viewer = { audience: audienceKeyFor(type, null), verified: null, boughtPlanRefs: new Set<string>(), founderSeat: false };
    assert.equal(offerMatchesViewer(row({ audience_account_types: ["individual", "lawyer", "corporate"] }), viewer), false);
    assert.equal(offerMatchesViewer(row({ audience_account_types: [type] }), viewer), true);
  }
  assert.equal(audienceKeyFor("admin", null), null, "never the staff");
});

test("the ordinary form cannot create or change an offer for chosen accounts", () => {
  const create = offerInputToColumns({ title: "x", ctaLabel: "y", ctaHref: "/z", audience: [ACCOUNTS_AUDIENCE] }, null, new Set());
  assert.equal(create.ok, false);
  for (const field of ["audience", "verification", "excludeBuyers", "planRef", "seatsTotal", "seatsUsed", "startsAt", "endsAt", "ctaHref"]) {
    const edit = offerInputToColumns({ [field]: field === "audience" ? ["individual"] : null }, row(), new Set());
    assert.deepEqual(edit, { ok: false, error: TARGETED_LOCKED_AR }, field);
  }
  assert.deepEqual(offerInputToColumns({ status: "paused" }, row(), new Set()), { ok: true, values: { status: "paused" } });
});

// ── the admin's input ───────────────────────────────────────────────────────

test("a grant needs accounts, a title, a reason and an end; the amounts are bounded", () => {
  const ok = parseTargetedOffer(body(), NOW);
  assert.ok(ok.ok);
  assert.deepEqual(ok.value.userIds, [U1]);
  assert.deepEqual(ok.value.gift, { kind: "library_days", amount: 15 });
  assert.equal(ok.value.ctaHref, "/laws", "days open the library");
  assert.ok(ok.value.ctaLabel);
  assert.equal(ok.value.requestId, REQ, "the form's own id: a repeated submit is the same request");

  const bad: Array<[string, Record<string, unknown>]> = [
    ["no account", { userIds: [] }],
    ["not an id", { userIds: ["x"] }],
    ["too many", { userIds: Array.from({ length: 51 }, (_, i) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`) }],
    ["no title", { title: " " }],
    ["no reason", { reason: "  " }],
    ["no end", { endsAt: null }],
    ["an end in the past", { endsAt: iso(NOW - 1) }],
    ["an end beyond a year", { endsAt: iso(NOW + 367 * DAY) }],
    ["no days", { gift: { kind: "library_days", amount: 0 } }],
    ["too many days", { gift: { kind: "library_days", amount: 3661 } }],
    ["a fraction of a point", { gift: { kind: "points", amount: 1.5 } }],
    ["too many points", { gift: { kind: "points", amount: 100_001 } }],
    ["an unknown gift", { gift: { kind: "wallet", amount: 5 } }],
    ["a link outside the site", { gift: { kind: "none" }, ctaHref: "https://evil.example/" }],
    ["a discount above its bounds", { gift: { kind: "discount", percent: 101 } }],
    ["a discount of nothing", { gift: { kind: "discount", percent: 0 } }],
    ["products that are not a list", { gift: { kind: "discount", percent: 10, allowedItems: "all" } }],
    ["a discount for no product", { gift: { kind: "discount", percent: 10 } }],
    ["a discount for an empty list", { gift: { kind: "discount", percent: 10, allowedItems: [] } }],
    ["no request id", { requestId: undefined }],
    ["a request id that is not one", { requestId: "again" }],
    ["a special offer with no button", { gift: { kind: "none" }, ctaHref: "/pricing" }],
    ["a plan without its billing", { gift: { kind: "plan", planId: "ind-ai" } }],
  ];
  for (const [name, over] of bad) assert.equal(parseTargetedOffer(body(over), NOW).ok, false, name);
  assert.equal(parseTargetedOffer(null, NOW).ok, false);
});

test("the same account twice is one account; the case of the id does not matter", () => {
  const r = parseTargetedOffer(body({ userIds: [U1, U1.toUpperCase(), U2] }), NOW);
  assert.ok(r.ok);
  assert.deepEqual(r.value.userIds, [U1, U2]);
});

test("a date alone is the end of that day in Riyadh", () => {
  const r = parseTargetedOffer(body({ endsAt: "2026-12-20" }), NOW);
  assert.ok(r.ok);
  assert.equal(r.value.endsAt, "2026-12-20T20:59:59.000Z");
});

test("each gift asks for the permission its own engine asks for", () => {
  assert.equal(grantActionFor("library_days"), "entitlements.grant");
  assert.equal(grantActionFor("points"), "credits.adjust");
  assert.equal(grantActionFor("plan"), "entitlements.grant");
  assert.equal(grantActionFor("discount"), "settings.write");
  assert.equal(grantActionFor("none"), "settings.write");
});

// ── what the account sees ───────────────────────────────────────────────────

test("the card says «منحة من الإدارة», what is given, and carries the code of a coupon only", () => {
  assert.equal(MANAGEMENT_TAG_AR, "منحة من الإدارة");
  assert.equal(giftLineAr("library_days", 15), "أيام إضافية في المكتبة القانونية: ١٥ يومًا");
  assert.equal(giftLineAr("library_days", 1), "أيام إضافية في المكتبة القانونية: يوم واحد");
  assert.equal(giftLineAr("points", 40), "نقاط مجانية في رصيدك: ٤٠ نقطة");
  assert.equal(giftLineAr("none", null), null);

  const days = targetedCardDto(row(), { grant_kind: "library_days", grant_amount: 15, coupon_id: null }, null, NOW);
  assert.ok(days);
  assert.deepEqual(days.gift, { kind: "library_days", lineAr: "أيام إضافية في المكتبة القانونية: ١٥ يومًا", claimable: true, code: null });
  const coupon = targetedCardDto(row({ cta_href: "/redeem" }), { grant_kind: "coupon", grant_amount: null, coupon_id: "c1" }, { code: "NZ-ABC" }, NOW);
  assert.equal(coupon?.gift?.code, "NZ-ABC");
  assert.equal(coupon?.gift?.claimable, false);
  assert.equal(coupon?.ctaHref, "/redeem?code=NZ-ABC");
  assert.equal(targetedCardDto(row(), { grant_kind: "coupon", grant_amount: null, coupon_id: null }, null, NOW), null, "a coupon that cannot be read shows nothing");
  assert.equal(targetedCardDto(row({ status: "paused" }), { grant_kind: "points", grant_amount: 5, coupon_id: null }, null, NOW), null);
  assert.equal(targetedCardDto(row({ ends_at: iso(NOW) }), { grant_kind: "points", grant_amount: 5, coupon_id: null }, null, NOW), null);
});

test("the account's own code says what it gives", () => {
  assert.equal(couponGiftLineAr({ code: "X", discount_type: "percentage", discount_value: 20 }), "خصم ٢٠٪ بكود خاص بحسابك");
  assert.equal(couponGiftLineAr({ code: "X", discount_type: "plan_upgrade", planLabelAr: "باقة الفرد" }), "باقة مجانية: باقة الفرد");
  assert.equal(couponGiftLineAr({ code: "X" }), "كود خاص بحسابك");
});

test("the browser keeps the gift of a card, checked again", () => {
  const card = targetedCardDto(row(), { grant_kind: "points", grant_amount: 40, coupon_id: null }, null, NOW);
  const back = offersFromApi({ offers: [card, { ...card, id: "o2", gift: { kind: "wallet" } }], popupId: "o1", sessionKey: "s" });
  assert.equal(back?.offers[0].gift?.kind, "points");
  assert.equal(back?.offers[1].gift, null);
  assert.equal(back?.giftPopupId, null);
  assert.equal(offersFromApi({ offers: [card], giftPopupId: "o1", sessionKey: "s" })?.giftPopupId, "o1");
  assert.equal(offersFromApi({ offers: [{ ...card, gift: null }], giftPopupId: "o1", sessionKey: "s" })?.giftPopupId, null, "an ordinary offer is never shown as a grant");
});

// ── the popup ───────────────────────────────────────────────────────────────

test("a grant pops up once: never after it was shown or closed, newest first", () => {
  const a = { id: "a", created_at: iso(NOW - 2 * DAY) };
  const b = { id: "b", created_at: iso(NOW - DAY) };
  assert.equal(pickManagementPopup([a, b], new Set())?.id, "b");
  assert.equal(pickManagementPopup([a, b], new Set(["b"]))?.id, "a");
  assert.equal(pickManagementPopup([a, b], new Set(["a", "b"])), null);
});

test("its own «seen» key: an ordinary popup earlier in the session does not hide it, nor the reverse", () => {
  const key = popupSeenKey({ id: "o1", gift: { kind: "points", lineAr: null, claimable: true, code: null } }, "u:1");
  assert.notEqual(key, popupSeenKey({ id: "o1", gift: null }, "u:1"));
  assert.equal(popupSeenKey({ id: "o9", gift: null }, "u:1"), "u:1", "the ordinary popup keeps its one per session");
});

test("never over a payment, a page being read or a form being filled", () => {
  for (const p of ["/dashboard", "/dashboard/lawyer", "/dashboard/client", "/dashboard/firm", "/dashboard/provider", "/dashboard/business"]) {
    assert.equal(managementPopupAllowedOnPath(p), true, p);
  }
  for (const p of [
    "/dashboard/billing", "/dashboard/client/wallet", "/dashboard/admin", "/dashboard/offers", "/checkout", "/laws/x", "/articles/1", "/",
    "/dashboard/lawyer/cases/12", "/dashboard/client/requests/new", "/dashboard/client/contracts", "/dashboard/settings", "/dashboard/lawyer/drafting",
    null, undefined,
  ]) {
    assert.equal(managementPopupAllowedOnPath(p), false, String(p));
  }
  assert.equal(popupAllowedOnPath("/dashboard/lawyer/cases"), true, "the ordinary popup's pages are unchanged");
});

// ── the claim ───────────────────────────────────────────────────────────────

test("the claim answers the truth: granted, already taken, closed, not his", () => {
  const ends = "2027-01-01T20:59:59Z";
  const ok = claimReply({ status: "granted", kind: "library_days", amount: 15, ends_at: ends });
  assert.equal(ok.status, 200);
  assert.match(ok.body.message ?? "", /١٥ يومًا/);
  assert.equal(claimReply({ status: "already", kind: "points", amount: 40, ends_at: ends }).status, 200);
  assert.equal(claimReply({ status: "already", kind: "points", amount: 40, ends_at: ends }).body.already, true);
  assert.equal(claimReply({ status: "closed" }).status, 410);
  assert.equal(claimReply({ status: "not_target" }).status, 404);
  assert.equal(claimReply({ status: "not_claimable" }).status, 409);
  assert.equal(claimReply(null).status, 503);
  assert.equal(claimReply({ status: "something else" }).status, 503);
});

test("the admin sees where each account stands", () => {
  const t = { claimed_at: null, coupon_id: null, grant_kind: "points" };
  assert.equal(targetState({ ...t, claimed_at: iso(NOW) }, row(), false, NOW), "claimed");
  assert.equal(targetState(t, row(), false, NOW), "waiting");
  assert.equal(targetState(t, row({ status: "paused" }), false, NOW), "stopped");
  assert.equal(targetState(t, row({ ends_at: iso(NOW - 1) }), false, NOW), "ended");
  assert.equal(targetState({ ...t, grant_kind: "coupon", coupon_id: "c" }, row(), true, NOW), "claimed");
});

// ── the wiring (sources the test runner cannot import) ──────────────────────

test("the server: a missing table means no grant, the ordinary columns are unchanged, and only a listed account passes", () => {
  assert.equal(/grant_kind|offer_targets/.test(OFFER_COLUMNS), false, "the ordinary read never names the new table");
  const server = read("lib/offers/offersServer.ts");
  assert.equal(server.split("NOT_FOR_ACCOUNTS)").length - 1, 2, "grants never fill the ordinary list, the account's or the admin's");
  const events = server.slice(server.indexOf("export async function recordOfferEvent"));
  assert.ok(events.includes("isTargetedOffer(") && events.includes("isTargetOf("), "an event of a grant is its account's alone");
  const targeted = read("lib/offers/targetedOffersServer.ts");
  assert.ok(targeted.includes('import "server-only"') && targeted.includes('.from("offer_targets")'));

  const claim = read("app/api/v1/offers/[id]/claim/route.ts");
  assert.ok(claim.includes("requireApiUser(") && claim.includes('.rpc("offer_target_claim"'));
  assert.ok(claim.includes("p_user: auth.user.id"), "the account is the session's, never the body's");
  assert.equal(/request\.json\(/.test(claim), false, "nothing the browser sends is read");
});

test("the admin route: settings.write and the grant's own permission, before any write", () => {
  const route = read("app/api/v1/admin/offers/targeted/route.ts");
  const post = route.slice(route.indexOf("export async function POST"));
  const gate = post.indexOf('requireStaff("settings.write")');
  const own = post.indexOf("requireStaff(grantActionFor(");
  const write = post.indexOf('"offer_targeted_create"');
  assert.ok(gate > -1 && own > gate && write > own);
});

test("the admin route: a repeated request returns the first result and makes nothing twice", () => {
  const route = read("app/api/v1/admin/offers/targeted/route.ts").replace(/\r\n/g, "\n");
  const post = route.slice(route.indexOf("export async function POST"));
  const first = post.indexOf("earlierRequest(");
  assert.ok(first > -1 && first < post.indexOf("boundCoupon(request"), "the request is looked up before any code is made");
  assert.ok(post.includes("p_request: input.requestId"));
  assert.ok(/repeat === true\) \{[\s\S]{0,200}stopCoupon\(db, couponId\)/.test(post), "a code made by the repeat is stopped");
  // after the call, «nothing arrived» only when the database itself answered (rolled back)
  const after = post.slice(post.indexOf('"offer_targeted_create"'), post.indexOf("} catch (err)"));
  assert.equal(after.split("FAILED_AR").length - 1, 1);
  assert.ok(/databaseAnswered\(error\)\) \{[\s\S]{0,200}FAILED_AR/.test(after));
  const lost = after.slice(after.indexOf("earlierRequest("));
  assert.ok(lost.includes("UNSURE_AR") && !lost.includes("FAILED_AR"), "a lost answer is asked again, never called «nothing arrived»");
  assert.ok(post.slice(post.indexOf("} catch (err)")).includes("UNSURE_AR"), "an exception cannot know either");
});

test("the admin route: refused by name before any write, by the gates activation itself asks", () => {
  const route = read("app/api/v1/admin/offers/targeted/route.ts");
  const post = route.slice(route.indexOf("export async function POST"));
  const reach = post.indexOf("targetedReach(");
  assert.ok(reach > -1 && reach < post.indexOf("boundCoupon(request"));
  const reachSrc = read("lib/offers/targetedReach.ts");
  for (const gate of ["buyerAllowed(", "CONSULTANT_REFUSED_PLAN_ID_LIST", "licenceGatedPurchase(", "licenceFreeCodeDecision(", "otherPaidPlanRunning("]) assert.ok(reachSrc.includes(gate), gate);
});

test("stopping or restarting a grant: checked before any write, the offer first, and its code follows or the offer is put back", () => {
  const route = read("app/api/v1/admin/offers/[id]/route.ts");
  const check = route.indexOf("checkTargetedSwitch(");
  const update = route.indexOf(".update({ ...input.values");
  const code = route.indexOf("setTargetedCode(");
  assert.ok(check > -1 && update > check && code > update, "permission and code rules first, then the offer row, then its code");
  assert.ok(route.slice(code).includes("status: row.status"), "a failed code switch puts the offer's status back");
  assert.doesNotMatch(route, /switchTargetedGrant/);
});

test("the popup: labelled, closable by the keyboard, and still for who asks for less motion", () => {
  const popup = read("components/offers/OfferPopup.tsx");
  assert.ok(popup.includes("popupAllowedOnPath(pathname)"));
  assert.ok(popup.includes("managementPopupAllowedOnPath(pathname)"));
  assert.ok(popup.includes('e.key === "Escape"'));
  assert.ok(popup.includes("nz-founder-rise"), "the entry animation the stylesheet switches off under reduced motion");
  assert.ok(read("components/offers/OfferCard.tsx").includes("MANAGEMENT_TAG_AR"));
});
