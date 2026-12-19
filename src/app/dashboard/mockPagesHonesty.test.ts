/**
 * File 15 row 27 (batch l9): «حذف بيانات وهمية من اللوحات» — every page here
 * drew fixed rows as if they were the account's own. Outside demo mode each
 * now renders DashboardComingSoon, and every sidebar row to it says «قريباً».
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/mockPagesHonesty.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMING_SOON_PAGE_ROUTES } from "../../constants/navigation.deadRoutes.ts";

// l26 (owner B6): "firm/profile" left this list — the page is deleted and
// next.config sends /dashboard/firm/profile to /settings?tab=entity.
// l24 (owner ١٧, 1 Dec 2026): "provider" (the home) left this list — it is a
// real home now; see the test below.
const GATED = [
  "provider/arbitration/awards", "provider/arbitration/cases", "provider/arbitration/drafts",
  "provider/arbitration/files", "provider/arbitration/hearings", "provider/arbitration/parties",
  "provider/bailiff/requests", "provider/calendar", "provider/earnings", "provider/notary/drafts",
  "provider/notary/requests", "provider/profile", "provider/reviews",
  "government/cases", "government/compliance", "government/contracts", "government/external-counsel", "government/reports",
  "ngo/contracts", "ngo/finance", "ngo/programs", "ngo/reports",
  "micro/cases", "micro/documents",
  "firm/achievements", "firm/team/attendance", "firm/team/trainees", "firm/health-check",
  "firm/analytics", "firm/client-portal", "firm/departments", "firm/branches", "firm/of-counsel", "firm/shared-rooms",
  "admin/disputes", "admin/payouts", "admin/celebrities", "admin/celebrities/referrals", "admin/celebrities/upgrade",
];

const page = (rel: string) => readFileSync(new URL(`./${rel}/page.tsx`, import.meta.url), "utf8");

test("each page answers «قريباً» outside demo mode, before any fixed row is drawn", () => {
  for (const rel of GATED) {
    const src = page(rel);
    const m = /export default function (\w+)\(\) \{\s*if \(!isDemoMode\) \{\s*return \(\s*<DashboardComingSoon/.exec(src);
    assert.ok(m, `${rel}: the default export does not open with the «قريباً» gate`);
    assert.match(src, new RegExp(`return <${m[1]}Demo />;`), rel);
    assert.match(src, /import \{[^}]*\bisDemoMode\b[^}]*\} from "@\/lib\/runtimeMode"/, rel);
  }
});

test("l24 (owner ١٧): the provider's home draws no fixed row — the sample screen is _demo.tsx, demo mode only", () => {
  const home = page("provider");
  assert.match(home, /if \(isDemoMode\) return <ProviderDashboardPageDemo \/>;/);
  assert.match(home, /import ProviderDashboardPageDemo from "\.\/_demo";/);
  assert.doesNotMatch(home, /from "\.\/_data"|MY_OFFERS|MARKET_REQUESTS|REVIEWS|UPCOMING/);
  const demo = readFileSync(new URL("./provider/_demo.tsx", import.meta.url), "utf8");
  assert.match(demo, /from "\.\/_data";/);
});

test("admin subscriptions shows no invented trend, churn or ARPU offset", () => {
  const src = page("admin/subscriptions");
  for (const s of ["+12% هذا الشهر", "+٥ هذا الأسبوع", "٦.٢%", "totalUsers - 42", "↓ تحسن"]) assert.ok(!src.includes(s), s);
});

test("owner v9 (OWN16-06): the staff's floating menu and chat open no admin page that is not built", () => {
  const unbuilt = COMING_SOON_PAGE_ROUTES.filter((r) => r.startsWith("/dashboard/admin/"));
  assert.ok(unbuilt.length >= 10);
  for (const rel of ["floatingServices.tsx", "StepAiChat.tsx"]) {
    const dir = rel === "StepAiChat.tsx" ? "wa-steps" : "constants";
    const src = readFileSync(new URL(`../../components/floating/${dir}/${rel}`, import.meta.url), "utf8");
    for (const href of unbuilt) assert.ok(!src.includes(`"${href}"`), `${rel} → ${href}`);
  }
});

test("owner v9 (OWN16-06, ح٢٢): no verification screen prints a field count as an «AI score»", () => {
  // The number was 50 plus a few points per filled field; no model read anything.
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
  for (const rel of [
    "./admin/provider-verification/page.tsx", "./admin/tabs/CommunityTab.tsx",
    "../api/v1/admin/verifications/route.ts", "../../lib/services/adminService.ts",
  ]) {
    assert.equal(/aiScore|ScoreBadge|تقييم الذكاء الاصطناعي/i.test(read(rel)), false, rel);
  }
});

test("the verification queue prints only figures counted from its requests", () => {
  assert.equal(/weeklyData|طلبات أسبوعية|معدل الموافقة|٧٨\.٤|مدعوم بتقييم AI/.test(page("admin/provider-verification")), false);
});

test("the firm roles page no longer prints the literal member counts", () => {
  assert.ok(!/\{role\.memberCount\} \{role\.memberCount > 1/.test(page("firm/team/roles")));
});
