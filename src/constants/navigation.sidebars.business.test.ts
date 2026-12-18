/**
 * navigation.sidebars.business.test.ts
 *
 * Pins the guard behind the owner's 26 August ruling (§3أ): a company that
 * bookmarked one of the fabricated corporate sections must not walk back into
 * it through the URL bar after the sidebar link is gone.
 *
 * The trap this file exists to catch: /dashboard/business is the parent of
 * every hidden section, so a prefix match on the dashboard root would let all
 * of them straight through and the whole change would be cosmetic.
 *
 * Run: npm run test:unit
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  CORPORATE_SIDEBAR,
  MICRO_SIDEBAR,
  VISIBLE_BUSINESS_ROUTES,
  isVisibleBusinessRoute,
  isHiddenBusinessSection,
} from './navigation.sidebars.business.ts';

let passed = 0;
const test = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { console.error(`✗ ${name}`); throw e; }
};

// ── the visible set ──────────────────────────────────────────────────────────

// The vault joined the root on 26 August (owner item ٨); «إدارة الفريق» joined
// on 2026-09-20 (WP-6 B-5/B-6) once the page stopped rendering MEMBERS — four
// invented people and a fake invite URL — and started reading and writing
// public.business_members through /api/v1/business/members. The list is pinned
// rather than merely counted so that re-opening a corporate route is always a
// deliberate edit here — every entry on it is a section a corporate account can
// reach, and the whole point of the 26 August ruling was that most of them
// could not honestly be.
// Owner decision ٣٦ (2026-10-17) added «بيانات المنشأة» and «التفويض»: the
// company data over /api/v1/business/profile and the delegation register over
// public.business_delegations (20261017_30). Owner decision ٥ (same day) made
// the five core sections live: «القضايا» (service_requests, own + business_id),
// «العقود» (contracts linked to the account), «المواعيد» (/api/v1/client/
// appointments), «التفويض» and «إدارة الفريق». All are real reads.
test('only the real company sections are linked under /dashboard/business', () => {
  assert.deepEqual(VISIBLE_BUSINESS_ROUTES, [
    '/dashboard/business',
    '/dashboard/business/documents',
    '/dashboard/business/cases',
    '/dashboard/business/contracts',
    '/dashboard/business/hearings',
    '/dashboard/business/delegations',
    '/dashboard/business/team',
    // Release 30 (track B): the company's named library seats (public.library_seats, 20270119_60).
    '/dashboard/business/library-seats',
    '/dashboard/business/company',
  ]);
});

test('the corporate sidebar links to nothing that renders fabricated data', () => {
  const hrefs = CORPORATE_SIDEBAR.flatMap((g) => g.items).map((i) => i.href);
  assert.deepEqual(hrefs, [
    '/dashboard/business',
    // Real: /dashboard/business/documents lists the account's own uploads and
    // nothing else — there is no mock row anywhere in it.
    '/dashboard/business/documents',
    // Owner decision ٥ — the five core company sections. Real since WP-6 B-5:
    // «إدارة الفريق» over public.business_members (a name the caller may not
    // read shows as «الاسم غير متاح», never an invented person).
    '/dashboard/business/cases',
    '/dashboard/business/contracts',
    '/dashboard/business/hearings',
    '/dashboard/business/delegations',
    '/dashboard/business/team',
    // Release 30 (track B): the company's named library seats — real rows, managed by the owner.
    '/dashboard/business/library-seats',
    // Owner decision ٣٦: the company data.
    '/dashboard/business/company',
    // 2026-08-27 — the shared intake (owner س٢: «الشركة تستخدم نفس النموذج»).
    // These are /dashboard/client/* on purpose; routeAccess.ts opens exactly
    // these three subtrees to a corporate account and nothing else.
    '/dashboard/client/services',
    '/dashboard/client/requests',
    '/dashboard/client/consultation',
    // Owner ١٢٣ (batch l12): the business's simple contract drafter — a real
    // tool page that is «قيد التفعيل» while the tool is switched off.
    '/ai/simple-contract',
    // Owner v9 (16 Dec 2026), rule ح١٢: the official letter, hidden the same way until it runs.
    '/ai/business-letter',
    '/notifications',
    '/blog',
    '/settings',
  ]);
});

test('the intake links do NOT re-open any /dashboard/business section', () => {
  // VISIBLE_BUSINESS_ROUTES is derived from CORPORATE_SIDEBAR, so anything
  // added to that array could in principle widen the guard. These three sit
  // under a different prefix and must be filtered out of it entirely.
  for (const href of ['/dashboard/client/services', '/dashboard/client/requests', '/dashboard/client/consultation']) {
    assert.equal(VISIBLE_BUSINESS_ROUTES.includes(href), false, href);
  }
  assert.deepEqual(VISIBLE_BUSINESS_ROUTES, [
    '/dashboard/business',
    '/dashboard/business/documents',
    '/dashboard/business/cases',
    '/dashboard/business/contracts',
    '/dashboard/business/hearings',
    '/dashboard/business/delegations',
    '/dashboard/business/team',
    // Release 30 (track B): the company's named library seats (public.library_seats, 20270119_60).
    '/dashboard/business/library-seats',
    '/dashboard/business/company',
  ]);
});

test('the vault and its sub-pages are reachable, its look-alikes are not', () => {
  assert.equal(isVisibleBusinessRoute('/dashboard/business/documents'), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/documents/42'), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/documents?tab=all'), true);
  // A route that merely starts with the same letters is a different section.
  assert.equal(isVisibleBusinessRoute('/dashboard/business/documentsX'), false);
});

// ── what the guard admits ────────────────────────────────────────────────────

test('the overview itself is reachable', () => {
  assert.equal(isVisibleBusinessRoute('/dashboard/business'), true);
});

// WP-6 B-6. The team page moved OUT of the hidden list below — deliberately,
// and only because it now has a real roster behind it. Every other section
// listed there is still fabricated or still has no backend.
test('the real team page is reachable and its look-alikes are not', () => {
  assert.equal(isVisibleBusinessRoute('/dashboard/business/team'), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/team?q=a'), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/teams'), false);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/team-legacy'), false);
});

test('a trailing slash, a query and a hash do not change the answer', () => {
  assert.equal(isVisibleBusinessRoute('/dashboard/business/'), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business?mode=service'), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/?mode=service'), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business#top'), true);
});

// ── what the guard refuses — the whole point ─────────────────────────────────

test('every hidden section is refused, including its sub-pages', () => {
  for (const hidden of [
    '/dashboard/business/kanban',
    '/dashboard/business/departments',
    '/dashboard/business/departments/hr',
    '/dashboard/business/reports',
    '/dashboard/business/wallet',
    '/dashboard/business/employee-contracts',
    '/dashboard/business/circuits-emails',
    '/dashboard/business/health-check',
    '/dashboard/business/governance',
    '/dashboard/business/reviews',
    '/dashboard/business/reviews/new',
    '/dashboard/business/seconded-counsel',
    '/dashboard/business/marketplace',
    '/dashboard/business/requests',
    '/dashboard/business/consultations',
    '/dashboard/business/procedures-expert',
  ]) {
    assert.equal(isVisibleBusinessRoute(hidden), false, hidden);
  }
});

test('a query string does not smuggle a hidden section past the guard', () => {
  assert.equal(isVisibleBusinessRoute('/dashboard/business/kanban?mode=erp'), false);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/governance?tab=matrix'), false);
});

test('a route that merely starts with the same letters is not the root', () => {
  assert.equal(isVisibleBusinessRoute('/dashboard/business-legacy'), false);
});

// ── re-adding a link re-opens its route ──────────────────────────────────────

test('a re-added section, and only it, becomes reachable again', () => {
  const withVault = ['/dashboard/business', '/dashboard/business/vault'];
  assert.equal(isVisibleBusinessRoute('/dashboard/business/vault', withVault), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/vault/cr', withVault), true);
  assert.equal(isVisibleBusinessRoute('/dashboard/business/kanban', withVault), false);
});

// ── what the LAYOUT asks, which is a different question ──────────────────────
//
// BusinessDashboardLayout is not mounted only over /dashboard/business:
// src/app/ai/layout.tsx wraps every /ai/* page in it for any corporate
// account. It used to ask isVisibleBusinessRoute, got `false` for /ai/orders/x
// — a route that is not a business section at all — and painted the
// «هذا القسم قيد الإعداد» notice over a company's own order.
//
// Owner items ٩٩ + ١٠٠ narrowed what /ai/orders means, and the three paths
// below are kept for two different reasons rather than one:
//
//   /ai/orders/<id>  — STILL A LIVE PAGE, and the reason this test exists. It
//     is the only screen that shows a company the attachments it uploaded and
//     the file the team delivered, so the layout must render it. This is the
//     assertion that would catch the original bug coming back.
//   /ai/orders       — the duplicate list page is deleted and the bare path now
//     redirects permanently to /dashboard/client/requests (next.config.ts), so
//     the layout should never be asked about it at all. The row stays because
//     "should never be asked" is a claim about routing, and this guard is the
//     backstop for when routing is wrong: answering `true` here would put the
//     «قيد الإعداد» notice back on the redirect's way through.
test('a route outside /dashboard/business is never a hidden business section', () => {
  for (const outside of [
    '/ai/orders',
    '/ai/orders/abc-123',
    '/ai/orders/abc-123?tab=files',
    '/ai/secretary',
    '/dashboard/client/requests',
    '/dashboard/client/requests/new',
    '/dashboard/client/services',
    '/dashboard/client/consultation/new',
    '/notifications',
    '/settings',
    '/blog',
    '/',
    // Starts with the same letters, is a different route.
    '/dashboard/business-legacy',
  ]) {
    assert.equal(
      isHiddenBusinessSection(outside),
      false,
      `${outside} is not a business section — the layout must render it, not refuse it`,
    );
  }
});

test('every hidden business section is still refused', () => {
  for (const hidden of [
    '/dashboard/business/kanban',
    '/dashboard/business/wallet',
    '/dashboard/business/reports',
    '/dashboard/business/reviews/new',
    '/dashboard/business/health-check?tab=files',
  ]) {
    assert.equal(isHiddenBusinessSection(hidden), true, hidden);
  }
});

test('the three visible business routes are not refused', () => {
  for (const visible of [
    '/dashboard/business',
    '/dashboard/business/',
    '/dashboard/business?mode=service',
    '/dashboard/business/documents',
    '/dashboard/business/documents/42',
    // WP-6 B-6 — a real roster, so the layout must render it rather than
    // answering «هذا القسم قيد الإعداد» over the company's own members.
    '/dashboard/business/team',
    '/dashboard/business/team?q=a',
    '/dashboard/business/library-seats',
    '/dashboard/business/company',
    '/dashboard/business/delegations',
    // Owner decision ٥ — the five core sections and their sub-pages.
    '/dashboard/business/cases',
    '/dashboard/business/cases/abc-123',
    '/dashboard/business/cases/new',
    '/dashboard/business/contracts',
    '/dashboard/business/hearings',
  ]) {
    assert.equal(isHiddenBusinessSection(visible), false, visible);
  }
});

// ── l26 Task 9 (owner B7): «شركة», not «منشأة», on the company's screens ─────
// «منشأة» is the micro business's word (منشأة صغيرة). The owner saw it in the
// company dashboard's headings and sidebar. UI strings and user-facing API
// messages only — comments, DB values and keys are not copy. One exclusion:
// AddCaseModal's serviceTitleAr is stored on the request row (a DB value).

const SRC_DIR = join(process.cwd(), 'src');
const srcText = (rel: string) => readFileSync(join(SRC_DIR, rel), 'utf8').replace(/\r\n/g, '\n');
/** Comments blanked: block, JSX block, whole-line and trailing `//` (not `://`). */
const uiCode = (s: string) =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[\s;,{}()])\/\/.*$/gm, '$1');

