/**
 * receiptShare.test.ts — release 33, track A (owner v10, 19 Dec 2026, R30 Q19):
 * «عمولة المنصة ورسومها فقط هي إيراد للمنصة». A staff receipt says how much of it is
 * the provider's; an older receipt that does not say is never guessed.
 *
 * Run: node --test src/lib/services/receiptShare.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fakeDb, has, type FakeHandler } from "../payments/fakeDb.test-helper.ts";
import { readAllRows } from "./readAllRows.ts";
import { classifyReceiptWith, parseProviderShare, readUnclassifiedReceipts, splitReceipts, RECEIPT_SHARE_UNAVAILABLE_AR } from "./receiptShare.ts";

test("the share: zero or more, two decimals, never above the receipt, never assumed", () => {
  assert.deepEqual(parseProviderShare("0", 115_000), { ok: true, halalas: 0 });
  assert.deepEqual(parseProviderShare("٩٧٧٫٥", 115_000), { ok: true, halalas: 97_750 });
  assert.deepEqual(parseProviderShare(1150, 115_000), { ok: true, halalas: 115_000 });
  for (const bad of ["", null, undefined, " ", "-1", "1150.01", "abc", "1.234", NaN]) {
    const r = parseProviderShare(bad, 115_000);
    assert.equal(r.ok, false, String(bad));
    assert.match(r.ok ? "" : r.error, /[؀-ۿ]/);
  }
});

test("the platform's part is revenue, the provider's is not, an unclassified receipt is neither", () => {
  const s = splitReceipts([
    { amount: 1150, issued_at: "2026-12-01", provider_share: 977.5 },
    { amount: "230.10", issued_at: "2026-12-02", provider_share: "0.00" },
    { amount: 500, issued_at: "2026-12-03", provider_share: 500 },
    { amount: 800, issued_at: "2026-12-04", provider_share: null },
  ]);
  assert.deepEqual(s.platform, [{ amount: 172.5, occurredAt: "2026-12-01" }, { amount: 230.1, occurredAt: "2026-12-02" }]);
  assert.deepEqual([s.providerTotal, s.providerCount], [1477.5, 2]);
});

const db = (over: FakeHandler) => fakeDb((q) => over(q));
test("the receipts to classify are counted whatever their number; a failed read is not «none»", async () => {
  const all = Array.from({ length: 1200 }, () => ({ amount: 10.1 }));
  const many = db((q) => { const [from, to] = q.filters.find(([k]) => k === "range")?.[2] as [number, number]; return { data: all.slice(from, to + 1) }; });
  assert.deepEqual(await readUnclassifiedReceipts(many.client), { count: 1200, total: 12120 });
  assert.ok(many.log.every((q) => has(q, "is", "provider_share", null)));
  assert.equal(await readUnclassifiedReceipts(db(() => ({ error: { code: "57014" } })).client), null);
});

test("reading on page after page; the cap says the list is not whole", async () => {
  const page = async (from: number, to: number) => ({ data: Array.from({ length: to - from + 1 }, (_, i) => from + i), error: null });
  const capped = await readAllRows<number>(page, { size: 10, maxPages: 3 });
  assert.deepEqual([capped.rows?.length, capped.complete], [30, false]);
});

const receipt = { id: 7, serial: "REC-2026-00007", amount: 1150, provider_share: null as number | null };
const world = (row: typeof receipt | null, updated = true, code?: string) => db((q) => {
  if (code) return { error: { code } };
  return q.op === "update" ? { data: updated ? [{ id: 7 }] : [] } : { data: row };
});
test("classifying: one write, only over the value the person saw; what changed goes to the audit log", async () => {
  const d = world(receipt);
  const r = await classifyReceiptWith(d.client, { id: 7, providerShare: "977.50", previous: null });
  assert.equal(r.status, 200);
  assert.deepEqual(r.audit, { serial: "REC-2026-00007", before: null, after: 977.5 });
  const write = d.log.find((q) => q.op === "update");
  assert.deepEqual(write?.payload, { provider_share: 977.5 });
  assert.ok(write && has(write, "is", "provider_share", null) && has(write, "eq", "id", 7));
  // a correction names the value it replaces
  const fix = world({ ...receipt, provider_share: 900 });
  assert.equal((await classifyReceiptWith(fix.client, { id: 7, providerShare: "950", previous: 900 })).status, 200);
  assert.ok(has(fix.log.find((q) => q.op === "update")!, "eq", "provider_share", 900));
});

test("refused, nothing written: above the receipt, someone else wrote first, no such receipt, the SQL not run", async () => {
  for (const [status, d, input] of [
    [400, world(receipt), { id: 7, providerShare: "1150.01", previous: null }],
    [400, world(receipt), { id: "x", providerShare: "1", previous: null }],
    [404, world(null), { id: 7, providerShare: "1", previous: null }],
    [409, world({ ...receipt, provider_share: 5 }), { id: 7, providerShare: "1", previous: null }],
    [503, world(receipt, true, "42703"), { id: 7, providerShare: "1", previous: null }],
  ] as const) {
    const r = await classifyReceiptWith(d.client, input);
    assert.equal(r.status, status);
    assert.equal(r.audit, undefined);
    assert.equal(d.log.some((q) => q.op === "update"), false, String(status));
  }
  // the race: the other save landed between the read and the write
  assert.equal((await classifyReceiptWith(world(receipt, false).client, { id: 7, providerShare: "1", previous: null })).status, 409);
  assert.equal((await classifyReceiptWith(world(receipt, true, "42703").client, { id: 7, providerShare: "1", previous: null })).body.error, RECEIPT_SHARE_UNAVAILABLE_AR);
});

test("wiring: a new receipt must say its share; the revenue counts the platform's part; old receipts have their own line", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const route = read("../../app/api/v1/admin/receipts/route.ts");
  assert.match(route, /parseProviderShare\(body\.providerShare, /);
  assert.match(route, /provider_share: share\.halalas \/ 100/);
  assert.match(route, /export async function PATCH/);
  const panel = read("../../app/dashboard/admin/service-orders/_components/ReceiptPanel.tsx");
  assert.match(panel, /providerShare: share/);
  assert.match(panel, /<ReceiptShare /);
  const page = read("../../app/dashboard/admin/revenue/page.tsx");
  assert.match(page, /إيصالات قديمة تحتاج تصنيفاً/);
  assert.match(page, /<ReceiptShare /);
});
