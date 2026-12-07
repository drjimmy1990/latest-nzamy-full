/**
 * proxyRedirects.test.ts — every old tool URL lands on the right new page, with a
 * real 301 and with its query string (S3-02, S3-03, S3-04).
 *
 * proxy.ts imports next/server, so the map is read from its source. A bookmark
 * keeps working only if: the key maps to this target, the target is a page that
 * exists and does not redirect again, and the old page is gone (a page left
 * behind would never be reached, and would read as live to a later reader).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/proxyRedirects.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AI_TOOL_PAGES } from "../ai/toolLabels.ts";
import { AI_TOOLS } from "../ai/tools.ts";
import { LAWYER_SIDEBAR, FIRM_SIDEBAR } from "../../constants/navigation.sidebars.legal.ts";
import { CORPORATE_SIDEBAR, MICRO_SIDEBAR, NGO_SIDEBAR } from "../../constants/navigation.sidebars.business.ts";

const SRC = join(process.cwd(), "src");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");
const pageOf = (route: string) => join(SRC, "app", ...route.split("/").filter(Boolean), "page.tsx");

function redirects(): Record<string, string> {
  const block = /const REDIRECTS: Record<string, string> = \{\n([\s\S]*?)\n\};/.exec(read("proxy.ts"));
  assert.ok(block, "REDIRECTS not found in proxy.ts");
  const map: Record<string, string> = {};
  for (const m of block[1].matchAll(/"([^"]+)":\s*"([^"]+)"/g)) map[m[1]] = m[2];
  return map;
}

/** The old URLs this batch retires, and where each one goes. */
const MOVED: Record<string, string> = {
  "/ai/case-brief": "/ai/analyze",
  "/ai/research": "/ai/legal-opinion",
  "/ai/corp/contracts": "/ai/contracts",
  "/ai/ngo/volunteer-contract": "/ai/contracts",
  "/ai/contract-reviewer": "/ai/contracts",
};
/**
 * Files still allowed to name a retired URL. Empty since N06-26 (13 Nov 2026):
 * the last row on /ai/contract-reviewer — the firm sidebar's «مراجع العقود»,
 * a duplicate of «محترف العقود» — is gone, so nothing links it any more.
 */
const STILL_LINKED: Record<string, readonly string[]> = {};

for (const [from, to] of Object.entries(MOVED)) {
  test(`${from} is a 301 to ${to}`, () => {
    const map = redirects();
    assert.equal(map[from], to);
    assert.ok(existsSync(pageOf(to)), `${to} has no page`);
    assert.equal(map[to], undefined, `${to} redirects again`);
    assert.equal(existsSync(pageOf(from)), false, `${from} still has a page`);
  });
}

