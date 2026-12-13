/**
 * accountCoupons.test.ts — batch l20, L20-09 (owner package of 28 Nov): the
 * account box «هل لديك كود هدية أو عرض؟» — library-days and bundle codes
 * (redeem_account_coupon, 20261215_30), a code's own points validity, the
 * campaign's trial code by its function's name, the owner's discount
 * sentence + /pricing, the 5-failures-in-15-minutes budget, the notices; the
 * admin rules (practice kind, per-account limit, days / validity bounds) and
 * the words. T-L20-09 (1)–(5) are named on the tests that pin them; the SQL
 * side is supabase/tests/rls/l20_account_coupons.test.sql.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/accountCoupons.test.ts
 *
 * NEGATIVE CONTROLS (each noted where it was run): the failure budget with a
 * wide cap lets the 6th refusal through (so the 429 is the budget's, not the
 * code's); a code with no days never reaches the RPC; the pro-rata value
 * changes when the shortest pass changes (lib-m1 in a fake catalog).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDb, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { createCouponAttemptBudget } from "./couponAttempts.ts";
import { COUPON_INVALID_AR } from "./couponRules.ts";
import { RATE_LIMITED_AR } from "./couponAttempts.ts";
import {
  DISCOUNT_CODE_NOTE_AR,
  REDEEM_FAILURE_MAX,
  REDEEM_FAILURE_WINDOW_MS,
  REDEEM_UNAVAILABLE_AR,
  TRIAL_REDEEM_FN,
  boxReplyFromTrialReply,
  redeemCouponWith,
} from "./couponRedeemCore.ts";
import {
  ARTICLE_18_AR,
  DISCOUNT_CODE_USE_AT_CHECKOUT_AR,
  TRIAL_VERIFY_LINK_AR,
  accountRedeemDoneAr,
  accountRedemptionItemAr,
  daysAr,
  extraDaysAr,
} from "./accountCouponView.ts";
import {
  GRANT_COUPON_TYPES,
  LIBRARY_DAYS_INVALID_AR,
  couponGiftValidDays,
  couponLibraryDays,
  highCouponIssue,
  isHighCoupon,
  libraryDaysListNet,
} from "./couponGrantRules.ts";
import {
  LAWYER_SCOPE_DISCOUNT_AR,
  PER_ACCOUNT_LIMIT_AR,
  couponAudience,
  couponLawyerScope,
  lawyerScopeIssue,
  perAccountLimitIssue,
  storedLawyerScope,
} from "./couponAdminRules.ts";
import {
  accountAudienceRules,
  accountCouponDbType,
  accountGrantCreateFields,
  accountGrantPatchFields,
  isPreMigrationKindError,
  patchScopeFlag,
  withCreateScope,
} from "./accountCouponAdmin.ts";
import { PAYABLE_ITEMS, type PayableItem } from "./catalog.ts";
import { NOT_FOR_SALE_AR } from "./checkoutRules.ts";
import { freeActivationItemAr, freeActivationView, FREE_ACTIVATION_COLUMNS } from "./freeActivationView.ts";
import { LIBRARY_ACCOUNT_LOCKED_AR } from "../library/accountAccess.ts";
import {
  LIBRARY_TRIAL_ACTIVE_AR,
  LIBRARY_TRIAL_ALREADY_AR,
  LIBRARY_TRIAL_ARTICLE18_AR,
  LIBRARY_TRIAL_CLOSED_AR,
  LIBRARY_TRIAL_FULL_AR,
  LIBRARY_TRIAL_UNAVAILABLE_AR,
  LIBRARY_TRIAL_VERIFY_AR,
  LIBRARY_TRIAL_VERIFY_HREF,
  LIBRARY_TRIAL_VERIFY_PENDING_AR,
  libraryTrialReplyFromAnswer,
  type LibraryTrialCampaignRow,
} from "../library/libraryTrialCore.ts";
import { DEMO_LIVE_PAYMENT_AR } from "../api/dbErrorCore.ts";
import {
  CAMPAIGN_CODE_CHECK_FAILED_AR,
  CAMPAIGN_CODE_TAKEN_AR,
  CAMPAIGN_CODE_TAKEN_EDIT_AR,
  campaignCodeClash,
  sameCouponCode,
} from "./couponAdminRules.ts";

const USER = "00000000-0000-0000-0000-0000000020a1";
const RED = "00000000-0000-0000-0000-0000000020c1";
const NOW = new Date("2026-12-01T10:00:00Z");
const RANKS = { free: 0, ai: 1, pro: 2, max: 3, corp: 4, shield: 5, enterprise: 6 } as never;

const BASE = {
  active: true,
  valid_from: "2026-11-01T00:00:00Z",
  valid_until: "2026-12-31T20:59:59Z",
  eligible_user_types: [],
  plan_granted: null,
  metadata: {},
  library_days_granted: null,
  gift_points_valid_days: null,
};
const DAYS_COUPON = { ...BASE, id: "c-days", code: "LIB30", discount_type: "library_days", points_granted: 0, library_days_granted: 30 };
const BUNDLE_COUPON = { ...BASE, id: "c-bundle", code: "LIBPTS", discount_type: "bundle_grant", points_granted: 50, library_days_granted: 15 };
const POINTS_COUPON = { ...BASE, id: "c-pts", code: "PTS100", discount_type: "points_grant", points_granted: 100, gift_points_valid_days: 10 };
const DISCOUNT_COUPON = { ...BASE, id: "c-disc", code: "SAVE10", discount_type: "percentage", points_granted: 0 };

const GRANTED_DAYS = {
  status: "granted", id: RED, kind: "library_days", coupon_id: "c-days", library_days: 30, points: null,
  starts_at: "2027-01-15T10:00:00Z", ends_at: "2027-02-14T10:00:00Z", points_expires_at: null, receipt_number: "NZ-2026-000300",
};

interface Opts {
  userType?: string;
  coupon?: object | null;
  account?: object;
  trial?: { data?: unknown; error?: { code: string; message?: string } };
  missingL20Columns?: boolean;
  /** l20 fixer: the campaign row with this code (absent → none). */
  campaign?: object | null;
  campaignRead?: { error: { code: string } };
  testAccount?: boolean;
  /** Merge review I-3: a licence photo on file (default yes — a licence «pending» is then under review). */
  licencePhoto?: boolean;
}

