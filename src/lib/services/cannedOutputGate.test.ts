/**
 * cannedOutputGate.test.ts — owner answer ١١٥: a tool that shows canned output
 * says «قريباً», or loses the fake numbers.
 *
 * Every page below used to print a hard-coded result as if it had computed it:
 * a "translation" that ignored the text typed in, a "transcript" of a hearing
 * nobody uploaded, an inbox of two invented e-mails, contract portfolios, HR
 * answers, compliance scores, system logs, backup history and a revenue report.
 * Each one now renders `DashboardComingSoon` — the component the /ai pages
 * already use (direction-support, vault) — and the pins below name the exact
 * constant or string that is gone, so the fake cannot come back unnoticed.
 *
 * Two pages keep working and only lose a fake: the Najiz cleaner (a timer that
 * pretended to be "AI processing") and the template library (usage counters
 * nobody counted).
 *
 * Source is read as text (the pages are .tsx and import React), with comments
 * stripped first: the comments that explain each removal describe what was
 * removed.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LAWYER_AI_TOOL_BY_PERMISSION } from "../../constants/lawyerAiCatalog.ts";
import { TOOL_POINT_LABELS, TOOL_POINT_SOURCES, getLawyerAiBadge } from "../../constants/lawyerAiBadges.ts";
import { AI_TOOLS } from "../ai/tools.ts";
import { LAWYER_QUICK_TOOLS } from "../lawyerQuickTools.ts";

function src(rel: string): string {
  return readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
}

/** Source with block comments (JSX ones included) and line comments removed. */
function code(rel: string): string {
  return src(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // A line comment, but not the `//` inside "https://…".
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
}

const SOON_IMPORT = 'from "@/components/ui/DashboardComingSoon"';
const SRC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Every .ts/.tsx file under src, as [path relative to src, comment-stripped code]. */
function allSources(): [string, string][] {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const out: [string, string][] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        out.push([rel, code(rel)]);
      }
    }
  };
  walk(root);
  return out;
}

// ── The «قريباً» pages ──────────────────────────────────────────────────────

/** page → the canned constants / strings that must be gone from it. */
const SOON_PAGES: { page: string; gone: string[] }[] = [
  {
    page: "app/ai/legal-translate/page.tsx",
    gone: ['"@/components/translation/TranslationComponents"', '"@/constants/translationData"', "PROCESSING_STEPS", "setTimeout"],
  },
  {
    page: "app/ai/compare/page.tsx",
    gone: ['"./_compare-types"', '"./_result-view"', '"./_compare-components"', "PROCESSING_STEPS", "setTimeout"],
  },
  { page: "app/ai/transcriber/page.tsx", gone: ["MOCK_VERBATIM", "MOCK_LEGAL", "المتحدث الأول", "setTimeout"] },
  { page: "app/ai/mail-advisor/page.tsx", gone: ["MOCK_MAILS", "corp-123@nzamy.sa", "قمنا بإنشاء بريد", "شركة النجم للتوريد"] },
  { page: "app/ai/share-history/page.tsx", gone: ["MOCK_DOCS", "839210", "شركة التقنية المتقدمة", "handleHandleRevision"] },
  { page: "app/ai/corp/clm/page.tsx", gone: ["MOCK_CONTRACTS", "شركة الأمل للتوزيع", "٢٤٠,٠٠٠ ريال"] },
  { page: "app/ai/corp/corpmind/page.tsx", gone: ["MOCK_CONTRACTS", "MOCK_ANALYSIS", "شركة النجم", "setTimeout"] },
  { page: "app/ai/corp/hr/page.tsx", gone: ["MOCK_HR_RESPONSE", "LABOR_ALERTS", "StreamingText", "setTimeout"] },
  { page: "app/ai/corp/compliance/page.tsx", gone: ["COMPLIANCE_AREAS", "formatCorpComplianceReport", "setTimeout"] },
  { page: "app/dashboard/admin/system/page.tsx", gone: ["const LOGS", "Daily backup completed", "government_judge"] },
  { page: "app/dashboard/admin/system/backup/page.tsx", gone: ["BACKUPS", "آخر نسخة", "٩٤٪", "١٢.٤ GB", "setTimeout"] },
  { page: "app/dashboard/admin/reports/page.tsx", gone: ["COHORT_DATA", "CITIES", "FUNNEL_DATA", "ROLE_DIST", "٩٨١k", "48200"] },
];

