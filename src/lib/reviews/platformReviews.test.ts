/**
 * platformReviews.test.ts — owner package v4.5 file 04 §2 (TC-21) and the
 * file 02 alert contract, batch l21 counter: input checks, the public cards
 * (max 3, hidden at 0), the n8n alert (inert without env, never throws), and
 * source pins on the routes and the section.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/reviews/platformReviews.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ANONYMOUS_REVIEWER_AR,
  PLATFORM_REVIEWS_MAX_CARDS,
  parsePlatformReviewInput,
  parsePublishedReviews,
  publishedReviewsFromRows,
  reviewExcerpt,
  submitOutcome,
} from "./platformReviews.ts";
import { VERIFIED_REVIEW_ALERT_PATH, dispatchVerifiedReviewAlert, verifiedReviewAlertPayload } from "./reviewAlert.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, ...rel.split("/")), "utf8");
const BODY = "المكتبة ممتازة وتوفّر الوقت في البحث اليومي";

test("input: rating 1..5, body 20..600, name blank or 2..60", () => {
  assert.deepEqual(parsePlatformReviewInput({ rating: 5, body: `  ${BODY}  `, displayName: " أ. خالد " }), {
    rating: 5,
    body: BODY,
    displayName: "أ. خالد",
  });
  assert.deepEqual(parsePlatformReviewInput({ rating: 4, body: BODY, displayName: "" }), { rating: 4, body: BODY, displayName: null });
  for (const bad of [
    { rating: 0, body: BODY },
    { rating: 6, body: BODY },
    { rating: 4.5, body: BODY },
    { rating: 5, body: "قصير" },
    { rating: 5, body: "ب".repeat(601) },
    { rating: 5, body: BODY, displayName: "أ" },
    null,
  ]) {
    assert.ok("error" in parsePlatformReviewInput(bad), JSON.stringify(bad));
  }
});

test("cards: at most three, a blank name is «محامٍ مرخّص», malformed rows dropped", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    id: `id${i}`,
    rating: 5,
    body: BODY,
    display_name: i === 0 ? null : `اسم ${i}`,
    published_at: "2026-12-02T10:00:00Z",
    total: 5,
  }));
  const out = publishedReviewsFromRows(rows);
  assert.equal(out.reviews.length, PLATFORM_REVIEWS_MAX_CARDS);
  assert.equal(out.total, 5);
  assert.equal(out.reviews[0].name, ANONYMOUS_REVIEWER_AR);
  assert.deepEqual(publishedReviewsFromRows([]), { reviews: [], total: 0 });
  assert.deepEqual(publishedReviewsFromRows(null), { reviews: [], total: 0 });
  assert.equal(publishedReviewsFromRows([{ id: "x", rating: 9, body: BODY }]).reviews.length, 0);
  // the browser side
  assert.equal(parsePublishedReviews({ reviews: rows.map((r) => ({ ...r })), total: 5 }).reviews.length, 3);
  assert.deepEqual(parsePublishedReviews({}), { reviews: [], total: 0 });
});

test("submit outcome: 201 pending / 403 not a verified lawyer / 400 / 500", () => {
  assert.equal(submitOutcome({ status: "submitted", id: "x" }).status, 201);
  assert.equal(submitOutcome({ status: "not_verified_lawyer" }).status, 403);
  assert.equal(submitOutcome({ status: "invalid" }).status, 400);
  assert.equal(submitOutcome(null).status, 500);
});

test("alert (file 02): inert without N8N_WEBHOOK_BASE_URL; the contract payload to nzamy-ops/verified-review-alert; never throws", async () => {
  const alert = { reviewId: "r1", userId: "u1", rating: 5, roleBadge: "رأي موثّق لمحامٍ مرخّص", body: BODY };
  let called = 0;
  const none = await dispatchVerifiedReviewAlert(alert, {
    env: {},
    fetchImpl: (async () => {
      called++;
      return new Response(null);
    }) as typeof fetch,
  });
  assert.deepEqual(none, { delivered: false });
  assert.equal(called, 0);

  let url = "";
  let init: RequestInit | undefined;
  const sent = await dispatchVerifiedReviewAlert(alert, {
    env: { N8N_WEBHOOK_BASE_URL: "https://n8n.example.invalid/webhook/", N8N_WEBHOOK_SECRET: "s" },
    fetchImpl: (async (u: string, i: RequestInit) => {
      url = u;
      init = i;
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch,
  });
  assert.deepEqual(sent, { delivered: true });
  assert.equal(url, `https://n8n.example.invalid/webhook/${VERIFIED_REVIEW_ALERT_PATH}`);
  assert.equal((init?.headers as Record<string, string>)["X-Webhook-Secret"], "s");
  assert.deepEqual(Object.keys(JSON.parse(String(init?.body))).sort(), ["excerpt", "rating", "review_id", "role_badge", "user_id"]);
  assert.deepEqual(verifiedReviewAlertPayload(alert).excerpt, BODY);

  const failed = await dispatchVerifiedReviewAlert(alert, {
    env: { N8N_WEBHOOK_BASE_URL: "https://n8n.example.invalid" },
    fetchImpl: (async () => {
      throw new Error("down");
    }) as typeof fetch,
  });
  assert.deepEqual(failed, { delivered: false });
});

test("excerpt: one line, at most 140 characters", () => {
  assert.equal(reviewExcerpt("أ\n\nب"), "أ ب");
  const long = reviewExcerpt("م".repeat(300));
  assert.equal(long.length, 140);
  assert.ok(long.endsWith("…"));
});

test("section: nothing at zero approved (no box, no placeholder), no «عرض المزيد» link to a missing page", () => {
  const code = read("components/reviews/VerifiedReviewsSection.tsx").replace(/\/\*\*[\s\S]*?\*\//g, "");
  assert.ok(code.includes("if (reviews.length === 0) return null;"));
  assert.doesNotMatch(code, /عرض المزيد/);
  assert.doesNotMatch(code, /text-gray-(100|200)\b/);
});

test("routes: public GET reads the approved list only; POST alerts after a successful submit; the admin PATCH is gated and audited", () => {
  const pub = read("app/api/v1/platform-reviews/route.ts");
  assert.ok(pub.includes('rpc("platform_reviews_published"'));
  assert.ok(pub.includes('rpc("platform_review_submit"'));
  assert.ok(pub.indexOf("if (outcome.status === 201)") < pub.indexOf("await dispatchVerifiedReviewAlert("));
  assert.doesNotMatch(pub, /from\("platform_reviews"\)\s*\.\s*(insert|update|upsert)/);
  const adminPatch = read("app/api/v1/admin/platform-reviews/[id]/route.ts");
  assert.ok(adminPatch.indexOf('await requireStaff("reviews.moderate")') > -1, "l21 fixer (L4): the moderators' action");
  assert.ok(adminPatch.indexOf('await requireStaff("reviews.moderate")') < adminPatch.indexOf('.rpc("platform_review_moderate"'));
  assert.ok(adminPatch.indexOf('.rpc("platform_review_moderate"') < adminPatch.indexOf("logAdminAction("));
  const counter = read("app/api/v1/admin/library-counter/route.ts");
  assert.equal((counter.match(/await requireStaff\("settings\.write", \{ area: "library" \}\)/g) ?? []).length, 2, "GET and PATCH are super admin only (l21 integration: + the library area, partner rule)");
});