function db(o: Opts = {}, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "profiles") return { data: { user_type: o.userType ?? "lawyer" } };
    if (q.table === "verified_library_trial_campaign") return o.campaignRead ?? { data: o.campaign ? [o.campaign] : [] };
    if (q.table === "coupons") {
      if (o.missingL20Columns && String(q.columns ?? "").includes("library_days_granted")) {
        return { error: { code: "42703", message: "column coupons.library_days_granted does not exist" } };
      }
      return { data: o.coupon === undefined ? DAYS_COUPON : o.coupon };
    }
    if (q.op === "rpc" && q.table === "redeem_account_coupon") return { data: o.account ?? GRANTED_DAYS };
    if (q.op === "rpc" && q.table === "coupon_redeem_open") {
      return { data: { status: "granted", id: RED, kind: "points", points: 100, receipt_number: "NZ-2026-000301" } };
    }
    if (q.op === "rpc" && q.table === TRIAL_REDEEM_FN) return o.trial ?? { data: { ok: false, error: "campaign_closed_or_invalid_coupon" } };
    if (q.op === "rpc" && q.table === "is_test_account") return { data: o.testAccount === true };
    if (q.table === "lawyer_licence_images") return { data: o.licencePhoto === false ? [] : [{ user_id: USER }] };
    return { data: null };
  });
}

type Notice = { userId: string; title: string; body: string; href: string };
function deps(client: ReturnType<typeof db>["client"], extra: object = {}) {
  const notices: Notice[] = [];
  return {
    notices,
    d: {
      admin: client,
      ranks: RANKS,
      giftValidDays: async () => 90,
      attempts: createCouponAttemptBudget({ max: 1_000 }),
      failures: createCouponAttemptBudget({ max: 1_000 }),
      now: () => NOW,
      notify: async (n: Notice) => {
        notices.push(n);
      },
      ...extra,
    },
  };
}
const rpcs = (log: FakeQuery[], fn: string) => log.filter((q) => q.op === "rpc" && q.table === fn);

// ─── library days / bundle ─────────────────────────────────────────────────

test("T-L20-09 (2): a library-days code — one RPC with the price-book value, the days stacked by the database, a receipt, a notice, an audit row", async () => {
  const { client, log } = db();
  const { d, notices } = deps(client);
  const r = await redeemCouponWith(d, { userId: USER, code: " lib30 " });
  assert.deepEqual(r, {
    status: 200,
    body: { kind: "library_days", code: "LIB30", days: 30, startsAt: GRANTED_DAYS.starts_at, endsAt: GRANTED_DAYS.ends_at, receiptNumber: "NZ-2026-000300", redemptionId: RED },
  });
  const call = rpcs(log, "redeem_account_coupon");
  assert.equal(call.length, 1);
  assert.deepEqual(call[0].payload, {
    p_user_id: USER,
    p_code: "LIB30",
    p_list_net: libraryDaysListNet(30),
    p_default_gift_days: null,
    p_now: NOW.toISOString(),
  });
  assert.equal(rpcs(log, "coupon_redeem_open").length, 0, "the l16 function is not used for days");
  assert.equal(log.filter((q) => q.table === "payment_orders").length, 0, "never a payment order");
  assert.equal(log.filter((q) => q.table === "library_access_grants").length, 0, "the grant is the database's, inside the RPC");
  const audit = log.filter((q) => q.table === "admin_audit_events" && q.op === "insert");
  assert.equal(audit.length, 1);
  assert.equal((audit[0].payload as { metadata: { library_days: number } }).metadata.library_days, 30);
  assert.equal(notices.length, 1);
  assert.match(notices[0].body, /٣٠ يوماً/);
  assert.equal(notices[0].href, "/dashboard/billing");
});