for (const { page, gone } of SOON_PAGES) {
  test(`${page} renders «قريباً» and none of its canned output`, () => {
    const body = code(page);
    assert.ok(body.includes(SOON_IMPORT), `${page} does not import DashboardComingSoon`);
    assert.match(body, /<DashboardComingSoon\b/, `${page} does not render DashboardComingSoon`);
    for (const s of gone) assert.ok(!body.includes(s), `${page} still contains ${s}`);
  });
}

test("the canned translation and comparison fixtures are imported by nothing", () => {
  // The fixtures stay on disk (owner decision ٤: no source deletion without
  // its own decision) but leave the bundle: no file outside their own folder
  // imports them.
  const fixtures = [
    { mod: "translation/TranslationComponents", home: "components/translation/" },
    { mod: "constants/translationData", home: "components/translation/" },
    { mod: "/_compare-types", home: "app/ai/compare/_" },
    { mod: "/_result-view", home: "app/ai/compare/_" },
    { mod: "/_compare-components", home: "app/ai/compare/_" },
  ];
  const sources = allSources();
  assert.ok(sources.length > 500, `walked only ${sources.length} files — the walker broke`);
  for (const { mod, home } of fixtures) {
    const importers = sources
      .filter(([rel, body]) => !rel.startsWith(home) && new RegExp(`from "[^"]*${mod.replace(/[/.]/g, "\\$&")}"`).test(body))
      .map(([rel]) => rel);
    assert.deepEqual(importers, [], `${mod} is still imported by ${importers.join(", ")}`);
  }
});

test("the layouts of the two gated tools no longer advertise a working tool", () => {
  for (const layout of ["app/ai/legal-translate/layout.tsx", "app/ai/compare/layout.tsx"]) {
    const body = code(layout);
    assert.match(body, /قريباً/, `${layout} metadata does not say «قريباً»`);
  }
  assert.ok(!code("app/ai/legal-translate/layout.tsx").includes("ترجمة احترافية"));
});

// ── عصارة المرفقات (lawyer/firm half of /ai/analyze) ────────────────────────

