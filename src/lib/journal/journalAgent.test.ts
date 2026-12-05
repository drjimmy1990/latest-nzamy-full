/**
 * journalAgent.test.ts — batch l22: the owner's agent uploads «المجلة
 * التشريعية» news and pictures as DRAFTS; the owner approves all with one
 * press. The pure rules executed and the wiring pinned in the source.
 * Docker: supabase/tests/rls/journal_agent_l22.test.sql.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JOURNAL_MEDIA_PATH, parseEntryInput, type JournalEntryInput } from "./journal.ts";
import {
  AGENT_LIMITS,
  agentKeyConfigured,
  agentMediaFileName,
  agentMediaSitePath,
  approveUpdate,
  checkAgentKey,
  entryLocked,
  mediaPathInMonth,
  mimeForMediaKey,
  parseAgentBase,
  parseAgentEntry,
  parseAgentIssue,
  parseAgentMonth,
  planAgentEntry,
  planAgentIssue,
  planBulk,
  sniffJournalImage,
  storageKeyForMediaPath,
  storageKeyForSegments,
  twinKey,
  type ExistingEntry,
} from "./journalAgent.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

const KEY = "k".repeat(16) + "0123456789abcdef0123"; // 36 characters

// ── the key ──────────────────────────────────────────────────────────────────

test("key: missing or short env → not_configured whatever is sent (fail closed)", () => {
  assert.deepEqual(checkAgentKey(`Bearer ${KEY}`, undefined), { ok: false, code: "not_configured" });
  assert.deepEqual(checkAgentKey(`Bearer ${KEY}`, ""), { ok: false, code: "not_configured" });
  assert.deepEqual(checkAgentKey("Bearer short", "short"), { ok: false, code: "not_configured" });
  assert.deepEqual(checkAgentKey(`Bearer ${"x".repeat(31)}`, "x".repeat(31)), { ok: false, code: "not_configured" }, "31 characters is too short");
  assert.equal(agentKeyConfigured({}), false);
  assert.equal(agentKeyConfigured({ JOURNAL_AGENT_KEY: "x".repeat(31) }), false);
  assert.equal(agentKeyConfigured({ JOURNAL_AGENT_KEY: KEY }), true);
});

test("key: wrong, missing or malformed header → unauthorized; the right key → ok", () => {
  assert.deepEqual(checkAgentKey(null, KEY), { ok: false, code: "unauthorized" });
  assert.deepEqual(checkAgentKey("", KEY), { ok: false, code: "unauthorized" });
  assert.deepEqual(checkAgentKey(KEY, KEY), { ok: false, code: "unauthorized" }, "no Bearer prefix");
  assert.deepEqual(checkAgentKey(`Bearer ${KEY}x`, KEY), { ok: false, code: "unauthorized" });
  assert.deepEqual(checkAgentKey(`Bearer ${KEY.slice(0, -1)}`, KEY), { ok: false, code: "unauthorized" });
  assert.deepEqual(checkAgentKey(`Basic ${KEY}`, KEY), { ok: false, code: "unauthorized" });
  assert.deepEqual(checkAgentKey(`Bearer ${KEY}`, KEY), { ok: true });
  assert.deepEqual(checkAgentKey(`bearer ${KEY}`, ` ${KEY} `), { ok: true }, "scheme case-insensitive, env trimmed");
});

test("key: compared as SHA-256 digests with timingSafeEqual (source pin)", () => {
  const src = read("lib/journal/journalAgent.ts");
  assert.ok(src.includes("timingSafeEqual(digest(sent), digest(expected))"));
  assert.ok(!/console\.(log|error|warn)\([^)]*authorization/i.test(read("lib/journal/journalAgentServer.ts")), "the header is never logged");
});

// ── pictures ─────────────────────────────────────────────────────────────────

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);

test("sniff: webp / png / jpg from the bytes only; anything else refused", () => {
  assert.deepEqual(sniffJournalImage(PNG), { ext: "png", mime: "image/png" });
  assert.deepEqual(sniffJournalImage(JPG), { ext: "jpg", mime: "image/jpeg" });
  assert.deepEqual(sniffJournalImage(WEBP), { ext: "webp", mime: "image/webp" });
  assert.equal(sniffJournalImage(new TextEncoder().encode("GIF89a......")), null);
  assert.equal(sniffJournalImage(new TextEncoder().encode("<svg xmlns=…>")), null);
  assert.equal(sniffJournalImage(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20])), null, "RIFF but AVI");
  assert.equal(sniffJournalImage(new Uint8Array(0)), null);
  assert.equal(AGENT_LIMITS.imageMaxBytes, 2 * 1024 * 1024, "same as the PDF's MAX_BYTES and the bucket");
});

test("naming: base_<8 hex of sha256>.<ext>, deterministic, inside the database rule", () => {
  const a = agentMediaFileName("news_ip", PNG, "png");
  assert.match(a, /^news_ip_[0-9a-f]{8}\.png$/);
  assert.equal(agentMediaFileName("news_ip", PNG, "png"), a, "same bytes → same name (idempotent)");
  assert.notEqual(agentMediaFileName("news_ip", JPG, "png"), a, "other bytes → other name (cache-busting)");
  const longest = agentMediaFileName("a".repeat(AGENT_LIMITS.baseMax), PNG, "png");
  assert.ok(JOURNAL_MEDIA_PATH.test(agentMediaSitePath("2026-12", longest)), "a 71-character base still fits [a-z0-9_]{1,80}");
  assert.equal(parseAgentBase("a".repeat(AGENT_LIMITS.baseMax + 1)), null, "refused, never truncated");
  for (const bad of ["", "News", "news-ip", "_x", "a.b", "../x", "ن", null, 7]) assert.equal(parseAgentBase(bad), null, String(bad));
  assert.equal(parseAgentBase("cover_a4"), "cover_a4");
});

test("paths: month, storage key, route segments, content type", () => {
  assert.equal(parseAgentMonth("2026-12"), "2026-12");
  for (const bad of ["2026-13", "2026-1", "26-12", "2026-12-01", "", null]) assert.equal(parseAgentMonth(bad), null, String(bad));
  assert.equal(storageKeyForMediaPath("/journal/2026-12/news_ip_ab12cd34.webp"), "2026-12/news_ip_ab12cd34.webp");
  assert.equal(storageKeyForMediaPath("/journal/2026-12/../x.webp"), null);
  assert.equal(storageKeyForMediaPath("https://evil.example/journal/2026-12/x.webp"), null);
  assert.equal(storageKeyForSegments("2026-12", "news_ip_ab12cd34.png"), "2026-12/news_ip_ab12cd34.png");
  for (const [m, f] of [["2026-12", "x.gif"], ["2026-12", "X.png"], ["2026-12", "a/b.png"], ["2026-12", "..%2Fx.png"], ["issues", "x.png"], ["2026-12", "x.png.exe"]]) {
    assert.equal(storageKeyForSegments(m, f), null, `${m}/${f}`);
  }
  assert.equal(mimeForMediaKey("2026-12/x.jpg"), "image/jpeg");
  assert.equal(mimeForMediaKey("2026-12/x.svg"), null);
  assert.equal(mediaPathInMonth("/journal/2026-12/x.png", "2026-12"), true);
  assert.equal(mediaPathInMonth("/journal/2026-11/x.png", "2026-12"), false);
});

// ── entries ──────────────────────────────────────────────────────────────────

const RAW = {
  source_key: "2026-12/news_ip",
  title: "تعديل نظام العلامات التجارية",
  published_on: "2026-12-05",
  issuing_body: "مجلس الوزراء",
  source_url: "https://example.gov.sa/x",
  impact_lines: ["سطر أول", "سطر ثانٍ"],
  badge: "amended",
  effective_on: "2027-01-01",
  section_code: "05",
  image_path: "/journal/2026-12/news_ip_ab12cd34.webp",
  library_links: [{ label: "نظام العلامات", url: "https://nezamy.sa/laws/trademarks" }],
  is_featured: true,
};

function existingFrom(input: JournalEntryInput, over: Partial<ExistingEntry> = {}): ExistingEntry {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    status: "draft",
    title: input.title,
    published_on: input.published_on,
    issuing_body: input.issuing_body,
    source_url: input.source_url,
    impact_lines: input.impact_lines,
    badge: input.badge,
    effective_on: input.effective_on,
    section_code: input.section_code,
    image_path: input.image_path,
    // Postgres hands jsonb back with its own key order
    library_links: input.library_links.map((l) => Object.fromEntries(Object.entries(l).reverse())),
    is_featured: input.is_featured,
    issue_status: null,
    ...over,
  };
}

test("entry: validated exactly as the admin form (parseEntryInput) plus key, month and picture rules", () => {
  const ok = parseAgentEntry(RAW, "2026-12");
  assert.ok(ok.ok);
  const form = parseEntryInput(RAW, false);
  assert.ok(form.ok);
  assert.deepEqual(ok.value.input, form.value, "same validation, same normalisation");
  assert.equal(ok.value.input.library_links[0].url, "/laws/trademarks");

  const bad = (over: Record<string, unknown>, code: string) => {
    const r = parseAgentEntry({ ...RAW, ...over }, "2026-12");
    assert.ok(!r.ok, JSON.stringify(over));
    assert.equal(r.code, code, JSON.stringify(over));
  };
  bad({ source_key: undefined }, "bad_source_key");
  bad({ source_key: "News IP" }, "bad_source_key");
  bad({ source_key: "x".repeat(121) }, "bad_source_key");
  bad({ title: "ab" }, "invalid_field");
  bad({ badge: "hot" }, "invalid_field");
  bad({ published_on: "2026-11-30" }, "published_on_outside_month");
  bad({ published_on: "2027-01-01" }, "published_on_outside_month");
  bad({ image_path: "/journal/2026-11/news_ip.webp" }, "image_outside_month");
  bad({ image_path: "https://cdn.example/x.webp" }, "invalid_field");
  assert.ok(!parseAgentEntry([RAW], "2026-12").ok);
});

test("entry: status / approved_by / id sent by the agent are dropped, never written", () => {
  const r = parseAgentEntry({ ...RAW, status: "approved", approved_by: "x", approved_at: "2026-12-01", id: "y", created_by: "z" }, "2026-12");
  assert.ok(r.ok);
  const plan = planAgentEntry(r.value, null, false);
  assert.equal(plan.action, "insert");
  assert.equal((plan as { row: Record<string, unknown> }).row.status, "draft");
  for (const k of ["approved_by", "approved_at", "id", "created_by"]) assert.ok(!(k in (plan as { row: object }).row), k);
});

test("upsert rules: new → draft; draft → updated (stays draft) or unchanged; approved / locked issue → kept_approved", () => {
  const p = parseAgentEntry(RAW, "2026-12");
  assert.ok(p.ok);
  const entry = p.value;

  const ins = planAgentEntry(entry, null, false);
  assert.equal(ins.action, "insert");
  assert.equal((ins as { row: Record<string, unknown> }).row.source_key, "2026-12/news_ip");

  assert.deepEqual(planAgentEntry(entry, existingFrom(entry.input), false), { action: "none", result: "unchanged" }, "jsonb key order does not count as a change");

  const upd = planAgentEntry(entry, existingFrom(entry.input, { title: "عنوان قديم" }), false);
  assert.equal(upd.action, "update");
  assert.ok(!("status" in (upd as { patch: object }).patch), "an update never sets the status: a draft stays a draft");

  assert.deepEqual(planAgentEntry(entry, existingFrom(entry.input, { status: "approved", title: "قديم" }), false), { action: "none", result: "kept_approved" });
  for (const st of ["approved", "sending", "sent"]) {
    assert.deepEqual(planAgentEntry(entry, existingFrom(entry.input, { title: "قديم", issue_status: st }), false), { action: "none", result: "kept_approved" }, st);
  }
  assert.equal(planAgentEntry(entry, existingFrom(entry.input, { title: "قديم", issue_status: "draft" }), false).action, "update");
  assert.equal(entryLocked({ status: "draft", issue_status: null }), false);

  assert.deepEqual(planAgentEntry(entry, null, true), { action: "none", result: "skipped_duplicate" }, "a typed-in twin is not doubled");
  assert.equal(twinKey("2026-12-05", "  تعديل   نظام "), "2026-12-05|تعديل نظام");
});

test("the agent can never approve nor un-approve: no plan ever writes an approved status or clears an approval", () => {
  const p = parseAgentEntry(RAW, "2026-12");
  assert.ok(p.ok);
  const cases: Array<ExistingEntry | null> = [null, existingFrom(p.value.input), existingFrom(p.value.input, { title: "x" }),
    existingFrom(p.value.input, { status: "approved" }), existingFrom(p.value.input, { status: "approved", title: "x" })];
  for (const ex of cases) {
    const plan = planAgentEntry(p.value, ex, false);
    const written = plan.action === "insert" ? plan.row : plan.action === "update" ? plan.patch : {};
    assert.notEqual(written.status, "approved");
    assert.ok(!("approved_at" in written) && !("approved_by" in written));
    if (ex?.status === "approved") assert.equal(plan.action, "none", "an approved row is never written");
  }
});

// ── the month's issue ───────────────────────────────────────────────────────

test("issue: missing → draft; draft → refreshed; approved / sent → untouched; paths of the month only", () => {
  const ok = parseAgentIssue({ cover_path: "/journal/2026-12/cover_a4_ab12cd34.webp", title: "عدد ديسمبر" }, "2026-12");
  assert.ok(ok.ok);
  assert.ok(!parseAgentIssue({ cover_path: "/journal/2026-11/cover.webp" }, "2026-12").ok);
  assert.ok(!parseAgentIssue({ banner_path: "https://x/y.png" }, "2026-12").ok);
  assert.ok(!parseAgentIssue({ title: "ع" }, "2026-12").ok);
  const ins = planAgentIssue(ok.value, null, "2026-12-01", "العنوان الافتراضي");
  assert.equal(ins.action, "insert");
  assert.equal((ins as { row: Record<string, unknown> }).row.status, "draft");
  const ex = { id: "i", status: "draft", title: "عدد ديسمبر", cover_path: null, banner_path: null, social_path: null };
  assert.deepEqual(planAgentIssue(ok.value, ex, "2026-12-01", "x"), { action: "update", id: "i", patch: { cover_path: "/journal/2026-12/cover_a4_ab12cd34.webp" } });
  assert.deepEqual(planAgentIssue(ok.value, { ...ex, cover_path: "/journal/2026-12/cover_a4_ab12cd34.webp" }, "2026-12-01", "x"), { action: "none", result: "unchanged" });
  for (const st of ["approved", "sending", "sent"]) {
    assert.deepEqual(planAgentIssue(ok.value, { ...ex, status: st }, "2026-12-01", "x"), { action: "none", result: "kept_approved" }, st);
  }
});

// ── bulk ─────────────────────────────────────────────────────────────────────

test("bulk approve: every draft of the month except one in a non-draft issue; delete: drafts in no issue only", () => {
  const rows = [
    { id: "a", status: "draft", published_on: "2026-12-01", issue_id: null, issue_status: null },
    { id: "b", status: "draft", published_on: "2026-12-31", issue_id: "i1", issue_status: "draft" },
    { id: "c", status: "draft", published_on: "2026-12-10", issue_id: "i2", issue_status: "approved" },
    { id: "d", status: "draft", published_on: "2026-12-10", issue_id: "i3", issue_status: "sent" },
    { id: "e", status: "approved", published_on: "2026-12-10", issue_id: null, issue_status: null },
    { id: "f", status: "draft", published_on: "2026-11-30", issue_id: null, issue_status: null },
    { id: "g", status: "draft", published_on: "2027-01-01", issue_id: null, issue_status: null },
  ];
  assert.deepEqual(planBulk(rows, "2026-12", "approve_drafts"), { act: ["a", "b"], skipped: ["c", "d"] });
  assert.deepEqual(planBulk(rows, "2026-12", "delete_drafts"), { act: ["a"], skipped: ["b", "c", "d"] });
  assert.deepEqual(approveUpdate("u1", "2026-12-01T00:00:00Z"), { status: "approved", approved_by: "u1", approved_at: "2026-12-01T00:00:00Z" });
});

// ── wiring pinned in the source ─────────────────────────────────────────────

test("the single approve and the bulk approve write the same update and the same audit action", () => {
  const one = read("app/api/v1/admin/journal/entries/[id]/route.ts");
  assert.ok(one.includes("update = approveUpdate(gate.userId, nowIso);"));
  const bulk = read("app/api/v1/admin/journal/entries/bulk/route.ts");
  assert.ok(bulk.includes("approveUpdate(gate.userId, new Date().toISOString())"));
  assert.ok(bulk.includes('.eq("status", "draft")'));
  assert.ok(bulk.includes('action: "journal_entry_approve"') && bulk.includes('action: "journal_entry_delete"'));
  assert.equal((bulk.match(/requireStaff\("content\.delete"\)/g) ?? []).length, 1, "the POST is content.delete, like the single approve");
});

test("agent routes: the gate runs first, never a session; the picture route caches only hits", () => {
  for (const rel of ["app/api/v1/integrations/journal/media/route.ts", "app/api/v1/integrations/journal/entries/route.ts"]) {
    const src = read(rel);
    const handlers = (src.match(/export async function (GET|POST)\(/g) ?? []).length;
    const gated = (src.match(/const refused = await agentGate\(request\.headers\.get\("authorization"\)\);\r?\n\s*if \(refused\) return refused;/g) ?? []).length;
    assert.equal(gated, handlers, rel);
    assert.ok(!src.includes("createClient(") && !src.includes("auth.getUser"), `${rel}: service role only`);
  }
  const server = read("lib/journal/journalAgentServer.ts");
  const gate = server.slice(server.indexOf("export async function agentGate("));
  assert.ok(gate.indexOf('"not_configured"') < gate.indexOf("isFeatureOn(JOURNAL_AGENT_FLAG)"), "key before switch");
  const pic = read("app/journal/[month]/[file]/route.ts");
  assert.ok(pic.includes('"Cache-Control": "public, max-age=31536000, immutable"'));
  assert.ok(pic.includes('"Cache-Control": "no-store"'), "a miss is never cached");
});

test("the upload (l26): Layer 1 of the journal gate runs on the written items AFTER upsertAgentEntries, and its result goes back to the agent", () => {
  const src = read("app/api/v1/integrations/journal/entries/route.ts");
  const post = src.slice(src.indexOf("export async function POST("), src.indexOf("export async function GET("));
  const upsertAt = post.indexOf("await upsertAgentEntries(db, month, nextMonth");
  const gateAt = post.indexOf("await gateUploadedEntries(db, month, outcome.results)");
  assert.ok(upsertAt > -1 && gateAt > upsertAt, "Layer 1 after the write");
  assert.ok(post.indexOf("if (!outcome.ok) {") < gateAt, "never on a failed write");
  assert.ok(post.includes("return agentJson({ month, results: final, totals, issue, gate });"));
  assert.equal(/status:\s*"approved"/.test(post), false, "the upload never approves: approval is the sweep's");
  const server = read("lib/journal/journalGateServer.ts");
  const fn = server.slice(server.indexOf("export async function gateUploadedEntries("), server.indexOf("export async function runJournalGateSweep("));
  assert.ok(fn.includes('r.result === "inserted" || r.result === "updated" || r.result === "unchanged"'));
  assert.ok(fn.includes('.eq("status", "draft").eq("updated_at", row.updated_at)'), "the state belongs to the text that was checked");
  assert.ok(fn.includes("auto_checked_at: null"), "a new state waits for the sweep (which alerts on a hold once)");
  assert.equal(fn.includes('"approved"'), false, "Layer 1 alone never approves");
  // fix round 1: November stays the operator's — never gated at upload, so never held out of the bulk press
  assert.ok(fn.includes('if (start < AUTO_FIRST_PERIOD) return { state: "manual" };'));
  assert.ok(fn.indexOf('if (start < AUTO_FIRST_PERIOD) return { state: "manual" };') < fn.indexOf("layer1ForRows("));
  assert.ok(fn.includes("r.published_on >= AUTO_FIRST_PERIOD"));
});

test("the PDF reads disk first, then Storage fetched before the render", () => {
  const pdf = read("app/api/v1/journal/issues/[id]/pdf/route.ts");
  assert.ok(pdf.includes("mediaSrc: (path) => journalMediaDataUri(path) ?? stored.get(path) ?? null"));
  assert.ok(pdf.indexOf("await storedMediaDataUris(") < pdf.indexOf("renderIssueHtml({"));
});

test("migration 20261222_10: private bucket, 2 MB, three types, a raising self-check; _verify block present", () => {
  const sql = readFileSync(join(SRC, "..", "supabase/migrations/20261222_10_journal_agent_ingest.sql"), "utf8");
  assert.ok(sql.includes("values ('journal-media', 'journal-media', false, 2097152, array['image/webp', 'image/png', 'image/jpeg'])"));
  assert.ok(sql.includes("raise exception 'l22_journal_agent verify: the bucket journal-media is missing'"));
  assert.ok(sql.includes("set local search_path = '';"));
  const verify = readFileSync(join(SRC, "..", "supabase/migrations/_verify.sql"), "utf8");
  assert.ok(verify.includes("-- >>> verify:l22_journal_agent") && verify.includes("-- <<< verify:l22_journal_agent"));
});
