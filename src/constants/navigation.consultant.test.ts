/**
 * navigation.consultant.test.ts — Art. 18 of نظام المحاماة (owner ١٧٣ / ٢١٩).
 *
 * An independent legal consultant (مستشار قانوني) may not plead or manage
 * hearings, so his sidebar carries none of the tools on
 * CONSULTANT_BLOCKED_PREFIXES, in either lawyer variant (full and the Saudi
 * one; the lite sidebar is gone since owner ٢٦٤). Everything else he keeps, and
 * an advocate's sidebar is exactly what it was before practice_kind existed.
 *
 * Run: npx -y node@22 --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.consultant.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { FIRM_ROLE_ALLOWED_HREFS, getSidebarByUserType, withoutConsultantBlockedItems } from "./navigation.sidebars.ts";
import { isConsultantAllowedPath } from "../lib/auth/consultantScope.ts";
import { isConsultantBlockedPath, type PracticeKind } from "../lib/auth/practiceKind.ts";
import type { SidebarGroup, SidebarItem } from "./navigation.types.ts";

function lawyerSidebar(
  mode: "light" | "full",
  practiceKind?: PracticeKind | null,
  country: string | null = null,
): SidebarGroup[] {
  return getSidebarByUserType("lawyer", mode, null, [], null, null, null, false, country, practiceKind);
}

function hrefsOf(groups: SidebarGroup[]): string[] {
  const out: string[] = [];
  const walk = (items: SidebarItem[]) => {
    for (const item of items) {
      out.push(item.href);
      if (item.children) walk(item.children);
    }
  };
  for (const group of groups) walk(group.items);
  return out;
}

const VARIANTS: Array<{ name: string; mode: "light" | "full"; country: string | null }> = [
  { name: "full", mode: "full", country: null },
  { name: "full, Saudi", mode: "full", country: "SA" },
];

test("the advocate sidebar carries the court tools (so the checks below are not vacuous)", () => {
  const hrefs = hrefsOf(lawyerSidebar("full", "advocate"));
  for (const href of ["/dashboard/lawyer/hearings", "/ai/wargaming", "/ai/najiz-optimizer"]) {
    assert.ok(hrefs.includes(href), `${href} should be on the advocate sidebar`);
  }
});

test("the consultant sidebar has no blocked href, in every lawyer variant", () => {
  for (const { name, mode, country } of VARIANTS) {
    const blocked = hrefsOf(lawyerSidebar(mode, "consultant", country)).filter(isConsultantBlockedPath);
    assert.deepEqual(blocked, [], `${name}: blocked hrefs left on the consultant sidebar`);
  }
});

// 22-23 Nov 2026 (owner): the independent consultant sees the library only. The two tests that stood
// here ("keeps contracts, consultations, the legal opinion, clients and documents" and "is the advocate
// one minus the blocked items") pinned the opposite rule and are replaced by the allowlist tests below.

const LIBRARY_ONLY_HREFS = [
  "/dashboard/lawyer", "/laws", "/laws/my", "/marketplace", "/marketplace/post",
  "/dashboard/lawyer/join-office", "/dashboard/lawyer/profile", "/notifications", "/settings",
];

test("(a) the independent consultant sees the library, the market as a client, his account — and nothing else", () => {
  for (const { name, mode, country } of VARIANTS) {
    const hrefs = hrefsOf(lawyerSidebar(mode, "consultant", country));
    assert.deepEqual(hrefs, LIBRARY_ONLY_HREFS, name);
    for (const href of hrefs) assert.ok(isConsultantAllowedPath(href), `${href} is on the sidebar but not on the allowlist`);
  }
});

test("(a) the lawyer's tools, consultations and the provider side of the market are not on the consultant's sidebar", () => {
  const hrefs = hrefsOf(lawyerSidebar("full", "consultant", "SA"));
  for (const href of [
    "/dashboard/lawyer/contracts", "/dashboard/lawyer/consultations", "/ai/legal-opinion", "/ai/draft", "/ai/contracts",
    "/dashboard/lawyer/clients", "/dashboard/lawyer/documents", "/dashboard/lawyer/finance", "/dashboard/lawyer/vault",
    "/dashboard/lawyer/cases", "/dashboard/lawyer/marketplace", "/marketplace/collaborate", "/ai/global", "/ai/assistant",
  ]) {
    assert.ok(!hrefs.includes(href), `${href} must not be on the consultant sidebar`);
  }
  // the multi-role addons cannot widen it either
  const withAddons = getSidebarByUserType("lawyer", "full", null, ["notary", "bailiff", "arbitrator"], null, null, null, false, "SA", "consultant");
  assert.deepEqual(hrefsOf(withAddons), LIBRARY_ONLY_HREFS);
});

test("(b) an advocate, a firm and a firm legal_consultant / external_of_counsel member are exactly what they were", () => {
  // the advocate: the full list, with the court tools
  const advocate = hrefsOf(lawyerSidebar("full", "advocate"));
  for (const href of ["/dashboard/lawyer/contracts", "/dashboard/lawyer/consultations", "/ai/legal-opinion", "/dashboard/lawyer/clients", "/ai/wargaming"]) {
    assert.ok(advocate.includes(href), href);
  }
  // a firm member drawn the firm menu keeps their role's list, whatever the session's practice kind
  for (const role of ["legal_consultant", "external_of_counsel"] as const) {
    const before = getSidebarByUserType("firm", "full", null, [], null, null, role, false, null);
    const withKind = getSidebarByUserType("firm", "full", null, [], null, null, role, false, null, "consultant");
    assert.deepEqual(withKind, before, `${role}: practice kind is ignored in the firm menu`);
    assert.deepEqual(
      hrefsOf(before).filter((h) => !h.includes("?")).sort(),
      [...FIRM_ROLE_ALLOWED_HREFS[role]].filter((h) => !h.includes("?")).sort().filter((h) => hrefsOf(before).includes(h)),
      role,
    );
    assert.ok(hrefsOf(before).includes("/ai/draft"), `${role} keeps the drafting tool`);
  }
  assert.ok(hrefsOf(getSidebarByUserType("firm", "full", null, [], null, null, "managing_partner", false, null)).includes("/dashboard/firm"));
});

test("(d) a blank, unknown or odd practice kind never gives a lawyer the consultant's menu", () => {
  const advocate = lawyerSidebar("full", "advocate");
  for (const kind of [undefined, null, "", "Consultant", "CONSULTANT", "unknown", " consultant"]) {
    assert.deepEqual(lawyerSidebar("full", kind as PracticeKind | null | undefined), advocate, JSON.stringify(kind));
  }
});

test("an admin simulating the consultant is drawn the same library-only menu (UI only)", () => {
  assert.deepEqual(hrefsOf(lawyerSidebar("full", "consultant")), LIBRARY_ONLY_HREFS);
});

test("the consultant menu has no «قريباً» row", () => {
  for (const g of lawyerSidebar("full", "consultant", "SA")) for (const i of g.items) assert.equal(i.badge, undefined, i.href);
});

test("the advocate sidebar is unchanged: advocate, null and no argument all agree", () => {
  for (const { name, mode, country } of VARIANTS) {
    const before = lawyerSidebar(mode, undefined, country);
    assert.deepEqual(lawyerSidebar(mode, "advocate", country), before, `${name}: advocate`);
    assert.deepEqual(lawyerSidebar(mode, null, country), before, `${name}: null`);
  }
});

test("practice_kind is a lawyer field: other account types ignore it", () => {
  for (const userType of ["firm", "individual", "admin", "provider"] as const) {
    assert.deepEqual(
      getSidebarByUserType(userType, "full", null, [], null, null, null, false, null, "consultant"),
      getSidebarByUserType(userType, "full", null, [], null, null, null, false, null),
      userType,
    );
  }
});

test("a group the filter empties is dropped; groups and items it does not touch are kept", () => {
  const groups: SidebarGroup[] = [
    {
      title: "الجلسات", titleEn: "Hearings",
      items: [
        { label: "الجلسات", labelEn: "Hearings", href: "/dashboard/lawyer/hearings", icon: "CalendarCheck" },
        { label: "المهل", labelEn: "Deadlines", href: "/dashboard/lawyer/deadlines?tab=open", icon: "Timer" },
      ],
    },
    {
      title: "أدوات", titleEn: "Tools",
      items: [
        {
          label: "أب", labelEn: "Parent", href: "/ai/draft", icon: "PencilSimple",
          children: [
            { label: "محاكي", labelEn: "Wargaming", href: "/ai/wargaming/new", icon: "Scales" },
            { label: "مراجع", labelEn: "Brief checker", href: "/ai/brief-checker", icon: "Scan" },
          ],
        },
      ],
    },
  ];
  const out = withoutConsultantBlockedItems(groups);
  assert.equal(out.length, 1);
  assert.equal(out[0].titleEn, "Tools");
  assert.deepEqual(hrefsOf(out), ["/ai/draft", "/ai/brief-checker"]);
});

// ── The lawyer's case file (controller ruling on the Task 2.3 review) ────────
// The hearing, stage and deadline writes refuse a consultant with 403 (Art. 18),
// so the case page must not offer him their controls: it reads practiceKind,
// every trigger sits behind `courtWritesAllowed`, and each of the three tabs
// shows the Art. 18 note instead. Source-level, because the page is a React
// screen `node --test` cannot render.

const CASE_PAGE = readFileSync(
  path.join(process.cwd(), "src", "app", "dashboard", "lawyer", "cases", "[id]", "page.tsx"),
  "utf8",
);

test("the lawyer case page reads practiceKind and gates its court controls", () => {
  assert.match(CASE_PAGE, /user\.practiceKind === "consultant"/);
  // B-05: the two links out need only the consultant rule; every write also
  // needs a firm role the hearings page admits.
  assert.match(CASE_PAGE, /const courtToolsAllowed = !user\.loading && user\.practiceKind !== "consultant";/);
  assert.match(CASE_PAGE, /const courtWritesAllowed = courtToolsAllowed && firmRoleCourtOk;/);
  const links = new Set(['href="/dashboard/lawyer/hearings"', 'href="/ai/wargaming"']);
  const triggers = [
    "setShowAddHearing(true)",
    'href="/dashboard/lawyer/hearings"',
    'href="/ai/wargaming"',
    "setShowAddStage(true)",
    "setEditingStage(s)",
    "setShowAddDeadline(true)",
    "handleDeadlineAction(d, next, reason)",
  ];
  for (const trigger of triggers) {
    const at = CASE_PAGE.indexOf(trigger);
    assert.ok(at > 0, `${trigger} not found on the case page`);
    assert.equal(CASE_PAGE.indexOf(trigger, at + 1), -1, `${trigger} appears twice; gate every one`);
    const before = CASE_PAGE.slice(Math.max(0, at - 400), at);
    if (links.has(trigger)) assert.match(before, /courtToolsAllowed/, `${trigger} is not behind courtToolsAllowed`);
    else assert.match(before, /courtWritesAllowed/, `${trigger} is not behind courtWritesAllowed`);
  }
});

test("each court tab of the case page shows the Art. 18 note to a consultant", () => {
  for (const tab of ["hearings", "stages", "deadlines"]) {
    const start = CASE_PAGE.indexOf(`{activeTab === "${tab}" && (`);
    assert.ok(start > 0, `${tab} tab not found`);
    const end = CASE_PAGE.indexOf("{activeTab === ", start + 1);
    const body = CASE_PAGE.slice(start, end);
    assert.match(body, /courtWritesRefused && <ConsultantBlockedNote/, `${tab} tab has no consultant note`);
  }
});

// ── The lawyer dashboard and case list (advisor sweep after the ruling) ──────
// The «المواعيد القادمة» and «مواعيد حرجة» cards, the urgent hearings banner and
// the «جدول الجلسات» quick action are hearings tools on the consultant's own
// dashboard; the case list links to the hearings diary and the wargaming tool.

const read = (...parts: string[]) => readFileSync(path.join(process.cwd(), "src", "app", ...parts), "utf8").replace(/\r\n/g, "\n");

test("the lawyer dashboard hides the hearings and deadlines cards and the urgent banner from a consultant", () => {
  const page = read("dashboard", "lawyer", "page.tsx");
  for (const needle of [
    'const isConsultant = practiceKind === "consultant";',
    "{soonestUrgent && !isConsultant && (",
    "{/* Upcoming Hearings */}\n        {!isConsultant && (",
    "{/* Critical Deadlines */}\n        {!isConsultant && (",
    // A full class string each way, so Tailwind sees both.
    'isConsultant ? "grid grid-cols-1 gap-5" : "grid grid-cols-1 lg:grid-cols-3 gap-5"',
    "isConsultantBlockedPath(item.href)",
  ]) {
    assert.ok(page.includes(needle), `the lawyer dashboard is missing: ${needle}`);
  }
});

