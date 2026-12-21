/**
 * Owner ٤١٧, answer of 8 Nov 2026 (it reverses his 7 Nov answer): «الصائغ
 * القانوني» و«محترف العقود» و«مفاوض العقود» و«عصارة المرفقات» are for licensed
 * lawyers and law firms only; individuals and companies get only the general
 * guidance tools. Controller ruling: every working tool but the quick answer,
 * the two legal-opinion types and the library's own assistant is lawyer/firm
 * only. The legal consultant (م ١٨, `practice_kind = 'consultant'`) stays out of
 * the pleading tools. The role matrix below is every tool × every account type
 * × the consultant flag, through the one rule the run path and tool-status share
 * (toolRoleRefusal); the run route's own path (startRunWith) is exercised too.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AI_TOOLS, LAWYER_FIRM_ROLES, REGISTERED_ROLES } from "./tools.ts";
import { toolRoleRefusal } from "./aiToolsConfig.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import { libraryToolRefusal, LIBRARY_AI_TIERS, LIBRARY_TOOL_PLANS_HREF, proPlanOnSaleFor } from "./libraryToolRefusal.ts";

const src = (rel: string) => readFileSync(join(process.cwd(), "src", rel), "utf8").replace(/\r\n/g, "\n");

/** The two test tools and the library's own assistant keep their own lists. */
const NOT_CUSTOMER_TOOLS = new Set(["echo-fast", "echo-job", "library-assistant"]);
const PLEADING_TOOLS = ["analyze-strength", "brief-check", "legal-drafter", "najiz-optimizer", "sayegh-v2", "wargaming"];
/** Owner ١٤٦ (batch l12): reserved for the advocate and the firm, not pleading. (The paid-term exception was withdrawn on 22-23 Nov 2026.) */
const RESERVED_TOOLS = ["contracts-pro", "due-diligence", "legal-opinion-consult", "legal-opinion-letter", "legal-research", "legal-study"];
const OUTSIDERS = ["", "client", "arbitrator", "translator"];
const KINDS = ["advocate", "consultant", null] as const;