test("a bundle code: days + points in the same RPC, its value = days + 1 SAR per point, the platform's validity passed for the points", async () => {
  const granted = { ...GRANTED_DAYS, kind: "bundle", library_days: 15, points: 50 };
  const { client, log } = db({ coupon: BUNDLE_COUPON, account: granted });
  const { d } = deps(client);
  const r = await redeemCouponWith(d, { userId: USER, code: "LIBPTS" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { kind: "bundle", code: "LIBPTS", days: 15, points: 50, startsAt: granted.starts_at, endsAt: granted.ends_at, receiptNumber: granted.receipt_number, redemptionId: RED });
  const p = rpcs(log, "redeem_account_coupon")[0].payload as Record<string, unknown>;
  assert.equal(p.p_list_net, (libraryDaysListNet(15) as number) + 50 * 100);
  assert.equal(p.p_default_gift_days, 90);
});

test("T-L20-09 (1)/(2): a second redemption is refused with the one sentence (already_used / exhausted / invalid from the database)", async () => {
  for (const status of ["already_used", "exhausted", "invalid"]) {
    const { client } = db({ account: { status } });
    const { d, notices } = deps(client);
    assert.deepEqual(await redeemCouponWith(d, { userId: USER, code: "LIB30" }), { status: 400, body: { error: COUPON_INVALID_AR } }, status);
    assert.equal(notices.length, 0);
  }
});

test("T-L20-09 (3): eligible_user_types refuses an account type outside it — before any write", async () => {
  const { client, log } = db({ coupon: { ...DAYS_COUPON, eligible_user_types: ["lawyer"] }, userType: "individual" });
  const { d } = deps(client);
  assert.deepEqual(await redeemCouponWith(d, { userId: USER, code: "LIB30" }), { status: 400, body: { error: COUPON_INVALID_AR } });
  assert.equal(log.filter((q) => q.op === "rpc").length, 0);
});

test("the gates of a library pass code hold for days: the library lock for the account type, and a test account outside test mode", async () => {
  const locked = db();
  const a = deps(locked.client, { libraryAccountAllowed: async () => false });
  assert.deepEqual(await redeemCouponWith(a.d, { userId: USER, code: "LIB30" }), { status: 403, body: { error: LIBRARY_ACCOUNT_LOCKED_AR } });
  assert.equal(rpcs(locked.log, "redeem_account_coupon").length, 0);
  const throws = db();
  const b = deps(throws.client, { libraryAccountAllowed: async () => { throw new Error("x"); } });
  assert.equal((await redeemCouponWith(b.d, { userId: USER, code: "LIB30" })).status, 403, "a failed read is a refusal");
  const demo = db({}, (q) => (q.op === "rpc" && q.table === "is_test_account" ? { data: true } : undefined));
  const c = deps(demo.client, { gatewayMode: "live" });
  assert.equal((await redeemCouponWith(c.d, { userId: USER, code: "LIB30" })).status, 403);
  assert.equal(rpcs(demo.log, "redeem_account_coupon").length, 0);
  // negative control: the same account in test mode is not refused
  const testMode = db({}, (q) => (q.op === "rpc" && q.table === "is_test_account" ? { data: true } : undefined));
  const e = deps(testMode.client, { gatewayMode: "test" });
  assert.equal((await redeemCouponWith(e.d, { userId: USER, code: "LIB30" })).status, 200);
});

test("a days code with no days, the function not there, or an unexpected answer: never a 200", async () => {
  const noDays = db({ coupon: { ...DAYS_COUPON, library_days_granted: null } });
  assert.equal((await redeemCouponWith(deps(noDays.client).d, { userId: USER, code: "LIB30" })).status, 400);
  assert.equal(rpcs(noDays.log, "redeem_account_coupon").length, 0);
  const missing = db({}, (q) => (q.op === "rpc" && q.table === "redeem_account_coupon" ? { error: { code: "PGRST202", message: "x" } } : undefined));
  assert.deepEqual(await redeemCouponWith(deps(missing.client).d, { userId: USER, code: "LIB30" }), { status: 503, body: { error: REDEEM_UNAVAILABLE_AR } });
  const odd = db({ account: { status: "granted" } });
  assert.equal((await redeemCouponWith(deps(odd.client).d, { userId: USER, code: "LIB30" })).status, 503);
});

// ─── points validity, discount, the column fallback ────────────────────────

test("a points code's lot lasts the code's own gift_points_valid_days, else the platform's; a notice is left", async () => {
  const own = db({ coupon: POINTS_COUPON });
  const a = deps(own.client);
  assert.equal((await redeemCouponWith(a.d, { userId: USER, code: "PTS100" })).status, 200);
  const p = rpcs(own.log, "coupon_redeem_open")[0].payload as { p_points_expires: string };
  assert.equal(p.p_points_expires, new Date(NOW.getTime() + 10 * 86_400_000).toISOString());
  assert.equal(a.notices.length, 1);
  const plat = db({ coupon: { ...POINTS_COUPON, gift_points_valid_days: null } });
  await redeemCouponWith(deps(plat.client).d, { userId: USER, code: "PTS100" });
  const q = rpcs(plat.log, "coupon_redeem_open")[0].payload as { p_points_expires: string };
  assert.equal(q.p_points_expires, new Date(NOW.getTime() + 90 * 86_400_000).toISOString());
});

test("T-L20-09 (4): a purchase discount code is not consumed in the box — the owner's sentence and a link to /pricing", async () => {
  const { client, log } = db({ coupon: DISCOUNT_COUPON });
  const r = await redeemCouponWith(deps(client).d, { userId: USER, code: "SAVE10" });
  assert.deepEqual(r, { status: 200, body: { kind: "discount", code: "SAVE10", note: DISCOUNT_CODE_NOTE_AR, href: "/pricing", hrefLabel: "اذهب إلى الباقات" } });
  assert.equal(DISCOUNT_CODE_NOTE_AR, "هذا كود خصم شراء — استخدمه في صفحة الدفع عند الاشتراك.");
  assert.equal(DISCOUNT_CODE_USE_AT_CHECKOUT_AR, DISCOUNT_CODE_NOTE_AR);
  assert.equal(log.filter((q) => q.op === "rpc" || q.op === "insert" || q.op === "update").length, 0, "nothing written, nothing redeemed");
});

test("before 20261215_30 the coupon is read again without the new columns (a points code still works)", async () => {
  const { client, log } = db({ coupon: { ...POINTS_COUPON, gift_points_valid_days: undefined, library_days_granted: undefined }, missingL20Columns: true });
  assert.equal((await redeemCouponWith(deps(client).d, { userId: USER, code: "PTS100" })).status, 200);
  const reads = log.filter((q) => q.table === "coupons");
  assert.equal(reads.length, 2);
  assert.doesNotMatch(String(reads[1].columns), /library_days_granted/);
});

// ─── the campaign's trial code ─────────────────────────────────────────────

/** The campaign row as an operator opens it (the code is test data, never a literal of the app). */
const CAMPAIGN_ROW: LibraryTrialCampaignRow = {
  id: "00000000-0000-0000-0000-0000000020ca",
  slug: "library_30d_launch_v3",
  coupon_code: "CAMPAIGNCODE",
  plan_ref: "lib-m1",
  trial_days: 30,
  fallback_ai_points: 25,
  starts_at: "2026-11-01T00:00:00.000Z",
  ends_at: "2027-01-31T20:59:59.000Z",
  max_redemptions: null,
  is_active: true,
};
const TRIAL_OK = {
  ok: true, redemption_id: "00000000-0000-0000-0000-0000000020d1", campaign: CAMPAIGN_ROW.slug, coupon_code: "CAMPAIGNCODE",
  plan_ref: "lib-m1", trial_days: 30, starts_at: NOW.toISOString(), ends_at: "2026-12-31T10:00:00.000Z", free_questions_left: 10, fallback_points: 0,
};

async function runTrial(o: Opts, extra: object = {}) {
  const { client, log } = db({ coupon: null, campaign: CAMPAIGN_ROW, ...o });
  const { d, notices } = deps(client, extra);
  const r = await redeemCouponWith(d, { userId: USER, code: "campaigncode" });
  return { r, log, notices };
}

test("a campaign's code in the box → the campaign's own redemption (redeemLibraryTrialWith) by the function's name; granted → library_trial + a notice", async () => {
  const ok = await runTrial({ trial: { data: TRIAL_OK } });
  assert.deepEqual(ok.r, { status: 200, body: { kind: "library_trial", code: "CAMPAIGNCODE", days: 30, endsAt: "2026-12-31T10:00:00.000Z" } });
  assert.deepEqual(rpcs(ok.log, TRIAL_REDEEM_FN)[0].payload, { p_user_id: USER, p_coupon: "CAMPAIGNCODE", p_utm_source: null, p_utm_campaign: null, p_ctwa_clid: null });
  assert.equal(ok.notices.length, 1);
  assert.equal(ok.log.filter((q) => q.table === "coupons").length, 0, "a campaign's code never reaches the ordinary coupons");
  // a code that is neither a campaign's nor a coupon: the one «invalid» sentence, no trial call
  const none = await runTrial({ campaign: null });
  assert.deepEqual(none.r, { status: 400, body: { error: COUPON_INVALID_AR } });
  assert.equal(rpcs(none.log, TRIAL_REDEEM_FN).length, 0);
  // the campaign table not there yet (20261215_10 not run) → the ordinary coupons; unreadable → 503
  const missing = await runTrial({ campaignRead: { error: { code: "42P01" } } });
  assert.deepEqual(missing.r, { status: 400, body: { error: COUPON_INVALID_AR } });
  assert.equal(missing.log.filter((q) => q.table === "coupons").length, 1);
  assert.deepEqual((await runTrial({ campaignRead: { error: { code: "08006" } } })).r, { status: 503, body: { error: REDEEM_UNAVAILABLE_AR } });
  // the trial function failing → the campaign's own «unavailable» sentence (503), nothing granted
  assert.deepEqual((await runTrial({ trial: { error: { code: "08006" } } })).r, { status: 503, body: { error: LIBRARY_TRIAL_UNAVAILABLE_AR } });
});

test("l20 fixer (review L-1): every refusal of the trial function answers in the box exactly as at checkout (libraryTrialReplyFromAnswer) — closed, full, library active, already redeemed, licence, not an advocate", async () => {
  const cases: Array<[Record<string, unknown>, number, string, { href: string; hrefLabel: string } | null]> = [
    [{ ok: false, error: "campaign_closed_or_invalid_coupon", reason: "closed" }, 409, LIBRARY_TRIAL_CLOSED_AR, null],
    [{ ok: false, error: "campaign_closed" }, 409, LIBRARY_TRIAL_CLOSED_AR, null],
    [{ ok: false, error: "campaign_closed_or_invalid_coupon", reason: "invalid" }, 400, COUPON_INVALID_AR, null],
    [{ ok: false, error: "campaign_full" }, 409, LIBRARY_TRIAL_FULL_AR, null],
    [{ ok: false, error: "library_active" }, 409, LIBRARY_TRIAL_ACTIVE_AR, null],
    [{ ok: false, error: "already_redeemed" }, 409, LIBRARY_TRIAL_ALREADY_AR, null],
    [{ ok: false, error: "license_verification_required", verification_status: "pending" }, 403, LIBRARY_TRIAL_VERIFY_PENDING_AR, null],
    [{ ok: false, error: "license_verification_required", verification_status: "none" }, 403, LIBRARY_TRIAL_VERIFY_AR, { href: LIBRARY_TRIAL_VERIFY_HREF, hrefLabel: TRIAL_VERIFY_LINK_AR }],
    [{ ok: false, error: "not_advocate_lawyer", user_type: "lawyer" }, 403, LIBRARY_TRIAL_ARTICLE18_AR, { href: "/pricing?audience=lawyers", hrefLabel: "اطّلع على الباقات المتاحة لحسابك" }],
    [{ ok: false, error: "something_new" }, 503, LIBRARY_TRIAL_UNAVAILABLE_AR, null],
  ];
  for (const [answer, status, error, link] of cases) {
    const { r, notices } = await runTrial({ trial: { data: answer } });
    assert.deepEqual(r, { status, body: link ? { error, ...link } : { error } }, JSON.stringify(answer));
    // the same as the campaign's own mapping — one source, no copy
    const viaCampaign = boxReplyFromTrialReply(libraryTrialReplyFromAnswer(answer, { userType: "lawyer", labelAr: "", listNet: 0 }), "CAMPAIGNCODE");
    assert.deepEqual(r, viaCampaign, JSON.stringify(answer));
    assert.equal(notices.length, 0);
  }
  // merge review I-3: «pending» with no licence photo on file asks for the photo, with the link
  const noPhoto = await runTrial({ trial: { data: { ok: false, error: "license_verification_required", verification_status: "pending" } }, licencePhoto: false });
  assert.deepEqual(noPhoto.r, { status: 403, body: { error: LIBRARY_TRIAL_VERIFY_AR, href: LIBRARY_TRIAL_VERIFY_HREF, hrefLabel: TRIAL_VERIFY_LINK_AR } });
  // negative control (run before the fix): the old box answered «invalid» (400) for closed / full / library active
  assert.notEqual(LIBRARY_TRIAL_FULL_AR, COUPON_INVALID_AR);
  // the box's Article 18 words are the campaign's (kept literal for the client box)
  assert.equal(ARTICLE_18_AR, LIBRARY_TRIAL_ARTICLE18_AR);
});

test("l20 fixer (review L-1): the box applies checkout's gates to the free month — Article 18, the library lock for the account type, the test-account rule — before the trial function", async () => {
  // Article 18: an individual → the owner's sentence + his own /pricing tab, no read of the lock, no SQL
  let lockAsked = 0;
  const art = await runTrial({ userType: "individual", trial: { data: TRIAL_OK } }, { libraryAccountAllowed: async () => { lockAsked++; return true; } });
  assert.equal(art.r.status, 403);
  assert.equal((art.r.body as { error: string }).error, LIBRARY_TRIAL_ARTICLE18_AR);
  assert.match(String((art.r.body as { href?: string }).href), /^\/pricing\?audience=/);
  assert.equal(rpcs(art.log, TRIAL_REDEEM_FN).length, 0);
  assert.equal(lockAsked, 0);
  // the library lock: closed for his account type → 403, no SQL; a throw is a refusal too
  for (const allowed of [async () => false, async () => { throw new Error("down"); }]) {
    const locked = await runTrial({ trial: { data: TRIAL_OK } }, { libraryAccountAllowed: allowed });
    assert.deepEqual(locked.r, { status: 403, body: { error: LIBRARY_ACCOUNT_LOCKED_AR } });
    assert.equal(rpcs(locked.log, TRIAL_REDEEM_FN).length, 0);
  }
  // negative control: the lock open → the trial function runs
  const open = await runTrial({ trial: { data: TRIAL_OK } }, { libraryAccountAllowed: async () => true });
  assert.equal(open.r.status, 200);
  assert.equal(rpcs(open.log, TRIAL_REDEEM_FN).length, 1);
  // the test-account rule: a test account in live mode → refused, no SQL
  const demo = await runTrial({ testAccount: true, trial: { data: TRIAL_OK } }, { gatewayMode: "live" });
  assert.deepEqual(demo.r, { status: 403, body: { error: DEMO_LIVE_PAYMENT_AR } });
  assert.equal(rpcs(demo.log, TRIAL_REDEEM_FN).length, 0);
  // negative controls: the same account in test mode, or a real account in live mode → granted
  const testMode = await runTrial({ testAccount: true, trial: { data: TRIAL_OK } }, { gatewayMode: "test" });
  assert.equal(testMode.r.status, 200);
  const real = await runTrial({ testAccount: false, trial: { data: TRIAL_OK } }, { gatewayMode: "live" });
  assert.equal(real.r.status, 200);
  assert.equal(rpcs(real.log, "is_test_account").length, 1);
});

test("l20 re-review N1: the campaign's plan off sale (or not in the book) → the box refuses the free month as checkout does (410), no SQL", async () => {
  const m1 = PAYABLE_ITEMS["lib-m1"];
  assert.ok(m1?.onSale, "lib-m1 is on sale in the book");
  const offSale = { ...PAYABLE_ITEMS, "lib-m1": Object.freeze({ ...m1, onSale: false }) as PayableItem };
  const off = await runTrial({ trial: { data: TRIAL_OK } }, { catalog: offSale });
  assert.deepEqual(off.r, { status: 410, body: { error: NOT_FOR_SALE_AR } });
  assert.equal(rpcs(off.log, TRIAL_REDEEM_FN).length, 0);
  const gone = Object.fromEntries(Object.entries(PAYABLE_ITEMS).filter(([id]) => id !== "lib-m1"));
  const none = await runTrial({ trial: { data: TRIAL_OK } }, { catalog: gone });
  assert.equal(none.r.status, 410);
  assert.equal(rpcs(none.log, TRIAL_REDEEM_FN).length, 0);
  // negative control (before the fix this path answered 200 and called the SQL): on sale → granted
  const on = await runTrial({ trial: { data: TRIAL_OK } }, { catalog: PAYABLE_ITEMS });
  assert.equal(on.r.status, 200);
  assert.equal(rpcs(on.log, TRIAL_REDEEM_FN).length, 1);
});

test("l20 fixer (reviews L-4 / F5): a coupons row with a campaign's code — the box answers the campaign, as checkout does", async () => {
  const clash = { ...DISCOUNT_COUPON, code: "CAMPAIGNCODE" };
  const r = await runTrial({ coupon: clash, trial: { data: TRIAL_OK } });
  assert.equal(r.r.status, 200);
  assert.equal((r.r.body as { kind: string }).kind, "library_trial");
  assert.equal(r.log.filter((q) => q.table === "coupons").length, 0);
  // negative control: without the campaign row the same code is the ordinary discount code
  const plain = await runTrial({ coupon: clash, campaign: null });
  assert.equal((plain.r.body as { kind?: string }).kind, "discount");
});

test("l20 fixer (reviews L-4 / F5): the admin coupons routes refuse a campaign's code (case-insensitive), fail closed on a failed read", async () => {
  assert.equal(sameCouponCode(" campaignCode ", "CAMPAIGNCODE"), true);
  assert.equal(sameCouponCode("CAMPAIGNCODE2", "CAMPAIGNCODE"), false);
  assert.equal(sameCouponCode("", ""), false);
  const clashDb = (r: { data?: unknown; error?: { code: string } }) =>
    fakeDb((q) => (q.table === "verified_library_trial_campaign" ? r : { data: null })).client;
  assert.equal(await campaignCodeClash(clashDb({ data: [{ coupon_code: "CampaignCode" }] }), " campaigncode "), "clash");
  // negative controls: another code, no campaign, the table not there yet → free; any other error → failed
  assert.equal(await campaignCodeClash(clashDb({ data: [{ coupon_code: "CAMPAIGNCODE" }] }), "SAVE10"), "free");
  assert.equal(await campaignCodeClash(clashDb({ data: [] }), "CAMPAIGNCODE"), "free");
  assert.equal(await campaignCodeClash(clashDb({ error: { code: "42P01" } }), "CAMPAIGNCODE"), "free");
  assert.equal(await campaignCodeClash(clashDb({ error: { code: "08006" } }), "CAMPAIGNCODE"), "failed");
  assert.match(CAMPAIGN_CODE_TAKEN_AR, /محجوز لعرض الشهر المجاني/);
  assert.match(CAMPAIGN_CODE_TAKEN_EDIT_AR, /إيقافه أو حذفه/);
  assert.ok(CAMPAIGN_CODE_CHECK_FAILED_AR.length > 0);
  // the routes: POST before the insert, PATCH before the update when the row stays active
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const post = read("../../app/api/v1/admin/coupons/route.ts");
  const postCheck = post.indexOf("await campaignCodeClash(adminClient, code)");
  assert.ok(postCheck > 0 && postCheck < post.indexOf(".insert(insertRow)"));
  assert.match(post, /clash === "clash"\) return NextResponse\.json\(\{ error: CAMPAIGN_CODE_TAKEN_AR \}, \{ status: 409 \}\)/);
  assert.match(post, /clash === "failed"\) return NextResponse\.json\(\{ error: CAMPAIGN_CODE_CHECK_FAILED_AR \}, \{ status: 503 \}\)/);
  const patch = read("../../app/api/v1/admin/coupons/[id]/route.ts");
  const patchCheck = patch.indexOf("await campaignCodeClash(adminClient, prior.code)");
  assert.ok(patchCheck > 0 && patchCheck < patch.indexOf(".update({ ...updateData"));
  assert.match(patch, /\(\{ \.\.\.prior, \.\.\.updateData \} as \{ active\?: unknown \}\)\.active === true/);
  assert.match(patch, /CAMPAIGN_CODE_TAKEN_EDIT_AR \}, \{ status: 409 \}/);
});

