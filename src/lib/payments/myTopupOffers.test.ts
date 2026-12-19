/**
 * myTopupOffers.test.ts — release 32 track B (owner v10, 19 Dec 2026): the line
 * under a point pack says the viewer's OWN discount, read on the server by the
 * rules checkout charges by; a guest, and an account without a discount, read
 * one short line — never a list of every plan.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/myTopupOffers.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fakeDb } from "./fakeDb.test-helper.ts";
import { DEFAULT_ANNUAL_TOPUP_DISCOUNT, OWNER_V10_TOPUP_DISCOUNT, readTopupTerms } from "./annualTopupDiscount.ts";
import { founderDiscountHalalas } from "./founderDiscount.ts";
import { parseMyTopupOffers, readMyTopupOffers, type MyTopupOffers } from "./myTopupOffers.ts";
import { annualOfferLines, type TopupOffers } from "./topupOffers.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const NOW = new Date("2026-12-20T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-00000000u001";
const PRO = ["topup-500", "topup-1000", "topup-2500", "topup-5000", "topup-10000"];
const BONUS = { "topup-100": 0, "topup-250": 20, "topup-500": 40, "topup-1000": 50, "topup-2500": 50, "topup-5000": 50, "topup-10000": 50 };
const ANNUAL = { ...DEFAULT_ANNUAL_TOPUP_DISCOUNT, ...OWNER_V10_TOPUP_DISCOUNT };

interface Who { type: string | null; sub?: string; pass?: boolean; seat?: string; bonus?: Record<string, number>; broken?: string }
const db = (w: Who) => fakeDb((q) => {
  if (w.broken === q.table) return { error: { code: "XX000" } };
  const eq = (col: string) => q.filters.find(([op, c]) => op === "eq" && c === col)?.[2];
  if (q.table === "platform_settings") {
    const values: Record<string, unknown> = { topup_bonus_pct: w.bonus ?? BONUS, annual_topup_discount_pct: ANNUAL };
    return { data: Object.hasOwn(values, eq("key") as string) ? { value: values[eq("key") as string] } : null };
  }
  if (q.table === "profiles") return { data: w.type ? { user_type: w.type } : null };
  if (q.table === "subscriptions") {
    const ids = q.filters.find(([op, c]) => op === "in" && c === "plan_id")?.[2] as string[];
    return { data: w.sub && ids.includes(w.sub) ? [{ plan_id: w.sub, current_period_end: "2027-12-01T00:00:00Z" }] : [] };
  }
  if (q.table === "library_access_grants") return { data: w.pass ? [{ starts_at: "2026-12-01T00:00:00Z", ends_at: "2027-12-01T00:00:00Z" }] : [] };
  if (q.table === "founder_seats") {
    const campaigns = eq("campaign_id") ? [eq("campaign_id")] : (q.filters.find(([op]) => op === "in")?.[2] as string[]);
    return { data: w.seat && campaigns.includes(w.seat) ? [{ campaign_id: w.seat, status: "active", activated_at: "2026-12-01T00:00:00Z", ends_at: "2027-12-01T00:00:00Z" }] : [] };
  }
  return { data: null };
});
const mine = (w: Who) => readMyTopupOffers(db(w).client, USER, NOW);
const OFFERS: TopupOffers = { bonus: BONUS, annual: ANNUAL };

test("each holder reads his own discount on the packs he may buy, and nothing about the others", async () => {
  const all = (o: object) => Object.fromEntries(PRO.map((id) => [id, o]));
  assert.deepEqual(await mine({ type: "lawyer", sub: "lawyer-pro" }), all({ kind: "annual", pct: 5, bonus: "with" }));
  assert.deepEqual(await mine({ type: "corporate", pass: true }), all({ kind: "annual", pct: 10, bonus: "with" }));
  assert.deepEqual(await mine({ type: "lawyer", seat: "founder-2026" }), all({ kind: "annual", pct: 10, bonus: "with" }));
  assert.deepEqual(await mine({ type: "corporate", seat: "business-founder-2026" }), all({ kind: "founder", pct: 15, bonus: "with" }));
  assert.deepEqual(await mine({ type: "individual", sub: "ind-ai" }), { "topup-100": { kind: "annual", pct: 5, bonus: "none" }, "topup-250": { kind: "annual", pct: 15, bonus: "with" } });
  // the founder discount that stands in place of the bonus says so
  assert.deepEqual((await mine({ type: "lawyer", seat: "founder-2026", bonus: { "topup-500": 10 } }) as MyTopupOffers)["topup-500"], { kind: "founder", pct: 15, bonus: "instead" });
});

test("no discount of his own: a firm's member, a plain lawyer, an account without a type", async () => {
  assert.deepEqual(await mine({ type: "lawyer" }), {});
  assert.deepEqual(await mine({ type: "firm", sub: "lawyer-something" }), {});
  assert.deepEqual(await mine({ type: null, sub: "lawyer-pro" }), {});
  // «platform_settings»: the percents themselves (fix round, M3) — no percent of his own is shown on a guess
  for (const broken of ["profiles", "subscriptions", "library_access_grants", "founder_seats", "platform_settings"]) assert.equal(await mine({ type: "lawyer", sub: "lawyer-pro", broken }), "failed", broken);
});

test("the line and the charge are one rule: every pack agrees with readTopupTerms", async () => {
  for (const w of [{ type: "lawyer", sub: "lawyer-bundle" }, { type: "lawyer", seat: "founder-2026" }, { type: "corporate", seat: "business-founder-2026", pass: true }, { type: "lawyer", seat: "founder-2026", bonus: {} }] as Who[]) {
    const shown = (await mine(w)) as MyTopupOffers;
    for (const id of PRO) {
      const points = Number(id.slice(6));
      const founder = w.seat ? founderDiscountHalalas(points * 100, 1500) : 0;
      const t = await readTopupTerms(db(w).client, { userId: USER, packId: id, netHalalas: points * 100, points, founderHalalas: founder, now: NOW });
      assert.ok(t !== "failed");
      const charged = t.founderHalalas || t.annual?.discountHalalas || 0;
      assert.equal(founderDiscountHalalas(points * 100, shown[id].pct * 100), charged, `${JSON.stringify(w)} ${id}`);
      assert.equal(shown[id].kind === "founder", t.founderHalalas > 0, id);
      assert.equal(shown[id].bonus === "with", t.grant.bonus_points > 0, id);
    }
  }
});

test("the words: his own line, or one short line; nothing while his answer is awaited", () => {
  const own: MyTopupOffers = {
    "topup-500": { kind: "annual", pct: 10, bonus: "with" }, "topup-1000": { kind: "founder", pct: 15, bonus: "with" },
    "topup-2500": { kind: "founder", pct: 15, bonus: "instead" }, "topup-100": { kind: "annual", pct: 5, bonus: "none" },
  };
  const ar = (id: string, my: MyTopupOffers | null | "loading") => annualOfferLines(id, OFFERS, "ar", my);
  assert.deepEqual(ar("topup-500", own), ["خصم اشتراكك السنوي ١٠٪ مع نقاط المكافأة"]);
  assert.deepEqual(ar("topup-1000", own), ["خصم المؤسس ١٥٪ مع نقاط المكافأة"]);
  assert.deepEqual(ar("topup-2500", own), ["خصم المؤسس ١٥٪ بدلاً من نقاط المكافأة"]);
  assert.deepEqual(ar("topup-100", own), ["خصم اشتراكك السنوي ٥٪"]);
  assert.deepEqual(annualOfferLines("topup-500", OFFERS, "en", own), ["Your yearly discount: 10% plus the bonus points"]);
  for (const guest of [null, {}]) {
    assert.deepEqual(ar("topup-500", guest), ["خصم حتى ١٥٪ لأصحاب الاشتراكات السنوية"]);
    assert.deepEqual(ar("topup-100", guest), ["خصم ٥٪ لمشترك «الباقة الذكية» السنوية"]);
  }
  assert.deepEqual(ar("topup-500", "loading"), [], "never another plan's percent, then his");
});

test("the answer is checked in the browser, and read for the account on screen only", () => {
  const good = { mine: { "topup-500": { kind: "annual", pct: 10, bonus: "with" } } };
  assert.deepEqual(parseMyTopupOffers(good), good.mine);
  assert.deepEqual(parseMyTopupOffers({ mine: {} }), {});
  for (const bad of [null, {}, { mine: [] }, { mine: { "topup-500": { kind: "x", pct: 10, bonus: "with" } } }, { mine: { "topup-500": { kind: "annual", pct: 0, bonus: "with" } } }, { mine: { "topup-500": { kind: "annual", pct: 101, bonus: "with" } } }, { mine: { "topup-500": { kind: "annual", pct: 10, bonus: "yes" } } }, { mine: { "lawyer-pro": good.mine["topup-500"] } }]) {
    assert.equal(parseMyTopupOffers(bad), null, JSON.stringify(bad));
  }
  const route = read("../../app/api/v1/pricing/topup-offers/mine/route.ts");
  assert.match(route, /requireApiUser\(/);
  assert.match(route, /readMyTopupOffers\(await createServiceClient\(\), auth\.user\.id, new Date\(\)\)/, "his own id, never one from the request");
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(read("../../hooks/useMyTopupOffers.ts"), /reply\.userId === userId/);
  assert.match(read("../../components/pricing/PricingCards.tsx"), /annualOfferLines\(plan\.id, topupOffers, lang, myTopups\)/);
});
