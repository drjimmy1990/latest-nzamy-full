/**
 * librarySeatUpgrade.test.ts — review M2 (release 30, 18 Dec 2026): an upgrade
 * from a firm bundle («إدارة المكتب + المكتبة القانونية») credits the OFFICE part
 * only. The bundle's named library seat keeps running to its own end, so
 * crediting its share too would leave the firm a free seat.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  creditableNetHalalas,
  prorationMetadata,
  upgradeCreditSeatNoteAr,
  upgradeDecision,
  type HeldPlanRow,
  type SourceOrderRow,
} from "./upgradeProration.ts";

const RANKS = { free: 0, shield: 1, ai: 2, pro: 3, max: 4, corp: 5, enterprise: 6 } as const;
const USER = "00000000-0000-0000-0000-00000000u001";
const START = Date.parse("2026-01-01T00:00:00.000Z");
const END = Date.parse("2027-01-01T00:00:00.000Z"); // 365 days

const row = (over: Partial<HeldPlanRow> = {}): HeldPlanRow => ({
  id: "sub-1",
  plan_id: "firm-basic",
  tier: "corp",
  status: "active",
  current_period_start: new Date(START).toISOString(),
  current_period_end: new Date(END).toISOString(),
  metadata: { order_id: "ord-1" },
  ...over,
});
const order = (over: Partial<SourceOrderRow> = {}): SourceOrderRow => ({
  id: "ord-1",
  user_id: USER,
  kind: "plan",
  item_id: "firm-bundle-5",
  billing: "yearly",
  status: "paid",
  live: true,
  net_halalas: 1249500, // firm-bundle-5 yearly 12,495 SAR
  metadata: {},
  ...over,
});
const decide = (o: SourceOrderRow, now = START, tier = "enterprise") =>
  upgradeDecision({ userId: USER, tier, now: new Date(now), ranks: RANKS, rows: [row()], orders: new Map([[o.id, o]]) });

test("a firm bundle is credited for its office part only: office list ÷ bundle list at the order's billing", () => {
  // yearly: firm-basic 9,900 of firm-bundle-5 12,495 → 1,249,500 × 9,900 / 12,495 = 990,000 halalas
  assert.equal(creditableNetHalalas(order()), 990000);
  // quarterly: 356,200 × 2,990 / 3,562 = 299,000
  assert.equal(creditableNetHalalas(order({ billing: "quarterly", net_halalas: 356200 })), 299000);
  // firm-bundle-15 semiannual: 1,206,200 × 8,190 / 12,062 = 819,000
  assert.equal(creditableNetHalalas(order({ item_id: "firm-bundle-15", billing: "semiannual", net_halalas: 1206200 })), 819000);
  // a coupon or launch price paid less: the same share of what was paid, rounded down
  assert.equal(creditableNetHalalas(order({ net_halalas: 1000000 })), Math.floor((1000000 * 9900) / 12495));
});

test("every other plan is credited in full, as before", () => {
  assert.equal(creditableNetHalalas(order({ item_id: "firm-basic", net_halalas: 990000 })), 990000);
  assert.equal(creditableNetHalalas(order({ item_id: "lawyer-pro", net_halalas: 123456 })), 123456);
});

test("a billing the bundle does not list falls back to its smallest office share (never the seat)", () => {
  // smallest share of firm-bundle-5 is yearly (9,900 / 12,495)
  assert.equal(creditableNetHalalas(order({ billing: "monthly", net_halalas: 356200 })), Math.floor((356200 * 9900) / 12495));
  assert.equal(creditableNetHalalas(order({ billing: null, net_halalas: 356200 })), Math.floor((356200 * 9900) / 12495));
});

test("upgrading from a bundle the day it was bought credits the office part and marks the seat as kept", () => {
  const d = decide(order());
  assert.equal(d.kind, "credit");
  if (d.kind !== "credit") return;
  assert.equal(d.creditHalalas, 990000);
  assert.equal(d.parts[0].paidNetHalalas, 1249500);
  assert.equal(d.parts[0].seatKept, true);
  const meta = prorationMetadata(d, 1490000);
  assert.equal(meta.from[0].creditable_net_halalas, 990000);
  assert.equal(meta.from[0].seat_kept, true);
});

test("half way through, the office part is pro-rated by days like any plan", () => {
  // 183 of 365 days left: floor(990,000 × 183 / 365) = 496,356
  const d = decide(order(), START + 182.5 * 86_400_000);
  assert.equal(d.kind === "credit" ? d.creditHalalas : -1, 496356);
});

test("an office plan's credit is unchanged and carries no seat note", () => {
  const d = decide(order({ item_id: "firm-basic", net_halalas: 990000 }));
  assert.equal(d.kind === "credit" ? d.creditHalalas : -1, 990000);
  assert.equal(d.kind === "credit" ? d.parts[0].seatKept ?? false : true, false);
  assert.equal(d.kind === "credit" ? "creditableNetHalalas" in d.parts[0] : true, false);
});

test("the note before paying says the seat keeps running and is not credited", () => {
  assert.match(upgradeCreditSeatNoteAr, /مقعد المكتبة/);
  assert.match(upgradeCreditSeatNoteAr, /حتى نهاية مدته/);
  assert.doesNotMatch(upgradeCreditSeatNoteAr, /تأمين|تغطية|تعويض/);
});

test("the checkout page shows the seat note under the credit, from the server's decision", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../../app/checkout/page.tsx", import.meta.url), "utf8");
  assert.match(page, /creditSeatKept = upgradeCredit\.parts\.some\(\(p\) => p\.seatKept === true\)/);
  assert.match(page, /\{creditSeatKept \? <span className="mt-1 block text-xs font-medium">\{upgradeCreditSeatNoteAr\}<\/span> : null\}/);
});