test("the redirect answers 301 and keeps the query string: only the path changes", () => {
  assert.match(
    read("proxy.ts"),
    /if \(REDIRECTS\[pathname\]\) \{\n\s*const url = req\.nextUrl\.clone\(\);\n\s*url\.pathname = REDIRECTS\[pathname\];\n\s*return NextResponse\.redirect\(url, 301\);/,
  );
});

// ── Nobody links the old URL any more ───────────────────────────────────────

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

test("no source outside proxy.ts names a retired URL or the retired permission", () => {
  const needles = [...Object.keys(MOVED), "ai:case-brief"];
  const hits: string[] = [];
  for (const file of sourceFiles(SRC)) {
    if (file.endsWith("proxy.ts")) continue;
    const body = readFileSync(file, "utf8");
    for (const n of needles) {
      if (STILL_LINKED[n]?.some((allowed) => file.endsWith(allowed))) continue;
      if (body.includes(`"${n}"`) || body.includes(`"${n}?`) || body.includes(`'${n}'`) || body.includes(`url: "${n}`)) hits.push(`${file}: ${n}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("the row that still links /ai/contract-reviewer says «قريباً» in both legal sidebars, until the tool is live", () => {
  for (const [name, sidebar] of [["lawyer", LAWYER_SIDEBAR], ["firm", FIRM_SIDEBAR]] as const) {
    for (const row of sidebar.flatMap((g) => g.items).filter((r) => r.href === "/ai/contract-reviewer")) {
      assert.equal(row.badge, "قريباً", name);
    }
  }
});

test("the sitemap does not advertise the retired URLs", () => {
  const sitemap = read("app/sitemap.ts");
  for (const from of Object.keys(MOVED)) assert.ok(!sitemap.includes(`"${from}"`), from);
});

test("R3: a run's «افتح الأداة» link opens the page the case brief lives on, with no redirect hop", () => {
  assert.equal(AI_TOOL_PAGES["case-brief"], "/ai/analyze");
  assert.equal(redirects()[AI_TOOL_PAGES["case-brief"] as string], undefined);
});

test("owner ٤١٧ (8 Nov): contracts-pro is lawyer and firm only, and /ai/contracts stays behind sign-in", () => {
  assert.deepEqual([...AI_TOOLS["contracts-pro"].roles], ["lawyer", "firm"]);
  assert.match(read("proxy.ts"), /"\/ai\/contracts",/, "/ai/contracts stays behind sign-in (PROTECTED)");
});

test("no sidebar row points twice at /ai/contracts: the sidebar keys its rows by href", () => {
  assert.match(read("components/dashboard/SidebarComponents.tsx"), /key=\{item\.href\}/);
  for (const [name, groups] of [["corporate", CORPORATE_SIDEBAR], ["micro", MICRO_SIDEBAR], ["ngo", NGO_SIDEBAR]] as const) {
    const rows = groups.flatMap((g) => g.items).filter((r) => r.href === "/ai/contracts");
    assert.ok(rows.length <= 1, `${name}: ${rows.length} rows to /ai/contracts`);
  }
  // Owner ٤١٧ / ٤٤٣ (8 Nov 2026): «محترف العقود» is a lawyer and firm tool — the NGO sidebar has no row to it.
  assert.equal(NGO_SIDEBAR.flatMap((g) => g.items).filter((r) => r.href === "/ai/contracts").length, 0);
});

// Changed on purpose in l28 item E (owner ٩): the row's name is now «إحاطة القضية وطلبات الموكل».
test("one «إحاطة القضية وطلبات الموكل» row in each sidebar, unbadged, on the plain URL", () => {
  for (const [name, sidebar] of [["lawyer", LAWYER_SIDEBAR], ["firm", FIRM_SIDEBAR]] as const) {
    const rows = sidebar.flatMap((g) => g.items).filter((r) => r.href.split("?")[0] === "/ai/analyze");
    assert.equal(rows.length, 1, `${name} sidebar: ${rows.length} rows to /ai/analyze`);
    assert.deepEqual(
      { label: rows[0].label, labelEn: rows[0].labelEn, href: rows[0].href, icon: rows[0].icon, badge: rows[0].badge },
      { label: "إحاطة القضية وطلبات الموكل", labelEn: "Case Brief & Client Requests", href: "/ai/analyze", icon: "Scan", badge: undefined },
      name,
    );
    assert.equal(sidebar.flatMap((g) => g.items).filter((r) => r.href === "/ai/case-brief").length, 0, name);
  }
});

// ── l26 Task 9 (owner B6): dead firm addresses → a real page (next.config) ──
// «إعدادات المكتب» and old bookmarks reached /dashboard/firm/settings,
// /trainees, /billing and /ai — all 404. They do not depend on who asks, so
// they live in next.config's static redirects(), not in proxy.ts's REDIRECTS.

const FIRM_DEAD: Record<string, string> = {
  "/dashboard/firm/settings": "/settings",
  "/dashboard/firm/trainees": "/dashboard/firm/team",
  "/dashboard/firm/billing": "/dashboard/firm/finance",
  "/dashboard/firm/ai": "/ai",
};

for (const [from, to] of Object.entries(FIRM_DEAD)) {
  test(`l26: next.config sends ${from} to ${to} (308) and shadows no page`, () => {
    const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
    assert.ok(config.includes(`{ source: "${from}", destination: "${to}", permanent: true }`), `${from} → ${to}`);
    assert.equal(existsSync(pageOf(from)), false, `${from} has a page — the redirect would shadow it`);
    assert.ok(existsSync(pageOf(to)), `${to} has no page`);
    assert.equal(redirects()[from], undefined, `${from} is also in proxy.ts REDIRECTS`);
  });
}

// l26 Task 9 fix (owner B6, «إخفاء/استكمال»): /dashboard/firm/profile opened on
// «غير متاحة حالياً». The firm's data is edited, for real, in the settings
// entity tab («بيانات المكتب», /settings?tab=entity) — which only the FIRM
// ACCOUNT ITSELF has: a member's session carries its own profile type
// (lawyer / individual) plus the membership role, and getSettingsRolePolicy
// gives the entity tab to userType "firm" alone. So the row is the firm
// account's (the unfiltered FIRM_SIDEBAR it gets as managing_partner); the
// partner and office-admin lists do not name it (fix round 1). The «قريباً»
// page is gone and next.config sends the old address there.
test("l26: /dashboard/firm/profile → /settings?tab=entity (308); the row is the firm account's only", async () => {
  const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
  assert.ok(config.includes('{ source: "/dashboard/firm/profile", destination: "/settings?tab=entity", permanent: true }'));
  assert.equal(existsSync(pageOf("/dashboard/firm/profile")), false, "the «قريباً» page is deleted — the rule shadows nothing");
  assert.ok(existsSync(pageOf("/settings")), "/settings has no page");
  assert.equal(redirects()["/dashboard/firm/profile"], undefined, "also in proxy.ts REDIRECTS");

  const rows = FIRM_SIDEBAR.flatMap((g) => g.items);
  assert.equal(rows.some((i) => i.href === "/dashboard/firm/profile"), false, "a FIRM_SIDEBAR row still links the dead page");
  const row = rows.find((i) => i.href === "/settings?tab=entity");
  assert.equal(row?.label, "بيانات المكتب", "the firm account (unfiltered FIRM_SIDEBAR) has the row");
  assert.equal(row?.badge, undefined, "a working page carries no «قريباً» badge");

  const { FIRM_ROLE_ALLOWED_HREFS } = await import("../../constants/navigation.sidebars.ts");
  const { FIRM_ROUTE_RULES } = await import("../../constants/entityRouteAccess.ts");
  const { COMING_SOON_PAGE_ROUTES } = await import("../../constants/navigation.deadRoutes.ts");
  const { getSettingsRolePolicy } = await import("../../constants/settingsReadiness.ts");
  // the firm account: its session is userType "firm" with no membership role
  assert.ok(getSettingsRolePolicy({ userType: "firm" } as never).visibleTabs.includes("entity"), "the firm account opens the entity tab");
  // a member's real session: its own profile type, the membership as `affiliation`
  for (const memberType of ["lawyer", "individual"] as const) {
    for (const role of ["partner", "office_admin"] as const) {
      const tabs = getSettingsRolePolicy({ userType: memberType, affiliation: { role } } as never).visibleTabs;
      assert.equal(tabs.includes("entity"), false, `a ${memberType} ${role} has no entity tab — the row would land on the personal profile`);
    }
  }
  for (const [role, hrefs] of Object.entries(FIRM_ROLE_ALLOWED_HREFS)) {
    assert.equal(hrefs.includes("/dashboard/firm/profile"), false, `${role} still lists the dead page`);
    if (role !== "managing_partner") assert.equal(hrefs.includes("/settings?tab=entity"), false, `${role} lists «بيانات المكتب», a dead row for a member`);
  }
  assert.equal(FIRM_ROUTE_RULES.some((r) => r.path === "/dashboard/firm/profile"), false, "a route guard for a page that no longer exists");
  assert.equal(COMING_SOON_PAGE_ROUTES.includes("/dashboard/firm/profile"), false);
});

// ── l26 Task 11: decree 173's old id (library reply 2026-12-04) ──────────────
// The library deleted the old row and its pages; visitors still ask for the
// old address (7 hits in the access logs). proxy.ts's REDIRECTS answers 301
// with the query string kept (the pin above), whereas next.config's
// `permanent: true` would answer 308 — and redirects() runs BEFORE the proxy,
// so a copy there would win. `2a561c17-…` is in no table: no redirect.
const DECREE_173_OLD = "/laws/orders/e6b8a9e3-2a54-5af1-9fb1-e87f9d86c7bf";
const DECREE_173_NEW = "/laws/orders/d7342e59-3160-50cd-8a2e-2a079c785cba";

test("l26: decree 173's old id is a 301 to its new id, the only /laws/orders entry, and only in proxy.ts", () => {
  const map = redirects();
  assert.equal(map[DECREE_173_OLD], DECREE_173_NEW);
  assert.equal(map[DECREE_173_NEW], undefined, "the new id redirects again");
  assert.deepEqual(Object.keys(map).filter((k) => k.startsWith("/laws/orders/")), [DECREE_173_OLD]);
  assert.equal(Object.keys(map).some((k) => k.includes("2a561c17")), false, "2a561c17 is in no table: a stale link, not a redirect");
  assert.ok(existsSync(join(SRC, "app", "laws", "orders", "[slug]", "page.tsx")), "the new id is served by /laws/orders/[slug]");
  const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
  assert.equal(config.includes("e6b8a9e3"), false, "next.config would answer first, with 308");
});

test("l26: replayed with Next's own objects, the proxy branch answers 301 (not 308) and keeps the query", async () => {
  const { NextRequest, NextResponse } = await import("next/server.js");
  const req = new NextRequest(`https://nezamy.sa${DECREE_173_OLD}?q=%D8%A7%D9%84%D8%A3%D8%AC%D9%88%D8%B1&page=2`);
  // The branch, line for line (the pin above holds proxy.ts to these lines).
  const target = redirects()[req.nextUrl.pathname];
  assert.ok(target);
  const url = req.nextUrl.clone();
  url.pathname = target;
  const res = NextResponse.redirect(url, 301);
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), `https://nezamy.sa${DECREE_173_NEW}?q=%D8%A7%D9%84%D8%A3%D8%AC%D9%88%D8%B1&page=2`);
});

// ── l28 Track M (owner ٩): the merged AI tools ───────────────────────────────
// Each old tool address is a 308 in next.config's redirects() to the page and
// mode/tab/path that now runs the same tool. Not proxy.ts's REDIRECTS: that
// branch sets only the path, so a `?mode=` / `?tab=` target would be encoded
// into it. Next merges the incoming query under the destination's own
// (prepare-destination.js), so a bookmark's `?q=` survives; the replay below
// runs that very function.

const L28_MERGED: Record<string, string> = {
  "/ai/quick-answer": "/ai/assistant?mode=quick",
  "/ai/communicate": "/ai/legal-opinion?type=letter",
  "/ai/analyze-strength": "/ai/wargaming?path=strength",
  // l28 item D: «مفاوض العقود» is gone; its stances are in the review of «محترف العقود».
  "/ai/contract-negotiator": "/ai/contracts?mode=review",
  // l28 item F: «مراجعة وتدقيق مذكرة» is the «مراجعة وفحص ثغرات مذكرة PDF» tab of «الصائغ القانوني».
  "/ai/brief-check": "/ai/draft?tab=review",
};
const pathOfHref = (href: string) => href.split(/[?#]/, 1)[0];
/** next.config's redirects() list only (its headers() rules also name `source:`). */
function configRedirects(): string {
  const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
  const at = config.indexOf("async redirects()");
  assert.ok(at > 0, "next.config.ts has redirects()");
  return config.slice(at);
}

for (const [from, to] of Object.entries(L28_MERGED)) {
  test(`l28: ${from} is a 308 to ${to}, shadows no page, and keeps the query`, async () => {
    const config = configRedirects();
    assert.ok(config.includes(`{ source: "${from}", destination: "${to}", permanent: true }`), `${from} → ${to}`);
    assert.equal(existsSync(pageOf(from)), false, `${from} still has a page`);
    assert.ok(existsSync(pageOf(pathOfHref(to))), `${to} has no page`);
    assert.equal(redirects()[from], undefined, `${from} is also in proxy.ts REDIRECTS`);
    assert.equal(redirects()[pathOfHref(to)], undefined, `${to} redirects again`);
    assert.equal(config.includes(`source: "${pathOfHref(to)}"`), false, `${to} is itself a redirect source`);

    const mod = await import("next/dist/shared/lib/router/utils/prepare-destination.js");
    // A CommonJS module: under node's loader its exports may sit on `default`.
    const { prepareDestination } = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;
    const { parsedDestination } = prepareDestination({ appendParamsToQuery: false, destination: to, params: {}, query: { q: "سؤال", ref: "bookmark" } } as never);
    const own = Object.fromEntries(new URL(to, "https://nezamy.sa").searchParams);
    assert.equal(parsedDestination.pathname, pathOfHref(to));
    assert.deepEqual(parsedDestination.query, { q: "سؤال", ref: "bookmark", ...own }, "the incoming query is kept under the destination's own");
  });
}

test("l28: AI_TOOL_PAGES opens each merged tool on its new page, with no redirect hop (R3)", () => {
  const config = configRedirects();
  for (const [tool, page] of Object.entries(AI_TOOL_PAGES)) {
    if (page === null) continue;
    assert.equal(Object.keys(L28_MERGED).includes(pathOfHref(page)), false, `${tool} → ${page} is a retired address`);
    assert.equal(config.includes(`source: "${pathOfHref(page)}"`), false, `${tool} → ${page} is a next.config redirect source`);
    assert.ok(existsSync(pageOf(pathOfHref(page))), `${tool} → ${page} has no page`);
  }
  assert.equal(AI_TOOL_PAGES["quick-answer"], "/ai/assistant?mode=quick");
  assert.equal(AI_TOOL_PAGES.assistant, "/ai/assistant?mode=chat");
  assert.equal(AI_TOOL_PAGES.communicate, "/ai/legal-opinion?type=letter&style=short");
  assert.equal(AI_TOOL_PAGES["analyze-strength"], "/ai/wargaming?path=strength");
  assert.equal(AI_TOOL_PAGES.wargaming, "/ai/wargaming?path=full");
  assert.equal(AI_TOOL_PAGES["contract-negotiator"], "/ai/contracts?mode=review");
  assert.equal(AI_TOOL_PAGES["contract-review"], "/ai/contracts?mode=review");
  assert.equal(AI_TOOL_PAGES["brief-check"], "/ai/draft?tab=review");
});

/** Files still allowed to name a merged address, and why. */
const L28_STILL_LINKED: Record<string, readonly string[]> = {
  // The Art. 18 blocklist (a statutory floor many gates share) keeps the old
  // prefix, so a consultant stays refused even if the redirect were removed.
  "/ai/analyze-strength": ["src/lib/auth/practiceKind.ts"],
  "/ai/brief-check": ["src/lib/auth/practiceKind.ts"],
};

test("l28: no source file or smoke script links a merged address (template literals included)", () => {
  const hits: string[] = [];
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const needles = Object.keys(L28_MERGED).map((n) => [n, new RegExp(`["'\`]${escape(n)}(?=["'\`?#$])`)] as const);
  const files = [...sourceFiles(SRC), join(process.cwd(), "scripts", "smoke-routes.mjs")];
  for (const file of files) {
    const body = readFileSync(file, "utf8");
    for (const [n, re] of needles) {
      if (L28_STILL_LINKED[n]?.some((allowed) => file.replace(/\\/g, "/").endsWith(allowed))) continue;
      if (re.test(body)) hits.push(`${file}: ${n}`);
    }
  }
  assert.deepEqual(hits, []);
});
