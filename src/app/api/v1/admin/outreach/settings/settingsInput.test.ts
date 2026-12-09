/**
 * settingsInput.ts — the body of PUT /api/v1/admin/outreach/settings.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/admin/outreach/settings/settingsInput.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSettingsPatch, settingsClash } from "./settingsInput.ts";

const ok = (b: unknown) => {
  const r = parseSettingsPatch(b);
  assert.ok("patch" in r, JSON.stringify(r));
  return (r as { patch: Record<string, unknown> }).patch;
};
const refused = (b: unknown) => assert.ok("error" in parseSettingsPatch(b), JSON.stringify(b));

test("the page's full save passes as sent", () => {
  const body = {
    video_url: "https://example.test/video",
    brochure_url: "https://example.test/b.pdf",
    auto_reply_text: "شكراً {name}\n{video}\n{brochure}",
    stop_reply_text: "تم الإيقاف.",
    stop_keywords: ["إيقاف", "ايقاف", "stop"],
    daily_limit: 200,
    send_interval_ms: 2500,
  };
  assert.deepEqual(ok(body), body);
});

test("links: https only (with a host), ≤ 1000 chars; empty or null clears", () => {
  assert.deepEqual(ok({ video_url: "", brochure_url: null }), { video_url: null, brochure_url: null });
  assert.deepEqual(ok({ video_url: "  https://example.test/v  " }), { video_url: "https://example.test/v" });
  for (const bad of ["http://example.test", "javascript:alert(1)", "https://", "https://exa mple.test", "ftp://x.test", 5, `https://x.test/${"a".repeat(1000)}`]) {
    refused({ video_url: bad });
    refused({ brochure_url: bad });
  }
});

test("texts: the auto-reply 1..2000 chars; the stop reply ≤ 1000, empty clears", () => {
  refused({ auto_reply_text: "   " });
  refused({ auto_reply_text: "x".repeat(2001) });
  refused({ auto_reply_text: null });
  assert.deepEqual(ok({ stop_reply_text: "  " }), { stop_reply_text: null });
  refused({ stop_reply_text: "x".repeat(1001) });
  refused({ stop_reply_text: 3 });
});

test("stop keywords: strings, trimmed, de-duplicated, ≤ 50, each ≤ 100 chars", () => {
  assert.deepEqual(ok({ stop_keywords: [" إيقاف ", "إيقاف", "", "ايقاف", "stop"] }), { stop_keywords: ["إيقاف", "ايقاف", "stop"] });
  refused({ stop_keywords: "إيقاف" });
  refused({ stop_keywords: ["ok", 5] });
  refused({ stop_keywords: ["x".repeat(101)] });
  refused({ stop_keywords: Array.from({ length: 51 }, (_, i) => `k${i}`) });
});

test("review M5: «إيقاف» and «ايقاف» are always saved in the list (unioned at save)", () => {
  assert.deepEqual(ok({ stop_keywords: ["stop"] }), { stop_keywords: ["stop", "إيقاف", "ايقاف"] });
  assert.deepEqual(ok({ stop_keywords: ["ايقاف", "كفى"] }), { stop_keywords: ["ايقاف", "كفى", "إيقاف"] });
  assert.deepEqual(ok({ stop_keywords: [] }), { stop_keywords: ["إيقاف", "ايقاف"] }, "an emptied list still stops on «إيقاف»");
  assert.deepEqual(ok({ stop_keywords: ["  "] }), { stop_keywords: ["إيقاف", "ايقاف"] });
  refused({ stop_keywords: Array.from({ length: 49 }, (_, i) => `k${i}`) }); // 49 + the two = 51 > 50
  assert.equal((ok({ stop_keywords: Array.from({ length: 48 }, (_, i) => `k${i}`) }).stop_keywords as string[]).length, 50);
});

test("numbers: the daily limit 1..100000 and the interval 2000..60000 ms, whole numbers (the migration's CHECKs)", () => {
  assert.deepEqual(ok({ daily_limit: 1, send_interval_ms: 2000 }), { daily_limit: 1, send_interval_ms: 2000 });
  assert.deepEqual(ok({ daily_limit: 100000, send_interval_ms: 60000 }), { daily_limit: 100000, send_interval_ms: 60000 });
  for (const bad of [0, 100001, 2.5, "250", null]) refused({ daily_limit: bad });
  for (const bad of [999, 60001, 1500.5, "2500"]) refused({ send_interval_ms: bad });
});

test("review M10: the interval floor is 2000 ms — Zernio's 60 requests a minute are shared with the sign-up codes", () => {
  refused({ send_interval_ms: 1000 });
  refused({ send_interval_ms: 1999 });
  assert.deepEqual(ok({ send_interval_ms: 2000 }), { send_interval_ms: 2000 });
});

test("review I2 / M10: the migration seeds daily_limit 200 and floors the interval at 2000, like this file", () => {
  const sql = readFileSync(new URL("../../../../../../../supabase/migrations/20261230_10_outreach_whatsapp.sql", import.meta.url), "utf8");
  assert.match(sql, /daily_limit\s+integer not null default 200 constraint outreach_settings_daily_limit_check/);
  assert.match(sql, /send_interval_ms integer not null default 2500 constraint outreach_settings_interval_check check \(send_interval_ms between 2000 and 60000\)/);
  assert.match(sql, /v_limit := coalesce\(v_limit, 200\);/, "the claim's fallback when the settings row is unreadable");
  assert.equal(/default 250\b|coalesce\(v_limit, 250\)|between 1000 and 60000/.test(sql), false);
});

test("unknown keys are ignored; nothing known → refused; not an object → refused", () => {
  assert.deepEqual(ok({ daily_limit: 10, id: 2, updated_by: "x" }), { daily_limit: 10 });
  refused({ id: 2 });
  refused({});
  refused(null);
  refused([]);
});

test("note 4: the test numbers — any Saudi mobile spelling saved as +9665…, de-duplicated, at most 5, [] clears", () => {
  assert.deepEqual(ok({ test_phones: ["0500000901", "+966500000902", "966500000902", " ٠٥٠٠٠٠٠٩٠٣ "] }), {
    test_phones: ["+966500000901", "+966500000902", "+966500000903"],
  });
  assert.deepEqual(ok({ test_phones: [] }), { test_phones: [] });
  for (const bad of [["0112345678"], ["abc"], "0500000901", [5], Array.from({ length: 6 }, (_, i) => `05000009${10 + i}`)]) {
    const r = parseSettingsPatch({ test_phones: bad });
    assert.ok("error" in r, JSON.stringify(bad));
  }
  const err = parseSettingsPatch({ test_phones: ["0500000901", "0112345678"] });
  assert.ok("error" in err && !err.error.includes("0112345678"), "the refusal does not echo the number");
});

test("note 4: only a super admin changes the test numbers — the route refuses anyone else before the write", () => {
  const src = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
  const put = src.slice(src.indexOf("export async function PUT("));
  const guard = put.search(/"test_phones" in parsed\.patch && gate\.role !== "super_admin"/);
  assert.ok(guard > -1, "the role guard");
  assert.ok(guard < put.indexOf(".update("), "before the write");
  assert.ok(/status: 403/.test(put.slice(guard, guard + 300)));
  // safe before the migrations: no fixed column list that names a new column
  assert.ok(src.includes('.select("*")'), "reads whatever columns exist");
  assert.ok(src.includes("isMissingColumn("), "a new field before its migration → a clear 503, not a 500");
  assert.ok(/superAdmin: gate\.role === "super_admin"/.test(src), "the page learns whether to offer the edit");
});

// Owner's package 2026-12-07 §3: «كلمات/أزرار تشغيل الرد الآلي» and the
// per-campaign auto-reply (video, PDF, link, text) — migration 20270101_20.
test("trigger keywords: strings, trimmed, de-duplicated, 1..30, each ≤ 100 chars", () => {
  assert.deepEqual(ok({ trigger_keywords: [" الفيديو  والبروشور ", "الفيديو والبروشور", "", "أرسل العرض"] }).trigger_keywords, [
    "الفيديو والبروشور",
    "أرسل العرض",
  ]);
  refused({ trigger_keywords: [] });
  refused({ trigger_keywords: ["", "  "] });
  refused({ trigger_keywords: "الفيديو" });
  refused({ trigger_keywords: [1] });
  refused({ trigger_keywords: ["x".repeat(101)] });
  refused({ trigger_keywords: Array.from({ length: 31 }, (_, i) => `كلمة ${i}`) });
});

test("auto_replies: per campaign kind, https links, a PDF needs its WhatsApp name, the text ≤ 1500", () => {
  const founder = {
    video_url: "https://nezamy.sa/media/founder/founder-promo-v6-16x9-720p.mp4",
    document_url: "https://nezamy.sa/media/founder/founder-brochure.pdf",
    document_name: "  بروشور باقة المحامي المؤسس - نظامي.pdf ",
    link_url: "https://nezamy.sa/founder",
    text: "  شكراً أ. {name}.\nالتفاصيل: {link}  ",
  };
  const patch = ok({ auto_replies: { founder } });
  assert.deepEqual(patch.auto_replies, {
    founder: { ...founder, document_name: "بروشور باقة المحامي المؤسس - نظامي.pdf", text: "شكراً أ. {name}.\nالتفاصيل: {link}" },
  });
  assert.deepEqual(ok({ auto_replies: { library: { video_url: "", document_url: null, document_name: "", link_url: "", text: "" } } }).auto_replies, {
    library: { video_url: null, document_url: null, document_name: null, link_url: null, text: "" },
  }, "all empty is allowed: that kind then gets the old text reply");
  refused({ auto_replies: { founder: { ...founder, video_url: "http://nezamy.sa/v.mp4" } } });
  refused({ auto_replies: { founder: { ...founder, link_url: "javascript:alert(1)" } } });
  refused({ auto_replies: { founder: { ...founder, document_name: "" } } });
  refused({ auto_replies: { founder: { ...founder, document_name: "a/b.pdf" } } });
  refused({ auto_replies: { founder: { ...founder, text: "x".repeat(1501) } } });
  refused({ auto_replies: { other: founder } });
  refused({ auto_replies: [] });
  refused({ auto_replies: { founder: "x" } });
});

test("settingsClash: a trigger that is a stop word is refused — against the stored list when only one side is saved", () => {
  const before = { stop_keywords: ["إيقاف", "stop"], trigger_keywords: ["الفيديو والبروشور"] };
  assert.equal(settingsClash({ trigger_keywords: ["أرسل العرض"] }, before), null);
  assert.match(settingsClash({ trigger_keywords: ["أرسل العرض", "STOP"] }, before) ?? "", /«STOP»/);
  assert.match(settingsClash({ stop_keywords: ["إيقاف", "الفيديو والبروشور"] }, before) ?? "", /«الفيديو والبروشور»/, "the reverse: a new stop word equal to a stored trigger");
  assert.equal(settingsClash({ daily_limit: 100 }, before), null, "neither list saved: nothing to check");
  assert.equal(settingsClash({ trigger_keywords: ["إيقاف العروض"] }, { stop_keywords: null }) !== null, true, "the built-in stops count");
  assert.equal(settingsClash({ stop_keywords: ["stop"] }, {}), null, "no triggers stored (before 20270101_20)");
});

test("the settings route checks the clash against the stored row and merges the per-campaign replies", () => {
  const route = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
  const put = route.slice(route.indexOf("export async function PUT"));
  const clash = put.indexOf("settingsClash(parsed.patch, before");
  assert.ok(clash > 0 && clash < put.indexOf(".update("), "checked before the write");
  assert.ok(/auto_replies: \{ \.\.\.storedReplies, \.\.\.parsed\.patch\.auto_replies \}/.test(put), "one kind saved keeps the other");
});