test("عصارة المرفقات renders the real case-brief job for lawyer and firm", () => {
  const body = code("app/ai/analyze/_components/AttachmentSqueezer.tsx");
  assert.ok(body.includes("CaseBriefStudio"));
  assert.ok(!body.includes("DashboardComingSoon"));
  const studio = code("components/ai/caseBrief/CaseBriefStudio.tsx");
  assert.ok(studio.includes("useAiRun"));
  assert.ok(studio.includes('"case-brief"'));
  assert.ok(!studio.includes("MOCK_"));
  assert.doesNotMatch(studio, /Math\.random\(\)[\s\S]{0,200}setResult/, "a random result");
  assert.doesNotMatch(studio, /setTimeout\([\s\S]{0,200}setResult/);
  for (const s of [
    "@/lib/services/researchService", // the collector write: addToDesktop / addToSession
    "addToDesktop",
    "addToSession",
    "buildReportMarkdown",
    "إقرار باستلام الدفعة",
    "files.length * 18 + 12",
    "ثغرات مكتشفة",
    "setTimeout",
  ]) {
    assert.ok(!body.includes(s), `AttachmentSqueezer still contains ${s}`);
  }
});

test("/ai/analyze: lawyers, firms and admins get the case-brief studio; everyone else the gated analyzer and its notice", () => {
  // S3-01. The route serves two tools. The case brief's studio is drawn for
  // lawyer and firm, and for an admin, whom the run path lets through so a tool
  // in "staff" mode can be tried before it opens. Every other account, and a
  // guest, reads the gated client analyzer with its advisory notice above it
  // (owner item ١٨). Owner ٤١٧ (answer of 8 Nov 2026): «عصارة المرفقات» is for
  // lawyers and firms only, so the page's split and the tool's roles agree again.
  const page = code("app/ai/analyze/page.tsx");
  assert.ok(!page.includes(SOON_IMPORT));
  assert.match(page, /<SmartAnalyzer\b/);
  const studioAt = page.indexOf("<AttachmentSqueezer />");
  const noticeAt = page.indexOf("<AdvisoryTemplateNotice");
  const analyzerAt = page.indexOf("<SmartAnalyzer");
  assert.ok(studioAt > 0 && studioAt < noticeAt && noticeAt < analyzerAt, "the notice sits in the client branch only");
  assert.match(page.slice(0, studioAt), /user\.userType === "lawyer" \|\| user\.userType === "firm" \|\| user\.userType === "admin"/);
  assert.deepEqual([...AI_TOOLS["case-brief"].roles], ["lawyer", "firm"], "the studio's split follows the tool's roles");

  // Live for them, at the registry's price, and no longer «قريباً».
  const row = LAWYER_AI_TOOL_BY_PERMISSION["ai:analyze"];
  assert.notEqual(row.comingSoon, true);
  assert.equal(row.adminPricingKey, "lawyer.ai.analyze");
  assert.equal(TOOL_POINT_SOURCES["ai:analyze"], "case-brief");
  assert.equal(getLawyerAiBadge(row, "ar"), `${TOOL_POINT_LABELS["ai:analyze"]} نقطة`);

  // Still no quick tile, no sale row: this batch changes where it opens, not how it is sold.
  assert.deepEqual(LAWYER_QUICK_TOOLS.filter((t) => t.href.startsWith("/ai/analyze")).map((t) => t.id), []);
  const pricing = code("constants/pricing/pricing.lawyers.ts");
  for (const s of ["عصارة المرفقات", "Attachment digest", '"ai:analyze"']) {
    assert.ok(!pricing.includes(s), `pricing.lawyers.ts still sells the attachment tool: ${s}`);
  }
});

// ── /ai/micro: the contract cases open the real drafter, the rest are «قريباً» ──

test("/ai/micro has no canned output", () => {
  const page = readFileSync(path.join(SRC_DIR, "app/ai/micro/page.tsx"), "utf8");
  const body = code("app/ai/micro/page.tsx");
  assert.ok(!body.includes("setTimeout("), "the fake 2.5 s wait is back");
  assert.ok(!body.includes("MOCK"));
  assert.ok(!body.includes("buildOutput"), "the output builder is back");
  assert.ok(!body.includes("BetaReviewGate"));
  assert.ok(!body.includes("GatedToolScreen"));
  assert.ok(!body.includes("saveWorkflowRequest"));
  // Owner ٤١٧ (8 Nov): the contract drafter is a lawyer and firm tool, so the
  // three contract cases are gone; the general guidance tools take their place.
  assert.ok(!body.includes("/ai/contract-drafter"), "a micro account is not sent to a lawyer tool");
  assert.ok(!body.includes("CONTRACT_CASES"));
  assert.ok(!AI_TOOLS["contract-drafter"].roles.includes("micro"), "the drafter is lawyer and firm only");
  // Owner ١٢٢ (batch l12): the legal opinion is lawyer + firm only, so the quick answer is the guidance left.
  // l28 (owner ٩): the quick question's address is «المستشار القانوني الذكي» in its quick mode.
  assert.match(page, /const GUIDANCE_LINKS[\s\S]*href: "\/ai\/assistant\?mode=quick"/);
  assert.ok(!body.includes('href: "/ai/legal-opinion"'), "a micro account is not sent to the lawyer-only legal opinion");
  assert.ok(AI_TOOLS["quick-answer"].roles.includes("micro"), "quick-answer runs for a micro account");
  assert.ok(!AI_TOOLS["legal-opinion-consult"].roles.includes("micro"));
  assert.match(page, /const SOON_CASES[\s\S]*id: "warning_letter"[\s\S]*id: "complaint_reply"[\s\S]*id: "consultation"/);
  assert.ok(!/٥٠٠|500 نقطة/.test(body), "a price is typed by hand");
  assert.ok(body.includes("قريباً"));
});

// ── منقح ناجز: keeps working, loses the fake "AI" delay ──────────────────────

test("the Najiz cleaner runs at once, calls itself a text cleaner, and stays behind ConsultantGate", () => {
  const body = code("app/ai/najiz-optimizer/page.tsx");
  assert.ok(!body.includes(SOON_IMPORT), "the cleaner works; it must not be gated");
  // The 1.2s timer that wrapped the call, and the spinner copy it fed.
  assert.ok(!body.includes("1200"), "the 1.2s delay is back");
  assert.ok(!body.includes("setProcessing"), "the fake processing state is back");
  assert.ok(!body.includes("جارٍ التنقيح والتحليل"));
  const handler = /function handleOptimize\(\)\s*\{([\s\S]*?)\n  \}/.exec(body);
  assert.ok(handler, "handleOptimize not found");
  assert.ok(!handler[1].includes("setTimeout"), "handleOptimize defers the result again");
  assert.match(handler[1], /runNajizOptimizer\(inputText\)/);
  // The real cleaning function is still there.
  assert.match(body, /function runNajizOptimizer\(text: string\)/);
  // Named for what it is.
  assert.match(body, /منقّح نصوص/);
  assert.match(body, /<ConsultantGate>/);
});

// ── مكتبة القوالب: real templates, no invented usage counters ────────────────

test("the template library shows no usage counters", () => {
  const data = code("app/ai/templates/_data.tsx");
  assert.doesNotMatch(data, /\buses:/, "a template still carries a usage count");
  assert.ok(!data.includes("uses: 1247") && !data.includes("uses: 2891"));
  const page = code("app/ai/templates/page.tsx");
  assert.doesNotMatch(page, /\.uses\b/, "the page still prints a usage count");
  assert.ok(!page.includes("} استخدام"), "the «N استخدام» label is back");
});

// ── Dead share-link code ─────────────────────────────────────────────────────

test("useDraftState no longer mints a share link it never stores", () => {
  const hook = code("hooks/useDraftState.ts");
  assert.ok(!hook.includes("generateShareLink"));
  assert.ok(!hook.includes("Math.random"));
  assert.ok(!hook.includes("nzamy.sa/share/"));
  assert.ok(!existsSync(new URL("../../components/draft/steps/StepApproval.tsx", import.meta.url)),
    "the unimported draft StepApproval panel is back");
});

// ── The catalog, the nav and the hub say «قريباً» too ────────────────────────

test("the gated lawyer tools are «قريباً» on the hub and unpriced; the Najiz cleaner is not", () => {
  for (const id of ["ai:compare", "ai:legal-translate", "ai:transcriber", "ai:secretary"] as const) {
    const tool = LAWYER_AI_TOOL_BY_PERMISSION[id];
    assert.equal(tool.comingSoon, true, `${id} is not marked comingSoon`);
    assert.equal(getLawyerAiBadge(tool, "ar"), "قريباً");
    assert.ok(!(id in TOOL_POINT_LABELS), `${id} still has a hub point label`);
  }
  // The row «التفريغ الصوتي الذكي وأوامر السكرتير» sold the transcriber and
  // the secretary, both «قريباً» (fix round 1).
  const pricing = code("constants/pricing/pricing.lawyers.ts");
  for (const s of ["التفريغ الصوتي الذكي", '"ai:transcriber"', '"ai:secretary"']) {
    assert.ok(!pricing.includes(s), `pricing.lawyers.ts still sells ${s}`);
  }
  assert.notEqual(LAWYER_AI_TOOL_BY_PERMISSION["ai:najiz-optimizer"].comingSoon, true);
  // The registry's price (tools.ts): owner ٤١٦ (7 Nov 2026) set the AI condense at 15.
  assert.equal(TOOL_POINT_LABELS["ai:najiz-optimizer"], "١٥");
});

/** `{ href, badge }` for every nav row on one line, in the given constants file. */
function navRows(rel: string): { href: string; badge: string | null }[] {
  return src(rel).split("\n").flatMap((line) => {
    const href = /href: "([^"]+)"/.exec(line);
    if (!href || !/label: "/.test(line)) return [];
    return [{ href: href[1], badge: /badge: "([^"]+)"/.exec(line)?.[1] ?? null }];
  });
}

