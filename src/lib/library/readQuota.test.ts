/**
 * readQuota.test.ts — owner note ١٣ C07 / C09, the pure half.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/library/readQuota.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LIBRARY_READ_QUOTA,
  TtlMemo,
  hasSupabaseAuthCookie,
  isLibraryAiTool,
  libraryLockMessageAr,
  libraryQuotaTarget,
  normalizeDocSegment,
  parseQuotaRow,
  scopedSearchDocKey,
  quotaRefusal,
  secondsUntil,
  type QuotaRow,
} from "./readQuota.ts";
import { AI_TOOLS } from "../ai/tools.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..", "app", "api");

test("owner item 3.2 (batch l8): daily_full_read_limit is 50 for every user (was 220 / 400)", () => {
  assert.equal(LIBRARY_READ_QUOTA.dailyDocs, 50);
  assert.equal(LIBRARY_READ_QUOTA.memberDailyDocs, 50);
  // Owner answer ٤٢٦ (2026-11-07): 50 distinct documents per hour.
  assert.equal(LIBRARY_READ_QUOTA.hourlyDocs, 50);
  assert.ok(LIBRARY_READ_QUOTA.lockAfterRefused >= 20);
});

test("libraryQuotaTarget: the four document reads are counted, by document, not by window", () => {
  assert.deepEqual(libraryQuotaTarget("GET", "/api/library/laws/labor-law"), { kind: "doc", docKey: "law:labor-law" });
  assert.deepEqual(libraryQuotaTarget("GET", "/api/library/books/b1"), { kind: "doc", docKey: "book:b1" });
  assert.deepEqual(libraryQuotaTarget("GET", "/api/library/precedents/col-9"), { kind: "doc", docKey: "precedent:col-9" });
  assert.deepEqual(libraryQuotaTarget("get", "/api/library/decrees/d-1"), { kind: "doc", docKey: "decree:d-1" });
});

test("libraryQuotaTarget: once- and twice-encoded Arabic slugs are the same document", () => {
  const once = "/api/library/laws/" + encodeURIComponent("نظام_العمل");
  const twice = "/api/library/laws/" + encodeURIComponent(encodeURIComponent("نظام_العمل"));
  const a = libraryQuotaTarget("GET", once);
  const b = libraryQuotaTarget("GET", twice);
  assert.deepEqual(a, { kind: "doc", docKey: "law:نظام_العمل" });
  assert.deepEqual(b, a);
});

test("libraryQuotaTarget: search checks the lock only; the deleted free AI routes are not targets", () => {
  assert.deepEqual(libraryQuotaTarget("POST", "/api/library/search"), { kind: "lock-only" });
  // The library AI checks the lock inside /api/v1/ai/runs (isLibraryAiTool).
  for (const p of ["/api/ai/explain-article", "/api/ai/library-chat", "/api/v1/ai/runs"]) {
    assert.equal(libraryQuotaTarget("POST", p), null, p);
  }
  // Scoped search spends its document inside the route (scopedSearchDocKey).
  assert.equal(libraryQuotaTarget("POST", "/api/library/scoped-search"), null);
});

test("libraryQuotaTarget: a percent-encoded static segment cannot dodge the count", () => {
  assert.deepEqual(libraryQuotaTarget("GET", "/api/library/law%73/x"), { kind: "doc", docKey: "law:x" });
  assert.deepEqual(libraryQuotaTarget("GET", "/api/librar%79/books/x"), { kind: "doc", docKey: "book:x" });
  assert.deepEqual(libraryQuotaTarget("POST", "/api/librar%79/search"), { kind: "lock-only" });
  // An encoded slash stays one segment, never a second path level.
  assert.equal(libraryQuotaTarget("GET", "/api/library/laws%2Fx"), null);
});

test("scopedSearchDocKey: the same document as opening it", () => {
  assert.equal(scopedSearchDocKey("law", "labor-law"), "law:labor-law");
  assert.equal(scopedSearchDocKey("collection", "col-9"), "precedent:col-9");
  assert.equal(scopedSearchDocKey("book", "  b1 "), "book:b1");
  assert.equal(scopedSearchDocKey("law", "نظام_العمل"), libraryQuotaTarget("GET", "/api/library/laws/" + encodeURIComponent("نظام_العمل"))?.kind === "doc" ? "law:نظام_العمل" : "mismatch");
  assert.equal(scopedSearchDocKey("law", "   "), null);
});

test("the scoped-search route spends the scope's document after it knows the user, failing open", () => {
  const src = fs.readFileSync(path.join(API, "library", "scoped-search", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  const user = src.indexOf("userId = user?.id ?? null;");
  const spend = src.indexOf("scopedSearchDocKey(scope.kind, scope.id)");
  const read = src.indexOf("const serverOnly = await createServiceClient();");
  assert.ok(user > 0 && spend > user && read > spend, "user → spend → read the text");
  assert.match(src, /if \(userId\) \{/);
  assert.match(src, /quotaRefusal\(await libraryReadQuotaHit\(userId, docKey\), Date\.now\(\)\)/);
});

test("isLibraryAiTool: the library's own assistant (chat and «اشرح لي») is library reading", () => {
  assert.equal(isLibraryAiTool("library-assistant"), true);
  // It is a real registry tool that goes through the library gate (spec.retrieval),
  // where runCore hands the id to the route's lock check; a rename would drop the lock.
  assert.ok(AI_TOOLS["library-assistant"]?.retrieval, "library-assistant must stay a retrieval tool");
});

test("isLibraryAiTool: no other AI tool is locked — contract tools, L9–L11 and the lawyers' library-backed tools", () => {
  for (const id of [
    "contract-drafter", // L11
    "contracts-pro", // L13
    "contract-review",
    "contract-negotiator",
    "wargaming", // L9
    "analyze-strength", // L10
    "legal-drafter",
    "sayegh-v2",
    "quick-answer",
    "assistant",
    "canvas-card",
    "legal-opinion-consult",
    "legal-opinion-letter",
    "legal-research",
    "legal-study",
    "due-diligence",
    "communicate",
    "najiz-optimizer",
    "case-brief",
    "brief-check",
  ]) {
    assert.ok(id in AI_TOOLS, `${id} is not a registry tool any more`);
    assert.equal(isLibraryAiTool(id), false, id);
  }
  const locked = Object.keys(AI_TOOLS).filter((id) => isLibraryAiTool(id));
  assert.deepEqual(locked, ["library-assistant"]);
});

test("isLibraryAiTool: only an exact string id", () => {
  for (const v of ["Library-Assistant", " library-assistant", "library-assistant ", "", "constructor", "__proto__", null, undefined, 5, {}, ["library-assistant"]]) {
    assert.equal(isLibraryAiTool(v), false, JSON.stringify(v));
  }
});

test("the free legacy library AI routes are deleted (q374 / q379: points only)", () => {
  for (const name of ["library-chat", "explain-article"]) {
    assert.equal(fs.existsSync(path.join(API, "ai", name, "route.ts")), false, `/api/ai/${name} must stay deleted`);
  }
});

test("the AI run route binds the library gate, the lock read and the created-run tally (branches: src/lib/ai/libraryRunAccess.test.ts)", () => {
  const src = fs.readFileSync(path.join(API, "v1", "ai", "runs", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /import \{ libraryRunAccess, libraryRunCreated \} from "@\/lib\/ai\/libraryRunAccess";/);
  assert.match(src, /import \{ libraryReadQuotaHit \} from "@\/lib\/library\/readQuotaServer";/);
  assert.match(src, /import \{ recordLibraryActivity \} from "@\/lib\/library\/activityMeterServer";/);
  // l9 (register 4 / 36): the gate carries the free-question opener for quick-answer's tier rule
  assert.match(src, /gate: \(toolId\) => libraryAccess\(toolId, freeOpensTier\),\n\s*lockRow: \(\) => libraryReadQuotaHit\(userId, null, \{ memoLockCheck: true \}\),/);
  assert.match(src, /return libraryRunCreated\(\(\) => recordLibraryActivity\(userId, "ai"\)\);/);
  assert.match(src, /libraryAccess: libraryAccessFor\(user\.id, async \(toolId\) => \{[\s\S]*?\n {8}\}\),\n\s*onRunCreated: libraryRunCreatedFor\(user\.id\),/);
  // Task 2 review M1: the tally is no longer inside the gate (it ran for refused and duplicate runs).
  assert.equal((src.match(/recordLibraryActivity\(/g) ?? []).length, 1);
  assert.doesNotMatch(src, /أُوقفت القراءة/);
});

test("libraryQuotaTarget: everything else is not counted (catalogue, facets, folders, writes, sub-paths)", () => {
  for (const [m, p] of [
    ["GET", "/api/library/init"],
    ["GET", "/api/library/autocomplete"],
    ["GET", "/api/library/facets"],
    ["GET", "/api/library/folders"],
    ["POST", "/api/library/laws/x"],
    ["GET", "/api/library/laws/x/y"],
    ["GET", "/api/library/laws/"],
    ["GET", "/api/library/search"],
    ["GET", "/api/v1/library/status"],
  ] as const) {
    assert.equal(libraryQuotaTarget(m, p), null, `${m} ${p}`);
  }
});

test("every document route that exists on disk is a quota target (a renamed route cannot slip out)", () => {
  for (const [dir, seg] of [["laws", "[slug]"], ["books", "[slug]"], ["precedents", "[slug]"], ["decrees", "[id]"]]) {
    const file = path.join(API, "library", dir, seg, "route.ts");
    assert.ok(fs.existsSync(file), `missing ${file}`);
    assert.match(fs.readFileSync(file, "utf8"), /export\s+async\s+function\s+GET\b/, file);
    assert.equal(libraryQuotaTarget("GET", `/api/library/${dir}/sample`)?.kind, "doc", dir);
  }
});

test("normalizeDocSegment: NFC, trimmed, capped, malformed escapes kept", () => {
  assert.equal(normalizeDocSegment("  a  "), "a");
  assert.equal(normalizeDocSegment(""), null);
  assert.equal(normalizeDocSegment("%E0%A4%A"), "%E0%A4%A");
  assert.equal(normalizeDocSegment("x".repeat(500))?.length, 200);
  const decomposed = "آ"; // ا + madda above
  assert.equal(normalizeDocSegment(decomposed), "آ"); // آ
});

test("hasSupabaseAuthCookie: the session cookie or a chunk of it; nothing else", () => {
  assert.equal(hasSupabaseAuthCookie(["sb-abc-auth-token"]), true);
  assert.equal(hasSupabaseAuthCookie(["x", "sb-auth-nezamy-auth-token.0"]), true);
  assert.equal(hasSupabaseAuthCookie(["sb-abc-auth-token-code-verifier"]), false);
  assert.equal(hasSupabaseAuthCookie(["theme", "nzamy_session"]), false);
  assert.equal(hasSupabaseAuthCookie([]), false);
});

const row = (over: Partial<Record<string, unknown>>) => [{
  status: "ok", used_today: 3, day_limit: 50, used_hour: 1, hour_limit: 120, refused_today: 0,
  lock_reference: null, locked_until: null, resets_at: "2026-10-30T21:00:00+00:00", ...over,
}];

test("parseQuotaRow: PostgREST's one-row array, or null for anything unknown (fail open)", () => {
  assert.equal(parseQuotaRow(row({}))?.usedToday, 3);
  assert.equal(parseQuotaRow(row({}))?.status, "ok");
  assert.equal(parseQuotaRow([]), null);
  assert.equal(parseQuotaRow(null), null);
  assert.equal(parseQuotaRow(row({ status: "maybe" })), null);
  assert.equal(parseQuotaRow({ message: "boom" }), null);
});

test("quotaRefusal: ok / exempt / no answer go on", () => {
  assert.equal(quotaRefusal(parseQuotaRow(row({})), 0), null);
  assert.equal(quotaRefusal(parseQuotaRow(row({ status: "exempt" })), 0), null);
  assert.equal(quotaRefusal(null, 0), null);
});

test("quotaRefusal: a lock is 423 with the reference, support page and an honest Arabic message", () => {
  const r = quotaRefusal(parseQuotaRow(row({ status: "locked", lock_reference: "SEC-0A1B2C3D4E" })) as QuotaRow, 0);
  assert.ok(r);
  assert.equal(r.status, 423);
  assert.equal(r.body.code, "library_security_lock");
  assert.equal(r.body.reference, "SEC-0A1B2C3D4E");
  assert.equal(r.body.support, "/contact");
  assert.match(r.body.error, /SEC-0A1B2C3D4E/);
  assert.match(r.body.error, /حسابك وبقية خدمات المنصة تعمل/); // not deleted, not frozen
  assert.match(r.body.error, /تواصل مع الدعم/);
  assert.equal(r.retryAfterSeconds, null);
});

test("quotaRefusal (q362): a lock with an end carries lockedUntil, and the message says it lifts by itself — no date text", () => {
  const r = quotaRefusal(parseQuotaRow(row({ status: "locked", lock_reference: "SEC-1", locked_until: "2026-11-04T10:00:00Z" })) as QuotaRow, 0);
  assert.ok(r);
  assert.equal(r.status, 423);
  assert.equal(r.body.lockedUntil, "2026-11-04T10:00:00Z");
  assert.match(r.body.error, /يُرفع الإيقاف تلقائياً/);
  assert.match(r.body.error, /SEC-1/);
  // The date is formatted on the client (LibrarySecurityLockNotice), never in this server string.
  assert.doesNotMatch(r.body.error, /2026|[٠-٩]{4}/);
});

test("quotaRefusal (q362): a lock without an end has no lockedUntil key and today's exact message", () => {
  const r = quotaRefusal(parseQuotaRow(row({ status: "locked", lock_reference: "SEC-1" })) as QuotaRow, 0);
  assert.ok(r);
  assert.equal("lockedUntil" in r.body, false);
  assert.equal(
    r.body.error,
    "أُوقفت القراءة في المكتبة القانونية لحسابك مؤقتاً لحماية محتواها (رقم المرجع: SEC-1). " +
      "حسابك وبقية خدمات المنصة تعمل كالمعتاد. " +
      "لاستعادة القراءة تواصل مع الدعم من صفحة «تواصل معنا» واذكر رقم المرجع.",
  );
  assert.equal(libraryLockMessageAr("SEC-1"), libraryLockMessageAr("SEC-1", null));
});

test("the status route passes the lock's end to the message (the notice prints the date on the client)", () => {
  const src = fs.readFileSync(path.join(API, "v1", "library", "status", "route.ts"), "utf8");
  assert.match(src, /libraryLockMessageAr\(row\.lockReference, row\.lockedUntil\)/);
});

test("quotaRefusal: the daily cap is 429 until Riyadh midnight; documents already read stay open", () => {
  const now = Date.parse("2026-10-30T20:00:00Z");
  const r = quotaRefusal(parseQuotaRow(row({ status: "over_daily", used_today: 50, day_limit: 50 })) as QuotaRow, now);
  assert.ok(r);
  assert.equal(r.status, 429);
  assert.equal(r.body.code, "library_daily_limit");
  assert.equal(r.retryAfterSeconds, 3600);
  assert.match(r.body.error, /50 وثيقة/);
  assert.match(r.body.error, /النص الكامل/);
  assert.match(r.body.error, /تبقى متاحة/);
  assert.match(r.body.error, /منتصف الليل بتوقيت الرياض/);
});

test("quotaRefusal: the hourly cap is 429 with its own message", () => {
  const r = quotaRefusal(parseQuotaRow(row({ status: "over_hourly", resets_at: null })) as QuotaRow, 0);
  assert.ok(r);
  assert.equal(r.status, 429);
  assert.equal(r.body.code, "library_hourly_limit");
  assert.equal(r.retryAfterSeconds, 3600);
});

test("secondsUntil: at least 1, 3600 when unknown", () => {
  assert.equal(secondsUntil("2026-01-01T00:00:10Z", Date.parse("2026-01-01T00:00:00Z")), 10);
  assert.equal(secondsUntil("2025-01-01T00:00:00Z", Date.parse("2026-01-01T00:00:00Z")), 1);
  assert.equal(secondsUntil("nonsense", 0), 3600);
});

test("TtlMemo: expires, and a hard cap drops the oldest", () => {
  let t = 0;
  const memo = new TtlMemo<number>(1000, 2, () => t);
  memo.set("a", 1);
  assert.equal(memo.get("a"), 1);
  t = 1000;
  assert.equal(memo.get("a"), undefined);
  memo.set("a", 1);
  memo.set("b", 2);
  memo.set("c", 3);
  assert.equal(memo.size, 2);
  assert.equal(memo.get("a"), undefined);
  assert.equal(memo.get("c"), 3);
  memo.set("d", 4, 10);
  t = 1011;
  assert.equal(memo.get("d"), undefined);
});

// ── batch l9 (register 14 item 8, 20261129_40): warning 30, weekly 150 ──────
test("register 14 item 8: the warning (30) and the 7-day cap (150) fallbacks", () => {
  assert.equal(LIBRARY_READ_QUOTA.warnDailyDocs, 30);
  assert.equal(LIBRARY_READ_QUOTA.weeklyDocs, 150);
});

test("parseQuotaRow reads the 20261129_40 columns; an older answer leaves them null", () => {
  const r = parseQuotaRow(row({ week_used: 120, week_limit: 150, warn_at: 30, week_resets_at: "2026-11-25T21:00:00+00:00" }))!;
  assert.deepEqual([r.weekUsed, r.weekLimit, r.warnAt, r.weekResetsAt], [120, 150, 30, "2026-11-25T21:00:00+00:00"]);
  const old = parseQuotaRow(row({}))!;
  assert.deepEqual([old.weekUsed, old.weekLimit, old.warnAt, old.weekResetsAt], [null, null, null, null]);
});

test("over_weekly → 429 library_weekly_limit with the 7-day limit and the window's reset", () => {
  const now = Date.parse("2026-11-20T10:00:00Z");
  const r = quotaRefusal(parseQuotaRow(row({
    status: "over_weekly", used_today: 10, day_limit: 50, week_used: 150, week_limit: 150,
    resets_at: "2026-11-21T21:00:00+00:00", week_resets_at: "2026-11-21T21:00:00+00:00",
  })) as QuotaRow, now)!;
  assert.equal(r.status, 429);
  assert.equal(r.body.code, "library_weekly_limit");
  assert.equal(r.body.limit, 150);
  assert.equal(r.body.resetsAt, "2026-11-21T21:00:00+00:00");
  assert.match(r.body.error, /الحد الأسبوعي/);
  assert.match(r.body.error, /150 وثيقة خلال آخر ٧ أيام بتوقيت الرياض/);
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(r.body.error), "no date inside the server string (cached-date trap)");
  assert.ok(r.retryAfterSeconds && r.retryAfterSeconds > 3600);
});

test("the 30 warning names the opens left before the hard cap and when it renews", async () => {
  const { libraryDailyWarningMessageAr } = await import("./readQuota.ts");
  const m = libraryDailyWarningMessageAr(30, 50);
  assert.match(m, /فتحت اليوم النص الكامل لـ30 وثيقة/);
  assert.match(m, /يبقى لك 20 قبل بلوغ الحد اليومي \(50 وثيقة\)/);
  assert.match(m, /منتصف الليل بتوقيت الرياض/);
});

test("20261129_40: the read log is service-role only, admins are counted, and the device rule never ends a platform session", () => {
  const sql = fs.readFileSync(path.resolve(HERE, "..", "..", "..", "supabase", "migrations", "20261129_40_library_read_log.sql"), "utf8")
    .replace(/--.*$/gm, "");
  assert.match(sql, /create table if not exists public\.full_text_reads/);
  assert.match(sql, /revoke all on public\.full_text_reads from public, anon, authenticated;/);
  assert.match(sql, /'over_weekly'::text/);
  assert.ok(!/if v_type = 'admin' then\s+return query select 'exempt'/.test(sql.slice(sql.indexOf("create function public.library_read_quota_hit"), sql.indexOf("create or replace function public.library_device_gate"))),
    "no admin exemption in the quota");
  assert.ok(!/delete from auth\.(sessions|refresh_tokens)/.test(sql), "no session is ended");
  assert.ok(!/'suspend'::text/.test(sql), "the third device is refused, never suspended");
});
