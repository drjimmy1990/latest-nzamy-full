/**
 * navigation.deadLinks.roles.test.ts — owner item ١٧ (package of 1 Dec 2026,
 * batch l24): «فاعمل فحص لكل هذه الأمور مجرباً كافة أنواع المستخدمين».
 *
 * One loop over every kind of account the platform has — the visitor, the 14
 * «عرض كـ» entries of the admin switch (ADMIN_SWITCH_OPTIONS), the provider's
 * three specialties, the firm's and the company's inner roles, multi-role
 * accounts and a non-Saudi account — builds what each one is drawn: the top
 * bar, the sidebar, the dashboard home, the /ai hub and the floating services
 * menu. It fails on any link to a page that cannot work yet
 * (navigation.deadRoutes.ts), into the parked /marketplace tree while the beta
 * switch is on, to an address that is no page at all, and on any shown
 * «قريباً» / «قيد التفعيل» / «غير متاح» / «غير مكتمل».
 *
 * The admin's own staff menus (top bar, sidebar, floating) are deliberately
 * left as they are (staff screens, not a user's) and are not checked here.
 *
 * The floating menu lives in a .tsx file (icons are JSX) that node --test
 * cannot load, so it is built in one child process under tsx (a pinned
 * devDependency) and checked here. The homes are client pages with hooks:
 * their source is scanned (comments, demo-mode blocks and demo-only sample
 * constants aside), and the provider's links come from homeLinks.ts directly.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.deadLinks.roles.test.ts
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { ADMIN_SWITCH_OPTIONS } from "../lib/nav/adminSimulation.ts";
import { getPermissions } from "../hooks/userPermissions.ts";
import { getNavForSession } from "./navigation.navbar.ts";
import { FIRM_ROLE_ALLOWED_HREFS, getSidebarByUserType, setBetaMonopolyModeForTests } from "./navigation.sidebars.ts";
import { DEAD_TEXT_RE, isBetaParkedHref, isDeadHref, isDeadRow } from "./navigation.deadRoutes.ts";
import { routeOf } from "./betaGatedRoutes.ts";
import { allowedHubTools, hubCardsFor } from "../app/ai/_hub/hubCards.ts";
import { providerHomeLinks } from "../app/dashboard/provider/homeLinks.ts";
import { isDeadShortcut, shortcutUserType } from "../components/floating/deadShortcuts.ts";
import type { NavItem, SidebarGroup, SidebarItem } from "./navigation.types.ts";
import type { UserTier, UserType } from "../hooks/useUser.ts";

const ROOT = process.cwd();
const APP = path.join(ROOT, "src", "app");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

// ─── The canonical account list ──────────────────────────────────────────────

interface Role {
  id: string;
  type: UserType | null;
  sub?: string;
  active?: string[];
  gov?: string;
  pk?: string;
  aff?: string;
  biz?: string;
  bizType?: string;
  country?: string;
}

const CORP_ROLES = ["legal_manager", "legal_staff", "department_head", "hr_manager", "finance_manager", "compliance_officer", "seconded", "employee"];
const PROVIDER_SPECIALTIES = ["notary", "arbitrator", "bailiff"];

const ROLES: Role[] = [
  { id: "guest", type: null },
  ...ADMIN_SWITCH_OPTIONS.map((o): Role => ({
    id: o.id,
    type: o.sim.view as UserType,
    gov: o.sim.governmentRole ?? undefined,
    pk: o.sim.practiceKind ?? undefined,
    aff: o.sim.affiliationRole ?? undefined,
  })),
  ...PROVIDER_SPECIALTIES.map((sub): Role => ({ id: `provider-${sub}`, type: "provider", sub })),
  { id: "provider-all-specialties", type: "provider", active: [...PROVIDER_SPECIALTIES] },
  { id: "lawyer-with-provider-roles", type: "lawyer", pk: "advocate", active: [...PROVIDER_SPECIALTIES] },
  ...Object.keys(FIRM_ROLE_ALLOWED_HREFS)
    .filter((r) => r !== "default" && r !== "managing_partner" && r !== "lawyer")
    .map((aff): Role => ({ id: `firm-${aff}`, type: "firm", aff })),
  ...CORP_ROLES.map((biz): Role => ({ id: `corporate-${biz}`, type: "corporate", biz })),
  { id: "corporate-service-mode", type: "corporate", bizType: "service" },
  { id: "individual-eg", type: "individual", country: "EG" },
  { id: "lawyer-eg", type: "lawyer", pk: "advocate", country: "EG" },
];

/** The «عرض كـ» list (14), the visitor and the three provider specialties at least. */
test("the account list covers every kind of user", () => {
  assert.ok(ADMIN_SWITCH_OPTIONS.length >= 14, "ADMIN_SWITCH_OPTIONS shrank");
  assert.ok(ROLES.length >= 18 + 10 + 8, `only ${ROLES.length} accounts`);
  const types = new Set(ROLES.map((r) => r.type));
  for (const t of [null, "individual", "lawyer", "firm", "corporate", "micro", "provider", "government", "ngo", "admin"]) {
    assert.ok(types.has(t as UserType | null), `no ${t} account`);
  }
  assert.equal(new Set(ROLES.map((r) => r.id)).size, ROLES.length, "unique ids");
});