// ─── the failure budget ─────────────────────────────────────────────────────

test("T-L20-09 (5): 5 refused answers in 15 minutes stop the box (429 before any read); successes and 503s do not count", async () => {
  assert.equal(REDEEM_FAILURE_MAX, 5);
  assert.equal(REDEEM_FAILURE_WINDOW_MS, 15 * 60 * 1000);
  let t = 0;
  const failures = createCouponAttemptBudget({ max: REDEEM_FAILURE_MAX, windowMs: REDEEM_FAILURE_WINDOW_MS, clock: () => t });
  const bad = db({ coupon: null });
  for (let i = 0; i < 5; i++) {
    assert.equal((await redeemCouponWith(deps(bad.client, { failures }).d, { userId: USER, code: `GUESS${i}` })).status, 400);
  }
  const good = db();
  const blocked = await redeemCouponWith(deps(good.client, { failures }).d, { userId: USER, code: "LIB30" });
  assert.deepEqual(blocked, { status: 429, body: { error: RATE_LIMITED_AR } });
  assert.equal(good.log.length, 0, "before any read");
  // another account is not blocked
  assert.equal((await redeemCouponWith(deps(good.client, { failures }).d, { userId: "other", code: "LIB30" })).status, 200);
  // the window passes
  t += REDEEM_FAILURE_WINDOW_MS + 1;
  assert.equal((await redeemCouponWith(deps(good.client, { failures }).d, { userId: USER, code: "LIB30" })).status, 200);
  // successes and 503s spend nothing
  const f2 = createCouponAttemptBudget({ max: REDEEM_FAILURE_MAX, windowMs: REDEEM_FAILURE_WINDOW_MS, clock: () => t });
  const down = db({}, (q) => (q.op === "rpc" && q.table === "redeem_account_coupon" ? { error: { code: "08006" } } : undefined));
  for (let i = 0; i < 7; i++) await redeemCouponWith(deps(down.client, { failures: f2 }).d, { userId: USER, code: "LIB30" });
  for (let i = 0; i < 7; i++) await redeemCouponWith(deps(good.client, { failures: f2 }).d, { userId: USER, code: "LIB30" });
  assert.equal(f2.check(USER).ok, true);
  // negative control: a wide budget lets the 6th refusal reach the database
  // (l20 fixer: an unknown code no longer calls the trial function — the coupons read is the database touch counted)
  const wide = createCouponAttemptBudget({ max: 1_000 });
  const nc = db({ coupon: null });
  for (let i = 0; i < 6; i++) await redeemCouponWith(deps(nc.client, { failures: wide }).d, { userId: "nc", code: `GUESS${i}` });
  assert.equal(nc.log.filter((q) => q.table === "coupons").length, 6);
});

