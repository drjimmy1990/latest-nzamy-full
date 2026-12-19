/**
 * librarySeats.test.ts — release 30 track B (owner v9, 16 Dec 2026: decision 3
 * / OWN16-28, OWN16-08, OWN16-15; file 08 «مقاعد المكتبة للشركات»): the named
 * library seat ladder, the two firm bundles and the data /pricing reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  FIRM_BUNDLE_IDS,
  LIBRARY_SEAT_BUNDLE_FIRM_AR,
  LIBRARY_SEAT_BUNDLE_FIRM_SAR,
  LIBRARY_SEAT_ITEM_ID,
  LIBRARY_SEAT_LADDER,
  LIBRARY_SEAT_ONLINE_MAX_POSITION,
  LIBRARY_SEAT_REPLACEMENTS_PER_PERIOD,
  firmBundleCards,
  librarySeatPriceSar,
  librarySeatsQuote,
  namedSeatsAr,
} from "./librarySeats.ts";
import { PRICE_BOOK, bookEntry, offeredBillings } from "./priceBook.ts";
import { FIRM_PLAN_SEATS } from "./firmSeats.ts";

const total = (held: number, count: number): number => {
  const q = librarySeatsQuote(held, count);
  assert.equal(q.ok, true, `quote(${held}, ${count})`);
  return q.ok ? q.totalSar : Number.NaN;
};

test("the ladder: 1st 6,990; 2nd–5th 4,990; 6th–15th 3,990; above 15 by quote", () => {
  assert.deepEqual(
    LIBRARY_SEAT_LADDER.map((s) => [s.from, s.to, s.sar]),
    [[1, 1, 6990], [2, 5, 4990], [6, 15, 3990]],
  );
  assert.equal(LIBRARY_SEAT_ONLINE_MAX_POSITION, 15);
  assert.equal(librarySeatPriceSar(1), 6990);
  assert.equal(librarySeatPriceSar(2), 4990);
  assert.equal(librarySeatPriceSar(5), 4990);
  assert.equal(librarySeatPriceSar(6), 3990);
  assert.equal(librarySeatPriceSar(15), 3990);
  assert.equal(librarySeatPriceSar(16), null);
  assert.equal(librarySeatPriceSar(0), null);
});

test("5 seats = 26,950 and 15 seats = 66,850 (file 08)", () => {
  assert.equal(total(0, 5), 26950);
  assert.equal(total(0, 15), 66850);
});

test("buying 2 then 3 costs the same as buying 5 (graduated, never re-priced)", () => {
  assert.equal(total(0, 2) + total(2, 3), total(0, 5));
  assert.equal(total(0, 1) + total(1, 1) + total(2, 3), 26950);
  assert.equal(total(0, 7) + total(7, 8), total(0, 15));
});

// Owner v10, 19 Dec 2026 (R30 Q13 / OWN18-02, prices row 3.1)
test("a firm on a running bundle: every extra seat is 1,990, whatever its position or the count", () => {
  assert.equal(LIBRARY_SEAT_BUNDLE_FIRM_SAR, 1990);
  for (const [held, count] of [[1, 1], [2, 1], [1, 4], [5, 3], [0, 1], [1, 14]] as const) {
    const q = librarySeatsQuote(held, count, "firm_bundle");
    assert.ok(q.ok, `quote(${held}, ${count})`);
    if (!q.ok) continue;
    assert.equal(q.totalSar, 1990 * count);
    assert.equal(q.firstPosition, held + 1);
    assert.ok(q.lines.every((l) => l.sar === 1990));
  }
  // bought one by one or together: the same
  const one = librarySeatsQuote(1, 1, "firm_bundle");
  const two = librarySeatsQuote(1, 2, "firm_bundle");
  assert.ok(one.ok && two.ok && two.totalSar === 2 * one.totalSar);
  // the same refusals: a bad count, and 15 places at most online
  assert.deepEqual(librarySeatsQuote(1, 0, "firm_bundle"), { ok: false, reason: "bad_count" });
  assert.deepEqual(librarySeatsQuote(1, 15, "firm_bundle"), { ok: false, reason: "above_online_max" });
  assert.match(LIBRARY_SEAT_BUNDLE_FIRM_AR, /١٬٩٩٠ ر\.س/);
});

test("row 3.2: without that answer the ladder stands — the rate is never assumed", () => {
  for (const rate of [undefined, "ladder"] as const) {
    const q = librarySeatsQuote(1, 2, rate);
    assert.ok(q.ok && q.totalSar === 2 * 4990);
  }
  assert.equal(total(0, 5), 26950);
  assert.equal(librarySeatPriceSar(2), 4990);
});

test("on the ladder the bundle's seats still count as positions: position 2 = 4,990, position 3 = 4,990", () => {
  const five = librarySeatsQuote(1, 1);
  assert.ok(five.ok);
  if (five.ok) {
    assert.equal(five.firstPosition, 2);
    assert.equal(five.totalSar, 4990);
    assert.deepEqual(five.lines, [{ position: 2, sar: 4990 }]);
  }
  assert.equal(total(2, 1), 4990);
  assert.equal(total(5, 1), 3990);
});

test("above 15 is by quote: no online price, a clear refusal", () => {
  for (const [held, count] of [[15, 1], [14, 2], [0, 16], [10, 6]] as const) {
    const q = librarySeatsQuote(held, count);
    assert.equal(q.ok, false, `quote(${held}, ${count})`);
    if (!q.ok) assert.equal(q.reason, "above_online_max");
  }
  assert.equal(total(14, 1), 3990);
});

test("only a whole count of at least 1 and a whole held count are priced", () => {
  for (const [held, count] of [[0, 0], [0, -1], [0, 1.5], [0, Number.NaN], [-1, 1], [1.2, 1]] as const) {
    const q = librarySeatsQuote(held, count);
    assert.equal(q.ok, false, `quote(${held}, ${count})`);
    if (!q.ok) assert.equal(q.reason, "bad_count");
  }
  assert.equal(librarySeatsQuote("2" as unknown as number, 1).ok, false);
});

test("the anti-sharing rule: two replacements per seat per period", () => {
  assert.equal(LIBRARY_SEAT_REPLACEMENTS_PER_PERIOD, 2);
});

test("the firm bundles are in the book: firms only, before VAT, the office plan they activate and their named seats", () => {
  assert.deepEqual([...FIRM_BUNDLE_IDS], ["firm-bundle-5", "firm-bundle-15"]);
  const five = bookEntry("firm-bundle-5");
  const fifteen = bookEntry("firm-bundle-15");
  assert.ok(five && fifteen);
  if (!five || !fifteen) return;
  assert.deepEqual(
    [five.prices.quarterly?.sar, five.prices.semiannual?.sar, five.prices.yearly?.sar],
    [3562, 6707, 12495],
  );
  assert.deepEqual(
    [fifteen.prices.quarterly?.sar, fifteen.prices.semiannual?.sar, fifteen.prices.yearly?.sar],
    [6367, 12062, 22865],
  );
  assert.equal(five.prices.monthly, undefined, "professionals never pay monthly");
  assert.deepEqual(offeredBillings(five), ["quarterly", "semiannual", "yearly"]);
  for (const e of [five, fifteen]) {
    assert.equal(e.kind, "plan");
    assert.deepEqual(e.buyers, ["firm"]);
    assert.equal(e.libraryByCycle, undefined, "the firm account itself gets no pass: the library is the named seats");
    assert.equal(e.founderCampaign, undefined);
  }
  // the office tier and seat cap are firm-basic's / firm-enterprise's: the order activates that row
  assert.equal(five.grantsPlan, "firm-basic");
  assert.equal(fifteen.grantsPlan, "firm-enterprise");
  assert.equal(five.tier, PRICE_BOOK["firm-basic"].tier);
  assert.equal(fifteen.tier, PRICE_BOOK["firm-enterprise"].tier);
  assert.equal(five.namedLibrarySeats, 1);
  assert.equal(fifteen.namedLibrarySeats, 2);
  // the seat's library half per cycle: the matching pass (its days and its library-assistant points)
  assert.deepEqual(five.seatLibraryByCycle, {
    quarterly: { planRef: "lib-q1", days: 90 },
    semiannual: { planRef: "lib-q2", days: 180 },
    yearly: { planRef: "lib-annual", days: 365 },
  });
  assert.deepEqual(fifteen.seatLibraryByCycle, five.seatLibraryByCycle);
  // the name states the number of named seats (receipts and order lists print it)
  assert.match(five.labelAr, /مقعد مكتبة واحد بالاسم/);
  assert.match(fifteen.labelAr, /مقعدان للمكتبة بالاسم/);
});

test("the extra-seat item is never sold generically: no listed billing, kind seats, entity accounts only", () => {
  const seat = bookEntry(LIBRARY_SEAT_ITEM_ID);
  assert.ok(seat);
  if (!seat) return;
  assert.equal(seat.id, "library-seats");
  assert.equal(seat.kind, "seats");
  assert.deepEqual(seat.prices, {});
  assert.deepEqual(offeredBillings(seat), []);
  assert.deepEqual(seat.buyers, ["firm", "corporate", "government", "ngo"]);
  assert.equal(seat.seatLibraryByCycle?.yearly?.planRef, "lib-annual");
});

test("firmBundleCards: what /pricing shows (track F) — names, prices per cycle, users, named seats, ladder", () => {
  const cards = firmBundleCards();
  assert.equal(cards.length, 2);
  const [five, fifteen] = cards;
  assert.equal(five.id, "firm-bundle-5");
  assert.equal(five.officePlanId, "firm-basic");
  assert.equal(five.officeUsers, FIRM_PLAN_SEATS["firm-basic"]);
  assert.equal(five.namedLibrarySeats, 1);
  assert.deepEqual(five.pricesSar, { quarterly: 3562, semiannual: 6707, yearly: 12495 });
  // owner v10, 19 Dec 2026 (R30 Q12, row 5.14): his own sentence, word for word
  assert.equal(five.seatsLineAr, "يشمل مقعد مكتبة واحداً باسم محامٍ محدد، لا المكتبة لكل المستخدمين");
  assert.equal(fifteen.officeUsers, FIRM_PLAN_SEATS["firm-enterprise"]);
  assert.equal(fifteen.namedLibrarySeats, 2);
  assert.deepEqual(fifteen.pricesSar, { quarterly: 6367, semiannual: 12062, yearly: 22865 });
  assert.equal(fifteen.seatsLineAr, "يشمل مقعدَي مكتبة باسم محاميَين محددَين، لا المكتبة لكل المستخدمين");
  for (const c of cards) {
    assert.equal(c.vatAr, "قبل ضريبة القيمة المضافة");
    // owner v10, 19 Dec 2026: the buyer of this card is a firm on its bundle — 1,990, no ladder after it
    assert.match(c.extraSeatAr, /١٬٩٩٠ ر\.س/);
    assert.match(c.extraSeatAr, /قبل الضريبة/);
    assert.doesNotMatch(c.extraSeatAr, /٤٬٩٩٠|٦٬٩٩٠|٣٬٩٩٠|يتدرّج/);
    assert.match(c.checkoutHref, /^\/checkout\?item=firm-bundle-(5|15)&billing=yearly$/);
  }
});

test("row 5.14: the seat sentence is one constant per bundle, and no other file writes it", async () => {
  const m = await import("./librarySeats.ts");
  const [five, fifteen] = firmBundleCards();
  assert.equal(five.seatsLineAr, m.LIBRARY_SEAT_INCLUDED_AR[1]);
  assert.equal(fifteen.seatsLineAr, m.LIBRARY_SEAT_INCLUDED_AR[2]);
  // the rules keep saying who else may hold it (R30 Q8, Q12): the firm account, the legal department
  assert.match(m.LIBRARY_SEAT_RULES_AR[1], /حساب المكتب نفسه مقعداً/);
  assert.match(m.LIBRARY_SEAT_RULES_AR[1], /الإدارة القانونية/);
  const { readFileSync, readdirSync } = await import("node:fs");
  const root = new URL("../../", import.meta.url);
  const writers = (readdirSync(root, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f))
    .filter((f) => /لا المكتبة لكل المستخدمين/.test(readFileSync(new URL(f.replaceAll("\\", "/").replaceAll("[", "%5B").replaceAll("]", "%5D"), root), "utf8")));
  assert.deepEqual(writers.map((f) => f.replaceAll("\\", "/")), ["lib/pricing/librarySeats.ts"]);
});

test("namedSeatsAr: the number of named seats in words", () => {
  assert.equal(namedSeatsAr(1), "مقعد مكتبة واحد بالاسم");
  assert.equal(namedSeatsAr(2), "مقعدان للمكتبة بالاسم");
  assert.equal(namedSeatsAr(3), "٣ مقاعد للمكتبة بالاسم");
  assert.equal(namedSeatsAr(11), "١١ مقعداً للمكتبة بالاسم");
});

test("the catalogue carries the seats through; the generic quote never sells the extra seat; a tier grant never lands on a bundle", async () => {
  const { PAYABLE_ITEMS, quote, grantedPlanId } = await import("../payments/catalog.ts");
  const { pickPlanRow } = await import("../payments/pickPlanRow.ts");
  const five = PAYABLE_ITEMS["firm-bundle-5"];
  assert.equal(five.namedLibrarySeats, 1);
  assert.equal(PAYABLE_ITEMS["firm-bundle-15"].namedLibrarySeats, 2);
  assert.equal(five.seatLibraryByBilling?.yearly?.planRef, "lib-annual");
  assert.equal(five.libraryByBilling, undefined);
  assert.equal(grantedPlanId(five), "firm-basic");
  assert.equal(grantedPlanId(PAYABLE_ITEMS["firm-bundle-15"]), "firm-enterprise");
  assert.equal(quote("firm-bundle-5", "yearly").ok, true);
  const seat = PAYABLE_ITEMS["library-seats"];
  assert.equal(seat.saveCard, false, "billed once a year, never renewed on a saved card");
  assert.equal(seat.onSale, false);
  assert.deepEqual(quote("library-seats", "yearly"), { ok: false, error: "not_for_sale" });
  assert.equal(pickPlanRow([{ id: "firm-bundle-5" }, { id: "firm-basic" }]), "firm-basic");
  assert.equal(pickPlanRow([{ id: "firm-bundle-15" }, { id: "firm-enterprise" }]), "firm-enterprise");
  assert.equal(pickPlanRow([{ id: "firm-bundle-5" }]), null, "a bundle row is never a grant target");
});

test("after paying: the seat notice names the count, the receipt and the seat page; entities read the legal-department notice again", async () => {
  const m = await import("./librarySeats.ts");
  const company = m.librarySeatsPaidNoticeAr({ count: 3, receiptNumber: "NZ-1", entityKind: "business" });
  assert.equal(company.title, "تم الدفع وأُضيفت مقاعد المكتبة");
  assert.match(company.body, /«مقاعد المكتبة القانونية بالاسم — سنوي \(٣ مقاعد للمكتبة بالاسم\)»/);
  assert.match(company.body, /رقم الإيصال: NZ-1\./);
  assert.ok(company.body.includes(m.LIBRARY_SEAT_ENTITY_NOTICE_AR));
  assert.equal(company.href, "/dashboard/business/library-seats");
  const firm = m.librarySeatsPaidNoticeAr({ count: 1, receiptNumber: null, entityKind: "firm" });
  assert.ok(!firm.body.includes(m.LIBRARY_SEAT_ENTITY_NOTICE_AR));
  assert.equal(firm.href, "/dashboard/firm/library-seats");
  for (const k of ["government", "ngo"]) assert.equal(m.librarySeatsPaidNoticeAr({ count: 1, receiptNumber: null, entityKind: k }).href, `/dashboard/${k}/library-seats`);
  assert.equal(m.librarySeatsPageFor("toString"), "/dashboard/billing");
  for (const banned of ["تأمين", "تغطية", "تعويض"]) {
    assert.ok(!company.body.includes(banned) && !m.FIRM_BUNDLE_SEAT_SENTENCE_AR.includes(banned) && !m.LIBRARY_SEAT_RULES_AR.join(" ").includes(banned));
  }
});

test("after review: the rules and the bundle line say the firm account may hold its seat, every change counts, and a renewal carries the holder", async () => {
  const m = await import("./librarySeats.ts");
  const rules = m.LIBRARY_SEAT_RULES_AR.join(" ");
  assert.match(m.FIRM_BUNDLE_SEAT_SENTENCE_AR, /حساب المكتب/);
  assert.match(rules, /حساب المكتب/);
  assert.match(rules, /يُحتسب كل تغيير/);
  assert.match(rules, /أُزيل/);
  assert.match(rules, /التجديد|تجديد/);
  assert.equal(m.LIBRARY_SEAT_RULES_AR.length, 4);
});
