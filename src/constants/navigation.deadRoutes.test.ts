/**
 * navigation.deadRoutes.test.ts — owner item ١٧ (package of 1 Dec 2026, batch
 * l24): «أي شيء زي كدا يتشال». The registry every surface reads, its drift
 * against src/app, its predicates, and the old addresses the proxy redirects.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.deadRoutes.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  COMING_SOON_PAGE_ROUTES,
  DEAD_PAGE_REDIRECTS,
  DEFERRED_PAGE_ROUTES,
  LEGACY_CONSULT_PATH,
  UNFINISHED_PAGES_KEPT,
  UNFINISHED_PAGE_ROUTES,
  deadPageRedirectFor,
  hasDeadText,
  isBetaParkedHref,
  isComingSoonPage,
  isDeadHref,
  isDeadRow,
  isUnbuiltBadge,
  legacyConsultTarget,
  withoutDeadNavItems,
} from "./navigation.deadRoutes.ts";
import { REDIRECTED_TOOL_ROUTES, TERMINAL_TOOL_ROUTES } from "./betaGatedRoutes.ts";
import type { NavItem } from "./navigation.types.ts";

const ROOT = process.cwd();
const APP = path.join(ROOT, "src", "app");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

/** Every page.tsx under src/app with its route ("(group)" segments dropped). */
function pagesOnDisk(): { route: string; file: string }[] {
  const out: { route: string; file: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "page.tsx") {
        const segs = path.relative(APP, dir).split(path.sep).filter((s) => s && !/^\(.*\)$/.test(s));
        out.push({ route: "/" + segs.join("/"), file: full });
      }
    }
  };
  walk(APP);
  return out;
}

/**
 * Does this page open to the «قريباً» notice in production? It renders
 * DashboardComingSoon, or only the parked-marketplace panel (MyMarketplaceDashboard
 * without the open requests above it), and does not decide from tool-status.
 */
