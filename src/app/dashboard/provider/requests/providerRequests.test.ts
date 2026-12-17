/**
 * providerRequests.test.ts — owner v9 (16 Dec 2026), rule ح١٨: a provider's own
 * orders («طلباتي») and the customers' requests given to him («طلبات العملاء»)
 * are two lists, and nobody else's request is in either.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/provider/requests/providerRequests.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { providerRequestRows } from "./providerRequests.ts";
import { getSidebarByUserType } from "../../../../constants/navigation.sidebars.ts";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const rows = [
  { id: "mine", requester_user_id: ME, assigned_to: OTHER, title: "أ", status: "assigned", receiver: "ai_workspace", created_at: "2026-12-02" },
  { id: "customer", requester_user_id: OTHER, assigned_to: ME, title: "ب", status: "assigned", receiver: "provider", created_at: "2026-12-03" },
  { id: "company", requester_user_id: OTHER, assigned_to: null, business_id: "b", title: "ج", status: "assigned", receiver: "provider" },
  { id: "self", requester_user_id: ME, assigned_to: ME, title: "د", status: "draft", receiver: "provider", created_at: "2026-12-04" },
];

test("the two lists never mix, and a request that is neither his nor given to him is in none", () => {
  assert.deepEqual(providerRequestRows(rows, ME, "mine").map((r) => r.id), ["self", "mine"]);
  assert.deepEqual(providerRequestRows(rows, ME, "customers").map((r) => r.id), ["customer"]);
  assert.deepEqual(providerRequestRows(rows, "", "mine"), []);
  assert.deepEqual(providerRequestRows(rows, undefined, "customers"), []);
});

test("only an order with a page of its own links to it", () => {
  assert.equal(providerRequestRows(rows, ME, "mine").find((r) => r.id === "mine")?.href, "/ai/orders/mine");
  assert.equal(providerRequestRows(rows, ME, "mine").find((r) => r.id === "self")?.href, null);
  assert.equal(providerRequestRows(rows, ME, "customers")[0].href, null);
});

test("every provider specialty has both lists in its menu", () => {
  for (const sub of ["notary", "arbitrator", "bailiff", null]) {
    const items = getSidebarByUserType("provider", "full", sub).flatMap((g) => g.items);
    assert.equal(items.filter((i) => i.href === "/dashboard/provider/my-orders" && i.label === "طلباتي").length, 1, String(sub));
    assert.equal(items.filter((i) => i.href === "/dashboard/provider/requests" && i.label === "طلبات العملاء").length, 1, String(sub));
  }
});

test("both pages read the server and invent nothing", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.ok(read("./page.tsx").includes('<ProviderRequestsList side="customers" />'));
  assert.ok(read("../my-orders/page.tsx").includes('<ProviderRequestsList side="mine" />'));
  assert.ok(read("./ProviderRequestsList.tsx").includes("/api/v1/service-requests?"));
});
