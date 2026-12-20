/**
 * Owner v9 (16 Dec 2026), rule ح١٢ — «الخطاب الرسمي للشركات والمنشآت»: «مسار خطاب
 * إداري/تجاري مبسط فقط دون عرائض ترافع أو صلاحيات محامٍ».
 * Owner v10 (19 Dec 2026), OWN18-07 / R29-R30 row ١٦, replaces the refusal: a
 * court paper gets a simplified outline (no article texts, no pleading
 * wording), stamped, with «حوّل طلبك لمحامٍ من نظامي»; still 5 points.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { AI_TOOLS } from "./tools.ts";
import { toolRoleRefusal } from "./aiToolsConfig.ts";
import { runQuestion } from "./aiHistory.ts";
import { aiToolLabelAr, AI_TOOL_PAGES } from "./toolLabels.ts";
import { isLawyerOnlyAiHref } from "./lawyerOnlyTools.ts";
import { CORPORATE_SIDEBAR, MICRO_SIDEBAR } from "../../constants/navigation.sidebars.business.ts";
import {
  asksForCourtPaper, BUSINESS_LETTER_LAWYER_BUTTON_AR, BUSINESS_LETTER_OUTLINE_AHEAD_AR, BUSINESS_LETTER_OUTLINE_STAMP_AR, BUSINESS_LETTER_OUTLINE_TYPE,
  BUSINESS_LETTER_PAGE, BUSINESS_LETTER_TYPES, outlinePleadingIssue,
} from "./businessLetter.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ok = { type: "letter", tone: "رسمي", recipient: "شركة التوريد", subject: "تأخر التسليم", body: "نطلب تسليم الدفعة الثانية خلال أسبوع" };

test("the tool is the company's and the small establishment's only, and ships off", () => {
  const t = AI_TOOLS["business-letter"];
  assert.deepEqual([...t.roles], ["corporate", "micro"]);
  assert.equal(t.defaultMode, "off");
  assert.equal(t.n8nPath, AI_TOOLS.communicate.n8nPath, "the writing workflow that already runs");
  assert.equal(t.price({}, { pages: null }), AI_TOOLS.communicate.price({}, { pages: null }));
  for (const userType of ["individual", "lawyer", "firm", "provider", "government", "ngo", ""]) {
    assert.equal(toolRoleRefusal(t, { userType, practiceKind: null }), "role", userType);
  }
  for (const userType of ["corporate", "micro"]) assert.equal(toolRoleRefusal(t, { userType, practiceKind: null }), null);
});

test("it opens no lawyer tool to them", () => {
  for (const id of ["communicate", "legal-opinion-letter", "legal-opinion-consult", "legal-drafter", "brief-check"]) {
    assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType: "corporate", practiceKind: null }), "role", id);
    assert.equal(toolRoleRefusal(AI_TOOLS[id], { userType: "micro", practiceKind: null }), "role", id);
  }
  assert.ok(isLawyerOnlyAiHref("/ai/legal-opinion"));
  assert.ok(!isLawyerOnlyAiHref(BUSINESS_LETTER_PAGE));
});

test("three kinds: a letter, a reply and an e-mail; the legal notice is refused", () => {
  assert.deepEqual(BUSINESS_LETTER_TYPES.map((t) => t.id), ["letter", "reply", "email"]);
  const check = AI_TOOLS["business-letter"].validateInput;
  for (const t of BUSINESS_LETTER_TYPES) assert.equal(check({ ...ok, type: t.id }).ok, true, t.id);
  for (const type of ["notice", "wa", "", undefined]) assert.equal(check({ ...ok, type }).ok, false, String(type));
});

test("OWN18-07: a court paper, a letter to a court and a lawyer's capacity become a simplified outline (no refusal), same price", () => {
  const spec = AI_TOOLS["business-letter"];
  const outlined = [
    { ...ok, body: "اكتب لائحة اعتراض على الحكم الابتدائي" },
    { ...ok, body: "اكتب صحيفة الدعوى ضد المورد" },
    { ...ok, subject: "مذكرة جوابية", body: "ردنا على المدعي" },
    { ...ok, body: "التماس إعادة النظر في الحكم" },
    { ...ok, recipient: "المحكمة التجارية بالرياض" },
    { ...ok, recipient: "فضيلة رئيس الدائرة" },
    { ...ok, body: "بصفتي محامياً عن الشركة أطالبكم بالسداد" },
    { ...ok, body: "إن موكلي يطالبكم بالسداد" },
  ];
  for (const input of outlined) {
    const r = spec.validateInput(input);
    assert.equal(r.ok, true, JSON.stringify(input));
    const checked = (r as { input: Record<string, unknown> }).input;
    assert.equal(checked.type, BUSINESS_LETTER_OUTLINE_TYPE, "the server, not the browser, decides it is an outline");
    assert.equal(spec.price(checked, { pages: null }), 5, "the letter's price (R29-R30 row ١٦: 5 points)");
  }
  // the browser cannot pick the outline (or any other kind) itself
  assert.equal(spec.validateInput({ ...ok, type: BUSINESS_LETTER_OUTLINE_TYPE }).ok, false);
});

test("OWN18-07: the outline's own output check — the workflow's mark, the owner's stamp, no article numbers or pleading wording", () => {
  const check = AI_TOOLS["business-letter"].validateOutput;
  const asked = { ...ok, type: BUSINESS_LETTER_OUTLINE_TYPE };
  const text = "الأطراف: الشركة والمورد.\nالوقائع باختصار: تأخر التسليم.\nما تطلبه: تسليم الدفعة.\nالمستندات: العقد والفواتير.";
  const good = check({ text, outline: true }, asked);
  assert.ok(good);
  assert.equal(good.outline, true);
  assert.ok(String(good.text).startsWith(text));
  assert.ok(String(good.text).endsWith(BUSINESS_LETTER_OUTLINE_STAMP_AR), "the stamp is added by the server, always");
  assert.equal(
    BUSINESS_LETTER_OUTLINE_STAMP_AR,
    "هذه صياغة أولية مبسّطة لتوضيح الفكرة؛ ولصياغة قانونية احترافية قابلة للتقديم أمام القضاء تواصل مع محامٍ مرخّص من نظامي",
    "OWN18-07, verbatim",
  );
  // a workflow that has not learnt the outline (no mark) is not delivered: refunded
  assert.equal(check({ text }, asked), null);
  // pleading wording or an article number is not an outline: refunded
  for (const bad of [
    "استناداً إلى المادة (٧٦) من نظام المرافعات الشرعية",
    "وفقاً للمادة 12 من نظام المحاكم التجارية",
    "أصحاب الفضيلة رئيس وأعضاء الدائرة",
    "لذا نلتمس من فضيلتكم",
    "ونطلب الحكم بإلزام المدعى عليه بالسداد",
  ]) {
    assert.ok(outlinePleadingIssue(bad), bad);
    assert.equal(check({ text: `${text}\n${bad}`, outline: true }, asked), null, bad);
  }
  // an ordinary letter is unchanged: no mark needed, no stamp
  const letter = check({ text: "السادة شركة التوريد المحترمين" }, ok);
  assert.deepEqual(letter, { text: "السادة شركة التوريد المحترمين" });
  assert.equal(BUSINESS_LETTER_LAWYER_BUTTON_AR, "حوّل طلبك لمحامٍ من نظامي");
});

test("OWN18-07: the page shows the outline's line and the button to the existing request form, with the run id only", () => {
  const tool = read("../../app/ai/business-letter/_components/BusinessLetterTool.tsx");
  assert.match(tool, /BUSINESS_LETTER_OUTLINE_NOTE_AR/);
  assert.match(tool, /BUSINESS_LETTER_LAWYER_BUTTON_AR/);
  assert.match(tool, /invitationHref\("general", run\.runId\)/);
  assert.doesNotMatch(tool, /BUSINESS_LETTER_COURT_REFUSAL_AR/, "no refusal any more");
  assert.match(tool, /\{!outline && isPracticalOutput\(run\.output\) && <PracticalInvitation/, "one lawyer button on an outline");
  // the request form offers the run only when it has a question: a letter without a subject is its body
  assert.equal(runQuestion({ type: "outline", tone: "رسمي", recipient: null, subject: null, body: "اكتب صحيفة دعوى" }), "اكتب صحيفة دعوى");
  assert.equal(runQuestion({ type: "letter", subject: "تأخر التسليم", body: "نص" }), "تأخر التسليم");
});

test("OWN18-07: the page says before the press that a court paper gives an outline, by the server's own check", () => {
  const tool = read("../../app/ai/business-letter/_components/BusinessLetterTool.tsx");
  assert.match(tool, /const outlineAhead = body\.trim\(\) !== "" && asksForCourtPaper\(\{ recipient, subject, body \}\)/);
  assert.match(tool, /\{outlineAhead && \(/);
  assert.ok(tool.indexOf("{outlineAhead && (") < tool.indexOf("onClick={write}"), "above the button");
  assert.match(tool, /outlineAhead \? "اكتب الصياغة الأولية" : "اكتب الخطاب"/);
  assert.match(BUSINESS_LETTER_OUTLINE_AHEAD_AR, /صياغة أولية مبسّطة/);
});

test("ordinary business letters pass", () => {
  for (const body of [
    "مذكرة تفاهم بيننا تنتهي الشهر القادم ونرغب في تجديدها",
    "نطلب تطبيق لائحة العمل الداخلية على مواعيد الحضور",
    "نعترض على الفاتورة رقم ١٢ لوجود خطأ في الكمية",
    "نرجو سداد المبلغ المستحق خلال عشرة أيام",
  ]) {
    assert.equal(asksForCourtPaper({ body }), false, body);
    assert.equal(AI_TOOLS["business-letter"].validateInput({ ...ok, body }).ok, true, body);
  }
});

test("the page, its name and its menu row", () => {
  assert.equal(AI_TOOL_PAGES["business-letter"], BUSINESS_LETTER_PAGE);
  assert.equal(aiToolLabelAr("business-letter"), "خطاب رسمي");
  for (const [name, menu] of [["corporate", CORPORATE_SIDEBAR], ["micro", MICRO_SIDEBAR]] as const) {
    const row = menu.flatMap((g) => g.items).find((i) => i.href === BUSINESS_LETTER_PAGE);
    assert.ok(row, name);
    assert.deepEqual([row.liveToolId].flat(), ["business-letter"], "hidden until the tool runs for the account");
  }
  assert.ok(existsSync(new URL("../../app/ai/business-letter/page.tsx", import.meta.url)));
  assert.match(read("../../proxy.ts"), /\n {2}"\/ai\/business-letter",\n/, "the page needs an account");
  const tool = read("../../app/ai/business-letter/_components/BusinessLetterTool.tsx");
  assert.match(tool, /<ToolUsableGate\n\s*tool="business-letter"/);
  assert.match(tool, /BUSINESS_LETTER_NOTICE_AR/);
});