/** Staff: the admin's own bars and menus are not a user's screen (decision recorded in the l24 report). */
const isStaff = (r: Role) => r.type === "admin";

// ─── Pages on disk ───────────────────────────────────────────────────────────

const ROUTE_PATTERNS: RegExp[] = (() => {
  const out: RegExp[] = [];
  const walk = (dir: string, segs: string[]) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name.startsWith("_")) continue; // a private folder is never a route
        walk(full, /^\(.*\)$/.test(name) ? segs : [...segs, name]);
      } else if (/^(page\.tsx|page\.ts|route\.ts)$/.test(name)) {
        const body = segs
          .map((s) => {
            if (s.startsWith("[[...")) return "(?:/.*)?";
            if (s.startsWith("[...")) return "/.+";
            if (s.startsWith("[")) return "/[^/]+";
            return "/" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          })
          .join("");
        out.push(new RegExp(`^${body || "/"}$`));
      }
    }
  };
  walk(APP, []);
  return out;
})();

/** An internal link that opens a page (or a route handler) of this build. */
function resolves(href: string): boolean {
  const p = routeOf(href) || "/";
  return ROUTE_PATTERNS.some((re) => re.test(p));
}

const internal = (href: string | null | undefined): href is string => !!href && href.startsWith("/");

/**
 * The problems of one drawn row, or []. `userType` is the account the surface
 * is drawn for (null = a visitor).
 */
function problemsOf(
  row: { href?: string | null; badge?: string | null; label?: string | null; sub?: string | null },
  userType: string | null,
): string[] {
  const out: string[] = [];
  const where = `${row.label ?? "?"} → ${row.href ?? "(no link)"}`;
  if (isDeadRow(row, userType)) out.push(`dead: ${where}${row.badge ? ` [${row.badge}]` : ""}`);
  if (internal(row.href) && isBetaParkedHref(row.href)) out.push(`parked by the beta: ${where}`);
  if (internal(row.href) && !resolves(row.href)) out.push(`no such page: ${where}`);
  return out;
}

test("detector check: a dead, parked, missing or «قريباً» row is caught; a built one is not", () => {
  assert.notDeepEqual(problemsOf({ label: "x", href: "/ai/compare" }, "lawyer"), []);
  assert.notDeepEqual(problemsOf({ label: "x", href: "/marketplace?category=arbitration" }, "provider"), []);
  assert.notDeepEqual(problemsOf({ label: "x", href: "/dashboard/no-such-page-l24" }, "lawyer"), []);
  assert.notDeepEqual(problemsOf({ label: "x", href: "/laws", badge: "قريباً" }, "lawyer"), []);
  assert.notDeepEqual(problemsOf({ label: "الخدمة غير متاحة حالياً" }, null), []);
  assert.deepEqual(problemsOf({ label: "المكتبة", href: "/laws" }, "lawyer"), []);
  assert.deepEqual(problemsOf({ label: "الملف", href: "/dashboard/lawyer/cases/abc-123" }, "lawyer"), [], "[id] route");
  assert.deepEqual(problemsOf({ label: "نظام", href: "/laws/some-law" }, null), [], "[slug] route");
  assert.notDeepEqual(problemsOf({ label: "نظام", href: "/laws/some-law/no/such/depth" }, null), [], "a [slug] is one segment");
});

// ─── Top bar and sidebar ─────────────────────────────────────────────────────