test("every nav row to a gated page is badged «قريباً» — the files navComingSoon.test.ts does not scan included", () => {
  const gated = new Set([
    "/ai/legal-translate", "/ai/compare", "/ai/transcriber", "/ai/mail-advisor", "/ai/share-history",
    "/ai/corp/clm", "/ai/corp/corpmind", "/ai/corp/hr", "/ai/corp/compliance",
    "/dashboard/admin/system", "/dashboard/admin/system/backup", "/dashboard/admin/reports",
    // The secretary's page says it is postponed by the owner (fix round 1).
    "/ai/secretary",
  ]);
  const files = [
    "constants/navigation.sidebars.legal.ts",
    "constants/navigation.sidebars.primary.ts",
    "constants/navigation.navbar.ts",
  ];
  const wrong: string[] = [];
  let seen = 0;
  for (const f of files) {
    for (const r of navRows(f)) {
      if (!gated.has(r.href)) continue;
      seen++;
      if (r.badge !== "قريباً") wrong.push(`${f}: ${r.href} badged «${r.badge ?? "(none)"}»`);
    }
  }
  // 17, not 19: N06-30 (13 Nov 2026) took the firm sidebar's /ai/corp/clm and /ai/corp/hr rows out.
  // 14, not 17: l9 row 54 took the three admin «قريباً» rows (system, backup,
  // reports) out of ADMIN_SIDEBAR (it is built from adminNavItems.ts now).
  // 11, not 14: l9 row 70 took the lawyer's /ai/legal-translate, /ai/transcriber
  // and /ai/compare rows (DashboardComingSoon pages) out of his menu.
  // 10, not 11: l16 C19 pointed ADMIN_NAV's «إعدادات النظام» row (/dashboard/admin/system) at the real
  // /dashboard/admin/settings page, so the navbar no longer links the «قريباً» page.
  // 5, not 10: owner item ١٧ (l24) took the navbar's secretary, LegalMail, HR
  // and CorpMind rows out — the top bar links no «قريباً» page at all now.
  assert.ok(seen >= 5, `found only ${seen} rows — the parser broke`);
  assert.deepEqual(wrong, []);
  // /ai/analyze is the live case brief for lawyer and firm (S3-01, S3-02): one
  // unbadged row in each of the two sidebars this file holds.
  // Segment-exact: /ai/analyze-strength (N06-32, a firm row) is another tool.
  const lawyerAnalyze = navRows("constants/navigation.sidebars.legal.ts").filter((r) => /^\/ai\/analyze(?:[/?#]|$)/.test(r.href));
  assert.equal(lawyerAnalyze.length, 2);
  for (const r of lawyerAnalyze) assert.equal(r.badge, null);
});

// ── Fix round 2: no other surface sells the secretary or the attachment tool ──

test("no pricing card, CTA, tile or canned answer sells the secretary or the attachment tool", () => {
  // The provider-elite plan card sold the secretary as a paid feature.
  const providers = code("constants/pricing/pricing.providers.ts");
  for (const s of ["السكرتير الذكي", "Smart Secretary"]) {
    assert.ok(!providers.includes(s), `pricing.providers.ts still sells ${s}`);
  }

  // The drafter's «ملف ثقيل؟ استعن بعصارة المرفقات» callout and its button.
  const stepCase = code("components/draft/steps/StepCase.tsx");
  for (const s of ['href="/ai/analyze"', "عصارة المرفقات", "الانتقال للعصارة"]) {
    assert.ok(!stepCase.includes(s), `StepCase still promotes the attachment tool: ${s}`);
  }

  // The public lawyer-services tiles: no tile sends a visitor to the
  // secretary as running automation; the deadline tile opens the real radar.
  const services = code("app/services/lawyers/page.tsx");
  assert.ok(!services.includes('href: "/ai/secretary"'), "a services tile still links the secretary");
  assert.ok(!services.includes("سكرتيرك الذي لا ينام"));
  assert.match(services, /href: "\/dashboard\/lawyer\/deadlines",\s*icon: \w+,\s*labelAr: "حارس المهل النظامية"/);

  // Fix round 3: the radar tile lives under the LAWYER role (the radar is a
  // lawyer-only page, routeAccess.ts), not under «معقّب / مراجع دوائر»
  // (a provider account), and no courts-role stat sells the radar or an early
  // reminder that waits on an unscheduled cron.
  const roleBlock = (id: string) => {
    const start = services.indexOf(`id: "${id}",`);
    assert.ok(start >= 0, `role ${id} not found`);
    const next = services.indexOf('\n  {\n    id: "', start + 1);
    return services.slice(start, next < 0 ? services.indexOf("\n];", start) : next);
  };
  assert.ok(roleBlock("lawyer").includes('href: "/dashboard/lawyer/deadlines"'), "the radar tile is not under the lawyer role");
  const courts = roleBlock("courts");
  assert.ok(!courts.includes("/dashboard/lawyer/deadlines"), "the courts role still links the lawyer-only radar");
  const courtsStats = courts.slice(courts.indexOf("stats: ["), courts.indexOf("tools: ["));
  for (const s of ["عدّاد المهل", "إنذار مبكر", "المهل", "تنبيه"]) {
    assert.ok(!courtsStats.includes(s), `a courts-role stat still mentions ${s}`);
  }
  assert.ok(!courts.includes("حصن وقائي"));

  // The floating assistant's canned answer and the firm secretary's menu row.
  const answers = code("components/floating/types.ts");
  for (const s of ["تفعيل السكرتير الذكي", "يجدول تلقائياً"]) {
    assert.ok(!answers.includes(s), `the floating assistant still promises: ${s}`);
  }
  const floating = code("components/floating/constants/floatingServices.tsx");
  const secretaryRows = floating.split("\n").filter((l) => l.includes('href: "/ai/secretary"'));
  assert.ok(secretaryRows.length >= 1, "the firm secretary row is gone — update this pin");
  for (const row of secretaryRows) {
    assert.match(row, /badge: "قريباً"/, "the floating secretary row is not badged «قريباً»");
    assert.ok(!row.includes("تلخيص وتفريغ وتنبيه"));
    // floatingLinks.test.ts reads every quoted string after `href:` on the
    // line as a link, so the badge must come BEFORE the href.
    assert.ok(row.indexOf("badge:") < row.indexOf("href:"), "the badge must precede href on the line");
  }

  // The firm dashboard's header button and AI quick tile, like the lawyer tile.
  assert.ok(!code("app/dashboard/firm/page.tsx").includes('"/ai/secretary"'), "the firm dashboard still offers the secretary");
});

test("a client sees the working analyzer card on the hub, not the lawyer tool's «قريباً»", () => {
  // /ai/analyze renders AttachmentSqueezer only for lawyer, firm and admin
  // accounts; everyone else gets SmartAnalyzer. The hub uses the same split.
  const lawyerSide = 'user.userType === "lawyer" || user.userType === "firm" || user.userType === "admin"';
  assert.ok(code("app/ai/analyze/page.tsx").includes(lawyerSide), "analyze/page.tsx changed its split — update the hub to match");
  const hub = code("app/ai/_hub/hubCards.ts"); // l24: the hub's cards moved out of AiHub.tsx
  assert.match(hub, /const CLIENT_ANALYZE_CARD\b/);
  assert.ok(hub.includes(lawyerSide), "the hub does not use the analyzer page's lawyer/firm split");
  assert.match(hub, /t\.id === "ai:analyze" \? CLIENT_ANALYZE_CARD : t/);
});

test("a settled run never offers a charged button again: the review step and the negotiator", () => {
  const step = code("components/contracts/steps/review/StepRAiReview.tsx");
  assert.ok(step.includes('const settled = phase === "review" || phase === "done" || stillRunning;'));
  const usable = step.slice(step.indexOf("function UsableReview"));
  assert.ok(usable.indexOf("settled ?") < usable.indexOf("<StepSubmit"), "the settled branch comes before the charged form");
  assert.ok(usable.indexOf("settled ?") > -1);

  const page = code("app/ai/contract-negotiator/page.tsx");
  assert.ok(page.includes('const settled = run.phase === "review" || run.phase === "done" || run.code === RUN_STILL_RUNNING_CODE;'));
  assert.ok(page.indexOf("{!settled && (") > -1);
  assert.ok(page.indexOf("{!settled && (") < page.indexOf("حلّل وفاوض"), "the charged button is inside it");
});

test("contract-negotiator runs the real job", () => {
  const page = code("app/ai/contract-negotiator/page.tsx");
  assert.match(page, /useAiRun/);
  assert.ok(page.includes('run.start("contract-negotiator"'));
  // tool-status, through the one reader: any answer but a 200 saying usable is a no.
  assert.ok(page.includes('useToolUsable("contract-negotiator")'));
  assert.ok(code("hooks/useToolUsable.ts").includes("readToolUsable(tool)"));
  assert.ok(code("lib/ai/toolStatusClient.ts").includes("/api/v1/ai/tool-status"));
  assert.doesNotMatch(page, /MOCK_|BetaReviewGate|GatedToolScreen|setTimeout\(|Math\.random/);

  // The price is inside the usable branch only: the default export, which decides, never names it.
  const gate = page.slice(page.indexOf("export default function ContractNegotiatorPage"), page.indexOf("function riskTone"));
  assert.ok(gate.includes("مفاوض العقود — قريباً"));
  assert.ok(gate.includes("usable === null"));
  assert.ok(gate.includes("<NegotiatorTool"));
  assert.doesNotMatch(gate, /CONTRACT_NEGOTIATOR_PRICE|نقطة|١٥٠|150/);
  assert.ok(page.includes('`حلّل وفاوض — ${points} نقطة`'));
  assert.ok(page.includes('const points = CONTRACT_NEGOTIATOR_PRICE.toLocaleString("ar-SA")'));
  assert.doesNotMatch(page, /[%٪]/);

  // The result, per the section.
  for (const part of ["NEGOTIATOR_STANCE_AR", "الموقف الاحتياطي", "<CitationCheckList", "<AiResultActions", "RUN_HELD_MESSAGE_AR"]) assert.ok(page.includes(part), part);
});

test("quick answer and case brief read tool-status before any price or form: no price, then a 423", () => {
  const gates: Array<[string, string, string, string, string]> = [
    // l28 (owner ٩): the quick answer is a mode of /ai/assistant; its gate is the exported QuickAnswerMode.
    ["app/ai/assistant/_QuickAnswerMode.tsx", "quick-answer", "export function QuickAnswerMode", "function QuickAnswerTool", "<QuickAnswerTool"],
    ["components/ai/caseBrief/CaseBriefStudio.tsx", "case-brief", "export default function CaseBriefStudio", "function CaseBriefTool", "<CaseBriefTool"],
  ];
  for (const [file, tool, gateStart, toolStart, mount] of gates) {
    const page = code(file);
    assert.ok(page.includes(`useToolUsable("${tool}")`), file);
    const at = page.indexOf(gateStart);
    const end = page.indexOf(toolStart);
    assert.ok(at >= 0 && end >= 0, file);
    const gate = at < end ? page.slice(at, end) : page.slice(at);
    assert.ok(gate.includes("usable === null"), file);
    assert.ok(gate.includes("جارٍ التحقق…"), file);
    assert.match(gate, /<DashboardComingSoon[\s\S]*قريباً/, file);
    assert.ok(gate.includes(mount), file);
    assert.doesNotMatch(gate, /PRICE|aiToolPriceText|نقطة/, `${file}: the gate names no price`);
    assert.doesNotMatch(gate, /useAiRun|<textarea|<input/, `${file}: the gate holds no form`);
    // R4: the waiting stage stays mounted in the tool.
    assert.ok(page.includes("<AiThinkingStage"), file);
  }
});

test("the hub's corporate compliance card says «قريباً», and no hub card for a gated page is «جديد»", () => {
  const hub = code("app/ai/_hub/hubCards.ts"); // l24: the hub's cards moved out of AiHub.tsx
  const card = (id: string) => hub.split("\n").find((l) => l.includes(`id: "${id}"`)) ?? "";
  assert.match(card("ai:corp:compliance"), /badgeAr: "قريباً"/);
  // /ai/tracker redirects to the gated CorpMind page.
  assert.match(card("ai:tracker"), /badgeAr: "قريباً"/);
  assert.doesNotMatch(card("ai:tracker"), /badge: "جديد"/);
  // A comingSoon catalog tool is not described as part of the credit catalog.
  assert.match(hub, /tool\.comingSoon\s*\?/);
});