test("the lawyer case list hides the hearings and wargaming links from a consultant", () => {
  const page = read("dashboard", "lawyer", "cases", "page.tsx");
  assert.ok(page.includes('user.practiceKind === "consultant"'), "the case list does not read practiceKind");
  for (const href of ['href="/dashboard/lawyer/hearings"', 'href="/ai/wargaming"']) {
    const at = page.indexOf(href);
    assert.ok(at > 0, `${href} not found`);
    assert.equal(page.indexOf(href, at + 1), -1, `${href} appears twice`);
    assert.ok(
      page.slice(Math.max(0, at - 200), at).includes("!isConsultant && ("),
      `${href} is not hidden from a consultant`,
    );
  }
});

test("the /ai hub drops the court tools from a consultant's grid", () => {
  const page = read("ai", "_hub", "hubCards.ts"); // seo1: the hub moved behind a server page; l24: its cards and rules to hubCards.ts
  assert.ok(
    page.includes('if (user.practiceKind === "consultant" && isConsultantBlockedPath(t.href)) return false;'),
    "the /ai hub's allowedTools filter does not drop the court tools for a consultant",
  );
});

test("a consultant who is an active firm member keeps the lawyer menu minus the Art. 18 tools on his own lawyer pages (the proxy's rule)", () => {
  for (const country of [null, "SA"]) {
    const member = getSidebarByUserType("lawyer", "full", null, [], null, null, null, false, country, "consultant", null, null, true);
    const expected = withoutConsultantBlockedItems(getSidebarByUserType("lawyer", "full", null, [], null, null, null, false, country, "advocate"));
    assert.deepEqual(member, expected, String(country));
    assert.notDeepEqual(hrefsOf(member), LIBRARY_ONLY_HREFS);
    for (const h of hrefsOf(member)) assert.equal(isConsultantBlockedPath(h), false, h);
  }
  // without the membership flag he is the independent one
  assert.deepEqual(
    hrefsOf(getSidebarByUserType("lawyer", "full", null, [], null, null, null, false, null, "consultant", null, null, false)),
    LIBRARY_ONLY_HREFS,
  );
});

test("the consultant's marketplace rows are the client side only", () => {
  const hrefs = hrefsOf(lawyerSidebar("full", "consultant", "SA")).filter((h) => h.startsWith("/marketplace"));
  assert.deepEqual(hrefs, ["/marketplace", "/marketplace/post"]);
  for (const h of hrefs) assert.equal(isConsultantAllowedPath(h), true, h);
});
