/**
 * betaGatedRoutes.test.ts — Wave 1 task 6: a nav row is a promise about the
 * page under it. Every row that opens a tool which ends at the beta gate's
 * "not available" card says «قريباً» (not «جديد», not a role badge), and the
 * route lists themselves stay true to the page code.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/betaGatedRoutes.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  COMING_SOON_BADGE_AR,
  COMING_SOON_TOOL_ROUTES,
  GATE_ONLY_TOOL_ROUTES,
  LIVE_ROUTES_WITH_GATED_PARTS,
  REDIRECTED_TOOL_ROUTES,
  TERMINAL_TOOL_ROUTES,
  isLiveForLawyerAndFirm,
  isTerminalToolHref,
  routeOf,
} from "./betaGatedRoutes.ts";
import { DEAD_PAGE_REDIRECTS, deadPageRedirectFor } from "./navigation.deadRoutes.ts";
import { LAWYER_AI_TOOLS } from "./lawyerAiCatalog.ts";
import { getLawyerAiBadge } from "./lawyerAiBadges.ts";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8");

/** Every file under a directory (recursive). */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...filesUnder(full));
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
}
const appDir = (route: string) => path.join(SRC, "app", ...route.split("/").filter(Boolean));

// ── The lists ────────────────────────────────────────────────────────────────