function navLeaves(items: NavItem[]): NavItem[] {
  return items.flatMap((i) => [i, ...(i.children?.length ? navLeaves(i.children) : [])]);
}

function sidebarRows(groups: SidebarGroup[]): SidebarItem[] {
  const walk = (items: SidebarItem[]): SidebarItem[] => items.flatMap((i) => [i, ...(i.children?.length ? walk(i.children) : [])]);
  return groups.flatMap((g) => walk(g.items));
}

function sidebarFor(r: Role): SidebarGroup[] {
  return getSidebarByUserType(
    r.type as UserType,
    "full",
    r.sub ?? null,
    r.active ?? [],
    (r.gov ?? null) as never,
    r.biz ?? null,
    (r.aff ?? null) as never,
    false,
    r.country ?? "SA",
    (r.pk ?? null) as never,
    null,
    null,
    false,
    false,
  );
}

before(() => setBetaMonopolyModeForTests(true)); // production: src/lib/betaConfig.ts
after(() => setBetaMonopolyModeForTests(false));

test("top bar: no account is drawn a dead, parked or missing link, or a «قريباً» row", () => {
  const problems: string[] = [];
  for (const r of ROLES.filter((x) => !isStaff(x))) {
    const nav = getNavForSession(r.type as UserType, r.type === "lawyer" && r.pk === "consultant");
    const leaves = navLeaves(nav);
    assert.ok(leaves.length > 0, `${r.id}: an empty top bar`);
    for (const leaf of leaves) {
      if (leaf.href === "#" && leaf.children?.length) continue; // a heading
      for (const p of problemsOf(leaf, r.type)) problems.push(`${r.id}: ${p}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("sidebar: no account is drawn a dead, parked or missing link, or a «قريباً» row (beta switch on)", () => {
  const problems: string[] = [];
  for (const r of ROLES.filter((x) => x.type && !isStaff(x))) {
    const rows = sidebarRows(sidebarFor(r));
    assert.ok(rows.length >= 3, `${r.id}: an almost empty menu (${rows.length})`);
    for (const row of rows) {
      if (row.external) continue;
      for (const p of problemsOf(row, r.type)) problems.push(`${r.id}: ${p}`);
    }
  }
  assert.deepEqual(problems, []);
});

// ─── /ai hub ─────────────────────────────────────────────────────────────────

const TIERS: UserTier[] = ["free", "shield", "ai", "pro", "max", "corp", "enterprise"];

test("/ai hub: whatever the plan, no account is drawn a card for a dead or missing page, or a «قريباً» card", () => {
  const problems: string[] = [];
  for (const r of ROLES) {
    // Each plan this type is sold with, then every permission any of them grants (the widest hub).
    const plans = r.type ? TIERS.map((tier) => getPermissions(r.type as UserType, tier)).filter((p) => p.length > 0) : [[]];
    if (r.type) plans.push([...new Set(plans.flat())]);
    for (const permissions of plans) {
      for (const simpleContractLive of [false, true]) {
        // l26: «مفاوض العقود» is drawn while it runs; the admin's all-tools view is checked too.
        for (const negotiatorLive of [false, true]) {
          for (const adminShowAll of r.type === "admin" ? [false, true] : [false]) {
            const cards = hubCardsFor(
              { userType: r.type, practiceKind: r.pk ?? null, country: r.country ?? "SA", permissions },
              simpleContractLive,
              { negotiatorLive, adminShowAll },
            );
            const where = `${r.id}${adminShowAll ? " (all-tools view)" : ""} [${permissions.join(",")}]`;
            // A plan whose «المستشار الذكي» card went keeps the quick question in its place.
            if (r.type) assert.ok(cards.length > 0, `${where}: an empty hub`);
            // AiHub.tsx keys each card by its href (the negotiator's id is null).
            const hrefs = cards.map((c) => c.href);
            assert.equal(new Set(hrefs).size, hrefs.length, `${where}: two cards share an href`);
            for (const card of cards) {
              for (const p of problemsOf({ href: card.href, badge: card.badgeAr ?? card.badge, label: card.titleAr, sub: card.descAr }, r.type)) {
                problems.push(`${r.id}: ${p}`);
              }
            }
          }
        }
      }
    }
  }
  assert.deepEqual([...new Set(problems)], []);
});

test("/ai hub, l26: the admin's all-tools view draws no dead card either (owner, 4 Dec 2026 — reverses l24's keep-for-admin)", () => {
  const admin = { userType: "admin", practiceKind: null, country: "SA", permissions: getPermissions("admin", "max") };
  const DEAD = [
    "/ai/consult", "/ai/direction-support", "/ai/legal-translate", "/ai/transcriber", "/ai/compare",
    "/ai/secretary", "/ai/global", "/ai/corp/compliance", "/ai/tracker",
  ];
  // Not vacuous: his type and plan allow every one of them before the dead-card step.
  const allowed = allowedHubTools(admin).map((c) => c.href);
  for (const href of DEAD) assert.ok(allowed.includes(href), `${href} is not offered to the admin at all`);
  for (const simpleContractLive of [false, true]) {
    for (const negotiatorLive of [false, true]) {
      const cards = hubCardsFor(admin, simpleContractLive, { adminShowAll: true, negotiatorLive });
      const hrefs = cards.map((c) => c.href);
      for (const href of DEAD) assert.ok(!hrefs.includes(href), `${href} is still drawn in the admin's view`);
      // Still his view: the drafter, then محترف العقود, then the rest; no badge.
      assert.deepEqual(hrefs.slice(0, 2), ["/ai/draft", "/ai/contracts"]);
      for (const c of cards) assert.equal(c.badgeAr ?? c.badgeEn ?? c.badge, undefined, c.href);
    }
  }
});

// ─── Floating services menu ──────────────────────────────────────────────────

const CATEGORIES = ["individual", "business", "corporate", "micro", "provider", "lawyer", "firm", "government", "ngo", "admin", "guest"];

interface DrawnShortcut {
  key: string;
  label: string;
  sub?: string;
  href?: string;
  badge?: string;
}

/** Every account's floating menu, built by getServicesForSession under tsx (production beta switch). */
function buildFloatingMenus(): Record<string, DrawnShortcut[]> {
  const url = pathToFileURL(path.join(ROOT, "src/components/floating/constants/floatingServices.tsx")).href;
  const plan = ROLES.map((r) => ({
    ...r,
    cats: r.type === null ? CATEGORIES : r.type === "corporate" ? ["corporate", "business"] : [r.type],
  }));
  const code = `
    const fl = await import(${JSON.stringify(url)});
    const beta = (await import("@/lib/betaConfig")).BETA_MONOPOLY_MODE;
    const out = { __beta: [{ key: String(beta), label: "" }] };
    for (const r of JSON.parse(process.env.L24_FLOAT_PLAN)) {
      for (const tier of ["free", "shield", "pro", "max"]) {
        const session = r.type ? {
          isLoggedIn: true, userType: r.type, subRole: r.sub ?? null, active_roles: r.active ?? [],
          governmentRole: r.gov ?? null, businessRole: r.biz ?? null, businessType: r.bizType ?? null,
          tier, dashboardMode: "full",
          affiliation: r.aff ? { entityName: "x", entityType: "firm", role: r.aff } : null,
        } : null;
        for (const cat of r.cats) {
          out[r.id + "|" + cat + "|" + tier] = fl.getServicesForSession(cat, session)
            .map((s) => ({ key: s.key, label: s.label, sub: s.sub, href: s.href, badge: s.badge }));
        }
      }
    }
    process.stdout.write(JSON.stringify(out));
  `;
  const run = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", code], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, L24_FLOAT_PLAN: JSON.stringify(plan) },
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.equal(run.status, 0, `building the floating menus under tsx failed:\n${run.stderr}`);
  return JSON.parse(run.stdout) as Record<string, DrawnShortcut[]>;
}

test("floating services: no account (and no visitor on any page) is drawn a dead, parked or missing shortcut", () => {
  const menus = buildFloatingMenus();
  assert.equal(menus.__beta?.[0]?.key, "true", "the child must see the production beta switch");
  delete menus.__beta;
  const problems: string[] = [];
  let checked = 0;
  for (const [id, rows] of Object.entries(menus)) {
    const [roleId, cat] = id.split("|");
    const role = ROLES.find((r) => r.id === roleId)!;
    if (isStaff(role)) continue;
    assert.ok(rows.length > 0, `${id}: an empty menu`);
    const userType = shortcutUserType(cat, role.type !== null);
    for (const row of rows) {
      checked++;
      if (isDeadShortcut(row, userType, true)) problems.push(`${id}: dead: ${row.label} → ${row.href ?? "(step)"}`);
      for (const p of problemsOf(row, userType)) problems.push(`${id}: ${p}`);
    }
  }
  assert.ok(checked > 500, `only ${checked} shortcuts checked — the build is broken`);
  assert.deepEqual([...new Set(problems)], []);
});

test("floating services: the AI chat's next-step buttons open built pages for every account", () => {
  const src = stripComments(read("src/components/floating/wa-steps/StepAiChat.tsx"));
  const body = /function getEscalationActions\([^)]*\) \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? "";
  const cases = [...body.matchAll(/case "(\w+)":[\s\S]*?primaryHref: "([^"]+)"[\s\S]*?secondaryHref: "([^"]+)"/g)];
  assert.ok(cases.length >= 8, `found ${cases.length} cases`);
  const problems: string[] = [];
  for (const [, cat, a, b] of cases) {
    if (cat === "admin") continue; // staff
    const userType = shortcutUserType(cat, true);
    for (const href of [a, b]) for (const p of problemsOf({ label: cat, href }, userType)) problems.push(p);
  }
  const fallback = /default:[\s\S]*?primaryHref: "([^"]+)"[\s\S]*?secondaryHref: "([^"]+)"/.exec(body);
  assert.ok(fallback, "the default case");
  for (const href of fallback.slice(1)) for (const p of problemsOf({ label: "default", href }, "individual")) problems.push(p);
  assert.deepEqual(problems, []);
});