function filesUnder(rel: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(SRC_DIR, rel))) {
    const r = `${rel}/${name}`;
    if (statSync(join(SRC_DIR, r)).isDirectory()) out.push(...filesUnder(r));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(r);
  }
  return out;
}

const KEPT_MUNSHAA = new Set(['app/dashboard/business/_components/AddCaseModal.tsx:serviceTitleAr: "طلب قانوني من حساب منشأة",']);

test('l26: no «منشأة» in the company dashboard, its API messages or its own components (micro untouched)', () => {
  const files = [
    ...filesUnder('app/dashboard/business'),
    ...filesUnder('app/api/v1/business'),
    'components/dashboard/business/BusinessProfileReadinessPanel.tsx',
    'app/settings/components/tabs/DelegationTab.tsx',
    'lib/auth/businessDelegations.ts',
    'lib/services/businessOverview.ts',
  ];
  assert.ok(files.length >= 40, `the scan found ${files.length} files — it is broken`);
  const hits: string[] = [];
  for (const f of files) {
    for (const line of uiCode(srcText(f)).split('\n')) {
      if (!/منشأ/.test(line)) continue;
      if (KEPT_MUNSHAA.has(`${f}:${line.trim()}`)) continue;
      hits.push(`${f}: ${line.trim()}`);
    }
  }
  assert.deepEqual(hits, []);
  // the exclusion is still there (a DB value, not copy)
  assert.ok(srcText('app/dashboard/business/_components/AddCaseModal.tsx').includes('serviceTitleAr: "طلب قانوني من حساب منشأة",'));
  // the business labels of the entity route guard
  const access = uiCode(srcText('constants/entityRouteAccess.ts'));
  for (const line of access.split('\n').filter((l) => l.includes('/dashboard/business'))) assert.doesNotMatch(line, /منشأ/, line);
  // micro keeps its word
  assert.ok(MICRO_SIDEBAR.length > 0);
  assert.match(srcText('constants/navigation.types.ts'), /micro:\s*\{ ar: "منشأة"/);
});

test('l26: the corporate sidebar says «شركة»: the vault, the group title, the company data', () => {
  const labels = CORPORATE_SIDEBAR.flatMap((g) => [g.title ?? '', ...g.items.map((i) => i.label)]);
  for (const l of labels) assert.doesNotMatch(l, /منشأ/, l);
  assert.ok(labels.includes('خزنة وثائق الشركة'));
  assert.ok(labels.includes('إدارة الشركة'));
  assert.ok(labels.includes('بيانات الشركة'));
});

test('l26: the corporate copy outside /dashboard/business says «شركة» too (onboarding bar, /ai/corp)', () => {
  const banner = uiCode(srcText('components/OnboardingBanner.tsx'));
  const business = banner.slice(banner.indexOf('business: {'), banner.indexOf('government: {'));
  assert.ok(business.includes('/dashboard/client/services'), 'the business block was found');
  assert.doesNotMatch(business, /منشأ/);
  assert.match(banner.slice(banner.indexOf('micro: {')), /لمنشأتك/, 'micro keeps its word');
  // corporate-only (routeAccess: /ai/corp → corporate). «ملف المنشأة» in قوى is Qiwa's own term.
  const corp = uiCode(srcText('app/ai/corp/compliance-monitor/page.tsx'));
  assert.doesNotMatch(corp, /منشأتك/);
});

// ── l26 Task 9 (owner B7): an admin session has no company ─────────────────
// /dashboard/business/delegations 404, /team 403 and /company 404 were the
// admin's own account asking for «its» company. The three pages now say so
// and ask nothing; a real company member still reads the server.

test('l26: delegations, team and company show the admin «no company» notice and fetch nothing for an admin', () => {
  const notice = srcText('components/dashboard/business/BusinessAdminNoCompanyNotice.tsx');
  assert.match(notice, /لا توجد شركة مرتبطة بحساب الإدارة/);
  assert.match(notice, /href="\/dashboard\/admin\/users"/);
  assert.doesNotMatch(notice, /text-gray-(50|100|200)\b/);
  for (const page of ['delegations', 'team', 'company']) {
    const s = uiCode(srcText(`app/dashboard/business/${page}/page.tsx`));
    assert.match(s, /import \{ BusinessAdminNoCompanyNotice \} from "@\/components\/dashboard\/business\/BusinessAdminNoCompanyNotice";/, page);
    assert.match(s, /const isAdmin = !userLoading && userType === "admin";/, page);
    assert.match(s, /<BusinessAdminNoCompanyNotice \/>/, page);
  }
  // no request for an admin: the loaders wait for the account type and skip the admin
  assert.match(uiCode(srcText('app/dashboard/business/team/page.tsx')), /if \(userLoading \|\| isAdmin\) return;\s*loadMembers\(\);/);
  assert.match(uiCode(srcText('app/dashboard/business/delegations/page.tsx')), /if \(userLoading \|\| isAdmin\) return;\s*void load\(\);/);
  assert.match(uiCode(srcText('app/dashboard/business/company/page.tsx')), /isAdmin \? \(?\s*<BusinessAdminNoCompanyNotice \/>\s*\)? : \(?\s*<EntitySettingsTab endpoint="\/api\/v1\/business\/profile"/);
});

test('l26: the company form reads a 404 as «no company», by status — not as a failed read', () => {
  const tab = uiCode(srcText('app/settings/components/tabs/EntitySettingsTab.tsx'));
  assert.match(tab, /res\.status === 404/);
  assert.match(tab, /businessProfileScope: "none"/);
  // the honest empty panel the scope "none" already had
  assert.match(tab, /لا توجد شركة مرتبطة بهذا الحساب/);
  // owner B7: no «رفع شعار الكيان غير متاح بعد» note
  assert.doesNotMatch(tab, /رفع شعار الكيان غير متاح/);
});

// ── l26 Task 9 (owner B7): the appointments page is never a blank page ─────

test('l26: business hearings — one empty state with «اطلب خدمة جديدة» → /dashboard/client/services when both lists are empty', () => {
  const s = uiCode(srcText('app/dashboard/business/hearings/page.tsx'));
  assert.match(s, /import EmptyState from "@\/components\/ui\/EmptyState";/);
  assert.match(s, /load\.hearings\.length === 0 && load\.consultations\.length === 0 \?/);
  assert.match(s, /<EmptyState[\s\S]*?action=\{\{ label: "اطلب خدمة جديدة", href: "\/dashboard\/client\/services" \}\}/);
  assert.ok(existsSync(join(SRC_DIR, 'app/dashboard/client/services/page.tsx')));
});

console.log(`✓ ${passed} tests passed`);