test("every route of the beta gate's registry is classified exactly once", () => {
  const registry = new Set([...read("lib/betaConfig.ts").matchAll(/route: "([^"]+)"/g)].map((m) => m[1]));
  // 38, not 40: owner v9 (16 Dec 2026) withdrew two tools.
  assert.ok(registry.size >= 38, `found only ${registry.size} routes — the parser broke`);
  const lists = [GATE_ONLY_TOOL_ROUTES, COMING_SOON_TOOL_ROUTES, REDIRECTED_TOOL_ROUTES, Object.keys(LIVE_ROUTES_WITH_GATED_PARTS)] as readonly (readonly string[])[];
  for (const route of registry) {
    const hits = lists.filter((l) => l.includes(route)).length;
    assert.equal(hits, 1, `${route} is in ${hits} lists (expected 1) — classify it in betaGatedRoutes.ts`);
  }
  // A withdrawn tool has no gated output left to register: its page is a redirect (DEAD_PAGE_REDIRECTS).
  for (const l of lists) for (const route of l) assert.ok(registry.has(route) || route in DEAD_PAGE_REDIRECTS, `${route} is not in LEGAL_DATA_REVIEW_GATED_TOOLS`);
});

test("a gate-only route runs no AI and renders BetaReviewGate", () => {
  for (const route of GATE_ONLY_TOOL_ROUTES) {
    const files = filesUnder(appDir(route));
    assert.ok(files.length > 0, `${route} has no page`);
    for (const f of files) {
      assert.doesNotMatch(readFileSync(f, "utf8"), /useAiRun|\/api\/v1\/ai\//, `${route}: ${path.basename(f)} starts an AI run — it is not gate-only`);
    }
    assert.ok(files.some((f) => readFileSync(f, "utf8").includes("BetaReviewGate")), `${route} renders no BetaReviewGate`);
  }
});

test("a gate-only page shows the gate first: its default export is GatedToolScreen around the page", () => {
  const cfg = read("lib/betaConfig.ts");
  for (const route of GATE_ONLY_TOOL_ROUTES) {
    const page = readFileSync(path.join(appDir(route), "page.tsx"), "utf8");
    if (route === "/ai/analyze") {
      // Terminal for clients: they get the gated analyzer. Lawyers, firms and
      // admins get the real case brief, whose AI path is only the studio.
      assert.match(page, /<GatedToolScreen toolId="analyze\.smart\.result"[^>]*>\s*<SmartAnalyzer /, route);
      assert.match(page, /<AttachmentSqueezer \/>/, route);
      assert.match(read("app/ai/analyze/_components/AttachmentSqueezer.tsx"), /<CaseBriefStudio \/>/, route);
      continue;
    }
    const m = /export default function \w+\(\) \{\s*return \(\s*<GatedToolScreen toolId="([^"]+)" toolName="[^"]+">\s*<(\w+) \/>\s*<\/GatedToolScreen>\s*\);\s*\}/.exec(page);
    assert.ok(m, `${route}: the default export does not open with GatedToolScreen`);
    assert.ok(cfg.includes(`{ id: "${m[1]}", route: "${route}"`), `${route}: toolId ${m[1]} is not this route's registry id`);
    assert.match(page, new RegExp(`^function ${m[2]}\\(\\) \\{`, "m"), `${route}: ${m[2]} is not the page body`);
    assert.equal((page.match(/^export default /gm) ?? []).length, 1, route);
  }
  const screen = read("components/GatedToolScreen.tsx");
  assert.match(screen, /if \(!BETA_REVIEW_MODE \|\| user\.isDemoBypass\) \{/);
  // Owner ١٧٤ (l13): the canned page renders in a demo build only; elsewhere «قيد التفعيل».
  assert.match(screen, /if \(isDemoMode\) return <>\{children\}<\/>;/);
  assert.match(screen, /قيد التفعيل/);
  assert.equal((screen.match(/<>\{children\}<\/>/g) ?? []).length, 1, "children render on one path only");
  assert.match(screen, /<BetaReviewGate toolId=\{toolId\} toolName=\{toolName\} reviewScope="legal-data">\s*\{null\}/);
});

test("a coming-soon route renders DashboardComingSoon", () => {
  for (const route of COMING_SOON_TOOL_ROUTES) {
    assert.match(readFileSync(path.join(appDir(route), "page.tsx"), "utf8"), /from "@\/components\/ui\/DashboardComingSoon"/, route);
  }
});

test("a redirected route answers nothing itself: the proxy sends it on, the page only redirects too (owner ١٧, l24)", () => {
  const proxy = read("proxy.ts");
  for (const route of REDIRECTED_TOOL_ROUTES) {
    const files = filesUnder(appDir(route));
    assert.ok(files.length > 0, `${route} has no page`);
    for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), /useAiRun|\/api\/v1\/ai\//, `${route}: ${path.basename(f)} starts an AI run`);
    assert.match(readFileSync(path.join(appDir(route), "page.tsx"), "utf8"), /router\.replace\(|^  redirect\("\/ai"\);$/m, route);
  }
  assert.match(proxy, /pathname === LEGACY_CONSULT_PATH/);
});

test("a live route really has a working path", () => {
  const live: Record<string, string[]> = {
    "/ai/draft": ["components/draft/steps/StepAiDraft.tsx"],
    "/ai/procedures": [],
  };
  for (const route of Object.keys(LIVE_ROUTES_WITH_GATED_PARTS)) {
    if (route === "/ai/procedures") {
      // Real directories: the courts/circuits components the page renders.
      assert.ok(existsSync(path.join(appDir(route), "_CircuitsDirectory.tsx")), route);
      continue;
    }
    const files = live[route]?.map((rel) => path.join(SRC, rel)) ?? filesUnder(appDir(route));
    assert.ok(files.some((f) => /useAiRun/.test(readFileSync(f, "utf8"))), `${route} has no useAiRun path — it belongs in a terminal list`);
  }
});

test("/ai/analyze stays terminal for clients and is the one route live for lawyer and firm", () => {
  assert.equal(isTerminalToolHref("/ai/analyze"), true);
  assert.equal(isLiveForLawyerAndFirm("/ai/analyze"), true);
  assert.equal(isLiveForLawyerAndFirm("/ai/analyze?source=labor"), true);
  assert.equal(isLiveForLawyerAndFirm("/ai/consult"), false);
  assert.notEqual(LAWYER_AI_TOOLS.find((t) => t.href === "/ai/analyze")?.comingSoon, true);
});

test("routeOf / isTerminalToolHref strip the query and hash", () => {
  assert.equal(routeOf("/ai/consult?ctx=arbitration"), "/ai/consult");
  assert.equal(routeOf("/ai/analyze#x"), "/ai/analyze");
  assert.equal(isTerminalToolHref("/ai/analyze?source=labor"), true);
  assert.equal(isTerminalToolHref("/ai/contract-drafter"), false);
  assert.equal(isTerminalToolHref("/ai/consultation"), false);
  assert.equal(TERMINAL_TOOL_ROUTES.length, GATE_ONLY_TOOL_ROUTES.length + COMING_SOON_TOOL_ROUTES.length + REDIRECTED_TOOL_ROUTES.length);
});

// ── The rows ─────────────────────────────────────────────────────────────────

/** Files whose `{ label, href, badge }` rows render a nav, sidebar or hub link. */
function navFiles(): string[] {
  return [
    ...readdirSync(path.join(SRC, "constants"))
      .filter((f) => /^navigation.*\.ts$/.test(f) && !f.includes(".test."))
      .map((f) => `constants/${f}`),
    "components/floating/constants/floatingServices.tsx",
  ];
}

test("every nav / sidebar / floating-menu row that opens a gated tool says «قريباً»", () => {
  let terminalRows = 0;
  for (const rel of navFiles()) {
    read(rel).split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/href: "([^"]+)"/g)) {
        if (!isTerminalToolHref(m[1])) continue;
        // The lawyer and firm sidebars open the live case brief on this route.
        if (rel === "constants/navigation.sidebars.legal.ts" && isLiveForLawyerAndFirm(m[1])) continue;
        terminalRows++;
        assert.match(line, /label: "/, `${rel}:${i + 1}: a row split over lines — check its badge by hand`);
        const badge = /badge: "([^"]+)"/.exec(line)?.[1] ?? null;
        assert.equal(badge, COMING_SOON_BADGE_AR, `${rel}:${i + 1} ${m[1]} is badged «${badge ?? "none"}», not «قريباً»`);
      }
    });
  }
  // Not vacuous: the gov / ngo / micro / corp sidebars alone carry dozens.
  // 50, not 60: owner item ١٧ (l24) took the navbar's dead rows out
  // (navigation.deadRoutes.ts); the sidebars keep theirs, hidden when drawn.
  assert.ok(terminalRows >= 50, `only ${terminalRows} gated rows found — the scan broke`);
});

