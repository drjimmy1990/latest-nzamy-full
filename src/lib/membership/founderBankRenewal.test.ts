/**
 * founderBankRenewal.test.ts — release 33 track A (owner v10, 19 Dec 2026, R30
 * Q2): the founder's renewal the team records after a bank transfer, and the
 * subscriptions page that no longer renews a founder.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  FOUNDER_SUBSCRIPTION_REFUSED_AR,
  bankRenewalAnswer,
  founderSubscriptionRefusal,
  parseBankRenewal,
  parseSarToHalalas,
} from "./founderBankRenewal.ts";

const SEAT = "11111111-2222-4333-8444-555555555555";
const GOOD = { seatId: SEAT, amountSar: "28736.20", reference: " ft-1234 ", transferDate: "2027-12-01", note: "" };
const code = (p: string) =>
  readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n")
    .split("\n").filter((l) => !/^\s*(\*|\/\*|\/\/)/.test(l)).join("\n");

test("riyals become halalas exactly, whatever the digits; anything else is refused", () => {
  assert.equal(parseSarToHalalas("28736.20"), 2873620);
  assert.equal(parseSarToHalalas("28,736.2"), 2873620);
  assert.equal(parseSarToHalalas("٢٨٧٣٦٫٢٠"), 2873620);
  assert.equal(parseSarToHalalas(1.1), 110);
  for (const bad of ["", "0", "-5", "1.234", "1e5", "12a", null, undefined, Number.NaN, Infinity, "99999999", {}]) {
    assert.equal(parseSarToHalalas(bad), null, String(bad));
  }
});

test("the form: a founder seat, an amount, a reference, a day — each missing one named", () => {
  assert.deepEqual(parseBankRenewal(GOOD), {
    ok: true, seatId: SEAT, amountHalalas: 2873620, reference: "ft-1234", transferDate: "2027-12-01", note: null, confirmAmount: false,
  });
  for (const [patch, word] of [
    [{ seatId: "x" }, /المؤسس/], [{ amountSar: "0" }, /المبلغ/], [{ reference: "ab" }, /المرجع/],
    [{ transferDate: "2027-13-01" }, /تاريخ/], [{ note: "س".repeat(301) }, /الملاحظة/],
  ] as const) {
    const r = parseBankRenewal({ ...GOOD, ...patch });
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.error, word);
  }
  assert.equal(parseBankRenewal(null).ok, false);
});

test("every state the database answers has its words; an unknown one is a failure that changed nothing", () => {
  assert.equal(bankRenewalAnswer({ state: "recorded" }).status, 200);
  assert.equal(bankRenewalAnswer({ state: "already" }).status, 200);
  assert.match(bankRenewalAnswer({ state: "already" }).message, /من قبل/);
  const low = bankRenewalAnswer({ state: "below_price", min_halalas: 2873620 });
  assert.equal(low.status, 409);
  assert.match(low.message, /٢٨٬٧٣٦٫٢٠ ر\.س/);
  const sql = readFileSync(new URL("../../../supabase/migrations/20270122_10_founder_bank_renewal.sql", import.meta.url), "utf8");
  const states = new Set([...sql.matchAll(/'state', '([a-z_]+)'/g)].map((m) => m[1]));
  assert.ok(states.size >= 15, String(states.size));
  for (const s of states) assert.notEqual(bankRenewalAnswer({ state: s }).status, 503, `${s} has no words`);
  for (const odd of [null, {}, { state: "constructor" }, "recorded"]) assert.equal(bankRenewalAnswer(odd).status, 503);
});

test("an amount that is not the price: the answer says the price and asks; only a plain yes is a yes", () => {
  const a = bankRenewalAnswer({ state: "confirm_amount", expected_halalas: 41975 });
  assert.equal(a.status, 409);
  assert.equal(a.confirmAmount, true);
  assert.match(a.message, /٤١٩٫٧٥ ر\.س/);
  assert.match(a.message, /لم يُسجَّل شيء بعد/);
  assert.equal(bankRenewalAnswer({ state: "below_price", min_halalas: 41975 }).confirmAmount, undefined);
  // without the price there is nothing to confirm against: refused, and not asked
  assert.equal(bankRenewalAnswer({ state: "confirm_amount" }).status, 409);
  assert.equal(bankRenewalAnswer({ state: "confirm_amount" }).confirmAmount, undefined);
  for (const v of ["true", 1, null, {}, undefined]) {
    const r = parseBankRenewal({ ...GOOD, confirmAmount: v });
    assert.equal(r.ok && r.confirmAmount, false, String(v));
  }
  const yes = parseBankRenewal({ ...GOOD, confirmAmount: true });
  assert.equal(yes.ok && yes.confirmAmount, true);
  const route = code("app/api/v1/admin/founder/plans/renewal/route.ts");
  assert.match(route, /p_confirm_amount: parsed\.confirmAmount/);
  assert.match(route, /confirmAmount: true/);
  const panel = code("app/dashboard/admin/founder/FounderPlansPanel.tsx");
  assert.match(panel, /تأكيد المبلغ والتسجيل/);
  // the confirmation is for the amount and the founder it was asked about
  assert.match(panel, /seatId: e\.target\.value, confirmAmount: false/);
  assert.match(panel, /amountSar: e\.target\.value, confirmAmount: false/);
});

test("the form says it is for a bank transfer only: a payment link's renewal would count twice", () => {
  const panel = code("app/dashboard/admin/founder/FounderPlansPanel.tsx");
  assert.match(panel, /للتحويل البنكي وحده/);
  assert.match(panel, /برابط دفع.*لا يُسجَّل هنا.*مرتين/);
});

test("a reference needs four letters or digits, whatever is typed around them", () => {
  for (const [reference, ok] of [["FT/12", true], ["١٢٣٤", true], ["-- // --", false], ["1-2-3", false], ["9".repeat(65), false]] as const) {
    assert.equal(parseBankRenewal({ ...GOOD, reference }).ok, ok, reference);
  }
});

type Reply = { data: unknown; error: { code?: string } | null };
function admin(reply: Reply | Error) {
  const filters: Array<[string, unknown]> = [];
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filters.push([c, v]), q),
    in: (c: string, v: unknown) => (filters.push([c, v]), q),
    limit: async () => { if (reply instanceof Error) throw reply; return reply; },
  };
  return { client: { from: (t: string) => (filters.push(["table", t]), q) } as never, filters };
}

test("a client or company founder is not given a plan from the subscriptions page; a failed read refuses too", async () => {
  const founder = admin({ data: [{ id: SEAT }], error: null });
  assert.deepEqual(await founderSubscriptionRefusal(founder.client, "u1"), { status: 409, error: FOUNDER_SUBSCRIPTION_REFUSED_AR });
  assert.deepEqual(founder.filters, [
    ["table", "founder_seats"], ["user_id", "u1"],
    ["campaign_id", ["client-founder-2026", "business-founder-2026"]], ["status", ["active", "pending_verification"]],
  ]);
  assert.match(FOUNDER_SUBSCRIPTION_REFUSED_AR, /حملة المؤسس/);
  assert.equal(await founderSubscriptionRefusal(admin({ data: [], error: null }).client, "u2"), null);
  for (const bad of [{ data: null, error: { code: "57014" } }, { data: null, error: null }, new Error("net")]) {
    assert.equal((await founderSubscriptionRefusal(admin(bad).client, "u3"))?.status, 503);
  }
});

test("the subscriptions routes ask before they cancel or extend; the new route is the super admin's", () => {
  const post = code("app/api/v1/admin/subscriptions/route.ts");
  assert.ok(post.indexOf("founderSubscriptionRefusal(") > 0);
  assert.ok(post.indexOf("founderSubscriptionRefusal(") < post.indexOf(".update("), "before the running plan is cancelled");
  const patch = code("app/api/v1/admin/subscriptions/[id]/route.ts");
  assert.ok(patch.indexOf("founderSubscriptionRefusal(") > 0);
  assert.ok(patch.indexOf("founderSubscriptionRefusal(") < patch.indexOf(".update(updateData)"));
  const route = code("app/api/v1/admin/founder/plans/renewal/route.ts");
  assert.match(route, /requireStaff\("subscriptions\.write"\)/);
  assert.match(route, /gate\.role !== "super_admin"/);
  assert.match(route, /p_actor: gate\.userId/);
  assert.doesNotMatch(route, /\.insert\(|\.update\(/, "nothing is written outside the database function");
  const panel = code("app/dashboard/admin/founder/FounderPlansPanel.tsx");
  assert.ok(panel.includes("/api/v1/admin/founder/plans/renewal"));
  assert.ok(panel.includes("تسجيل تجديد بتحويل بنكي"));
});
