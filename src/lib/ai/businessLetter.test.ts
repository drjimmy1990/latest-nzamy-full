/**
 * Owner v9 (16 Dec 2026), rule ح١٢ — «الخطاب الرسمي للشركات والمنشآت»: «مسار خطاب
 * إداري/تجاري مبسط فقط دون عرائض ترافع أو صلاحيات محامٍ».
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { AI_TOOLS } from "./tools.ts";
import { toolRoleRefusal } from "./aiToolsConfig.ts";
import { aiToolLabelAr, AI_TOOL_PAGES } from "./toolLabels.ts";
import { isLawyerOnlyAiHref } from "./lawyerOnlyTools.ts";
import { CORPORATE_SIDEBAR, MICRO_SIDEBAR } from "../../constants/navigation.sidebars.business.ts";
import { asksForCourtPaper, BUSINESS_LETTER_COURT_REFUSAL_AR, BUSINESS_LETTER_PAGE, BUSINESS_LETTER_TYPES } from "./businessLetter.ts";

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

test("a court paper, a letter to a court and a lawyer's capacity are refused before the run", () => {
  const check = AI_TOOLS["business-letter"].validateInput;
  const refused = [
    { ...ok, body: "اكتب لائحة اعتراض على الحكم الابتدائي" },
    { ...ok, body: "اكتب صحيفة الدعوى ضد المورد" },
    { ...ok, subject: "مذكرة جوابية", body: "ردنا على المدعي" },
    { ...ok, body: "التماس إعادة النظر في الحكم" },
    { ...ok, recipient: "المحكمة التجارية بالرياض" },
    { ...ok, recipient: "فضيلة رئيس الدائرة" },
    { ...ok, body: "بصفتي محامياً عن الشركة أطالبكم بالسداد" },
    { ...ok, body: "إن موكلي يطالبكم بالسداد" },
  ];
  for (const input of refused) {
    const r = check(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal((r as { error: string }).error, BUSINESS_LETTER_COURT_REFUSAL_AR);
  }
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