test("the client navbar's «ذكاء نظامي» opens the hub, not the gated consult page", () => {
  assert.match(read("constants/navigation.navbar.ts"), /label: "ذكاء نظامي",\s+labelEn: "Nezamy AI",\s+href: "\/ai" \}/);
});

test("the /ai hub: every catalog tool on a gated route is «قريباً», and the client cards say so", () => {
  for (const tool of LAWYER_AI_TOOLS) {
    if (!isTerminalToolHref(tool.href) || isLiveForLawyerAndFirm(tool.href)) continue;
    assert.equal(tool.comingSoon, true, `${tool.permission} (${tool.href}) is not comingSoon`);
    assert.equal(getLawyerAiBadge(tool, "ar"), COMING_SOON_BADGE_AR, tool.permission);
  }
  const hub = read("app/ai/_hub/hubCards.ts"); // l24: the hub's cards moved out of AiHub.tsx
  for (const id of ["ai:consult", "ai:analyze"]) {
    const line = hub.split("\n").find((l) => l.includes(`{ id: "${id}"`));
    assert.ok(line, id);
    assert.match(line, /badgeAr: "قريباً"/, `the legacy ${id} card carries no «قريباً»`);
    assert.doesNotMatch(line, /فورية|instant/i, `the ${id} card still promises an instant answer`);
  }
});

