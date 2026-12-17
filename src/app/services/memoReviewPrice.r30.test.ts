/**
 * Release 30, owner decision 8 (owner v9, 16 Dec 2026): the memo review has two
 * separate paths. Between lawyers, in the market, it is a human service and each
 * lawyer prices it himself — no unified price on the card; inside «الصائغ» it is
 * the automatic review. The two are not merged.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isServiceCategory, servicePriceLabelAr } from "../../lib/services/lawyerProfileFields.ts";
import { briefReviewOrderRefusal } from "../../lib/services/briefReviewOrder.ts";
import { buildServicesWizardRequest } from "../../components/services/servicesWizardRequest.ts";

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const card = page.slice(page.indexOf('id: "srv-7"'), page.indexOf('id: "srv-8"'));

test("decision 8: the peer memo review shows no unified price — each lawyer sets his own", () => {
  assert.match(card, /مراجعة مذكرات قانونية بين المحامين/);
  assert.match(card, /priceRef: "بحسب تسعير كل محامٍ", priceRefEn: "Set by each lawyer"/);
  assert.doesNotMatch(card, /٥٠٠|500|ر\.س|SAR/);
});

test("decision 8: the card names the automatic review as a separate tool and links to it", () => {
  assert.match(card, /مراجعة يقدّمها محامٍ زميل/);
  assert.match(card, /href: "\/ai\/draft\?tab=review"/);
  assert.match(page, /srv\.tool && \(/);
});

test("decision 8: ordering the peer review reaches the team; only the automatic review's old order is refused", () => {
  const req = buildServicesWizardRequest({
    id: "sr-7", title: "مراجعة مذكرة", serviceTitleAr: "مراجعة مذكرات قانونية بين المحامين", description: "d".repeat(40),
    requester: { name: "محامٍ", role: "lawyer", tier: null }, serviceId: "srv-7", userRole: "lawyer_client",
    region: "riyadh", deadline: "", budgetMin: 0, budgetMax: 0, confidential: false, assignmentMethod: "open_bids",
    barNumber: "", courtName: "", caseNumber: "", serviceType: "", attachments: [],
  });
  assert.equal(briefReviewOrderRefusal(req.metadata), null);
});

test("decision 8 (already there): a lawyer's own «مراجعة» service carries the price he chose, or none", () => {
  assert.equal(isServiceCategory("review"), true);
  assert.equal(servicePriceLabelAr("fixed", 350), "350 ر.س");
  assert.equal(servicePriceLabelAr("from", 900), "يبدأ من 900 ر.س");
  assert.equal(servicePriceLabelAr("quote", null), "بحسب الحالة");
});