test("REGISTERED_ROLES is profiles.user_type without admin", () => {
  const db = src("types/database.ts");
  const line = /export type UserType = ([^;]+);/.exec(db);
  assert.ok(line, "database.ts has its UserType union");
  const types = [...line[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((t) => t !== "admin");
  assert.deepEqual([...REGISTERED_ROLES].sort(), types.sort());
});

/**
 * The controller's table for owner ٤١٧ (8 Nov 2026): general guidance for every
 * account, the rest for lawyers and firms. Owner ١٢٢ (batch l12) moved the two
 * legal-opinion types to lawyers and firms.
 */
const GENERAL_GUIDANCE_TOOLS = ["quick-answer"];
const LAWYER_FIRM_TOOLS = [
  "analyze-strength", "assistant", "brief-check", "canvas-card", "case-brief", "communicate", "contract-drafter",
  "contract-negotiator", "contract-review", "contracts-pro", "due-diligence", "legal-drafter", "legal-opinion-consult", "legal-opinion-letter", "legal-research", "legal-study",
  "najiz-optimizer", "sayegh-v2", "wargaming",
];

/** Owner ١٢٣ (20 Nov 2026, batch l12): the simplified contract drafter, for the individual and the business; l27 (owner q٦٤): and the small business. */
const CLIENT_ONLY_TOOLS = ["simple-contract"];
/** Owner v9 (16 Dec 2026), rule ح١٢: «خطاب رسمي», for the company and the small establishment. */
const BUSINESS_ONLY_TOOLS = ["business-letter"];
/** Q181 (batch l13): «مساعد نظامي»'s free legal questions — the individual's 5 only. */
const INDIVIDUAL_ONLY_TOOLS = ["floating"];

test("owner ٤١٧ (8 Nov): the role table — general guidance for every account, every other tool for lawyers and firms", () => {
  assert.deepEqual([...LAWYER_FIRM_ROLES], ["lawyer", "firm"]);
  const customer = Object.keys(AI_TOOLS).filter((id) => !NOT_CUSTOMER_TOOLS.has(id)).sort();
  assert.deepEqual(customer, [...GENERAL_GUIDANCE_TOOLS, ...LAWYER_FIRM_TOOLS, ...CLIENT_ONLY_TOOLS, ...BUSINESS_ONLY_TOOLS, ...INDIVIDUAL_ONLY_TOOLS].sort(), "a tool joined or left the registry: give it a row here");
  for (const id of CLIENT_ONLY_TOOLS) assert.deepEqual([...AI_TOOLS[id].roles], ["individual", "corporate", "micro"], id);
  for (const id of BUSINESS_ONLY_TOOLS) assert.deepEqual([...AI_TOOLS[id].roles], ["corporate", "micro"], id);
  for (const id of INDIVIDUAL_ONLY_TOOLS) assert.deepEqual([...AI_TOOLS[id].roles], ["individual"], id);
  for (const id of GENERAL_GUIDANCE_TOOLS) assert.equal(AI_TOOLS[id].roles, REGISTERED_ROLES, id);
  for (const id of LAWYER_FIRM_TOOLS) assert.deepEqual([...AI_TOOLS[id].roles], ["lawyer", "firm"], id);
});

test("owner ١٢٢: government no longer reaches the legal opinion; the library assistant and the test tools keep their lists", () => {
  for (const id of ["legal-opinion-consult", "legal-opinion-letter", "legal-research", "legal-study", "due-diligence"]) assert.ok(!AI_TOOLS[id].roles.includes("government"), id);
  assert.deepEqual(
    [...AI_TOOLS["library-assistant"].roles],
    ["individual", "lawyer", "firm", "corporate", "provider", "micro", "government", "ngo"],
    "the library's assistant is gated by its own tier rule, not widened here",
  );
  for (const id of ["echo-fast", "echo-job"]) assert.deepEqual([...AI_TOOLS[id].roles], ["lawyer", "firm"], id);
});

test("the consultant lock is on the pleading tools (Art. 18, decision 407, ruling R1) and the owner ١٤٦ reserved tools", () => {
  const blocked = Object.values(AI_TOOLS).filter((t) => t.consultantBlocked).map((t) => t.id).sort();
  assert.deepEqual(blocked, [...PLEADING_TOOLS, ...RESERVED_TOOLS].sort());
  // Owner decision (22-23 Nov 2026): the consultant's tools are an allowlist. Today: the library assistant alone.
  const allowed = Object.values(AI_TOOLS).filter((t) => t.consultantAllowed === true).map((t) => t.id).sort();
  assert.deepEqual(allowed, ["library-assistant"]);
  for (const id of allowed) assert.equal(AI_TOOLS[id].consultantBlocked, false, `${id} is both allowed and blocked`);
});

test("the matrix: each tool × each account type × the consultant flag", () => {
  let cases = 0;
  for (const spec of Object.values(AI_TOOLS)) {
    for (const userType of [...REGISTERED_ROLES, "admin", ...OUTSIDERS]) {
      for (const practiceKind of KINDS) {
        const got = toolRoleRefusal(spec, { userType, practiceKind });
        let want: "role" | "consultant_blocked" | null;
        if (userType === "admin") want = null;
        else if (!spec.roles.includes(userType)) want = "role";
        else if (practiceKind === "consultant" && (spec.consultantBlocked || spec.consultantAllowed !== true)) want = "consultant_blocked";
        else want = null;
        assert.equal(got, want, `${spec.id} × ${userType || "(empty)"} × ${practiceKind}`);
        // A consultant who is an active firm member keeps the firm role's tools: only the flagged ones stay shut.
        if (practiceKind === "consultant" && userType !== "admin" && spec.roles.includes(userType)) {
          assert.equal(
            toolRoleRefusal(spec, { userType, practiceKind, firmMember: true }),
            spec.consultantBlocked ? "consultant_blocked" : null,
            `${spec.id} × ${userType} × consultant firm member`,
          );
        }
        cases++;
      }
    }
  }
  assert.ok(cases > 600, `only ${cases} cases`);

  // The rows the owner named, spelled out: the four he named and the rest of the
  // controller's list are refused to every account but lawyer and firm.
  for (const userType of ["individual", "corporate", "micro", "provider", "government", "ngo"]) {
    const caller = { userType, practiceKind: null };
    for (const id of LAWYER_FIRM_TOOLS) assert.equal(toolRoleRefusal(AI_TOOLS[id], caller), "role", `${userType} × ${id}`);
    for (const id of GENERAL_GUIDANCE_TOOLS) assert.equal(toolRoleRefusal(AI_TOOLS[id], caller), null, `${userType} runs ${id}`);
  }
  for (const userType of ["lawyer", "firm"]) {
    for (const id of [...LAWYER_FIRM_TOOLS, ...GENERAL_GUIDANCE_TOOLS]) {
      assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType, practiceKind: "advocate" }), null, `${userType} runs ${id}`);
    }
  }
  for (const id of [...PLEADING_TOOLS, ...RESERVED_TOOLS]) {
    assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType: "lawyer", practiceKind: "consultant" }), "consultant_blocked", id);
    assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType: "lawyer", practiceKind: "advocate" }), null, id);
  }
  // An independent consultant runs the library assistant alone (22-23 Nov 2026); the other advice
  // tools a consultant used to keep are shut to him, and stay open to an advocate and a firm member.
  for (const id of ["quick-answer", "contract-review", "assistant", "communicate"]) {
    assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType: "lawyer", practiceKind: "consultant" }), "consultant_blocked", id);
    assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType: "lawyer", practiceKind: "consultant", firmMember: true }), null, `${id} (firm member)`);
    assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType: "lawyer", practiceKind: "advocate" }), null, `${id} (advocate)`);
  }
  assert.equal(toolRoleRefusal(AI_TOOLS["library-assistant"], { userType: "lawyer", practiceKind: "consultant" }), null);
  // Fail closed on the membership: anything but a literal true is the independent consultant.
  for (const firmMember of [undefined, false, "true" as unknown as boolean, 1 as unknown as boolean]) {
    assert.equal(toolRoleRefusal(AI_TOOLS["quick-answer"], { userType: "lawyer", practiceKind: "consultant", firmMember }), "consultant_blocked");
  }
  // A blank or unknown practice kind never locks a lawyer out.
  for (const practiceKind of [null, "", "Consultant", "unknown"]) {
    assert.equal(toolRoleRefusal(AI_TOOLS["quick-answer"], { userType: "lawyer", practiceKind }), null, String(practiceKind));
  }
});