test("dashboards: no gated tool is offered as working", () => {
  const client = read("app/dashboard/client/page.tsx");
  assert.doesNotMatch(client, /desc: "إجابات فورية"/);
  const services = read("app/dashboard/client/services/page.tsx");
  assert.match(services, /const soon = isTerminalToolHref\(service\.route\)/);
  assert.match(services, /comingSoon: soon/);
  // l24 (owner ١٧): the gated card is filtered out before it is built, so `soon` never draws «قريباً».
  assert.match(services, /\.filter\(\(service\) => !isTerminalToolHref\(service\.route\)\)\s*\/\/[^\n]*\n[\s\S]{0,400}\.map\(\(service\) => \{[\s\S]{0,400}const soon = isTerminalToolHref/);
  assert.doesNotMatch(read("app/dashboard/firm/page.tsx"), /href: "\/ai\/report-generator"/);
  // l24 (owner ١٧, 1 Dec 2026: «أي شيء زي كدا يتشال»): the government, NGO,
  // micro and provider homes used to list gated tools behind a «قريباً» chip
  // (government 4 chips, ngo 3 + micro 1 cards). They now link none at all, and
  // the arbitrator's sample grid (ArbitratorDashboard) is drawn in demo mode only.
  for (const home of ["government", "ngo", "micro", "provider"]) {
    const code = read(`app/dashboard/${home}/page.tsx`);
    const hrefs = [...code.matchAll(/href[:=]\s*\{?["'`](\/[^"'`$]+)["'`]/g)].map((m) => m[1]);
    assert.ok(home === "provider" || hrefs.length > 0, `${home}: the scan found its links`);
    for (const href of hrefs) assert.ok(!isTerminalToolHref(href), `${home} links the gated ${href}`);
    assert.doesNotMatch(code, /SoonChip|COMING_SOON_BADGE_AR/, home);
  }
  assert.doesNotMatch(read("app/dashboard/provider/page.tsx"), /ArbitratorDashboard/);
  assert.match(read("app/dashboard/provider/_demo.tsx"), /return <ArbitratorDashboard \/>;/);
});

test("fix round 1 (I4, I5): the micro request catalogue and the arbitrator's tool grid mark gated tools «قريباً»", () => {
  const micro = read("app/dashboard/micro/requests/page.tsx");
  assert.doesNotMatch(micro, /من [٠-٩]+ ر\.س/, "a «من … ر.س» price nothing charges is back");
  let gatedRows = 0;
  const hrefs: string[] = [];
  for (const m of micro.matchAll(/\{ id: "[^"]+",[^\n]*price: "([^"]*)", href: "([^"]+)" \}/g)) {
    hrefs.push(m[2]);
    if (isTerminalToolHref(m[2])) { gatedRows++; assert.equal(m[1], "", `${m[2]} carries a typed price`); }
  }
  // E-108 (l16): consult and notice now open the shared client intake, not
  // the «قريباً» /ai/consult — no row of this catalogue is a dead end.
  assert.equal(gatedRows, 0, "no gated row left");
  assert.ok(hrefs.includes("/dashboard/client/services?cat=consultation"), "consult → the services catalogue");
  assert.ok(hrefs.includes("/dashboard/client/requests/new?type=legal-notice"), "notice → the order form");
  assert.match(micro, /\.map\(\(s\) => \(\{ \.\.\.s, price: isTerminalToolHref\(s\.href\) \? COMING_SOON_BADGE_AR : s\.price \}\)\)/);

  const arb = read("app/dashboard/provider/components/ArbitratorDashboard.tsx");
  const tiles = [...arb.matchAll(/\{ label: "[^"]+",\s+icon: \w+,\s*href: "([^"]+)" \}/g)].map((m) => m[1]);
  assert.equal(tiles.length, 6, "the grid's six tiles");
  assert.equal(tiles.filter(isTerminalToolHref).length, 4, "analyze, judicial-search, jurisdiction-analyzer, consult");
  assert.match(arb, /\{isTerminalToolHref\(tool\.href\) && \(/);
  assert.match(arb, /\{COMING_SOON_BADGE_AR\}/);
});

// ── S5-B7 (ruling R10): the links are derived at HEAD, never pinned ──────────

/** Each literal `href="/ai/…"` in a .tsx file, as the JSX element that holds it. */
function jsxToolLinks(rel: string): Array<{ href: string; element: string }> {
  const source = read(rel);
  return [...source.matchAll(/href="(\/ai\/[^"]+)"/g)].map((m) => {
    const closes = ["</Link>", "</a>"].map((tag) => source.indexOf(tag, m.index)).filter((i) => i !== -1);
    const open = Math.max(source.lastIndexOf("<Link", m.index), source.lastIndexOf("<a ", m.index));
    return { href: m[1], element: source.slice(open, Math.min(...closes)) };
  });
}

test("S5-B7: every inline link to a terminal tool carries «قريباً», and a live link does not", () => {
  const tsx = [...filesUnder(path.join(SRC, "app")), ...filesUnder(path.join(SRC, "components"))]
    .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
    .map((f) => path.relative(SRC, f));
  const terminal: string[] = [];
  for (const rel of tsx) {
    for (const { href, element } of jsxToolLinks(rel)) {
      if (!isTerminalToolHref(href)) continue;
      terminal.push(`${rel} ${href}`);
      assert.ok(element.includes("COMING_SOON_BADGE_AR") || element.includes(COMING_SOON_BADGE_AR), `${rel}: the link to ${href} does not say «قريباً»`);
    }
  }
  assert.ok(terminal.length > 0, "no terminal link found: the walk broke");

  // S3-04 repointed these to the live /ai/contracts; owner ٤١٧ / ٤٤٣ (8 Nov 2026)
  // made it a lawyer and firm tool, so the NGO and small-business screens no
  // longer link it at all.
  assert.equal(isTerminalToolHref("/ai/contracts"), false);
  for (const rel of ["app/dashboard/ngo/volunteers/page.tsx", "app/dashboard/ngo/contracts/page.tsx", "app/dashboard/micro/contracts/page.tsx"]) {
    assert.equal(jsxToolLinks(rel).filter((l) => l.href === "/ai/contracts").length, 0, `${rel}: a lawyer tool is linked`);
    assert.ok(!read(rel).includes("'/ai/contracts'") && !read(rel).includes('"/ai/contracts"'), `${rel}: a lawyer tool is linked`);
  }
});

test("S5-B7: OnboardingBanner computes the badge from the route, so it leaves when the tool goes live", () => {
  const banner = read("components/OnboardingBanner.tsx");
  assert.match(banner, /isTerminalToolHref\(a\.href\)[\s\S]{0,200}COMING_SOON_BADGE_AR/);
  const hrefs = [...banner.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  // Owner ٤٤٣ (8 Nov 2026): the welcome bar carries no pending promise, so no
  // action is terminal today; the badge code above stays for the day one is.
  // Profile review E-01 (Wave 3) lowered this from 20 on purpose: the
  // government and NGO bars no longer offer the library.
  assert.ok(hrefs.length >= 18, "the banner's actions moved");
  assert.deepEqual(hrefs.filter(isTerminalToolHref), [], "a welcome-bar action opens a tool that is not live");
});

test("S5-B7: the notifications demo seed does not announce the gated advisor as launched", () => {
  const store = read("lib/notificationsStore.ts");
  assert.doesNotMatch(store, /href: "\/ai\/consult"/);
  assert.doesNotMatch(store, /تم إطلاق المستشار الذكي/);
});

// Owner v9, 16 Dec 2026 (OWN16-17 / OWN16-24): «الفاحص الذكي» answered every
// file with one fixed verdict and a 0–100 score, and «مولّد التقارير» printed one
// fixed report. Both are withdrawn until a real engine exists.
const WITHDRAWN = ["/ai/smart-inspector", "/ai/report-generator"];

test("v9 OWN16-17: the two fake tools are withdrawn — their addresses open /ai and nothing of them is left", () => {
  for (const route of WITHDRAWN) {
    assert.equal(deadPageRedirectFor(route), "/ai", route);
    assert.ok((REDIRECTED_TOOL_ROUTES as readonly string[]).includes(route), route);
    const files = filesUnder(appDir(route));
    assert.deepEqual(files.map((f) => path.basename(f)), ["page.tsx"], route);
    const page = readFileSync(files[0], "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(page, /setTimeout|\/100|score|MOCK|"use client"/, `${route}: the canned result is still in the page`);
  }
  assert.doesNotMatch(read("lib/betaConfig.ts"), /smart-inspector|report-generator\.result", route: "\/ai\/report-generator"/);
});

test("v9 OWN16-17: no menu, hub card, search entry, permission or public text offers them", () => {
  const all = [...filesUnder(SRC)].filter((f) => !/\.test\.tsx?$/.test(f));
  const allowed = new Set([
    "constants/betaGatedRoutes.ts", "constants/navigation.deadRoutes.ts", // the redirect itself
    "proxy.ts", "lib/publicSeo/privatePages.ts", // sign-in and noindex lists: address only, nothing is shown
    "app/ai/smart-inspector/page.tsx", "app/ai/report-generator/page.tsx",
  ]);
  for (const f of all) {
    const rel = path.relative(SRC, f).split(path.sep).join("/");
    const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    if (!allowed.has(rel)) assert.doesNotMatch(code, /\/ai\/smart-inspector|\/ai\/report-generator|"ai:report-generator"/, rel);
    assert.doesNotMatch(code, /الفاحص الذكي|مولّد التقارير|مولد التقارير/, rel);
  }
});
