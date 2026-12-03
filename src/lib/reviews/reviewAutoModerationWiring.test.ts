/**
 * reviewAutoModerationWiring.test.ts — owner replies of 1 Dec 2026 §٧
 * «س٢٦م» (batch l23 reviews): how the automatic check is wired — the
 * resubmission throttle also covers a just-published review, the alert adds
 * the published flag only when published, the route checks AFTER a
 * successful submit and before alerting, the server step binds to the stored
 * text and fails closed, the admin page hides in ONE press, the switch, and
 * source pins on 20261223_40 (the predicates that make it safe).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/reviews/reviewAutoModerationWiring.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { autoPublishedOutcome, resubmitWait } from "./platformReviews.ts";
import { REVIEW_ALERT_SITE, verifiedReviewAlertPayload } from "./reviewAlert.ts";
import { FEATURE_FLAGS, defaultFeatureFlags } from "../featureFlags/featureFlags.ts";

const SRC = join(import.meta.dirname, "..", "..");
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");
const readRoot = (rel: string) => readFileSync(join(ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");
const BODY = "المكتبة ممتازة وتوفّر الوقت في البحث اليومي";
const MIN = 60_000;

test("throttle: pending or just published within 10 minutes → wait; rejected, older or unreadable → none", () => {
  const now = Date.parse("2026-12-03T10:00:00Z");
  const at = (m: number) => new Date(now - m * MIN).toISOString();
  assert.match(resubmitWait({ status: "pending", updated_at: at(3) }, now, 10 * MIN) ?? "", /قيد المراجعة/);
  assert.match(resubmitWait({ status: "approved", updated_at: at(3) }, now, 10 * MIN) ?? "", /نُشر رأيك قبل قليل/);
  assert.equal(resubmitWait({ status: "approved", updated_at: at(11) }, now, 10 * MIN), null);
  assert.equal(resubmitWait({ status: "rejected", updated_at: at(1) }, now, 10 * MIN), null, "a refused review can be fixed at once");
  assert.equal(resubmitWait(null, now, 10 * MIN), null);
  assert.equal(resubmitWait({ status: "pending", updated_at: "x" }, now, 10 * MIN), null);
});

test("answer when published at once: 201 approved, no provider or internal word", () => {
  const o = autoPublishedOutcome();
  assert.equal(o.status, 201);
  assert.equal(o.body.status, "approved");
  assert.doesNotMatch(String(o.body.message), /gemini|google|ذكاء|آلي|n8n/i);
});

test("alert: a held review sends exactly the five file 02 keys; a published one adds status / auto_published / admin_url", () => {
  const base = { reviewId: "r1", userId: "u1", rating: 5, roleBadge: "رأي موثّق لمحامٍ مرخّص", body: BODY };
  assert.deepEqual(Object.keys(verifiedReviewAlertPayload(base)).sort(), ["excerpt", "rating", "review_id", "role_badge", "user_id"]);
  assert.deepEqual(Object.keys(verifiedReviewAlertPayload({ ...base, autoPublished: false })).sort(), ["excerpt", "rating", "review_id", "role_badge", "user_id"]);
  const pub = verifiedReviewAlertPayload({ ...base, autoPublished: true }) as Record<string, unknown>;
  assert.equal(pub.status, "approved");
  assert.equal(pub.auto_published, true);
  assert.equal(pub.admin_url, `${REVIEW_ALERT_SITE}/dashboard/admin/reviews?review=r1`);
});

test("switch: reviews_auto_moderation is a known flag, default ON, plain Arabic", () => {
  assert.equal(defaultFeatureFlags().reviews_auto_moderation, true);
  assert.doesNotMatch(FEATURE_FLAGS.reviews_auto_moderation.descriptionAr, /[A-Za-z]/);
});

test("route: the check runs only after a successful submit, before the alerts; the throttle is the shared helper", () => {
  const r = read("app/api/v1/platform-reviews/route.ts");
  const i201 = r.indexOf("if (outcome.status === 201)");
  const iCheck = r.indexOf("await autoModerateSubmittedReview(");
  assert.ok(i201 > -1 && iCheck > i201, "the check follows a 201");
  assert.ok(iCheck < r.indexOf("await notifyAdminsOfReview("));
  assert.ok(iCheck < r.indexOf("await dispatchVerifiedReviewAlert("));
  assert.ok(r.includes('if (result.status === "approved") outcome = autoPublishedOutcome();'));
  assert.ok(r.includes("resubmitWait(existing, Date.now(), RESUBMIT_WAIT_MS)"));
  assert.doesNotMatch(r, /from\("platform_reviews"\)\s*\.\s*(insert|update|upsert)/);
});

test("server step: stored text + its updated_at in one read, the switch, the key, the two definer calls, fail closed", () => {
  const s = read("lib/reviews/reviewAutoModerationServer.ts");
  assert.ok(s.includes('.select("body, display_name, status, updated_at")'), "checks the STORED text, read with its token");
  assert.ok(s.includes('if (error || !row || row.status !== "pending") return PENDING;'));
  assert.ok(s.includes("if (!sameInstant(row.updated_at, input.submittedAt)) return PENDING;"));
  assert.ok(s.includes('isFeatureOn("reviews_auto_moderation")'));
  // l24: the backend (AI Studio key or Vertex) comes from the one shared resolver
  assert.ok(s.includes("const backend = resolveGeminiChecksBackend(process.env);"));
  assert.ok(s.includes("aiConfigured: backend !== null"));
  assert.ok(s.includes("classifyReviewWithGemini({ backend, model, body, displayName })"));
  assert.doesNotMatch(s, /GRAPH_RAG_EMBEDDING_BACKEND|GEMINI_EMBEDDING_API_KEY/);
  assert.ok(s.includes('admin.rpc("platform_review_auto_approve", {'));
  assert.ok(s.includes('admin.rpc("platform_review_auto_hold", {'));
  assert.ok(s.includes('if (!rpcError && data === "approved") return { status: "approved"'), "published only on the SQL's own answer");
  assert.match(s, /catch \(err\) \{\s*console\.error\("\[review-auto\] failed:"[^\n]*\n\s*return PENDING;/);
  assert.ok(s.includes('rpc("library_monitor_notify_admins"'));
});

test("admin page: «إخفاء» on a published review is one press (no prompt); auto-published and held reasons shown; ?review= focus", () => {
  const p = read("app/dashboard/admin/reviews/page.tsx");
  assert.ok(p.includes('onClick={() => decide(r.id, "reject", r.updatedAt, HIDE_REASON_AR)}'));
  assert.ok(p.includes('if (decision === "reject" && presetReason === null) {'), "the prompt only when no reason is preset");
  assert.ok(p.includes("نُشر تلقائياً بعد الفحص الآلي"));
  assert.ok(p.includes("حُجز للمراجعة اليدوية"));
  assert.ok(p.includes('new URLSearchParams(window.location.search).get("review")'));
  assert.doesNotMatch(p, /useSearchParams\(/, "no Suspense-bound hook");
  assert.doesNotMatch(p, /text-gray-(100|200)\b/);
  assert.doesNotMatch(p, /لا يظهر أي رأي للعموم قبل نشره من هنا/, "no longer true");
  assert.doesNotMatch(p, /gemini|google/i);
});

test("lawyer form: the status comes from the answer; the text no longer promises publication only by the administration", () => {
  const f = read("components/reviews/PlatformReviewForm.tsx");
  assert.ok(f.includes('status: j?.status === "approved" ? "approved" : "pending"'));
  assert.doesNotMatch(f, /يُنشر رأيك بعد مراجعة الإدارة/);
  assert.doesNotMatch(f, /gemini|google|ذكاء اصطناعي/i);
});

test("SQL 20261223_40: auto_approve only for the pending text checked, a verified author, the switch on; hold never publishes; service role only; empty path before the verify", () => {
  const sql = readRoot("supabase/migrations/20261223_40_l23_reviews_auto_moderation.sql");
  const fn = (name: string) => {
    const start = sql.indexOf(`create or replace function public.${name}(`);
    return sql.slice(start, sql.indexOf("$fn$;", start));
  };
  const approve = fn("platform_review_auto_approve");
  assert.ok(approve.includes("where r.id = p_review and r.updated_at = p_seen_at and r.status = 'pending'"));
  assert.ok(approve.includes("lp.verification_status = 'verified'"));
  assert.ok(approve.includes("s.value -> 'reviews_auto_moderation' = 'false'::jsonb"));
  assert.ok(approve.includes("moderated_by = null") && approve.includes("moderation_source = 'auto'") && approve.includes("moderated_at = now()"));
  const hold = fn("platform_review_auto_hold");
  assert.ok(hold.includes("where r.id = p_review and r.updated_at = p_seen_at and r.status = 'pending'"));
  assert.doesNotMatch(hold, /status = 'approved'|updated_at = (now|clock)/);
  const moderate = fn("platform_review_moderate");
  assert.ok(moderate.includes("where id = p_id and updated_at = p_seen_at;"), "the l21 binding kept");
  assert.ok(moderate.includes("moderation_source = 'manual'"));
  const submit = fn("platform_review_submit");
  assert.ok(submit.includes("moderation_source = null, auto_verdict = null, auto_reason = null, auto_checked_at = null"));
  assert.ok(submit.includes("'updated_at', v_at"));
  for (const f of ["platform_review_auto_approve", "platform_review_auto_hold"]) {
    assert.match(fn(f), /security definer\s+set search_path = ''/);
  }
  assert.ok(sql.includes("execute format('grant execute on function %s to service_role', f);"));
  assert.ok(sql.indexOf("set local search_path = '';") < sql.indexOf("do $verify$"));
  assert.doesNotMatch(sql, /grant [^;]*\bto (anon|authenticated)\b/i);
});
