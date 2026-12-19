/**
 * l12MoneyTerms.test.ts — batch l12 money: the ONE new terms version
 * (2026-11-22) carries the owner's point rule (Q87, RAW[61]) on every page
 * that states it, and the re-ask modal names what changed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CURRENT_TERMS_VERSION, TERMS_LAST_UPDATED_AR } from "./termsVersion.ts";
import { FOUNDER_TERMS_VERSION } from "../founder/founderTerms.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");
const POINT = "النقطة = ريال سعودي واحد قبل ضريبة القيمة المضافة";

test("the version of /terms, later than l9's 2026-11-21; /founder-terms has a later one of its own (owner v10, 19 Dec 2026)", () => {
  assert.equal(CURRENT_TERMS_VERSION, "2026-11-22");
  assert.ok(FOUNDER_TERMS_VERSION > CURRENT_TERMS_VERSION);
  // Batch l20 (owner ٢٦٤): «آخر تحديث» moved to the batch's date; the version stays.
  assert.equal(TERMS_LAST_UPDATED_AR, "٣٠ نوفمبر ٢٠٢٦");
});

test("/terms §٦ states the point's value and the minimum top-up (individual 100, others 500), in both languages", () => {
  const terms = read("app/terms/page.tsx");
  assert.ok(terms.includes(`**النقاط**: ${POINT}. وأقل شحنة للفرد ١٠٠ نقطة، ولغيره من أنواع الحسابات ٥٠٠ نقطة`));
  assert.ok(terms.includes("one point equals one Saudi riyal before VAT. The smallest top-up is 100 points for individuals and 500 points"));
});

test("the re-ask modal names this version's changes (not l9's clauses 14–15)", () => {
  const gate = read("components/legal/TermsReacceptGate.tsx");
  assert.ok(gate.includes(POINT));
  assert.ok(gate.includes("وأقل شحنة للفرد ١٠٠ نقطة ولغيره ٥٠٠ نقطة"));
  assert.ok(gate.includes("ما دام لم يُصرف شيء من نقاطها"));
  assert.ok(!gate.includes("وأُضيف إليها البند ١٤"));
  // owner v10 (19 Dec 2026): a founder discount can come with the bonus points now, and /terms never spoke of it
  assert.doesNotMatch(gate, /خصم المؤسس|founder discount/);
});

test("l12 N9 (market) rides on the same version: /terms §٦ — no commission deducted before payout; seo4 (٢٦٥ + ٢٣٤) says how the market works", () => {
  const terms = read("app/terms/page.tsx");
  // seo2 review (owner ٢٥٧): «وسيط» left the clause. seo4 (owner ٢٦٥ + ٢٣٤,
  // ٢٦٤: same terms version): the agreement, the fees through the platform,
  // no guaranteed outcome; batch l20: the owner's exact ٢٦٥ sentence ends it.
  // Negative control: on ba7869f6 (seo4) the next two fail.
  assert.ok(terms.includes("في سوق الطلبات: يتولّى الطلبَ المحامي المرخّص المنضم إلى المنصة الذي قبله، ويكون الاتفاق على القضية بين طالب الخدمة وذلك المحامي أو مكتبه، وتُحصَّل الأتعاب عبر منصة نظامي (للمنصة أولاً ثم تُحوَّل للمحامي) ولا يُدفع أي مبلغ مباشرة خارج منصة نظامي، ولا تضمن المنصة نتيجة الطلب، ولا تُعدّ أميناً على أتعاب تُدفع خارجها."));
  assert.ok(terms.includes("the platform does not guarantee the outcome of the request, and is not a trustee of fees paid outside it"));
  assert.ok(!terms.includes("تُقتطع عمولة الخدمة"), "no commission deducted before payout while payment is off");
  assert.ok(!terms.includes("is deducted directly from fees"));
  assert.ok(!terms.includes("عبر قنوات الدفع المعتمدة في المنصة وحدها"));
  assert.ok(!terms.includes("ويُصرف المستحق لمقدم الخدمة"));
  const gate = read("components/legal/TermsReacceptGate.tsx");
  assert.ok(!gate.includes("وسيط"), "seo4 (٢٦٥): no «وسيط» in the re-accept summary");
  assert.ok(gate.includes("وفي سوق الطلبات يكون الاتفاق على القضية بين العميل والمحامي أو المكتب الذي يتولّاها، وتُحصَّل الأتعاب عبر منصة نظامي، ولا تضمن المنصة نتيجة الطلب، ولا تُعدّ أميناً على أتعاب تُدفع خارجها."));
  assert.ok(!/an intermediary, not a guarantor/.test(gate));
});

test("/founder no longer calls 50 a top-up minimum; the point line is on the top-up screens", () => {
  const founder = read("app/founder/page.tsx");
  assert.ok(!founder.includes("بحد أدنى ٥٠ نقطة"));
  assert.ok(founder.includes("أقل شحنة ٥٠٠ نقطة"));
  assert.ok(read("components/payments/TopUpModalHost.tsx").includes("{POINT_VALUE_LINE_AR}"));
  assert.ok(read("lib/payments/checkoutView.ts").includes(`export const POINT_VALUE_LINE_AR = "${POINT}";`));
});