// ─── Dashboard homes ─────────────────────────────────────────────────────────

/** The source without comments (strings kept), so a «قريباً» in a note is not a finding. */
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    if (c === '"' || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\") j++;
        j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** The index of the bracket that closes the one at `open`. */
function closing(src: string, open: number): number {
  const pair: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const want = pair[src[open]];
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === src[open]) depth++;
    else if (src[j] === want && --depth === 0) return j;
  }
  return src.length - 1;
}

/**
 * The production source of a page: `{isDemoMode && (…)}` blocks out, and the
 * sample constants only demo mode reads (`isDemoMode ? NAME : []`) out.
 */
function productionSource(src: string): string {
  let out = stripComments(src);
  for (const m of [...out.matchAll(/isDemoMode \? ([A-Z][A-Z0-9_]*) : \[\]/g)]) {
    const decl = new RegExp(`const ${m[1]}\\b[^=]*=\\s*\\[`).exec(out);
    if (!decl) continue;
    const open = decl.index + decl[0].length - 1;
    out = out.slice(0, decl.index) + out.slice(closing(out, open) + 1);
  }
  const re = /isDemoMode\s*&&\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(out))) {
    const open = m.index + m[0].length - 1;
    out = out.slice(0, m.index) + out.slice(closing(out, open) + 1);
    re.lastIndex = m.index;
  }
  return out;
}

