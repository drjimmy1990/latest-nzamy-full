/**
 * marketingAccess.test.ts — owner 2026-12-08, Section 1 decision 4: a
 * «تسويق» (marketing) account opens its console page (WhatsApp campaigns)
 * only with two-step sign-in, a mobile confirmed by WhatsApp and a device
 * within the limit (one mobile + one computer). Missing any of them → a clear
 * Arabic checklist, and every admin API answers 403 marketing_requirements.
 * The other staff roles are untouched (ADMIN_MFA_ENFORCE is not switched on).
 *
 * The pure rule runs; the wiring (requireStaff, the status route, the guard)
 * is pinned on source text.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/marketingAccess.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MARKETING_HOME,
  MARKETING_REQUIREMENTS_CODE,
  marketingAccessDecision,
  marketingRequirementItem,
  marketingRequirementsErrorAr,
  type MarketingRequirement,
} from "./marketingAccess.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
/** Source without comments, so prose neither satisfies nor breaks a pin. */
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

const ALL_MET = { enrolled: true, aal: "aal2" as const, phoneGated: false, device: "ok" as const };

type Decision = ReturnType<typeof marketingAccessDecision>;
const missingOf = (d: Decision) => (!d.ok && "missing" in d ? d.missing : null);
const codeOf = (d: Decision) => (!d.ok && "code" in d ? d.code : null);

test("everything met: the marketing account passes", () => {
  assert.deepEqual(marketingAccessDecision(ALL_MET), { ok: true });
});

test("two-step sign-in is required for marketing whatever ADMIN_MFA_ENFORCE says", () => {
  const d = marketingAccessDecision({ ...ALL_MET, enrolled: false, aal: "aal1" });
  assert.equal(d.ok, false);
  assert.deepEqual(missingOf(d), ["two_factor"]);
  // enrolled but this session has not passed the code yet
  const c = marketingAccessDecision({ ...ALL_MET, enrolled: true, aal: "aal1" });
  assert.deepEqual(missingOf(c), ["two_factor_code"]);
  // no aal claim read at all: still not met
  const n = marketingAccessDecision({ ...ALL_MET, enrolled: true, aal: null });
  assert.deepEqual(missingOf(n), ["two_factor_code"]);
});

test("the phone: held while phone_otp_gate says gated; never asked when the gate says not", () => {
  const d = marketingAccessDecision({ ...ALL_MET, phoneGated: true });
  assert.deepEqual(missingOf(d), ["phone"]);
  assert.deepEqual(marketingAccessDecision({ ...ALL_MET, phoneGated: false }), { ok: true });
});

test("the device: refused by the limit → listed; every missing item listed in a fixed order", () => {
  const d = marketingAccessDecision({ ...ALL_MET, device: "refused" });
  assert.deepEqual(missingOf(d), ["device"]);
  const all = marketingAccessDecision({ enrolled: false, aal: "aal1", phoneGated: true, device: "refused" });
  assert.equal(all.ok, false);
  assert.deepEqual(missingOf(all), ["two_factor", "phone", "device"]);
  assert.equal(codeOf(all), MARKETING_REQUIREMENTS_CODE);
  assert.equal(MARKETING_REQUIREMENTS_CODE, "marketing_requirements");
});

test("an unreadable phone answer is 'unavailable' (a 503), never a pass and never a refusal", () => {
  const d = marketingAccessDecision({ ...ALL_MET, phoneGated: null });
  assert.deepEqual(d, { ok: false, unavailable: true });
});

test("each item says what to do and links to the page that does it, back to the campaigns page", () => {
  assert.equal(MARKETING_HOME, "/dashboard/admin/outreach");
  const next = encodeURIComponent(MARKETING_HOME);
  const expect: Record<MarketingRequirement, string> = {
    two_factor: `/auth/mfa?next=${next}`,
    two_factor_code: `/auth/mfa?next=${next}`,
    phone: `/verify-phone?next=${next}`,
    device: "/device-limit",
  };
  for (const [req, href] of Object.entries(expect) as Array<[MarketingRequirement, string]>) {
    const item = marketingRequirementItem(req);
    assert.equal(item.href, href, req);
    for (const s of [item.label, item.hint, item.action]) {
      assert.ok(typeof s === "string" && s.length > 3 && /[؀-ۿ]/.test(s), `${req}: Arabic copy`);
    }
  }
  assert.match(marketingRequirementItem("two_factor").label, /التحقق بخطوتين/);
  assert.match(marketingRequirementItem("phone").label, /واتساب/);
  assert.match(marketingRequirementItem("device").hint, /جهاز جوال واحد وجهاز حاسوب واحد/);
});

test("the API's Arabic error names every missing item", () => {
  const msg = marketingRequirementsErrorAr(["two_factor", "phone"]);
  assert.match(msg, /«تسويق»/);
  assert.ok(msg.includes(marketingRequirementItem("two_factor").label));
  assert.ok(msg.includes(marketingRequirementItem("phone").label));
  assert.ok(!msg.includes(marketingRequirementItem("device").label));
});

// ── the wiring (source pins) ────────────────────────────────────────────────

test("requireStaff: the marketing check runs only after the role decision allowed a marketing account", () => {
  const ac = codeOnly(read("src/lib/access-control.ts"));
  const start = ac.indexOf("export async function requireStaff(");
  const fn = ac.slice(start, ac.indexOf("\nexport ", start + 1));
  const allowedAt = fn.indexOf("if (!decision.allowed)");
  const branchAt = fn.indexOf('decision.role === "marketing"');
  assert.ok(allowedAt > -1 && branchAt > allowedAt, "the marketing branch comes after the refusal of a role that may not");
  const branch = fn.slice(branchAt);
  assert.match(branch, /marketingAccessGate\(/);
  assert.match(branch, /MARKETING_REQUIREMENTS_CODE/);
  // the other roles return exactly as before: one return of the role, no new I/O
  assert.match(fn, /return \{ ok: true, userId, role: decision\.role, access: decision\.access \};/);
  // requireAdmin hands the MFA facts on (additive), so nothing is read twice
  assert.match(ac, /mfa: \{ enrolled: [^}]*aal: [^}]*\}/);
});

test("the server half reads the phone through phone_otp_gate (one source with /verify-phone) and forces the device check", () => {
  const s = codeOnly(read("src/lib/auth/marketingAccessServer.ts"));
  assert.match(s, /phoneOtpGated\(/);
  assert.doesNotMatch(s, /phone_verified_at/);
  assert.match(s, /accountDeviceOutcome\([\s\S]{0,400}\{ force: true \}/);
  assert.match(s, /ACCOUNT_DEVICE_COOKIE/);
  assert.match(s, /marketingAccessDecision\(/);
});

test("the status route lives outside /api/v1/admin, and the guard holds the page until it is clear", () => {
  const route = "src/app/api/v1/auth/marketing-access/route.ts";
  assert.ok(existsSync(join(ROOT, route)), route);
  const r = codeOnly(read(route));
  assert.match(r, /marketingAccessGate\(/);
  assert.match(r, /readStaffRole\(/);
  const guard = codeOnly(read("src/app/dashboard/admin/AdminPageGuard.tsx"));
  assert.match(guard, /\/api\/v1\/auth\/marketing-access/);
  assert.match(guard, /staffRole === "marketing"/);
  assert.match(guard, /marketingRequirementItem\(/);
  // the children (the campaigns page and its API calls) wait for "clear"
  assert.match(guard, /marketing\.kind !== "clear"/);
});
