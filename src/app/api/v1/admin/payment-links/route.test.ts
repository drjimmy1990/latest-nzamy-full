/**
 * route.test.ts — the admin payment link routes, the page, the webhook wiring,
 * the revenue edit and the public result page (batch l20, L20-08, T-L20-08 ٤:
 * 401/403 for anyone but a super admin — and, since l21 (owner file 01 §2),
 * the executive partner partner_ops; test mode is never revenue). The
 * routes import next/server and the Supabase server client, so their gates
 * are pinned on the source (comments stripped); the gate itself is executed.
 *
 * NEGATIVE CONTROL: delete the paymentLinksRoleRefusal line from
 * [id]/cancel/route.ts → "every handler: payment_links.write, then the role
 * must be super_admin or partner_ops, before anything else" fails.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { paymentLinksRoleRefusal } from "../../../../../lib/payments/paymentLinksGate.ts";
import { staffCan } from "../../../../../lib/auth/staffRoles.ts";
import { ADMIN_PAGE_ACTION, adminPageAllowed } from "../../../../../lib/auth/adminNavAccess.ts";

const HERE = import.meta.dirname;
const SRC = join(HERE, "..", "..", "..", "..", "..");
const ROOT = join(SRC, "..");

const codeOnly = (s: string) =>
  s.split(/\r?\n/).filter((l) => { const t = l.trimStart(); return !t.startsWith("*") && !t.startsWith("/*") && !t.startsWith("//"); }).join("\n");
const read = (...p: string[]) => codeOnly(readFileSync(join(...p), "utf8"));

function handler(code: string, method: string): string {
  const start = code.indexOf(`export async function ${method}(`);
  assert.ok(start > -1, `no ${method}`);
  const next = code.indexOf("\nexport ", start + 1);
  return code.slice(start, next === -1 ? code.length : next);
}

test("the gate: super_admin and partner_ops pass; operations, auditor, no role and junk are 403", () => {
  assert.equal(paymentLinksRoleRefusal("super_admin"), null);
  assert.equal(paymentLinksRoleRefusal("partner_ops"), null);
  for (const role of ["operations", "auditor", null, undefined, "Super_Admin", "Partner_Ops", "admin", ["partner_ops"]]) {
    const r = paymentLinksRoleRefusal(role as Parameters<typeof paymentLinksRoleRefusal>[0]);
    assert.ok(r && r.status === 403 && r.body.code === "forbidden_for_role", String(role));
  }
  // payment_links.write is held by the same two roles in the matrix
  assert.equal(staffCan("super_admin", "payment_links.write"), true);
  assert.equal(staffCan("partner_ops", "payment_links.write"), true);
  assert.equal(staffCan("operations", "payment_links.write"), false);
  assert.equal(staffCan("auditor", "payment_links.write"), false);
});

test("every handler: payment_links.write, then the role must be super_admin or partner_ops, before anything else", () => {
  const files: Array<[string, string]> = [
    [join(HERE, "route.ts"), "GET"],
    [join(HERE, "route.ts"), "POST"],
    [join(HERE, "[id]", "sync", "route.ts"), "POST"],
    [join(HERE, "[id]", "cancel", "route.ts"), "POST"],
  ];
  for (const [file, method] of files) {
    const body = handler(read(file), method);
    const gateAt = body.indexOf('await requireStaff("payment_links.write")');
    const roleAt = body.indexOf("paymentLinksRoleRefusal(gate.access)");
    const firstWork = Math.min(...["createServiceClient(", "request.json(", "context.params"].map((m) => body.indexOf(m)).filter((i) => i > -1));
    assert.ok(gateAt > -1 && roleAt > gateAt && roleAt < firstWork, `${file} ${method}`);
    assert.ok(body.includes("if (!gate.ok) return gate.response;"), `${file} ${method}: 401/403 from requireStaff`);
    assert.equal(body.includes("requireAdmin("), false);
  }
});

test("the page is the super admin's and the partner's (nav + guard) and is listed in the console nav", () => {
  assert.equal(ADMIN_PAGE_ACTION["/dashboard/admin/payment-links"], "payment_links.write");
  assert.equal(adminPageAllowed("/dashboard/admin/payment-links", "partner_ops"), true);
  assert.equal(adminPageAllowed("/dashboard/admin/payment-links", "operations"), false);
  assert.equal(adminPageAllowed("/dashboard/admin/payment-links", "auditor"), false);
  assert.equal(adminPageAllowed("/dashboard/admin/payment-links", "super_admin"), true);
  const nav = readFileSync(join(SRC, "constants", "adminNavItems.ts"), "utf8");
  assert.ok(nav.includes('href: "/dashboard/admin/payment-links"'));
});

test("the list never hands out the result page's token; the create and cancel each leave an audit row", () => {
  const list = read(join(SRC, "lib", "payments", "paymentLinksCore.ts"));
  const columns = /export const LINK_COLUMNS =\s*"([^"]+)"/.exec(list);
  assert.ok(columns);
  assert.equal(columns![1].split(",").includes("public_token"), false);
  assert.match(read(join(HERE, "route.ts")), /action: result\.status === 201 \? "payment_link_created" : "payment_link_create_failed"/);
  assert.match(read(join(HERE, "[id]", "cancel", "route.ts")), /action: "payment_link_canceled"/);
});

test("the webhook route wires the link branch INSIDE handleWebhookWith (after its secret check)", () => {
  const route = read(join(SRC, "app", "api", "v1", "payments", "webhook", "route.ts"));
  const call = route.indexOf("handleWebhookWith(");
  const link = route.indexOf("paymentLink: (admin, invoiceId) => handleInvoiceEventWith(paymentLinkDeps(admin), invoiceId)");
  assert.ok(call > -1 && link > call, "paymentLink is a dependency of handleWebhookWith, not a call before it");
  const core = read(join(SRC, "lib", "payments", "webhookCore.ts"));
  assert.ok(core.indexOf("checkWebhook(body") < core.indexOf("handleEvent(admin, deps, check)"));
  const handle = core.slice(core.indexOf("async function handleEvent("));
  assert.ok(handle.indexOf("if (!check.modeMatches)") < handle.indexOf("deps.paymentLink(admin, check.invoiceId)"));
});

test("revenue counts a payment link only in LIVE mode and only while paid", () => {
  const route = read(join(SRC, "app", "api", "v1", "admin", "revenue", "route.ts"));
  const at = route.indexOf('.from("admin_payment_links")');
  assert.ok(at > -1);
  const q = route.slice(at, route.indexOf(";", at));
  assert.match(q, /\.eq\("mode", "live"\)/);
  assert.match(q, /\.eq\("status", "paid"\)/);
});

test("the public result page: token checked, no customer field printed, uncached and unindexed", () => {
  const page = read(join(SRC, "app", "payments", "link-result", "page.tsx"));
  assert.ok(page.includes("publicTokenMatches(token, row.public_token)"));
  assert.ok(page.includes('export const dynamic = "force-dynamic"'));
  assert.equal(/customer_(name|phone|email)/.test(page), false, "the page never names a customer field");
  assert.equal(/searchParams\.(id|status|message)|params\.(id|status|message)/.test(page), false, "Moyasar's appended query is never read");
  const cfg = readFileSync(join(ROOT, "next.config.ts"), "utf8");
  const block = cfg.slice(cfg.indexOf('source: "/payments/link-result"'), cfg.indexOf('source: "/payments/link-result"') + 400);
  assert.match(block, /private, no-store/);
  assert.match(block, /noindex/);
  assert.match(block, /no-referrer/);
});

test("the migration: row lock, receipt number once from the shared sequence, sessions hold nothing", () => {
  const sql = readFileSync(join(ROOT, "supabase", "migrations", "20261215_20_admin_payment_links.sql"), "utf8");
  assert.match(sql, /for update;/);
  assert.match(sql, /receipt_number = coalesce\(receipt_number, public\.next_receipt_number\(\)\)/);
  assert.match(sql, /revoke all on public\.admin_payment_links from public, anon, authenticated;/);
  assert.equal(/create policy[^;]*admin_payment_links/i.test(sql), false, "no policy: service role only");
  assert.match(sql, /set search_path = ''/);
  assert.match(sql, /raise notice 'l20_paylinks verify: OK/);
});
