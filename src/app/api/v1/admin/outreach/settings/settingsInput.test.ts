/**
 * settingsInput.ts — the body of PUT /api/v1/admin/outreach/settings.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/admin/outreach/settings/settingsInput.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSettingsPatch } from "./settingsInput.ts";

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
    stop_keywords: ["إيقاف", "stop"],
    daily_limit: 250,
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

test("stop keywords: strings, trimmed, de-duplicated, 1..50, each ≤ 100 chars — never none", () => {
  assert.deepEqual(ok({ stop_keywords: [" إيقاف ", "إيقاف", "", "stop"] }), { stop_keywords: ["إيقاف", "stop"] });
  refused({ stop_keywords: [] });
  refused({ stop_keywords: ["  "] });
  refused({ stop_keywords: "إيقاف" });
  refused({ stop_keywords: ["ok", 5] });
  refused({ stop_keywords: ["x".repeat(101)] });
  refused({ stop_keywords: Array.from({ length: 51 }, (_, i) => `k${i}`) });
});

test("numbers: the daily limit 1..100000 and the interval 1000..60000 ms, whole numbers (the migration's CHECKs)", () => {
  assert.deepEqual(ok({ daily_limit: 1, send_interval_ms: 1000 }), { daily_limit: 1, send_interval_ms: 1000 });
  assert.deepEqual(ok({ daily_limit: 100000, send_interval_ms: 60000 }), { daily_limit: 100000, send_interval_ms: 60000 });
  for (const bad of [0, 100001, 2.5, "250", null]) refused({ daily_limit: bad });
  for (const bad of [999, 60001, 1500.5, "2500"]) refused({ send_interval_ms: bad });
});

test("unknown keys are ignored; nothing known → refused; not an object → refused", () => {
  assert.deepEqual(ok({ daily_limit: 10, id: 2, updated_by: "x" }), { daily_limit: 10 });
  refused({ id: 2 });
  refused({});
  refused(null);
  refused([]);
});
