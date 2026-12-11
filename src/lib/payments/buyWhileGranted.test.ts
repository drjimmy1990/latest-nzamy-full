/**
 * buyWhileGranted.test.ts — L-08 (owner package 12-10; the owner's directive
 * of 2026-12-09, line 35): a subscriber whose library runs — a gift code, the
 * LAWYER30 month, the founder year, a paid pass — may BUY a library pass of
 * the same length or longer at will, and the new days are added after the
 * current end. Only the accidental double activation of the same free code
 * stays refused.
 *
 * checkoutAlreadyEntitled.test.ts holds the checkout rule itself (step 2e).
 * Here:
 *   - the new pass really stacks: paid fulfilment → library_grant_access,
 *     whose window starts at the latest end of every live grant;
 *   - the buyer is told, before paying, when the new pass starts (the latest
 *     end of his live grants, read with the same query as step 2e);
 *   - the D2 client path stays closed without the server's refusal: no effect
 *     starts a checkout, a code activated in the checkout box ends the
 *     checkout, and an order opened before an activation is still closed;
 *   - no UI gate hides the buy button while a grant runs.
 * The client component and the server page cannot load under `node --test`,
 * so their wiring is pinned from source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { fakeDb, RANKS } from "./fakeDb.test-helper.ts";
import {
  freeLibraryHolds,
  libraryStackStartsAt,
  libraryStacksAfterAr,
  readFreeLibraryHolds,
  type FreeLibraryGrantRow,
} from "./alreadyEntitled.ts";
import { grantPurchase, type GrantLibraryFn } from "./grantPurchase.ts";
import { itemsHeldAfterActivation } from "./supersedeAfterActivation.ts";
import { libraryEndsAtAr, stackedGrantWindow } from "../libraryAccess.ts";

const NOW = new Date("2026-12-11T10:00:00.000Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();
const USER = "00000000-0000-0000-0000-00000000l008";

const row = (over: Partial<FreeLibraryGrantRow>): FreeLibraryGrantRow => ({
  id: "g",
  source: "admin",
  plan_ref: "lib-q2",
  starts_at: at(0),
  ends_at: at(180),
  revoked_at: null,
  ...over,
});

const root = join(import.meta.dirname, "..", "..");
const repo = join(root, "..");
function codeOnly(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");

// ── the new pass stacks after the current end ───────────────────────────────

test("L-08 stacking: a paid library order is granted through grantLibraryAccess with no start of its own — the database stacks it", async () => {
  const seen: Array<Record<string, unknown>> = [];
  const grantLibrary: GrantLibraryFn = async (input) => {
    seen.push(input as unknown as Record<string, unknown>);
    return { ok: true, endsAt: at(545) };
  };
  const { client } = fakeDb(() => ({ data: null }));
  const order = { id: "00000000-0000-0000-0000-0000000a0008", user_id: USER, item_id: "lib-annual", kind: "library", billing: "once" };
  await grantPurchase({ admin: client, grantLibrary, ranks: RANKS }, order, { now: NOW });
  assert.equal(seen.length, 1);
  assert.deepEqual(Object.keys(seen[0]).sort(), ["days", "orderId", "planRef", "source", "userId"], "no window is sent: library_grant_access picks the start");
  assert.equal(seen[0].days, 365);
  // fulfilment wires the real grant, which calls the one function
  assert.match(codeOnly(read("lib", "payments", "fulfillOrder.ts")), /grantLibrary: grantLibraryAccess/);
  assert.match(codeOnly(read("lib", "libraryAccessServer.ts")), /supabase\.rpc\('library_grant_access'/);
});

test("L-08 stacking: library_grant_access starts a grant at the latest end of the user's live grants (any source), defined once", () => {
  const dir = join(repo, "supabase", "migrations");
  const defining = readdirSync(dir).filter((f) => f.endsWith(".sql") && /function public\.library_grant_access\s*\(/i.test(readFileSync(join(dir, f), "utf8")));
  assert.deepEqual(defining, ["20261030_65_library_grant_admin.sql"], "no later file redefines it");
  const sql = readFileSync(join(dir, defining[0]), "utf8");
  assert.match(sql, /select max\(g\.ends_at\) into latest_end\s+from public\.library_access_grants g\s+where g\.user_id = p_user and g\.ends_at > now_at and g\.revoked_at is null;/);
  assert.match(sql, /start_at := greatest\(now_at, coalesce\(latest_end, now_at\)\);/);
});

// ── the start date the buyer is told before paying ──────────────────────────

test("L-08 libraryStackStartsAt: the latest end among his live grants — paid, free, stacked not started yet — never a revoked or ended one", () => {
  const rows = [
    row({ id: "paid", source: "purchase", plan_ref: "lib-q1", starts_at: at(-10), ends_at: at(80) }),
    row({ id: "gift", source: "admin", plan_ref: "lib-admin", starts_at: at(80), ends_at: at(110) }),
    row({ id: "revoked", revoked_at: at(-1), ends_at: at(400) }),
    row({ id: "ended", starts_at: at(-60), ends_at: at(-30) }),
    row({ id: "garbage", ends_at: "garbage" }),
  ];
  assert.equal(libraryStackStartsAt(rows, NOW), at(110));
  assert.equal(libraryStackStartsAt([], NOW), null);
  assert.equal(libraryStackStartsAt(null, NOW), null);
  // the same rule as the SQL (stackedGrantWindow is its TypeScript twin)
  assert.equal(stackedGrantWindow(365, NOW, libraryStackStartsAt(rows, NOW))?.startsAt, at(110));
  // the founder: a year away
  const founder = [row({ source: "purchase", plan_ref: "lib-founder", starts_at: at(-1), ends_at: at(364) })];
  assert.equal(libraryStackStartsAt(founder, NOW), at(364));
});

test("L-08 readFreeLibraryHolds: one read gives step 2e its holds AND the stacking start (latestEndsAt over every live row)", async () => {
  const rows = [
    row({ id: "paid", source: "purchase", plan_ref: "lib-annual", starts_at: at(-5), ends_at: at(360) }),
    row({ id: "lawyer30", source: "campaign_trial", plan_ref: "lib-m1", starts_at: at(-5), ends_at: at(25) }),
  ];
  const { client, log } = fakeDb((q) => (q.table === "library_access_grants" ? { data: rows } : { data: null }));
  const r = await readFreeLibraryHolds(client, USER, NOW);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.holds, freeLibraryHolds(rows, NOW), "the holds are unchanged");
  assert.equal(r.latestEndsAt, at(360), "the paid pass ends last — the new one starts then");
  assert.equal(log.length, 1, "one query");
  // no grant: no start date
  const none = await readFreeLibraryHolds(fakeDb(() => ({ data: [] })).client, USER, NOW);
  assert.ok(none.ok && none.latestEndsAt === null);
  // a missing table: no grant, no date
  const missing = await readFreeLibraryHolds(fakeDb(() => ({ error: { code: "42P01" } })).client, USER, NOW);
  assert.ok(missing.ok && missing.latestEndsAt === null && missing.holds.length === 0);
});

test("L-08 libraryStacksAfterAr: short Arabic — the new pass starts after the current one ends, on that date", () => {
  const text = libraryStacksAfterAr(at(364));
  assert.ok(text);
  assert.ok(text!.includes(libraryEndsAtAr(at(364))!), "the date, as the library card writes it");
  assert.match(text!, /بعد انتهاء اشتراكك الحالي/);
  assert.equal(libraryStacksAfterAr(null), null);
  assert.equal(libraryStacksAfterAr("garbage"), null);
});

test("L-08 wiring: /checkout states the start date for a library pass (never the laws offer), before «متابعة الدفع», hidden after a free activation", () => {
  const page = codeOnly(read("app", "checkout", "page.tsx"));
  assert.match(page, /readFreeLibraryHolds\(/);
  assert.match(page, /item\.kind === "library" && !isLawsOffer/);
  // never for a shorter pass, which the POST refuses
  assert.match(page, /libraryPurchaseRefusedBy\(lib\.holds, item\.libraryDays \?\? Number\.NaN\) === null/);
  const line = page.indexOf("{libraryStacksAfter}");
  assert.ok(line > -1);
  const open = page.lastIndexOf("<HideWhenActivated", line);
  const closed = page.lastIndexOf("</HideWhenActivated>", line);
  assert.ok(open > -1 && open > closed, "inside a HideWhenActivated");
  assert.ok(line < page.indexOf("<MoyasarCheckout"), "above the pay button");
  // a failed read shows nothing extra (the POST still decides)
  assert.match(page, /catch \{\s*console\.warn\("\[checkout\] reading the library grants for the start date threw"\);/);
});

// ── the D2 incident stays closed without the server's refusal ────────────────

const form = codeOnly(read("components", "payments", "MoyasarCheckout.tsx"));
const body = (start: string, end: string) => {
  const at0 = form.indexOf(start);
  assert.ok(at0 > -1, start);
  return form.slice(at0, form.indexOf(end, at0 + start.length));
};

test("L-08 / D2: the checkout POST is sent only from «متابعة الدفع» and the intent refresh, and both stop once a code activated the item", () => {
  const calls = [...form.matchAll(/\bstartCheckout\(/g)].map((m) => m.index!);
  const definition = form.indexOf("async function startCheckout(");
  const onStart = body("async function onStart()", "function dropHeldCheckout");
  const initiate = body("async function initiate()", "function needNewCheckout");
  const inOnStart = form.indexOf(onStart);
  const inInitiate = form.indexOf(initiate);
  for (const at0 of calls) {
    if (at0 === definition + "async function ".length) continue;
    const inside = (at0 > inOnStart && at0 < inOnStart + onStart.length) || (at0 > inInitiate && at0 < inInitiate + initiate.length);
    assert.ok(inside, `a startCheckout( call outside onStart / initiate at ${at0}`);
  }
  assert.equal(calls.length, 3, "the definition and its two callers");
  assert.match(onStart, /^async function onStart\(\) \{\s*if \(activated\.current \|\| refusedAr\) return;/);
  assert.match(initiate, /^async function initiate\(\): Promise<CheckoutResponse \| null> \{\s*if \(activated\.current\) return null;/);
  // onStart is called only by the button — never from an effect or after a redeem
  assert.deepEqual([...form.matchAll(/\bonStart\b/g)].length, 2, "its definition and onClick={onStart}");
  assert.match(form, /onClick=\{onStart\}/);
});

test("L-08 / D2: the arrival effect (&coupon=) only previews the code; the preview never starts a checkout or activates anything", () => {
  const effect = body("const initialApplied = useRef(false);", "const [redeemed, setRedeemed]");
  assert.match(effect, /void onApplyCoupon\(initialCoupon\);/);
  assert.doesNotMatch(effect, /onStart|startCheckout|redeemCode|onRedeemGrantCode/);
  const apply = body("async function onApplyCoupon(", "function onRemoveCoupon");
  assert.doesNotMatch(apply, /onStart|startCheckout\(|redeemCode\(|onRedeemGrantCode/);
  // the code box's activation ends the checkout (D1) and never chains a checkout itself
  const redeem = body("async function onRedeemGrantCode()", "const ready =");
  assert.match(redeem, /if \(result\.success\) \{\s*finishActivated\(result\.success\);\s*return;/);
  assert.doesNotMatch(redeem, /onStart\(|startCheckout\(/);
});

test("L-08 / review I2 kept: after a code activates a library pass, an order of the SAME pass opened before it is still closed (never paid into a duplicate)", async () => {
  const grant = row({ id: "grant", source: "admin", plan_ref: "lib-q2", starts_at: at(0), ends_at: at(180) });
  const { client } = fakeDb((q) => (q.table === "library_access_grants" ? { data: [grant] } : { data: null }));
  const items = await itemsHeldAfterActivation({ admin: client, client: null, ranks: RANKS, now: NOW }, USER, { kind: "plan", itemId: "lib-q2" });
  assert.deepEqual(items.sort(), ["lib-m1", "lib-q1", "lib-q2"]);
});

// ── no UI gate hides the buy button while a grant runs ──────────────────────

test("L-08 UI gates: the library card's renew link follows showRenew only (the 7-day window styles it), /laws/subscribe never gates on a grant, /checkout has no grant refusal of its own", () => {
  const card = codeOnly(read("components", "library", "LibraryGrantStatusCard.tsx"));
  assert.match(card, /\{showRenew \? \(\s*<Link\s+href="\/laws\/subscribe"/);
  assert.doesNotMatch(card, /renewSoon \?\s*\(\s*<Link/, "the renew link is never hidden outside the 7-day window");
  const subscribe = codeOnly(read("app", "laws", "subscribe", "page.tsx"));
  const handle = subscribe.slice(subscribe.indexOf("function handleSubscribe"), subscribe.indexOf("function handleSubscribe") + 2500);
  assert.doesNotMatch(handle, /\.grant\b|grantNeedsRenewal|hasFullAccess/, "a running grant never stops «اشترك الآن»");
  const page = codeOnly(read("app", "checkout", "page.tsx"));
  assert.doesNotMatch(page, /alreadyEntitledLibraryAr|libraryPurchaseBlockedBy|upgradeRefusal = .*librar/i, "the POST alone refuses a shorter pass");
});