// ─── the price-book value, the bounds ───────────────────────────────────────

test("the listed value of N days: the cheapest pass per day that fits, pro rata — never invented, never above the book", () => {
  const q1 = PAYABLE_ITEMS["lib-q1"];
  assert.ok(q1 && q1.libraryDays === 90);
  // l20 integration: with lib-m1 (30 days, 1,199) on sale, 90 days stay the quarterly price —
  // negative control: the old «shortest pass» rule answered 3 × 1,199 = 3,597 here
  assert.equal(libraryDaysListNet(90), q1.prices.once, "90 days = the quarterly pass");
  const m1Live = PAYABLE_ITEMS["lib-m1"];
  if (m1Live?.onSale) assert.equal(libraryDaysListNet(30), m1Live.prices.once, "30 days = the 30-day pass");
  const noM1 = Object.fromEntries(Object.entries(PAYABLE_ITEMS).filter(([id]) => id !== "lib-m1"));
  assert.equal(libraryDaysListNet(30, noM1), Math.round(((q1.prices.once as number) * 30) / 90));
  const annual = PAYABLE_ITEMS["lib-annual"];
  assert.ok(annual?.libraryDays);
  assert.equal(libraryDaysListNet(annual.libraryDays), annual.prices.once, "a year = the yearly pass");
  // once a 30-day pass is on sale (the campaign's lib-m1), 30 days are its exact price
  const m1: PayableItem = Object.freeze({ ...q1, id: "lib-m1", libraryDays: 30, prices: { once: 119_900 }, listedPrices: { once: 119_900 } }) as PayableItem;
  const withM1 = { ...PAYABLE_ITEMS, "lib-m1": m1 };
  assert.equal(libraryDaysListNet(30, withM1), 119_900);
  assert.equal(libraryDaysListNet(7, withM1), Math.round((119_900 * 7) / 30));
  // l20 fixer (review F2b): N days never above the cheapest pass on sale that covers N days —
  // 60 days ≤ the quarterly 1,990 (negative control: without the cap, 2 × 1,199 = 2,398)
  if (m1Live?.onSale) {
    assert.equal(libraryDaysListNet(60), q1.prices.once, "60 days ≤ the quarterly pass");
    assert.ok((libraryDaysListNet(60) as number) <= 199_000);
    assert.ok(Math.round(((m1Live.prices.once as number) * 60) / 30) > 199_000, "the pro-rata value alone would exceed the quarterly pass");
    for (const n of [50, 61, 75, 89]) assert.ok((libraryDaysListNet(n) as number) <= (q1.prices.once as number), `${n} days`);
    assert.equal(libraryDaysListNet(31), Math.min(Math.round(((m1Live.prices.once as number) * 31) / 30), q1.prices.once as number));
  }
  assert.equal(libraryDaysListNet(60, withM1), q1.prices.once);
  assert.equal(libraryDaysListNet(7), m1Live?.onSale ? Math.round(((m1Live.prices.once as number) * 7) / 30) : libraryDaysListNet(7));
  // beyond the longest pass there is no pass to cap by: pro rata of the cheapest per day
  assert.equal(libraryDaysListNet(730), Math.round(((annual.prices.once as number) * 730) / (annual.libraryDays as number)));
  // nothing on sale → null (the box answers 503, never a made-up value)
  assert.equal(libraryDaysListNet(30, {}), null);
  assert.equal(libraryDaysListNet(0), null);
});

