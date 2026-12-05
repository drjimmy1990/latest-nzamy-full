/**
 * journalGate.test.ts — batch l26 (owner replies of 4 Dec 2026, «AI
 * Multi-Filter Gate»): Layer 1 of the journal's automatic approval, the
 * strict rules every news item from the owner's agent must pass before the
 * two model checks (journalAiReview.ts) see it. Pure: the facts (which laws,
 * articles and pictures exist, the month's other items) are passed in; the
 * server reads them (journalGateServer.ts). One case per rule, plus the
 * reason text the database stores (≤ 300 characters).
 *
 * Fixtures are synthetic: no title, body or law of the owner's journal.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/journal/journalGate.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GATE_REASON_MAX,
  JOURNAL_GATE_FLAG,
  LAYER1_REASON_AR,
  clampGateReason,
  gateTwinKey,
  hasInternalWords,
  layer1Check,
  layer1Reason,
  gateReasonAr,
  libraryTargets,
  type GateEntry,
  type Layer1Facts,
} from "./journalGate.ts";
import { GATE_ALERT_LIST_MAX, gateAlertBell, gateAlertEmail, gateAlertEmailKey } from "./journalRender.ts";

const IMG = "/journal/2026-12/news_sample_1a2b3c4d.webp";

const entry = (over: Partial<GateEntry> = {}): GateEntry => ({
  id: "e1",
  source_key: "agent-2026-12-001",
  status: "draft",
  title: "تعديل لائحة تجريبية للعمل",
  published_on: "2026-12-10",
  issuing_body: "جهة تجريبية",
  source_url: "https://example.gov.sa/news/1",
  impact_lines: ["أثر تجريبي على العقود"],
  badge: "amended",
  effective_on: "2027-01-01",
  section_code: null,
  image_path: IMG,
  library_links: [
    { label: "نظام تجريبي", url: "/laws/sample-law" },
    { label: "المادة ٣", url: "/laws/sample-law#sample-law__art-3", article: true },
  ],
  is_featured: false,
  ...over,
});

const facts = (over: Partial<Layer1Facts> = {}): Layer1Facts => ({
  today: "2026-12-20",
  laws: new Set(["sample-law", "other-law"]),
  articles: new Map([["sample-law__art-3", "sample-law"], ["other-law__art-9", "other-law"]]),
  images: new Set([IMG]),
  others: [],
  ...over,
});

const codes = (e: GateEntry, f: Layer1Facts = facts()) => {
  const r = layer1Check(e, f);
  return r.ok ? [] : r.codes;
};

test("the switch key", () => {
  assert.equal(JOURNAL_GATE_FLAG, "journal_ai_gate");
});

test("a complete, linked, pictured, dated item passes Layer 1", () => {
  assert.deepEqual(layer1Check(entry(), facts()), { ok: true });
  assert.deepEqual(codes(entry({ library_links: [] })), [], "no link at all is not a broken link");
  assert.deepEqual(codes(entry({ effective_on: null, badge: null })), []);
});

test("rule — structure: an item the admin form would refuse is held", () => {
  assert.deepEqual(codes(entry({ title: "اب" })), ["structure"]);
  assert.deepEqual(codes(entry({ section_code: "99" })), ["structure"]);
});

test("rule — every /laws/ link resolves: the law slug, and an article id of THAT law", () => {
  assert.deepEqual(codes(entry({ library_links: [{ label: "نظام", url: "/laws/no-such-law" }] })), ["links_unresolved"]);
  assert.deepEqual(codes(entry({ library_links: [{ label: "م", url: "/laws/sample-law#sample-law__art-999", article: true }] })), ["links_unresolved"]);
  assert.deepEqual(
    codes(entry({ library_links: [{ label: "م", url: "/laws/sample-law#other-law__art-9", article: true }] })),
    ["links_unresolved"],
    "an article of another law under this law's path",
  );
  assert.deepEqual(codes(entry({ library_links: [{ label: "ن", url: "/laws/sample-law/extra" }] })), ["links_unresolved"]);
  assert.deepEqual(codes(entry({ library_links: [{ label: "ن", url: "https://nezamy.sa/laws/sample-law?q=x" }] })), [], "the site's own address form");
});

test("libraryTargets: the slug and the article id, decoded, NFC", () => {
  assert.deepEqual(libraryTargets([{ label: "م", url: "/laws/sample-law#sample-law__art-3", article: true }]), [
    { slug: "sample-law", articleId: "sample-law__art-3" },
  ]);
  const nfd = "/laws/" + encodeURIComponent("نظام-أ".normalize("NFD"));
  assert.deepEqual(libraryTargets([{ label: "ن", url: nfd }]), [{ slug: "نظام-أ".normalize("NFC"), articleId: null }]);
  assert.deepEqual(libraryTargets([{ label: "ن", url: "/laws/a/b" }]), [{ slug: null, articleId: null }]);
  assert.deepEqual(libraryTargets("not links"), []);
});

test("rule — the picture is named and exists", () => {
  assert.deepEqual(codes(entry({ image_path: null })), ["image_missing"]);
  assert.deepEqual(codes(entry(), facts({ images: new Set() })), ["image_missing"]);
});

test("rule — the issuing body and the source link are present", () => {
  assert.deepEqual(codes(entry({ issuing_body: "  " })), ["issuing_body_missing"]);
  assert.deepEqual(codes(entry({ source_url: null })), ["source_url_missing"]);
});

test("rule — no internal words (the library export's audit words and the pipeline's), in any spelling", () => {
  assert.deepEqual(codes(entry({ title: "خبر تجريبي فيه فجوة تزامن" })), ["internal_words"]);
  assert.deepEqual(codes(entry({ impact_lines: ["سطر فيه فجوه تزامن"] })), ["internal_words"], "ة written ه");
  assert.deepEqual(codes(entry({ impact_lines: ["سطر فيه فَجـوة تَزامن"] })), ["internal_words"], "diacritics and tatweel");
  assert.deepEqual(codes(entry({ issuing_body: "جهة websearch" })), ["internal_words"], "lower case");
  assert.deepEqual(codes(entry({ library_links: [{ label: "تنبيه توثيقي", url: "/laws/sample-law" }] })), ["internal_words"]);
  assert.deepEqual(codes(entry({ impact_lines: ["ناتج n8n"] })), ["internal_words"]);
  assert.deepEqual(codes(entry({ impact_lines: ["task_0a1b2c3d4e"] })), ["internal_words"]);
  assert.equal(hasInternalWords("يعمل بالنظام من تاريخ نشره"), false);
  assert.equal(hasInternalWords("لائحة تنظيم الهلوسة"), false, "a word that only contains a listed one");
});

test("rule — no twin: the same title and date under another key (or typed in), this or the last month", () => {
  const twin = { id: "e2", source_key: "agent-2026-12-777", title: "تعديل  لائحة تجريبية للعمل", published_on: "2026-12-10" };
  assert.deepEqual(codes(entry(), facts({ others: [twin] })), ["duplicate"]);
  assert.deepEqual(codes(entry(), facts({ others: [{ ...twin, source_key: null }] })), ["duplicate"], "a typed-in twin");
  assert.deepEqual(codes(entry(), facts({ others: [{ ...twin, title: "تعديل لائحة تجريبية للعمل".replaceAll("ة", "ه") }] })), ["duplicate"], "normalised");
  assert.deepEqual(codes(entry(), facts({ others: [{ ...twin, id: "e1", source_key: "agent-2026-12-001" }] })), [], "itself");
  assert.deepEqual(codes(entry(), facts({ others: [{ ...twin, published_on: "2026-12-11" }] })), [], "another date");
  assert.equal(gateTwinKey("2026-12-10", "  أ  ب "), gateTwinKey("2026-12-10", "ا ب"));
});

test("rule — sane dates: not in the future, effect not before the date nor 5 years after, «سريان وشيك» needs its date", () => {
  assert.deepEqual(codes(entry({ published_on: "2026-12-21" })), ["published_in_future"]);
  assert.deepEqual(codes(entry({ published_on: "2026-12-20" })), [], "today is fine");
  assert.deepEqual(codes(entry({ effective_on: "2026-12-09" })), ["effective_before_published"]);
  assert.deepEqual(codes(entry({ effective_on: "2031-12-11" })), ["effective_too_far"]);
  assert.deepEqual(codes(entry({ effective_on: "2031-12-10" })), []);
  assert.deepEqual(codes(entry({ badge: "imminent_effect", effective_on: null })), ["imminent_without_date"]);
});

test("every failing rule is reported, in a stored reason of at most 300 characters", () => {
  const all = codes(entry({ image_path: null, issuing_body: null, source_url: null, published_on: "2026-12-25", title: "خبر n8n تجريبي" }));
  assert.deepEqual(all, ["image_missing", "issuing_body_missing", "source_url_missing", "internal_words", "published_in_future"]);
  assert.equal(layer1Reason(all), "l1:image_missing,issuing_body_missing,source_url_missing,internal_words,published_in_future");
  for (const c of Object.keys(LAYER1_REASON_AR)) assert.ok(LAYER1_REASON_AR[c as keyof typeof LAYER1_REASON_AR].length > 5, c);
  assert.equal(clampGateReason("x".repeat(500)).length, GATE_REASON_MAX);
  assert.equal(clampGateReason("سبب\nفي\r\nسطرين"), "سبب في سطرين");
  assert.equal(GATE_REASON_MAX, 300);
});

test("the admins' alert: plain Arabic reasons, a count, the journal page — never the model's words or a pipeline word", () => {
  assert.equal(gateReasonAr("l1:image_missing,duplicate"), "صورة الخبر غير موجودة، خبر بالعنوان والتاريخ نفسيهما موجود");
  assert.equal(gateReasonAr("returned"), "أعاده مشرف إلى مسودة، فلا يُعتمد تلقائياً");
  assert.equal(gateReasonAr("issue_locked"), "مرتبط بعدد اعتُمد أو أُرسل");
  assert.equal(gateReasonAr("ai_b:hold الجهة لا تطابق"), "لم يجتز الفحص الآلي للصياغة والإسناد");
  assert.equal(gateReasonAr("ai_model_missing"), "تعذّر الفحص الآلي هذه المرة");
  assert.equal(gateReasonAr("ai_a:error timeout"), "تعذّر الفحص الآلي هذه المرة");
  const held = Array.from({ length: 12 }, (_, i) => ({ title: `خبر تجريبي ${i + 1}`, reasonAr: gateReasonAr("ai_a:hold سبب داخلي من النموذج") }));
  const m = gateAlertEmail({ held, errored: 2, adminHref: "https://nezamy.sa/dashboard/admin/journal" });
  for (const part of [m.text, m.html]) {
    assert.ok(part.includes("١٢ خبراً"));
    assert.ok(part.includes("https://nezamy.sa/dashboard/admin/journal"));
    assert.ok(part.includes("خبر تجريبي ١".replace("١", "1")));
    assert.equal(part.includes("خبر تجريبي 11"), false, `at most ${GATE_ALERT_LIST_MAX} named`);
    assert.equal(part.includes("سبب داخلي من النموذج"), false, "the model's own words stay in the database");
    for (const leak of ["n8n", "cron", "Gemini", "يدوياً", "ai_"]) assert.equal(part.includes(leak), false, leak);
  }
  assert.ok(m.text.includes("تعذّر"), "errored checks are named apart");
  assert.equal(gateAlertEmailKey("2026-12-05T10:00:00.000Z", "u1"), "journal-gate:2026-12-05T10:00:00.000Z:u1");
  assert.ok(gateAlertBell(3).title.includes("٣ أخبار"));
});

// ── the sweep, pinned in the source (server-only module) ────────────────────


const serverSrc = () => readFileSync(join(import.meta.dirname, "journalGateServer.ts"), "utf8");

// l26 final review (F6): with a model unset, or one model named twice, the
// sweep used to HOLD every pending item it read («ai_model_missing»), and the
// sweep never re-checks a hold. Now it reads and writes nothing: the items stay
// pending (never auto-approved) and are checked once both models are set.
test("the sweep: a missing or identical journal model → not_configured, before any read or write", () => {
  const src = serverSrc();
  const fn = src.slice(src.indexOf("export async function runJournalGateSweep("));
  const check = fn.indexOf("journalModelsConfigured(modelA, modelB)");
  assert.ok(check > 0, "the sweep asks the shared helper");
  const early = fn.indexOf('return { state: "not_configured", reason: models.reason };');
  assert.ok(early > check, "and returns a state of its own");
  for (const later of ["createServiceClient()", '.from("journal_entries")', "auto_checked_at: nowIso", "dualJournalAiReview({"]) {
    assert.ok(fn.indexOf(later) > early, `${later} comes after the early return`);
  }
  // one console.error naming the problem and the env names — never a model name or a key
  const log = fn.slice(fn.indexOf("console.error(", check), early);
  assert.ok(log.includes("models.reason"));
  assert.ok(log.includes("GEMINI_JOURNAL_MODEL"));
  assert.doesNotMatch(log, /\$\{model[AB]\}|process\.env\.[A-Z_]*KEY/);
  assert.ok(src.includes('| { state: "not_configured"; reason: "ai_model_missing" | "ai_models_identical" }'), "the cron JSON carries it");
  // the in-function hold stays (defence in depth)
  const review = readFileSync(join(import.meta.dirname, "journalAiReview.ts"), "utf8");
  const dual = review.slice(review.indexOf("export async function dualJournalAiReview("));
  assert.ok(dual.includes("journalModelsConfigured(modelA, modelB)"));
  assert.ok(dual.includes('return { state: "held", reason: models.reason, errored: true };'));
});

test("the sweep: pending items of December 2026 on, a few per run, both layers again, then ONE guarded write", () => {
  const src = serverSrc();
  const fn = src.slice(src.indexOf("export async function runJournalGateSweep("));
  assert.ok(fn.includes('.gte("published_on", AUTO_FIRST_PERIOD)'), "November stays the operator's");
  assert.ok(fn.includes(".limit(GATE_SWEEP_MAX)"));
  assert.ok(fn.includes("layer1ForRows(db, rows, now)"), "Layer 1 again on the text as it is now");
  assert.ok(fn.includes("dualJournalAiReview({"));
  assert.ok(fn.includes('(process.env.GEMINI_JOURNAL_MODEL ?? "").trim()') && fn.includes('(process.env.GEMINI_JOURNAL_MODEL_B ?? "").trim()'));
  assert.ok(fn.includes("resolveGeminiChecksBackend(process.env)"));
  // the approval: guarded on the exact text, the gate state, no return, still a draft
  assert.ok(fn.includes('.eq("id", row.id).eq("status", "draft").eq("auto_review_state", "pending").eq("updated_at", row.updated_at).is("returned_at", null)'));
  assert.ok(fn.includes('status: "approved", approved_by: null, approved_at: nowIso, auto_review_state: "approved"'), "state and publication in ONE update");
  assert.ok(fn.includes('action: "journal_entry_approve"') && fn.includes('actorType: "system"'));
  assert.ok(fn.includes("returned.has(row.id)"), "an item an admin returned is held, never approved (q٤٢)");
  assert.ok(fn.includes('else if (lock && lock !== "draft") decision = { state: "held", reason: ISSUE_LOCKED_REASON, errored: false };'), "an item inside an approved / sent issue is held, never approved, and leaves the queue");
  assert.ok(fn.includes("GATE_SWEEP_BUDGET_MS"), "the run stops starting new checks after its time budget");
});

test("the sweep's alert: only on NEW holds, once per sweep, bell + e-mail to the super admins", () => {
  const src = serverSrc();
  const fn = src.slice(src.indexOf("export async function runJournalGateSweep("));
  assert.ok(fn.includes("if (newlyHeld.length > 0)"), "nothing held this run → no alert");
  const alert = src.slice(src.indexOf("async function alertAdmins("), src.indexOf("export async function runJournalGateSweep("));
  assert.ok(alert.includes("superAdminRecipients(db)"));
  assert.ok(alert.includes("recordNotification({"));
  assert.ok(alert.includes("await sendEmail({"));
  assert.ok(alert.includes("gateAlertEmailKey(sweepIso, r.userId)"), "one e-mail per admin per sweep");
  // an upload-time hold is alerted by the next sweep, once: it stamps auto_checked_at
  assert.ok(fn.includes('.eq("auto_review_state", "held").is("auto_checked_at", null)'));
});