function rendersComingSoon(code: string): boolean {
  const notice = /<DashboardComingSoon\b/.test(code);
  const parkedMarket = /<MyMarketplaceDashboard\b/.test(code) && !/<OpenRequestsList\b/.test(code);
  return (notice || parkedMarket) && !/useToolUsable\(/.test(code);
}

function comingSoonPagesOnDisk(): string[] {
  return pagesOnDisk()
    .filter((p) => rendersComingSoon(readFileSync(p.file, "utf8")))
    .map((p) => p.route)
    .sort();
}

test("drift: COMING_SOON_PAGE_ROUTES is exactly the set of pages that open to the «قريباً» notice", () => {
  const onDisk = comingSoonPagesOnDisk();
  assert.ok(onDisk.length >= 100, `the scan found ${onDisk.length} pages — it is broken, not the registry`);
  const listed = new Set(COMING_SOON_PAGE_ROUTES);
  const missing = onDisk.filter((r) => !listed.has(r));
  assert.deepEqual(missing, [], "a page renders the «قريباً» notice but is not in COMING_SOON_PAGE_ROUTES — every menu would link it");
  const onDiskSet = new Set(onDisk);
  const stale = COMING_SOON_PAGE_ROUTES.filter((r) => !onDiskSet.has(r));
  assert.deepEqual(stale, [], "listed as «قريباً» but the page is built now (or gone) — take it out so the menus offer it again");
  assert.equal(new Set(COMING_SOON_PAGE_ROUTES).size, COMING_SOON_PAGE_ROUTES.length, "no duplicate route");
});

test("drift: the scan's own rule catches a notice page and spares a live one (detector check)", () => {
  assert.equal(rendersComingSoon('import DashboardComingSoon from "x";\nreturn <DashboardComingSoon title="t" />;'), true);
  assert.equal(rendersComingSoon("<MyMarketplaceDashboard />"), true, "the parked market panel alone");
  assert.equal(rendersComingSoon("<OpenRequestsList />\n<MyMarketplaceDashboard />"), false, "open requests first: live");
  assert.equal(rendersComingSoon('const u = useToolUsable("x");\nif (!u) return <DashboardComingSoon />;'), false, "a tool-status page is live");
  assert.equal(rendersComingSoon("// renders DashboardComingSoon in a comment only"), false);
});

test("drift: every page that opens with the unfinished-module note is either off the menus or kept on purpose", () => {
  const listed = new Set([...COMING_SOON_PAGE_ROUTES, ...Object.keys(UNFINISHED_PAGE_ROUTES), ...Object.keys(UNFINISHED_PAGES_KEPT)]);
  const withNote = pagesOnDisk()
    .filter((p) => /<UnfinishedModuleNote\b/.test(readFileSync(p.file, "utf8")))
    .map((p) => p.route);
  assert.ok(withNote.length >= 15, `the scan found ${withNote.length} pages`);
  assert.deepEqual(withNote.filter((r) => !listed.has(r)), [], "a page says «هذه الوحدة لم تكتمل بعد» but no list decides whether menus link it");
  const noteSet = new Set(withNote);
  // The volunteers' form shares the list page's note; it must still save nothing.
  const FORM_OF_A_NOTED_PAGE = new Set(["/dashboard/ngo/volunteers/new"]);
  for (const route of [...Object.keys(UNFINISHED_PAGE_ROUTES), ...Object.keys(UNFINISHED_PAGES_KEPT)]) {
    if (FORM_OF_A_NOTED_PAGE.has(route)) continue;
    assert.ok(noteSet.has(route), `${route} no longer carries the note — built? take it out of the list`);
  }
  const form = read("src/app/dashboard/ngo/volunteers/new/page.tsx");
  assert.doesNotMatch(form, /fetch\(|supabase|\.insert\(|apiFetch|createVolunteer/, "the volunteers' form saves now — take it out of UNFINISHED_PAGE_ROUTES");
  for (const [route, why] of Object.entries({ ...UNFINISHED_PAGE_ROUTES, ...UNFINISHED_PAGES_KEPT })) {
    assert.ok(existsSync(path.join(APP, ...route.split("/").filter(Boolean), "page.tsx")), `${route} has no page`);
    assert.ok(why.length > 30, `${route}: say why`);
  }
  for (const route of Object.keys(UNFINISHED_PAGE_ROUTES)) assert.equal(isDeadHref(route, "ngo"), true, route);
  assert.equal(isDeadHref("/dashboard/firm/finance", "firm"), false, "the firm's ledger page stays on the menus");
  // l26 (owner B6, س٥٧): the finance page no longer carries the note at all.
  assert.equal("/dashboard/firm/finance" in UNFINISHED_PAGES_KEPT, false, "the finance page keeps no unfinished note");
  assert.equal(withNote.includes("/dashboard/firm/finance"), false);
});

test("DEFERRED_PAGE_ROUTES: each is a real page with a written reason", () => {
  for (const [route, why] of Object.entries(DEFERRED_PAGE_ROUTES)) {
    assert.ok(existsSync(path.join(APP, ...route.split("/").filter(Boolean), "page.tsx")), `${route} has no page`);
    assert.ok(why.length > 20, `${route}: say why`);
  }
});

test("isDeadHref: registry pages, [param] patterns, query and hash ignored, never an external or anchor link", () => {
  assert.equal(isDeadHref("/dashboard/firm/tasks", "firm"), true);
  assert.equal(isDeadHref("/dashboard/firm/tasks?tab=mine#top", "firm"), true, "query and hash do not hide it");
  assert.equal(isDeadHref("/dashboard/firm/tasks/", "firm"), true, "a trailing slash does not hide it");
  assert.equal(isDeadHref("/academy/some-course", "individual"), true, "/academy/[slug]");
  assert.equal(isDeadHref("/dashboard/business/departments/42", "corporate"), true, "/dashboard/business/departments/[id]");
  assert.equal(isDeadHref("/ai/secretary", "lawyer"), true, "deferred page");
  assert.equal(isDeadHref("/ai/compare", "lawyer"), true, "terminal /ai tool");
  assert.equal(isDeadHref("/ai/consult", "individual"), true, "redirected address: no menu links it");
  assert.equal(isDeadHref("/dashboard/firm/marketplace", "firm"), false, "the firm's market page is live (open requests)");
  assert.equal(isDeadHref("/dashboard/lawyer/marketplace", "lawyer"), false);
  assert.equal(isDeadHref("/dashboard/firm/cases", "firm"), false);
  assert.equal(isDeadHref("/ai/assistant?mode=quick", "individual"), false, "a tool-status page is live");
  assert.equal(isDeadHref("/laws", null), false);
  assert.equal(isDeadHref("https://example.com/ai/compare", "lawyer"), false, "external");
  assert.equal(isDeadHref("#section", "lawyer"), false, "anchor");
  assert.equal(isDeadHref(undefined, "lawyer"), false);
  assert.equal(isComingSoonPage("/dashboard/firm/tasksXYZ"), false, "exact route, not a prefix");
});

test("isDeadHref: /ai/analyze is the lawyer's and the firm's live case brief, dead for every other account", () => {
  for (const t of ["lawyer", "firm", "admin"]) assert.equal(isDeadHref("/ai/analyze", t), false, t);
  for (const t of ["individual", "corporate", "micro", "provider", "government", "ngo", null]) assert.equal(isDeadHref("/ai/analyze", t), true, String(t));
});

test("isDeadRow: a «قريباً» / «قيد التفعيل» badge or a «غير متاح» / «غير مكتمل» text is dead; a plain row is not", () => {
  assert.equal(isUnbuiltBadge("قريباً"), true);
  assert.equal(isUnbuiltBadge(" قيد التفعيل "), true);
  assert.equal(isUnbuiltBadge("AI"), false);
  assert.equal(isUnbuiltBadge("جديد"), false);
  assert.equal(hasDeadText("الخدمة غير متاحة حالياً"), true);
  assert.equal(hasDeadText("الملف غير مكتمل"), true);
  assert.equal(hasDeadText("صياغة تقرير"), false);
  assert.equal(isDeadRow({ href: "/laws", badge: "قريباً", label: "x" }), true);
  assert.equal(isDeadRow({ href: "/laws", label: "المكتبة", sub: "غير متاح الآن" }), true);
  assert.equal(isDeadRow({ href: "/laws", label: "المكتبة القانونية", badge: "جديد" }), false);
  assert.equal(isDeadRow({ label: "دعم مباشر", sub: "يرسل نوع حسابك" }), false, "a row with no link");
});

test("withoutDeadNavItems: dead rows go recursively, an emptied heading goes, and an untouched list is returned as is", () => {
  const items: NavItem[] = [
    { label: "المكتبة", href: "/laws" },
    { label: "قائمة", href: "#", children: [{ label: "x", href: "/ai/compare" }, { label: "y", href: "/dashboard/firm/tasks" }] },
    { label: "قائمة ٢", href: "#", children: [{ label: "z", href: "/ai/assistant?mode=quick" }, { label: "w", href: "/laws", badge: "قريباً" }] },
  ] as NavItem[];
  const out = withoutDeadNavItems(items, "lawyer");
  assert.deepEqual(out.map((i) => i.label), ["المكتبة", "قائمة ٢"]);
  assert.deepEqual(out[1].children?.map((c) => c.label), ["z"]);
  const clean = [items[0]];
  assert.equal(withoutDeadNavItems(clean, "lawyer"), clean, "same array when nothing goes");
});

test("isBetaParkedHref: the whole /marketplace tree and nothing else", () => {
  for (const h of ["/marketplace", "/marketplace?category=arbitration", "/marketplace/profile", "/marketplace/post#x"]) assert.equal(isBetaParkedHref(h), true, h);
  for (const h of ["/dashboard/firm/marketplace", "/marketplaces", "/services", "https://x.test/marketplace", null]) assert.equal(isBetaParkedHref(h), false, String(h));
});

// l28 Track M item A (owner ٩) changed this pin on purpose: the quick question
// and the advanced assistant are one page, «المستشار القانوني الذكي» at
// /ai/assistant, whose default mode is chosen by the account (chat for the
// lawyer and the firm, the quick question for everyone else). The proxy's
// temporary redirect carries no query, so every account goes to the bare
// address and the page's default puts it in the right mode.
test("/ai/consult: every account and the visitor → «المستشار القانوني الذكي»; the page picks the mode", () => {
  for (const t of ["lawyer", "firm", "admin", "individual", "corporate", "micro", "provider", "government", "ngo", null, undefined]) {
    assert.equal(legacyConsultTarget(t), "/ai/assistant", String(t));
  }
  // Owner v9, 16 Dec 2026 (OWN16-17): the two withdrawn fake tools joined it, sent to /ai for everyone.
  assert.deepEqual([...REDIRECTED_TOOL_ROUTES], [LEGACY_CONSULT_PATH, "/ai/smart-inspector", "/ai/report-generator"]);
  for (const target of ["/ai/assistant"]) {
    assert.ok(existsSync(path.join(APP, ...target.split("/").filter(Boolean), "page.tsx")), `${target} is a page`);
    assert.equal(isDeadHref(target, "lawyer"), false, target);
  }
});

test("DEAD_PAGE_REDIRECTS: own keys only, each target a built page", () => {
  assert.equal(deadPageRedirectFor("/ai/micro"), "/ai/assistant", "l28: the quick question lives on /ai/assistant");
  assert.equal(deadPageRedirectFor("/ai/micro/"), null, "exact path only");
  assert.equal(deadPageRedirectFor("/ai/consult"), null, "/ai/consult depends on the account: handled apart");
  for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty"]) assert.equal(deadPageRedirectFor(k), null, k);
  for (const [from, to] of Object.entries(DEAD_PAGE_REDIRECTS)) {
    assert.ok(isComingSoonPage(from) || TERMINAL_TOOL_ROUTES.includes(from), `${from}: only a dead address is redirected`);
    assert.equal(isDeadHref(to, "individual"), false, `${from} → ${to} lands on a dead page`);
    assert.ok(existsSync(path.join(APP, ...to.split("/").filter(Boolean), "page.tsx")), `${to} is a page`);
  }
});

test("proxy wiring: the old addresses redirect (302, no-store, session cookies kept), never 404", () => {
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /import \{ LEGACY_CONSULT_PATH, deadPageRedirectFor, legacyConsultTarget \} from "@\/constants\/navigation\.deadRoutes";/);
  const helper = /function temporaryRedirect\(req: NextRequest, target: string, fromSession\?: NextResponse\): NextResponse \{([\s\S]*?)\n\}/.exec(proxy)?.[1] ?? "";
  assert.match(helper, /NextResponse\.redirect\(url, 302\)/, "temporary: when the page is built no browser has cached the redirect");
  assert.match(helper, /url\.search = "";/);
  assert.match(helper, /"Cache-Control", "private, no-store"/);
  assert.match(helper, /fromSession\?\.cookies\.getAll\(\)\.forEach/);
  assert.match(proxy, /const deadPageTarget = deadPageRedirectFor\(pathname\);/);
  assert.match(proxy, /if \(pathname === LEGACY_CONSULT_PATH && !hasSupabaseAuthCookie\(.*\)\) \{\n\s+return temporaryRedirect\(req, legacyConsultTarget\(null\)\);/);
  assert.match(proxy, /if \(pathname === LEGACY_CONSULT_PATH\) \{\n\s+return temporaryRedirect\(req, legacyConsultTarget\(knownType\), supabaseResponse\);/);
  assert.ok(!existsSync(path.join(ROOT, "src", "middleware.ts")), "Next 16: src/proxy.ts only");
  // The page stays as a client-side fallback (a cached HTML or a proxy miss): it forwards too.
  const page = read("src/app/ai/consult/page.tsx");
  assert.match(page, /router\.replace\(legacyConsultTarget\(isLoggedIn \? userType : null\)\)/);
  assert.doesNotMatch(page.replace(/\/\*[\s\S]*?\*\//g, ""), /قريباً|غير متاح/);
});

test("l24 integration: /media («قريباً») is drawn by no bar, and the sign-up page skips «قريباً» partner chips", async () => {
  assert.equal(isDeadHref("/media"), true);
  assert.equal(isDeadHref("/academy"), true);
  const { PUBLIC_NAV } = await import("./navigation.navbar.ts");
  const hrefsOf = (items: NavItem[]): string[] => items.flatMap((i) => [i.href, ...hrefsOf(i.children ?? [])]);
  assert.ok(hrefsOf(PUBLIC_NAV).includes("/media"), "the source still lists it (the scan works)");
  assert.ok(!hrefsOf(withoutDeadNavItems(PUBLIC_NAV, null)).includes("/media"), "the drawn visitor bar links the «قريباً» media page");
  const reg = read("src/app/register/page.tsx");
  assert.match(reg, /txt\.partnerTypes\.filter\(\(p\) => !isDeadHref\(p\.href\)\)\.map/);
});