test("days 1..3660 and the points validity 1..3650 (empty = the platform's)", () => {
  assert.equal(couponLibraryDays(30), 30);
  assert.equal(couponLibraryDays("60"), 60);
  for (const bad of [0, -1, 3661, 1.5, "x", null, undefined]) assert.equal(couponLibraryDays(bad), null, String(bad));
  assert.equal(couponGiftValidDays(undefined), null);
  assert.equal(couponGiftValidDays(""), null);
  assert.equal(couponGiftValidDays(0), null);
  assert.equal(couponGiftValidDays(30), 30);
  assert.equal(couponGiftValidDays(3651), undefined);
  assert.equal(couponGiftValidDays(-2), undefined);
});

test("the new kinds are management codes: super admin, purpose, end date, use limit", () => {
  assert.ok(GRANT_COUPON_TYPES.includes("library_days") && GRANT_COUPON_TYPES.includes("bundle_grant"));
  for (const t of ["library_days", "bundle_grant"]) {
    assert.equal(isHighCoupon({ discount_type: t }), true, t);
    assert.ok(highCouponIssue({ discount_type: t, active: true }, "admin"));
    assert.equal(highCouponIssue({ discount_type: t, active: true, purpose: "هدية للمحامين الجدد", valid_until: "2027-01-31T20:59:59Z", max_uses: 100 }, "super_admin"), null);
  }
});

