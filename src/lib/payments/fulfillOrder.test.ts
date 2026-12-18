/**
 * fulfillOrder.test.ts — source contract for ./fulfillOrder.ts and
 * ./grantPurchase.ts (B1 Task 5). Both import "@/lib/…" (the service client),
 * which `node --test` cannot resolve, so the order of their steps is pinned
 * in the source; the decisions they act on are executed in
 * ./fulfillDecision.test.ts and the claim in
 * supabase/tests/rls/payments_fulfill_once.test.sql.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fulfill = readFileSync(join(import.meta.dirname, "fulfillCore.ts"), "utf8").replace(/\r\n/g, "\n");
const wrapper = readFileSync(join(import.meta.dirname, "fulfillOrder.ts"), "utf8").replace(/\r\n/g, "\n");
const grant = readFileSync(join(import.meta.dirname, "grantPurchase.ts"), "utf8").replace(/\r\n/g, "\n");

function body(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at > -1, `missing ${signature}`);
  return src.slice(at, src.indexOf("\n}\n", at));
}

test("the claim is the claim_payment_order RPC, run only on a 'grant' decision; zero rows → already_done", () => {
  const run = body(fulfill, "async function run(");
  const decideAt = run.indexOf("fulfillDecision(order, payment, client.mode");
  const claimAt = run.indexOf('admin.rpc("claim_payment_order"');
  assert.ok(decideAt > -1 && claimAt > decideAt, "decide, then claim");
  assert.ok(run.includes("p_live: live") && run.includes("const live = client.mode === \"live\""), "the mode stamped is the key's mode");
  assert.match(run, /if \(!claimed\) \{[\s\S]{0,700}return \{ outcome: "already_done", reason: "claimed_elsewhere" \}/);
  assert.match(run, /claimErr\.code === "23505"[\s\S]{0,300}reason: "order_mismatch"/, "a payment already on another order is order_mismatch");
  assert.ok(!/from\("payment_orders"\)\s*\.update\(\{\s*status: "paid"/.test(fulfill), "no other code path writes status paid");
});

test("the webhook's live flag reaches the decision", () => {
  assert.match(fulfill, /liveFlag: input\.liveFlag/);
});

test("finish: card saved before the grant, fulfilled_at stamped only while null, notified only by the stamping call", () => {
  const fin = body(fulfill, "async function finish(");
  const cardAt = fin.indexOf("await saveCard(");
  const grantAt = fin.indexOf("await grantPurchase(");
  const stampAt = fin.indexOf('.is("fulfilled_at", null)', grantAt);
  const notifyAt = fin.indexOf("await deps.notify(");
  assert.ok(cardAt > -1 && grantAt > cardAt, "the card is saved before the grant (the subscription points at it)");
  assert.ok(stampAt > grantAt, "fulfilled_at is stamped after the grant, conditionally");
  assert.ok(notifyAt > stampAt, "the notification follows the stamp");
  assert.match(fin, /stamped\.length === 0\)[\s\S]{0,200}already_done/, "a call that did not stamp does not notify");
  assert.match(fin, /if \(!granted\.ok\)[\s\S]{0,400}outcome: "pending"/, "a failed grant leaves fulfilled_at null (pending)");
  assert.match(fin, /already_entitled: true/);
  assert.match(fin, /reason: "already_entitled"/);
});

test("the notification always has a body", () => {
  assert.match(fulfill, /deps\.notify\(\{ userId: order\.user_id, title: notice\.title, body: notice\.body, href: notice\.href \}\)/);
  assert.match(wrapper, /notify: \(n\) => recordNotification\(n\)/);
});

test("a paid unfulfilled order is resumed only by the sweep, only after RESUME_AFTER_MS", () => {
  const run = body(fulfill, "async function run(");
  assert.match(run, /if \(input\.resume && resumeAllowed\(order, \(deps\.now\?\.\(\) \?\? new Date\(\)\)\.getTime\(\)\)\) return resume\(deps, order\)/);
  assert.match(run, /reason: "fulfilment_in_progress"/);
});

test("'wait' keeps the payment id on the open order; 'record_failed' closes only an open order", () => {
  const run = body(fulfill, "async function run(");
  assert.match(run, /update\(\{ moyasar_payment_id: payment\.id \}\)[\s\S]{0,200}\.in\("status", OPEN_STATUSES\)[\s\S]{0,80}\.is\("moyasar_payment_id", null\)/);
  assert.match(run, /update\(\{ status: "failed"[\s\S]{0,200}\.in\("status", OPEN_STATUSES\)/);
  assert.match(fulfill, /const OPEN_STATUSES = \["created", "initiated"\]/);
});

test("a missing B1 object answers pending and is logged once", () => {
  assert.match(fulfill, /isMissingPaymentsObject\(error\?\.code\)[\s\S]{0,120}logMissingOnce/);
  assert.match(fulfill, /missingLogged\.has\(step\)\) return/);
  assert.doesNotMatch(fulfill, /throw /, "fulfillOrder never throws");
});

test("grantPurchase keys every grant on the order", () => {
  const plan = body(grant, "async function grantPlan(");
  const existingAt = plan.indexOf('.eq("metadata->>order_id", order.id)');
  const decisionAt = plan.indexOf("planGrantDecision(");
  const grantAt = plan.indexOf('admin.rpc("grant_plan_subscription"');
  assert.ok(existingAt > -1 && decisionAt > existingAt && grantAt > decisionAt,
    "check the order's row, then the downgrade guard, then the atomic cancel + insert (20261025_10)");
  assert.doesNotMatch(plan, /from\("subscriptions"\)\s*\.(update|insert)\(/, "no separate cancel or insert request");
  assert.doesNotMatch(plan, /status: "cancelled"/);
  assert.match(plan, /if \(decision\.keepExisting\) return \{ ok: true, alreadyEntitled: true \}/);
  assert.match(plan, /p_order: order\.id,/);
  assert.match(plan, /p_user: order\.user_id,/);
  // release 30 (owner v9, 16 Dec 2026): a founder plan grants the plan it sells, under that plan's own id
  assert.match(plan, /p_plan_id: grantedPlanId\(item\),/);
  assert.match(plan, /p_tier: tier,/);
  assert.match(plan, /p_billing: order\.billing,/);
  assert.match(plan, /p_period_start: window\.start\.toISOString\(\),/);
  assert.match(plan, /p_period_end: window\.end\.toISOString\(\),/);
  assert.match(plan, /p_payment_method: paymentMethodId,/);
  assert.match(plan, /p_now: now\.toISOString\(\),/, "one timestamp for started_at and cancelled_at (refund restore)");
  assert.match(plan, /p_running: window\.running\.map\(/, "replaced_ids = the running rows only");
  assert.match(plan, /if \(grantErr\) return failure\("grant_plan_subscription", grantErr\)/);
  // Owner ٢٩١: a plan grants no points — grantPlan credits no lot at all.
  assert.doesNotMatch(plan, /credit_points|creditOrderLot|plan_monthly/);

  assert.match(grant, /source: "purchase",\s*orderId: order\.id/, "library grants carry the order");
  // l14: a library order and the bundle's library pass share grantOrderLibrary, keyed on the library plan
  assert.match(grant, /grant\.code === "23505"\) return await creditLibraryPlanPoints\(deps\.admin, order, planRef, null, now\)/,
    "library 23505 = already granted (its points are credited if a try stopped short; l7)");
  assert.match(grant, /error\.code === "23505"\) return \{ ok: true \}/, "points 23505 = already credited");
  assert.match(grant, /p_order: input\.orderId/);
});

test("a later call on a closed order still reports a refund review or a refund — never a bare success", () => {
  const run = body(fulfill, "async function run(");
  const early = run.slice(run.indexOf('if (order.status === "paid" || order.status === "refunded")'));
  const block = early.slice(0, early.indexOf("\n  }\n"));
  // release 30 (review L-3): a plan whose licence was refused is named first; any other order owed back keeps already_entitled
  assert.match(
    block,
    /already_entitled === true\s*\?\s*order\.kind === "plan" && \(order\.metadata\?\.licence_rejected === true \|\| order\.metadata\?\.licence_review === true\)\s*\?\s*LICENCE_REJECTED_REASON\s*:\s*"already_entitled"/,
    "metadata.already_entitled → reason licence_rejected for a refused licence, else already_entitled",
  );
  assert.match(block, /order\.status === "refunded"[\s\S]{0,40}"order_refunded"/, "a refunded order → reason order_refunded");
});

test("the server wrapper wires the real service client, gateway, ranking, library grant and notifier", () => {
  assert.match(wrapper, /const admin = await createServiceClient\(\);\s*return \{\s*admin,/);
  // P3 (20261101_10): the founder grant, a dead payment's seat, the admin bell
  assert.match(wrapper, /admin\.rpc\("founder_activate", \{ p_order: orderId \}\)/);
  assert.match(wrapper, /admin\.rpc\("founder_release_order", \{ p_order: orderId \}\)/);
  assert.match(wrapper, /admin\.rpc\("library_monitor_notify_admins", \{ p_title: n\.title, p_body: n\.body, p_href: n\.href \}\)/);
  assert.match(wrapper, /gateway: platformGateway/);
  assert.match(wrapper, /grantLibrary: grantLibraryAccess/);
  assert.match(wrapper, /ranks: TIER_RANK/);
  assert.match(wrapper, /const cfg = await getMoyasarConfig\(\);\s*if \(!cfg\.enabled\) return null;/);
  assert.match(wrapper, /return await fulfillOrderWith\(await serverDeps\(\), input\)/);
});

test("paid_unmatched is written through the merge RPC, never by replacing metadata", () => {
  assert.match(fulfill, /admin\.rpc\("merge_payment_order_metadata", \{ p_order: orderId, p_patch: patch \}\)/);
  assert.match(fulfill, /paid_unmatched: \{ payment_id: paymentId, reason, at \}/);
});

// ── P3 Task 5: the route wiring of the founder seat RPCs (CR stripped: these files are CRLF) ──
const sweepRoute = readFileSync(join(import.meta.dirname, "../../app/api/v1/cron/payments-sweep/route.ts"), "utf8").replace(/\r/g, "");
const checkoutRoute = readFileSync(join(import.meta.dirname, "../../app/api/v1/payments/checkout/route.ts"), "utf8").replace(/\r/g, "");

test("P3: the sweep frees stale founder reservations — releaseExpiredFounderSeats(admin), AFTER the (c) loop", () => {
  assert.match(sweepRoute, /import \{ releaseExpiredFounderSeats \} from "@\/lib\/payments\/fulfillCore";/);
  const call = sweepRoute.indexOf("await releaseExpiredFounderSeats(admin)");
  const loopC = sweepRoute.indexOf("for (const row of resumable.slice(0, SWEEP_BATCH))");
  assert.ok(call > -1, "the sweep calls the release function");
  assert.ok(loopC > -1 && call > loopC, "after (a), (b) and (c): a landing payment keeps its seat");
  assert.match(sweepRoute, /founder_seats_released: founderSeatsReleased/);
  assert.match(fulfill.replace(/\r/g, ""), /admin\.rpc\("founder_release_expired"\)/);
});

test("P3 (R13): the checkout route wires releaseFounderSeat to founder_release_order", () => {
  assert.match(checkoutRoute, /releaseFounderSeat: async \(orderId\) => \{\s*const \{ error \} = await admin\.rpc\("founder_release_order", \{ p_order: orderId \}\);/);
});