// ── the library paywall stays, and says so in each tool's name ───────────────

test("proPlanOnSaleFor: only the account types the price book sells a Pro-or-higher plan to", () => {
  // TIER_RANK in access-control.ts: the library AI's rule is rank >= pro.
  const ac = src("lib/access-control.ts");
  const block = /export const TIER_RANK[^{]*\{([^}]*)\}/.exec(ac);
  assert.ok(block, "access-control.ts has TIER_RANK");
  const ranks: Record<string, number> = Object.fromEntries([...block[1].matchAll(/(\w+):\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
  const atLeastPro = Object.keys(ranks).filter((t) => ranks[t] >= ranks.pro).sort();
  assert.deepEqual([...LIBRARY_AI_TIERS].sort(), atLeastPro);

  // Today's book: lawyer-pro / consultant-independent (lawyer, provider), firm-basic / firm-enterprise (firm).
  for (const t of ["lawyer", "firm", "provider"]) assert.equal(proPlanOnSaleFor(t), true, t);
  // ind-ai is tier `ai` (below pro); ind-preventive and ind-litigation are retired; no corporate/micro/government/ngo plan.
  for (const t of ["individual", "corporate", "micro", "government", "ngo", "", null, undefined]) assert.equal(proPlanOnSaleFor(t), false, String(t));

  // It reads the book, not a list: a retired plan does not count, an on-sale one does.
  const book = {
    "x-pro": { id: "x-pro", kind: "plan", labelAr: "x", tier: "pro", buyers: ["micro"], prices: { yearly: { sar: 1 } } },
    "x-old": { id: "x-old", kind: "plan", labelAr: "x", tier: "max", buyers: ["ngo"], prices: { yearly: { sar: 1, retired: true } } },
    "x-ai": { id: "x-ai", kind: "plan", labelAr: "x", tier: "ai", buyers: ["government"], prices: { yearly: { sar: 1 } } },
  } as never;
  assert.equal(proPlanOnSaleFor("micro", book), true);
  assert.equal(proPlanOnSaleFor("ngo", book), false);
  assert.equal(proPlanOnSaleFor("government", book), false);
});

test("libraryToolRefusal: the plans link only where a Pro plan is on sale; the closed library; nothing else", () => {
  for (const userType of ["lawyer", "firm", "provider"]) {
    const tier = libraryToolRefusal("library_tier", "سؤال قانوني سريع", userType);
    assert.ok(tier, userType);
    assert.match(tier.text, /«سؤال قانوني سريع»/);
    assert.match(tier.text, /الباقة الاحترافية أو أعلى/);
    assert.doesNotMatch(tier.text, /\bPro\b/);
    assert.match(tier.text, /اشتراك المكتبة القانونية وحده لا يفتح أدوات الذكاء/);
    assert.match(tier.text, /لم تُخصم نقاطك/);
    assert.deepEqual(tier.action, { label: "عرض الباقات", href: LIBRARY_TOOL_PLANS_HREF });
  }
  assert.equal(LIBRARY_TOOL_PLANS_HREF, "/pricing");

  // No buyable plan opens it (an AI-plan individual included): no link, no «Pro», no «subscription only» line.
  for (const userType of ["individual", "corporate", "micro", "government", "ngo", null]) {
    const none = libraryToolRefusal("library_tier", "المستشار الذكي", userType);
    assert.ok(none, String(userType));
    assert.equal(
      none.text,
      "«المستشار الذكي»: هذه الأداة تتطلب اشتراك المكتبة القانونية الكامل، وهو غير متاح لنوع حسابك حالياً — لم تُخصم نقاطك.",
    );
    assert.equal(none.action, null, String(userType));
    assert.doesNotMatch(none.text, /Pro|عرض الباقات|وحده/);
  }
  assert.equal(libraryToolRefusal("library_tier", "x", "admin"), null, "an admin is never told to subscribe");

  const closed = libraryToolRefusal("library_closed", "المستشار الذكي", "individual");
  assert.ok(closed);
  assert.match(closed.text, /مغلقة الآن/);
  assert.equal(closed.action, null);

  for (const code of [null, undefined, "", "role", "tool_off", "points", "library_security_lock"]) {
    assert.equal(libraryToolRefusal(code, "x", "lawyer"), null, String(code));
  }
});

test("the library gate itself is untouched: the run route still checks every library tool before the charge", () => {
  const route = src("app/api/v1/ai/runs/route.ts");
  // l8 owner item 9.7: the per-account library lock applies to the library assistant only
  // l9 (register 4 / 36): the tier rule is skipped only while an individual has free quick-answer questions left
  assert.ok(route.includes("const gateRefused = await libraryGate({ accountLock: isLibraryAiTool(toolId) });"));
  // l12 (Q121): the tier rule first; the account's free questions only rescue a refused run (preview-only sources).
  assert.ok(route.includes("const tierRefused = gateRefused ? null : await libraryAiAccess(toolId);"));
  assert.ok(route.includes("const refused = gateRefused ?? (tierRefused && freeOpensTier && (await freeOpensTier(toolId)) ? null : tierRefused);"));
  assert.ok(route.includes('const code = typeof body.code === "string" ? body.code : body.libraryClosed ? "library_closed" : "library_tier";'));
  const access = src("app/api/ai/_libraryAiAccess.ts");
  assert.ok(access.includes("libraryAiDecision({ signedIn: true, tier, isAdmin, founderMember, libraryGrant }, TIER_RANK)"));
});

test("each library tool's screen maps the gate's refusal to its own words", () => {
  // l28 fix round 1 (item 11), changed on purpose: an optional-retrieval tool (analyze-strength)
  // is never refused at the library gate (it runs without the texts), so it has no refusal to map.
  const library = Object.values(AI_TOOLS).filter((t) => t.retrieval && !t.retrieval.optional).map((t) => t.id).sort();
  assert.deepEqual(library, ["assistant", "canvas-card", "floating", "legal-drafter", "legal-opinion-consult", "legal-research", "legal-study", "library-assistant", "quick-answer", "sayegh-v2"]);
  // Q181 (l13): the floating window says the gate's refusal in its own name.
  assert.match(src("components/chatbot/SiteAssistantWidget.tsx"), /libraryToolRefusal\(code, NAME_AR, "individual"\)/);
  // l19 (ق٢٦-٦): the quick answer also names the individual's smart plan, which opens it.
  assert.match(src("app/ai/assistant/_QuickAnswerMode.tsx"), /libraryToolRefusal\(run\.code, "سؤال قانوني سريع", user\.userType, true\)/);
  // l28 (owner ٩): the chat's refusal names the merged page, «المستشار القانوني الذكي».
  assert.match(src("app/ai/assistant/_assistant-client.ts"), /libraryToolRefusal\(code, "المستشار القانوني الذكي", input\.userType \?\? null\)/);
  assert.match(src("app/ai/assistant/page.tsx"), /askAssistant\(\{ message: content, context, conversationId, userType, mode, caseId: context === "case" \? caseId \|\| null : null \}, runs\)/);
  assert.match(src("app/dashboard/business/kanban/_graph-ai-card.ts"), /libraryToolRefusal\([^)]*"اقترح سنداً نظامياً", userType\)/);
  // l27: «خريطة القضية» asks it (the old canvas is deleted)
  assert.match(src("components/dashboard/caseMap/StrategicMapCanvas.tsx"), /askCanvasCard\(chosen\.slice\(0, 8\), lawCardRuns, userType\)/);
  // /ai/legal-opinion already had its own (aiOpinion.ts), and the law reader its own (_ai-reply.ts).
  assert.match(src("app/ai/legal-opinion/_components/aiOpinion.ts"), /code === "library_tier"/);
});

// ── the screens follow the registry ──────────────────────────────────────────

test("/ai/draft opens the AI path by the tool's roles, not a typed list", () => {
  const page = src("app/ai/draft/page.tsx");
  assert.ok(!page.includes('["lawyer", "firm", "admin"].includes(user.userType'), "a second copy of the role list");
  assert.match(page, /toolRoleRefusal\(AI_TOOLS\["legal-drafter"\], \{ userType: user\.userType \?\? "", practiceKind: null \}\) === null/);
  // l26 (م/١٨) changed this pin on purpose: the admin's consultant preview meets the same block.
  assert.match(page, /const consultantBlocked = kind !== null && \(user\.practiceKind === "consultant" \|\| simulatesConsultant\);/);
});

// l28 item C (owner ٩) changed this pin on purpose: the strength analysis is the
// «تقييم قوة الموقف السريع» path of /ai/wargaming. The route's ConsultantGate
// covers both paths; /ai/wargaming is PROTECTED, so the visitor's marketing
// Navbar the old page drew is gone (a visitor is sent to sign in first).
test("strength path: tool-status before the form, inside the route's consultant lock; sign-in and sign-up kept", () => {
  const page = src("app/ai/wargaming/_StrengthPath.tsx");
  const route = src("app/ai/wargaming/page.tsx");
  assert.match(page, /useToolUsable\("analyze-strength"\)/);
  const gate = route.indexOf("<ConsultantGate>");
  const path = route.indexOf("<StrengthPath />");
  assert.ok(gate > 0 && path > gate, "the strength path sits inside ConsultantGate");
  assert.match(page, /\{signedIn && !report && \(\n\s*<StrengthUsableGate/);
  assert.ok(page.includes('href="/login?from=%2Fai%2Fwargaming%3Fpath%3Dstrength"'));
  assert.ok(page.includes('href="/register"'));
});

test("Q443: the links lead to tools the role may run", () => {
  // Owner ٤٤٣ (8 Nov 2026): «حلل قضيتي» opens the consultation request, not a lawyer tool.
  const labor = src("app/services/labor/page.tsx");
  // seo1: for a signed-in account; a visitor (and the first HTML) gets the public request.
  assert.match(labor, /const consultationHref = signedIn \? "\/dashboard\/client\/consultation\/new" : PUBLIC_CONSULTATION_REQUEST;/);
  assert.match(labor, /href=\{consultationHref\}[\s\S]{0,400}حلل قضيتي/);
  assert.doesNotMatch(labor, /href="\/ai\/analyze-strength"/);
  assert.doesNotMatch(labor, /استشارة مجانية — بدون التزام|أجب على ٤ أسئلة فقط/, "no free consultation is promised");
  const banner = src("components/OnboardingBanner.tsx");
  // l28 (owner ٩): the quick question's address is «المستشار القانوني الذكي» in its quick mode.
  assert.match(banner, /\{ label: "استشارة سريعة", href: "\/ai\/assistant\?mode=quick" \}/);
  // Owner ١٢٢: the legal opinion is lawyer-only, so the banner offers the quick answer instead.
  assert.doesNotMatch(banner, /href: "\/ai\/legal-opinion"/);
  assert.ok(!AI_TOOLS["analyze-strength"].roles.includes("individual"), "owner ٤١٧ (8 Nov): lawyers and firms only");
  assert.ok(AI_TOOLS["quick-answer"].roles.includes("micro"));
  assert.ok(!AI_TOOLS["legal-opinion-consult"].roles.includes("government"));
});

test("no AI tool page still says it is for lawyers only", () => {
  assert.doesNotMatch(src("app/ai/najiz-optimizer/page.tsx"), />\s*للمحامين\s*</);
});

// ── fix round 1 ──────────────────────────────────────────────────────────────

test("a short table of named cases (tool × account type × practice kind)", () => {
  const table: Array<[string, string, string | null, "role" | "consultant_blocked" | null]> = [
    ["wargaming", "provider", "advocate", "role"],
    // The role comes before the consultant lock: an NGO is outside the drafter whatever its kind.
    ["legal-drafter", "ngo", "consultant", "role"],
    ["legal-drafter", "lawyer", "consultant", "consultant_blocked"],
    ["case-brief", "individual", null, "role"],
    ["case-brief", "corporate", null, "role"],
    ["case-brief", "firm", null, null],
    ["quick-answer", "", null, "role"],
    ["wargaming", "admin", "consultant", null],
    ["legal-opinion-consult", "government", null, "role"],
    // library-assistant is open to every type (LIBRARY_ROLES; its gate is the tier rule): an unknown type is refused.
    ["library-assistant", "individual", null, null],
    ["library-assistant", "client", null, "role"],
    ["echo-fast", "individual", null, "role"],
    ["najiz-optimizer", "lawyer", "consultant", "consultant_blocked"],
    ["contracts-pro", "lawyer", "consultant", "consultant_blocked"],
    // 22-23 Nov 2026: the independent consultant keeps the library assistant alone, so contract-review is shut to him.
    ["contract-review", "lawyer", "consultant", "consultant_blocked"],
    ["library-assistant", "lawyer", "consultant", null],
    ["analyze-strength", "micro", "advocate", "role"],
    ["legal-opinion-letter", "individual", null, "role"],
    ["legal-opinion-letter", "firm", "consultant", "consultant_blocked"],
    ["quick-answer", "corporate", null, null],
    ["brief-check", "firm", "consultant", "consultant_blocked"],
  ];
  for (const [tool, userType, practiceKind, want] of table) {
    assert.equal(toolRoleRefusal(AI_TOOLS[tool], { userType, practiceKind }), want, `${tool} × ${userType || "(empty)"} × ${practiceKind}`);
  }
});

test("/ai/draft: a library_tier refusal hands over to the team order, with the note", () => {
  const step = src("components/draft/steps/StepAiDraft.tsx");
  assert.ok(step.includes('const toolOff = analysis.code === "tool_off" || analysis.code === "library_tier" ? analysis.code : null;'));
  assert.ok(step.includes("useEffect(() => { if (toolOff) onToolOff(toolOff); }, [toolOff, onToolOff]);"));
  assert.ok(step.includes('onToolOff: (code: "tool_off" | "library_tier") => void;'));
  const page = src("app/ai/draft/page.tsx");
  assert.ok(page.includes('const libraryNote = aiOffReason === "library_tier" ? libraryToolRefusal("library_tier", "الصائغ القانوني", user.userType) : null;'));
  assert.match(page, /!aiPath && libraryNote && \(\n\s*<div className="space-y-2">\n\s*<LibraryToolRefusalNote refusal=\{libraryNote\}/);
  assert.ok(page.includes("onToolOff={markAiOff}"));
});

test("tool-status before the form and price: communicate and assistant whole-page, wargaming and brief-check on the AI box", () => {
  // l28 (owner ٩) changed these pins on purpose: communicate is the short
  // message of «الرأي الفصل» (item B; its panel is the gated unit), and the
  // assistant is the chat mode of «المستشار القانوني الذكي» (item A).
  for (const [file, tool] of [["app/ai/legal-opinion/_components/ShortMessagePanel.tsx", "communicate"], ["app/ai/assistant/page.tsx", "assistant"]]) {
    const page = src(file);
    assert.match(page, new RegExp(`<ToolUsableGate\\n\\s*tool="${tool}"`), file);
  }
  assert.match(src("app/ai/legal-opinion/_components/ShortMessagePanel.tsx"), /^export default function ShortMessagePanel\(/m);
  assert.match(src("app/ai/assistant/page.tsx"), /^export default function \w+Route\(\)/m);
  const gate = src("components/ai/ToolUsableGate.tsx");
  assert.ok(gate.includes("if (!user.isLoggedIn) return <>{children}</>;"), "a visitor keeps the page's own sign-in handling");
  assert.ok(gate.includes("useToolUsable(tool)"));

  // l28 item F (owner ٩): the review tab of «الصائغ القانوني» (the old /ai/brief-check page, moved whole).
  const brief = src("app/ai/draft/_BriefReviewTab.tsx");
  // Owner package v3 (memo review, fix pass H1): tool-status with its reason (useToolAccess), so a
  // failed read says «تعذّر التحقق» with «أعد المحاولة», never «غير متاحة لحسابك».
  assert.ok(brief.includes('const { access, retry: retryAccess } = useToolAccess("brief-check");'));
  // Owner package v3 (memo review): the AI review is the tab's one action, so the whole form waits for tool-status.
  assert.ok(brief.includes('{signedIn && accessView === "open" && ('));
  assert.ok(brief.indexOf("<ConsultantGate>") < brief.indexOf("function AIBriefCheckPage"), "inside the consultant lock");

  const war = src("app/ai/wargaming/page.tsx");
  assert.ok(war.includes('const aiUsable = useToolUsable("wargaming");'));
  assert.ok(war.includes("{aiUsable === true && ("));
  assert.ok(war.includes("aiUsable={aiUsable === true}"));
  assert.match(war, /\{aiUsable && \(\n\s*<p[^>]*>\n\s*المحاكاة الفورية: هدف واحد/, "the price line waits for tool-status");

  // quick-answer already had it (contract-negotiator too, until l28 D deleted its page).
  assert.ok(src("app/ai/assistant/_QuickAnswerMode.tsx").includes('useToolUsable("quick-answer")'));
});

test("the validators ask «صفتك أو صفة موكّلك» (wording kept from the 7 Nov opening; still true for a lawyer's own case)", () => {
  for (const id of ["wargaming", "analyze-strength"]) {
    const r = AI_TOOLS[id].validateInput({ role: "nope", case_summary: "س".repeat(400), targets: ["opponent"] });
    assert.deepEqual(r, { ok: false, error: "اختر صفتك أو صفة موكّلك" }, id);
  }
});

test("/ai hub: no free queries, no «مجاني» badge on a paid tool, no «للمحامي … مجاناً»", () => {
  const hub = src("app/ai/_hub/AiHub.tsx") + src("app/ai/_hub/hubCards.ts"); // l24: the cards moved to hubCards.ts
  assert.doesNotMatch(hub, /٥ استفسارات مجانية|5 free queries/);
  assert.doesNotMatch(hub, /badge: "مجاني"/);
  assert.doesNotMatch(hub, /للمحامي في البيتا، متاحة مجاناً/);
  assert.doesNotMatch(hub, /جرّب ذكاء نظامي مجاناً/);
});

// ── owner ٤١٧ (8 Nov): the run route refuses, before any charge ─────────────

test("POST /api/v1/ai/runs (startRunWith): an individual and a company get 403 «role» for legal-drafter and case-brief, before the setting or any charge", async () => {
  const route = src("app/api/v1/ai/runs/route.ts");
  assert.match(route, /startRunWith\(/, "the route answers through startRunWith");
  const bodies: Record<string, Record<string, unknown>> = {
    "legal-drafter": { tool: "legal-drafter", input: { phase: "issues", kind: "statement_of_claim", facts: "س".repeat(60) }, idempotencyKey: "key-abcdef01" },
    "case-brief": { tool: "case-brief", input: { acting_for: "plaintiff" }, fileIds: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"], idempotencyKey: "key-abcdef01" },
  };
  for (const userType of ["individual", "corporate"]) {
    for (const tool of ["legal-drafter", "case-brief"]) {
      for (const mode of ["off", "staff", "live"]) {
        const { client, log } = fakeDb((q: FakeQuery) => {
          if (q.table === "platform_settings") return { data: { value: { [tool]: { mode } } } };
          if (q.op === "rpc" && q.table === "ai_start_run") return { data: [{ run_id: "r", created: true, status: "running", charged: true, charged_points: 30 }] };
          return {};
        });
        let n8n = 0;
        const deps: StartRunDeps = {
          callbackUrl: "https://app.test/api/v1/ai/callback",
          n8n: async () => { n8n += 1; return { kind: "accepted" }; },
          resolveFiles: async () => ({ ok: true, pages: 1, files: [] }),
        };
        const actor: RunActor = { userId: "u-1", userType, practiceKind: "advocate", displayName: null };
        const r = await startRunWith(client as never, deps, actor, bodies[tool]);
        const at = `${userType} × ${tool} × ${mode}`;
        assert.equal(r.status, 403, at);
        assert.equal(r.body.code, "role", at);
        assert.equal(log.some((q) => q.op === "rpc"), false, `${at}: no money function`);
        assert.equal(log.some((q) => q.table === "platform_settings"), false, `${at}: the role is checked first`);
        assert.equal(n8n, 0, at);
      }
    }
  }
});