// ─── admin: practice kind, per-account limit, the columns ──────────────────

test("«محامٍ مرخّص» / «مستشار» are lawyer accounts limited by practice kind — on the account-box kinds only", () => {
  assert.deepEqual(couponAudience(["advocate"]), { ok: true, userTypes: ["lawyer"] });
  assert.deepEqual(couponAudience(["advocate", "client"]), { ok: true, userTypes: ["lawyer", "individual"] });
  assert.equal(couponLawyerScope(["advocate"]), "advocate");
  assert.equal(couponLawyerScope(["consultant", "client"]), "consultant");
  assert.equal(couponLawyerScope(["advocate", "consultant"]), null, "both = every lawyer");
  assert.equal(couponLawyerScope(["lawyer", "advocate"]), null);
  assert.equal(couponLawyerScope([]), null);
  assert.equal(lawyerScopeIssue("library_days", "advocate"), null);
  assert.equal(lawyerScopeIssue("bundle_grant", "consultant"), null);
  for (const t of ["percentage", "fixed", "plan_upgrade", "points_grant"]) assert.equal(lawyerScopeIssue(t, "advocate"), LAWYER_SCOPE_DISCOUNT_AR, t);
  assert.equal(lawyerScopeIssue("percentage", null), null);
  assert.equal(storedLawyerScope({ lawyer_scope: "advocate" }), "advocate");
  assert.equal(storedLawyerScope({ lawyer_scope: null }), null);
  assert.equal(storedLawyerScope({ lawyer_scope: "other" }), null);
  assert.deepEqual(withCreateScope({ a: 1 }, "advocate"), { a: 1, lawyer_scope: "advocate" });
  assert.deepEqual(withCreateScope({ a: 1 }, null), { a: 1 });
  assert.deepEqual(patchScopeFlag({ lawyer_scope: "advocate" }, null), { lawyer_scope: null }, "null clears it (the metadata build merges)");
  assert.equal(patchScopeFlag({ lawyer_scope: "advocate" }, "advocate"), null);
  assert.equal(patchScopeFlag({}, undefined), null);
  assert.deepEqual(accountAudienceRules("percentage", { eligibleRoles: ["advocate"] }), { ok: false, error: LAWYER_SCOPE_DISCOUNT_AR });
  assert.deepEqual(accountAudienceRules("library_days", { eligibleRoles: ["advocate"] }), { ok: true, scope: "advocate" });
  assert.deepEqual(accountAudienceRules("library_days", {}), { ok: true, scope: undefined });
});

test("one use per account is the only per-account limit (the database keys); anything else is refused", () => {
  assert.equal(perAccountLimitIssue(undefined), null);
  assert.equal(perAccountLimitIssue(1), null);
  assert.equal(perAccountLimitIssue("1"), null);
  assert.equal(perAccountLimitIssue(2), PER_ACCOUNT_LIMIT_AR);
  assert.equal(perAccountLimitIssue(0), PER_ACCOUNT_LIMIT_AR);
  assert.deepEqual(accountAudienceRules("library_days", { maxUsesPerUser: 3 }), { ok: false, error: PER_ACCOUNT_LIMIT_AR });
});

