/**
 * contactsInput.ts — the inputs of contacts GET / POST, contacts/pick and
 * contacts/[id] PATCH. Invented numbers only.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/admin/outreach/contacts/contactsInput.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LIST_DEFAULT,
  LIST_MAX,
  optOutPatch,
  parseManualAdd,
  parseOptOut,
  parsePick,
  parseSearch,
  PICK_MAX,
  splitTotal,
} from "./contactsInput.ts";

const NOW = "2026-12-07T10:00:00.000Z";

test("search body (review M2): { filters, limit, offset } — limit 1..200 (default 50), offset ≥ 0; a malformed number falls back", () => {
  assert.deepEqual(parseSearch({ filters: { kind: "firm", x: 1 }, limit: 20, offset: 40 }), { filters: { kind: "firm" }, limit: 20, offset: 40 });
  assert.deepEqual(parseSearch({}), { filters: {}, limit: LIST_DEFAULT, offset: 0 });
  assert.deepEqual(parseSearch({ limit: -5, offset: "abc" }), { filters: {}, limit: 1, offset: 0 });
  assert.deepEqual(parseSearch({ limit: 2.5 }), { filters: {}, limit: LIST_DEFAULT, offset: 0 });
  assert.equal((parseSearch({ limit: 5000 }) as { limit: number }).limit, LIST_MAX);
  assert.equal((parseSearch({ limit: 0 }) as { limit: number }).limit, 1);
  assert.ok("error" in (parseSearch(null) as object));
  assert.ok("error" in (parseSearch([]) as object));
});

test("search and pick (review M13): filters over the cap → an error (400), never a silent {} — the list and the pick read them the same way", () => {
  const big = { cities: Array.from({ length: 2000 }, (_, i) => `مدينة رقم ${i}`) };
  assert.ok("error" in (parseSearch({ filters: big }) as object), "search");
  assert.ok("error" in (parsePick({ filters: big, limit: 10 }) as object), "pick");
  assert.ok("error" in (parseSearch({ filters: "{}" }) as object), "filters as a string");
});

test("manual add: a Saudi mobile and a name; source manual; the city resolved; nothing else from the body", () => {
  const r = parseManualAdd({ phone: "٠٥٠١٢٣٤٠٠١", name: " د. تجربة ", city: "جده", region: "riyadh", is_lawyer: true, source: "gold", extra: { a: "b" } });
  assert.ok(!("error" in r));
  if ("error" in r) return;
  assert.equal(r.phone_e164, "+966501234001");
  assert.equal(r.full_name, "د. تجربة");
  assert.equal(r.source, "manual");
  assert.equal(r.city, "جدة");
  assert.equal(r.region, "makkah");
  assert.equal(r.is_lawyer, false);
  assert.deepEqual(r.extra, {});
  assert.ok("error" in (parseManualAdd({ phone: "0112345678", name: "x" }) as object), "a landline");
  assert.ok("error" in (parseManualAdd({ phone: "0501234001" }) as object), "no name");
  assert.ok("error" in (parseManualAdd({ phone: "0501234001", name: "(غير محدد)" }) as object), "a placeholder name");
  assert.ok("error" in (parseManualAdd(null) as object));
});

test("pick: limit 1..500, random only when literally true, opted-out ALWAYS excluded", () => {
  const r = parsePick({ filters: { includeOptedOut: true, regions: ["riyadh"], junk: 1 }, limit: 100, random: true });
  assert.deepEqual(r, { filters: { regions: ["riyadh"] }, limit: 100, random: true });
  assert.deepEqual(parsePick({ limit: 1, random: "true" }), { filters: {}, limit: 1, random: false });
  assert.deepEqual(parsePick({ limit: PICK_MAX }), { filters: {}, limit: PICK_MAX, random: false });
  for (const bad of [{ limit: 0 }, { limit: PICK_MAX + 1 }, { limit: 2.5 }, { limit: "10" }, {}, null]) {
    assert.ok("error" in (parsePick(bad) as object), JSON.stringify(bad));
  }
});

test("opt-out body: optedOut boolean; note a string (trimmed, ≤ 500), null clears, absent keeps", () => {
  assert.deepEqual(parseOptOut({ optedOut: true }), { optedOut: true, note: undefined });
  assert.deepEqual(parseOptOut({ optedOut: false, note: "  طلب بالهاتف  " }), { optedOut: false, note: "طلب بالهاتف" });
  assert.deepEqual(parseOptOut({ optedOut: true, note: null }), { optedOut: true, note: null });
  assert.deepEqual(parseOptOut({ optedOut: true, note: "   " }), { optedOut: true, note: null });
  assert.equal((parseOptOut({ optedOut: true, note: "x".repeat(900) }) as { note: string }).note.length, 500);
  for (const bad of [{ optedOut: "yes" }, {}, { optedOut: true, note: 5 }, null]) {
    assert.ok("error" in (parseOptOut(bad) as object), JSON.stringify(bad));
  }
});

test("opt out: a new one is manual, now; one already out keeps his time and source", () => {
  const fresh = { opted_out_at: null, opt_out_source: null, opt_out_note: null };
  assert.deepEqual(optOutPatch(fresh, { optedOut: true, note: "طلب" }, NOW), { opted_out_at: NOW, opt_out_source: "manual", opt_out_note: "طلب" });
  const byButton = { opted_out_at: "2026-12-01T00:00:00Z", opt_out_source: "button", opt_out_note: null };
  assert.deepEqual(optOutPatch(byButton, { optedOut: true, note: undefined }, NOW), byButton);
});

test("back in: a manual opt-out comes back freely; a lawyer who stopped himself only with a written reason", () => {
  const manual = { opted_out_at: "2026-12-01T00:00:00Z", opt_out_source: "manual", opt_out_note: "x" };
  assert.deepEqual(optOutPatch(manual, { optedOut: false, note: undefined }, NOW), { opted_out_at: null, opt_out_source: null, opt_out_note: null });
  for (const source of ["button", "reply"]) {
    const self = { opted_out_at: "2026-12-01T00:00:00Z", opt_out_source: source, opt_out_note: null };
    assert.ok("error" in optOutPatch(self, { optedOut: false, note: undefined }, NOW), source);
    assert.ok("error" in optOutPatch(self, { optedOut: false, note: null }, NOW), source);
    assert.deepEqual(optOutPatch(self, { optedOut: false, note: "طلب العودة كتابةً" }, NOW), {
      opted_out_at: null,
      opt_out_source: null,
      opt_out_note: "طلب العودة كتابةً",
    });
  }
});

test("splitTotal: the window total off every row, read from the first", () => {
  assert.deepEqual(splitTotal([{ id: "a", total: 7 }, { id: "b", total: 7 }]), { rows: [{ id: "a" }, { id: "b" }], total: 7 });
  assert.deepEqual(splitTotal([{ id: "a", total: "12" }]), { rows: [{ id: "a" }], total: 12 });
  assert.deepEqual(splitTotal([]), { rows: [], total: null });
  assert.deepEqual(splitTotal(null), { rows: [], total: null });
});

test("pick (20261231_20): includeOptedOut is dropped but optedOutOnly is KEPT, so «هم فقط» picks nobody", () => {
  // outreach_search: optedOutOnly without includeOptedOut is two ANDs that no row meets.
  // Dropping optedOutOnly instead would silently pick the NOT-opted-out — a different list.
  const r = parsePick({ filters: { optedOutOnly: true, includeOptedOut: true, replied: "stop" }, limit: 5 });
  assert.deepEqual(r, { filters: { optedOutOnly: true, replied: "stop" }, limit: 5, random: false });
  const s = parsePick({ filters: { includeOptedOut: true, replied: "stop" }, limit: 5 });
  assert.deepEqual(s, { filters: { replied: "stop" }, limit: 5, random: false });
});
