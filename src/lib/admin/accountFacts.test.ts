/**
 * LIVE-29-01 part 2 + LIVE-29-02 (batch l20): the admin account facts and the
 * one balance formula.
 *
 * Negative controls (noted per test): balanceBreakdown without the × 5 →
 * "one formula" fails; libraryGrantPointsLineAr's old «رصيده بلغ الحد
 * الأدنى» wording (grantPointsTopupAdminAr) → "the banner names the gate's
 * sum" fails; the entitlements page's library branch returning before
 * refreshSelected (ba7869f6) → "the card is re-read" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/admin/accountFacts.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LIBRARY_CREDIT_POINTS_AT_GATE,
  accountFactsMissing,
  balanceBreakdown,
  gateLineAr,
  libraryGrantPointsLineAr,
  libraryLineAr,
  parseAccountFactsRows,
  phoneBadgeAr,
  phoneSharedWarningAr,
  pointsAr,
  type AccountFacts,
} from "./accountFacts.ts";
import { LIBRARY_CREDIT_POINTS } from "../library/pointsGate.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const facts = (over: Partial<AccountFacts> = {}): AccountFacts => ({
  createdAt: "2026-11-01T10:00:00Z",
  lastSignInAt: null,
  phoneVerifiedAt: null,
  phoneSharedWith: 0,
  phoneSharedConfirmed: 0,
  libraryPlanRef: null,
  libraryActive: false,
  libraryEndsAt: null,
  walletPoints: 0,
  libraryCredits: 0,
  libraryMinPoints: 50,
  ...over,
});

test("the RPC rows parse by user id; junk is skipped, bad numbers read 0", () => {
  const m = parseAccountFactsRows([
    { user_id: "u1", created_at: "2026-11-01T10:00:00Z", phone_verified_at: "2026-11-02T00:00:00Z", phone_shared_with: 2, phone_shared_confirmed: "1",
      library_plan_ref: "lib-admin", library_active: true, library_ends_at: "2027-11-24T00:00:00Z", wallet_points: 0, library_credits: 10, library_min_points: 50 },
    { user_id: "u2", wallet_points: -5, library_credits: "x" },
    null, "x", { wallet_points: 3 },
  ]);
  assert.equal(m.size, 2);
  assert.equal(m.get("u1")!.phoneSharedConfirmed, 1);
  assert.equal(m.get("u1")!.libraryActive, true);
  assert.equal(m.get("u2")!.walletPoints, 0);
  assert.equal(m.get("u2")!.libraryCredits, 0);
  assert.equal(parseAccountFactsRows(null).size, 0);
  // l20 fixer (review F7): the card shows the gate the server applies (0 since L20-02), not the
  // stored setting the RPC returns — negative control: reading library_min_points gave 50 here
  assert.equal(m.get("u1")!.libraryMinPoints, 0);
  assert.equal(balanceBreakdown(m.get("u1")!).gateOff, true);
  assert.match(gateLineAr(balanceBreakdown(m.get("u1")!)), /^بوابة نقاط المكتبة مطفأة/);
  assert.ok(accountFactsMissing("PGRST202") && accountFactsMissing("42883") && !accountFactsMissing("57014"));
});

test("LIVE-29-01: the phone badge — confirmed / not confirmed, nothing without a number or without facts", () => {
  assert.deepEqual(phoneBadgeAr("+966551234567", facts({ phoneVerifiedAt: "2026-11-02T00:00:00Z" })), { label: "✅ جوال مؤكّد", confirmed: true });
  assert.deepEqual(phoneBadgeAr("+966551234567", facts()), { label: "⏳ جوال غير مؤكّد", confirmed: false });
  assert.equal(phoneBadgeAr("", facts()), null);
  assert.equal(phoneBadgeAr("+966551234567", null), null, "unknown facts → no guess");
});

test("LIVE-29-01: the shared-number warning", () => {
  assert.equal(phoneSharedWarningAr(facts()), null);
  assert.equal(phoneSharedWarningAr(null), null);
  assert.match(phoneSharedWarningAr(facts({ phoneSharedWith: 2, phoneSharedConfirmed: 1 }))!, /^⚠️ هذا الجوال مسجَّل أيضاً في حسابين آخرين، منها ١ مؤكَّد — تأكّد من الحساب الصحيح قبل المنح\.$/);
  assert.match(phoneSharedWarningAr(facts({ phoneSharedWith: 1 }))!, /في حساب آخر —/);
  assert.match(phoneSharedWarningAr(facts({ phoneSharedWith: 3, phoneSharedConfirmed: 3 }))!, /في ٣ حسابات أخرى، كلها مؤكَّدة/);
});

test("the library line: running / waiting / none / unknown", () => {
  const label = (r: string) => (r === "lib-admin" ? "منحة إدارية" : r);
  assert.match(libraryLineAr(facts({ libraryPlanRef: "lib-admin", libraryActive: true, libraryEndsAt: "2027-11-24T00:00:00Z" }), label), /^منحة إدارية — ساري حتى .*٢٠٢٧$/);
  assert.match(libraryLineAr(facts({ libraryPlanRef: "lib-q1", libraryActive: false, libraryEndsAt: "2027-01-01T00:00:00Z" }), label), /يبدأ لاحقاً/);
  assert.equal(libraryLineAr(facts(), label), "لا اشتراك مكتبة ساري");
  assert.equal(libraryLineAr(null, label), "—");
});

// Negative control: drop the × 5 in balanceBreakdown → this test fails.
test("LIVE-29-02: ONE formula — wallet + library-question credits × 5 = what the library gate counts", () => {
  assert.equal(LIBRARY_CREDIT_POINTS_AT_GATE, LIBRARY_CREDIT_POINTS, "the same weight as the gate (pointsGate.ts)");
  // The live case: 0 wallet points, 10 founder library questions → the gate counts 50.
  const b = balanceBreakdown(facts({ walletPoints: 0, libraryCredits: 10, libraryMinPoints: 50 }));
  assert.deepEqual(b, { wallet: 0, credits: 10, creditPoints: 50, gateTotal: 50, minPoints: 50, gateOff: false });
  assert.equal(gateLineAr(b), "المحتسب لبوابة المكتبة ٥٠ نقطة — بلغ الحد الأدنى (٥٠ نقطة).");
  assert.equal(gateLineAr(balanceBreakdown(facts({ walletPoints: 7, libraryMinPoints: 50 }))), "المحتسب لبوابة المكتبة ٧ نقاط — دون الحد الأدنى (٥٠ نقطة).");
  // After L20-02 the browse gate is 0: said plainly.
  assert.match(gateLineAr(balanceBreakdown(facts({ libraryMinPoints: 0 }))), /^بوابة نقاط المكتبة مطفأة: قراءة المكتبة لا تحتاج نقاطاً/);
  assert.equal(pointsAr(1), "نقطة واحدة");
  assert.equal(pointsAr(25), "٢٥ نقطة");
});

// Negative control: the l19 line «ورصيده بلغ الحد الأدنى لفتح المكتبة، فلم تُضف نقاط» → the first assertion fails.
test("LIVE-29-02: the grant banner names the real reason", () => {
  assert.equal(
    libraryGrantPointsLineAr({ status: "not_needed", points: 0, balance_before: 50, min_points: 50 }, 50),
    "ولم تُضف نقاط: رصيده المحتسب لبوابة المكتبة (نقاط المحفظة + أسئلة المكتبة × ٥) ٥٠ نقطة، وهو يبلغ الحد الأدنى ٥٠ نقطة",
  );
  assert.equal(libraryGrantPointsLineAr({ status: "gate_off", points: 0, min_points: 0 }, 0), "ولم تُضف نقاط: بوابة نقاط المكتبة مطفأة، فقراءة المكتبة لا تحتاج نقاطاً");
  assert.equal(libraryGrantPointsLineAr({ status: "credited", points: 50 }, 50), "وأُضيفت إلى رصيد محفظته ٥٠ نقطة لمساعد المكتبة");
  // The route no longer tops up (L20-02): the reason only when the gate is known to be off.
  assert.equal(libraryGrantPointsLineAr(undefined, 0), "ولم تُضف نقاط: قراءة المكتبة لا تحتاج نقاطاً، والنقاط لمساعد المكتبة الذكي فقط");
  assert.equal(libraryGrantPointsLineAr(undefined, 50), null);
  assert.equal(libraryGrantPointsLineAr(undefined, null), null);
  assert.match(libraryGrantPointsLineAr({ status: "failed" }, 50)!, /تعذّرت إضافة النقاط/);
});

// Negative control: on ba7869f6 the library branch returns before refreshSelected → the first assertion fails.
test("LIVE-29-01/02: the entitlements screen re-reads the member after the library grant and shows the facts", () => {
  const page = read("../../app/dashboard/admin/entitlements/page.tsx");
  const lib = page.slice(page.indexOf('if (action === "library") {\n        const ends'), page.indexOf('setLibraryReason("");'));
  assert.match(lib, /const fresh = await refreshSelected\(selected\.id\);/);
  assert.match(lib, /libraryGrantPointsLineAr\(json\.data\?\.pointsTopup, fresh\?\.facts\?\.libraryMinPoints \?\? null\)/);
  assert.doesNotMatch(page, /grantPointsTopupAdminAr/);
  assert.match(page, /<AccountFactsPanel phone=\{u\.phone\} facts=\{u\.facts\} \/>/, "every search result");
  assert.match(page, /<AccountFactsPanel phone=\{selected\.phone\} facts=\{selected\.facts\} variant="card" \/>/, "the member card");
  assert.doesNotMatch(page, />النقاط: </, "never a bare «النقاط» beside the breakdown");
  const list = read("../../app/dashboard/admin/users/page.tsx");
  assert.match(list, /<AccountFactsPanel phone=\{user\.phone\} facts=\{user\.facts\} \/>/);
  const one = read("../../app/dashboard/admin/users/[id]/page.tsx");
  assert.match(one, /<AccountFactsPanel phone=\{U\.phone\} facts=\{U\.facts\} variant="card" \/>/);
  // Both admin routes carry the facts from the one reader.
  for (const rel of ["../../app/api/v1/admin/users/route.ts", "../../app/api/v1/admin/users/[id]/route.ts"]) {
    assert.match(read(rel), /readAccountFacts\(adminClient, /, rel);
  }
  assert.match(read("./accountFactsServer.ts"), /admin\.rpc\("admin_account_facts", \{ p_users: userIds \}\)/);
});