test("the create / patch columns of the new kinds", () => {
  assert.equal(accountCouponDbType("library_days"), "library_days");
  assert.equal(accountCouponDbType("bundle"), "bundle_grant");
  assert.equal(accountCouponDbType("points"), null);
  assert.deepEqual(accountGrantCreateFields("library_days", { libraryDays: 30 }), { ok: true, fields: { library_days_granted: 30 } });
  assert.deepEqual(accountGrantCreateFields("library_days", { libraryDays: 0 }), { ok: false, error: LIBRARY_DAYS_INVALID_AR });
  assert.deepEqual(accountGrantCreateFields("bundle_grant", { libraryDays: 15, pointsGranted: 50, giftPointsValidDays: 0 }), {
    ok: true, fields: { library_days_granted: 15, points_granted: 50, gift_points_valid_days: null },
  });
  assert.equal(accountGrantCreateFields("bundle_grant", { libraryDays: 15, pointsGranted: 0 }).ok, false);
  // a points code without its own validity sends no new column (it still saves before 20261215_30)
  assert.deepEqual(accountGrantCreateFields("points_grant", { giftPointsValidDays: 0 }), { ok: true, fields: {} });
  assert.deepEqual(accountGrantCreateFields("points_grant", { giftPointsValidDays: 45 }), { ok: true, fields: { gift_points_valid_days: 45 } });
  assert.deepEqual(accountGrantCreateFields("percentage", { libraryDays: 30, giftPointsValidDays: 9 }), { ok: true, fields: {} });
  assert.deepEqual(accountGrantPatchFields("library_days", { libraryDays: 60 }), { ok: true, fields: { library_days_granted: 60 } });
  assert.deepEqual(accountGrantPatchFields("percentage", { libraryDays: 60 }), { ok: true, fields: {} });
  assert.equal(accountGrantPatchFields("bundle_grant", { pointsGranted: -1 }).ok, false);
  assert.equal(isPreMigrationKindError({ code: "23514", message: 'violates check constraint "coupons_discount_type_check"' }, "library_days"), true);
  assert.equal(isPreMigrationKindError({ code: "23514", message: "x" }, "percentage"), false);
});

// ─── the words, the receipt ────────────────────────────────────────────────

test("the box's words for days, a bundle and the trial; the receipt's item line", () => {
  assert.equal(daysAr(1), "يوم واحد");
  assert.equal(daysAr(7), "٧ أيام");
  assert.equal(daysAr(30), "٣٠ يوماً");
  assert.match(accountRedeemDoneAr({ kind: "library_days", days: 30, endsAt: "2027-02-14T10:00:00Z", receiptNumber: "NZ-1" }) ?? "", /أُضيف ٣٠ يوماً إلى اشتراكك في المكتبة القانونية بعد نهاية اشتراكك الحالي.*NZ-1/);
  assert.match(accountRedeemDoneAr({ kind: "bundle", days: 15, points: 50 }) ?? "", /١٥ يوماً.*٥٠ نقطة/);
  assert.match(accountRedeemDoneAr({ kind: "library_trial", days: 30 }) ?? "", /مجاناً، بلا بطاقة وبلا تجديد تلقائي/);
  assert.equal(accountRedeemDoneAr({ kind: "points" }), null);
  assert.equal(extraDaysAr(1), "يوم واحد إضافي");
  assert.equal(extraDaysAr(7), "٧ أيام إضافية");
  assert.equal(extraDaysAr(15), "١٥ يوماً إضافياً");
  assert.equal(accountRedemptionItemAr({ kind: "library_days", points: null, library_days: 30 }), "٣٠ يوماً إضافياً في المكتبة القانونية");
  assert.equal(freeActivationItemAr({ kind: "bundle", item_id: null, billing: null, points: 50, library_days: 15 }), "١٥ يوماً في المكتبة القانونية + ٥٠ نقطة");
  assert.match(FREE_ACTIVATION_COLUMNS, /library_days/);
  const view = freeActivationView({
    id: RED, coupon_code: "LIB30", kind: "library_days", item_id: null, billing: null, points: null, library_days: 30,
    list_net_halalas: 66_333, discount_halalas: 66_333, net_halalas: 0, vat_halalas: 0, status: "granted", receipt_number: "NZ-1",
    created_at: NOW.toISOString(), granted_at: NOW.toISOString(),
  });
  assert.ok(view);
  assert.equal(view.item, "٣٠ يوماً إضافياً في المكتبة القانونية");
});

// ─── source contracts ───────────────────────────────────────────────────────

test("source contract: the box's owner title, the route's notice, the admin page's new kinds", () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
  const box = read("../../components/payments/RedeemCodeBox.tsx");
  assert.match(box, /هل لديك كود هدية أو عرض؟/);
  assert.match(box, /تفعيل الكود/);
  assert.match(box, /accountRedeemDoneAr\(/);
  assert.match(box, /safeHref\(body\.href\)/);
  const route = read("../../app/api/v1/coupons/redeem/route.ts");
  assert.match(route, /notify: \(n\) => recordNotification\(n\),/);
  const page = read("../../app/dashboard/admin/subscriptions/coupons/page.tsx");
  assert.match(page, /<option value="library_days">أيام مكتبة إضافية<\/option>/);
  assert.match(page, /<option value="bundle">حزمة مركّبة \(أيام مكتبة \+ نقاط\)<\/option>/);
  assert.match(page, /LIBRARY_DAYS_PRESETS\.map/);
  assert.match(page, /PER_ACCOUNT_LIMIT_AR/);
  const post = read("../../app/api/v1/admin/coupons/route.ts");
  assert.match(post, /accountGrantCreateFields\(dbDiscountType, body\)/);
  assert.match(post, /accountAudienceRules\(dbDiscountType,/);
  const patch = read("../../app/api/v1/admin/coupons/[id]/route.ts");
  assert.match(patch, /accountGrantPatchFields\(priorType, body\)/);
  assert.match(patch, /patchScopeFlag\(prevMeta, audienceRules\.scope\)/);
  // the box stays on both pages (l16)
  assert.match(read("../../app/settings/components/tabs/SubscriptionTab.tsx"), /<RedeemCodeBox onRedeemed=\{/); // R6-1
  assert.match(read("../../app/dashboard/billing/page.tsx"), /<RedeemCodeBox \/>/);
});