const LINK_RE = /["'`](\/(?:ai|dashboard|marketplace|services|academy|precedents|laws|notifications|settings|community|blog|pricing|register|login|contact)(?:[/?#][^"'`\s$]*)?)["'`]/g;

/** The account each home is drawn for, and its page (the lawyer's home belongs to another builder). */
const HOMES: { userType: string; file: string }[] = [
  { userType: "individual", file: "src/app/dashboard/client/page.tsx" },
  { userType: "corporate", file: "src/app/dashboard/business/page.tsx" },
  { userType: "firm", file: "src/app/dashboard/firm/page.tsx" },
  { userType: "micro", file: "src/app/dashboard/micro/page.tsx" },
  { userType: "government", file: "src/app/dashboard/government/page.tsx" },
  { userType: "ngo", file: "src/app/dashboard/ngo/page.tsx" },
  { userType: "provider", file: "src/app/dashboard/provider/page.tsx" },
];

function homeProblems(userType: string, file: string, src = read(file)): string[] {
  const code = productionSource(src);
  const problems: string[] = [];
  for (const m of code.matchAll(LINK_RE)) for (const p of problemsOf({ label: path.basename(path.dirname(file)), href: m[1] }, userType)) problems.push(`${file}: ${p}`);
  code.split("\n").forEach((line, n) => {
    if (DEAD_TEXT_RE.test(line)) problems.push(`${file}: shown text says it is not ready: ${line.trim().slice(0, 120)}`);
  });
  return problems;
}

test("homes: no dashboard home links a dead, parked or missing page or says «قريباً» / «غير متاح» (demo mode aside)", () => {
  const problems: string[] = [];
  for (const h of HOMES) {
    const code = productionSource(read(h.file));
    assert.ok([...code.matchAll(LINK_RE)].length > 0 || h.userType === "provider", `${h.file}: the scan found no link`);
    problems.push(...homeProblems(h.userType, h.file));
  }
  assert.deepEqual(problems, []);
});

test("homes: the provider's links, for each specialty and for every specialty at once, are built pages", () => {
  const problems: string[] = [];
  for (const r of ROLES.filter((x) => x.type === "provider")) {
    const links = providerHomeLinks(r.sub ?? null, r.active ?? []);
    assert.ok(links.length >= 3, `${r.id}: ${links.length} links`);
    assert.ok(links.some((l) => l.href === "/laws"), `${r.id}: the library`);
    for (const link of links) for (const p of problemsOf(link, "provider")) problems.push(`${r.id}: ${p}`);
  }
  assert.deepEqual(problems, []);
  assert.match(read("src/app/dashboard/provider/page.tsx"), /providerHomeLinks\(subRole, user\.active_roles \?\? \[\]\)/);
});

test("homes: the first-visit banner offers each account built pages only", () => {
  const code = productionSource(read("src/components/OnboardingBanner.tsx"));
  const content = /const ROLE_CONTENT[\s\S]*?\n\};/.exec(code)?.[0] ?? "";
  const blocks = [...content.matchAll(/\n {2}(\w+): \{([\s\S]*?)\n {2}\},?/g)];
  assert.ok(blocks.length >= 8, `found ${blocks.length} roles`);
  const asType: Record<string, string> = { client: "individual", business: "corporate" };
  const problems: string[] = [];
  for (const [, role, body] of blocks) {
    for (const m of body.matchAll(LINK_RE)) for (const p of problemsOf({ label: role, href: m[1] }, asType[role] ?? role)) problems.push(`${role}: ${p}`);
    if (DEAD_TEXT_RE.test(body)) problems.push(`${role}: the banner says it is not ready`);
  }
  assert.deepEqual(problems, []);
});

test("detector check: the home scan sees a dead link, a «قريباً» text and a demo block", () => {
  const page = 'const A = [{ href: "/ai/compare" }];\nexport default function P() { return <p>متاح</p>; }';
  assert.notDeepEqual(homeProblems("firm", "x/page.tsx", page), [], "a dead link");
  assert.notDeepEqual(homeProblems("firm", "x/page.tsx", "export default () => <span>قريباً</span>;"), [], "a «قريباً» text");
  assert.deepEqual(homeProblems("firm", "x/page.tsx", '// «قريباً» in a note\n{isDemoMode && (<a href="/ai/compare">قريباً</a>)}'), [], "notes and demo blocks");
  assert.deepEqual(homeProblems("micro", "x/page.tsx", 'const S_MOCK = [{ href: "/ai/compare" }];\nconst s = isDemoMode ? S_MOCK : [];'), [], "a demo-only sample constant");
});

// ─── Item ١٩.٢: notifications and the business services page ─────────────────

test("item ١٩.٢: no notification and no business service card points at a missing or dead page", () => {
  const problems: string[] = [];
  const store = stripComments(read("src/lib/notificationsStore.ts"));
  const notes = [...store.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(notes.length >= 3, "the scan found the seeds");
  for (const href of notes) for (const p of problemsOf({ label: "notification", href }, "lawyer")) problems.push(p);
  assert.doesNotMatch(store, /\/dashboard\/lawyer\/network/);
  const cards = stripComments(read("src/app/services/business/_components.tsx"));
  const hrefs = [...cards.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 2, "the scan found the cards' links");
  for (const href of hrefs) for (const p of problemsOf({ label: "business card", href }, null)) problems.push(p);
  assert.deepEqual(problems, []);
});

test("every built link above is also not dead for the account it is meant for (isDeadHref spot check)", () => {
  assert.equal(isDeadHref("/ai/draft?mode=report", "provider"), false);
  assert.equal(isDeadHref("/ai/procedures", "provider"), false);
  assert.equal(isDeadHref("/dashboard/business/contracts", "corporate"), false);
});
