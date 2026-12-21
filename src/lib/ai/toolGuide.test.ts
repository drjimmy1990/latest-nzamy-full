/**
 * toolGuide.test.ts — «كيف أستخدمها؟» (owner v10, 19 Dec 2026: OWN18-08,
 * CHAT-01, CHAT-02): five tabs in the owner's words, the text per tool, prices
 * only from the registry, and an example that fills the box and never sends.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/toolGuide.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_TOOLS, ASSISTANT_MESSAGES_PER_CONVERSATION, LETTER_SUBJECT_MAX, LEGAL_OPINION_QUESTION_MAX, QUICK_ANSWER_QUESTION_MAX } from "./tools.ts";
import { aiToolPriceText } from "./toolPointsDisplay.ts";
import { GUIDE_EXAMPLE_LABEL_AR, GUIDE_IDS, GUIDE_TABS, HOW_TO_USE_AR, nextGuideTab, toolGuide, type GuideId, type ToolGuide } from "./toolGuide.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const all = (id: GuideId): ToolGuide[] => [true, false].flatMap((professional) => [true, false].map((priced) => toolGuide(id, { professional, priced })));
const textOf = (g: ToolGuide) => JSON.stringify(g);

test("the button and the five tabs, in the owner's words and order", () => {
  assert.equal(HOW_TO_USE_AR, "كيف أستخدمها؟");
  assert.deepEqual(GUIDE_TABS.map((t) => t.label), [
    "ابدأ بسؤال واضح", "تابع على نفس العمل", "المصادر وحدودها", "التكلفة والرصيد", "مثال تفاعلي",
  ]);
});

test("every tool has its own text in each tab, and examples that fit its box", () => {
  const max: Partial<Record<GuideId, number>> = {
    "quick-answer": QUICK_ANSWER_QUESTION_MAX, "legal-opinion": LEGAL_OPINION_QUESTION_MAX, "legal-letter": LETTER_SUBJECT_MAX,
  };
  const starts = new Set<string>();
  for (const id of GUIDE_IDS) {
    for (const g of all(id)) {
      assert.ok(g.name && g.intro.length > 20, id);
      for (const part of [g.start, g.follow, g.cost]) assert.ok(part.length >= 2 && part.every((l) => l.trim().length > 10), id);
      assert.deepEqual(g.sources.map((s) => s.term), ["النص الرسمي", "الشرح المهني", "مستندك", "نتائج الإنترنت", "كيف تفحص المرجع"], id);
      assert.ok(g.example.suggestions.length >= 2, id);
      for (const s of g.example.suggestions) assert.ok(s.length >= 20 && s.length <= (max[id] ?? 1000), `${id}: ${s}`);
      assert.ok(g.example.suggestions.includes(g.example.sample), `${id}: the sample can be put in the box`);
      assert.ok(g.example.shows.length >= 2 && g.example.box.length > 2, id);
    }
    starts.add(toolGuide(id, { professional: true, priced: true }).start.join());
  }
  assert.equal(starts.size, GUIDE_IDS.length, "no two tools share the first tab");
});

test("prices come from the registry; none where it depends on the work or the tool is not open", () => {
  const priced: [GuideId, Parameters<typeof aiToolPriceText>[0]][] = [
    ["library-research", "library-assistant"], ["quick-answer", "quick-answer"], ["advisor-chat", "assistant"],
    ["memo-review", "brief-check"], ["contract-draft", "contracts-pro"], ["contract-review", "contract-review"],
    ["legal-opinion", "legal-opinion-consult"], ["legal-letter", "legal-opinion-letter"],
    ["case-simulation", "wargaming"], ["position-strength", "analyze-strength"],
  ];
  for (const [id, tool] of priced) {
    assert.ok(toolGuide(id, { professional: true, priced: true }).cost.join(" ").includes(aiToolPriceText(tool, "ar")), id);
  }
  const digits = /[٠-٩0-9]/;
  // q296: the review's price is not named before the tool is open to this account
  assert.doesNotMatch(toolGuide("contract-review", { professional: true, priced: false }).cost.join(" "), digits);
  // SIM-1: the simulation's price follows the targets; before it is open to this account, no price
  assert.doesNotMatch(toolGuide("case-simulation", { professional: true, priced: false }).cost.join(" "), digits);
  // the admin sets the drafter's price per pleading kind: the points bar names it, not this text
  assert.doesNotMatch(toolGuide("drafter", { professional: true, priced: true }).cost.join(" "), digits);
  // never hand-written in the file
  assert.doesNotMatch(read("./toolGuide.ts"), /[٠-٩]+ (?:نقطة|نقاط)/);
});

test("the cost tab says what is true of a failed run, a retry, and reading this guide", () => {
  for (const id of GUIDE_IDS) {
    const cost = toolGuide(id, { professional: true, priced: true }).cost.join(" ");
    assert.match(cost, /أُعيد ما خُصم/, id);
    assert.match(cost, /إعادة المحاولة/, id);
    assert.match(cost, /فتح الأداة وهذا الدليل والمثال لا يخصم شيئاً/, id);
  }
});

test("the retry rule is each tool's own: free where the server charges nothing, never both on one tab", () => {
  const cost = (id: GuideId) => toolGuide(id, { professional: true, priced: true }).cost.join(" ");
  const ONE_SHOT = /إعادة المحاولة بعدها عملية جديدة بسعرها/;
  // a failed message is not a turn (runCore counts running, review, succeeded): the first is paid again, a later one is free
  assert.equal(AI_TOOLS.assistant.price({}, { pages: null, turn: 0 }), 30);
  assert.equal(AI_TOOLS.assistant.price({}, { pages: null, turn: 4 }), 0);
  assert.match(read("./runCore.ts"), /\.in\("status", \["running", "review", "succeeded"\]\)/);
  assert.match(cost("advisor-chat"), /وإن كانت بعدها فإعادة المحاولة دون خصم/);
  // the analysis is paid, the writing after it is not
  assert.ok(AI_TOOLS["legal-drafter"].price({ phase: "issues", kind: "claim" }, { pages: null, turn: 0 }) > 0);
  assert.equal(AI_TOOLS["legal-drafter"].price({ phase: "draft", kind: "claim" }, { pages: null, turn: 1 }), 0);
  assert.match(cost("drafter"), /وإن تعذّرت الكتابة بعد تحليل مكتمل فإعادة المحاولة دون خصم/);
  // C2, C3: the first stage of a contract tool is paid; the second is not, and its retry is free
  for (const [id, tool] of [["contract-draft", "contracts-pro"], ["contract-review", "contract-review"]] as const) {
    assert.ok(AI_TOOLS[tool].price({}, { pages: null, turn: 0 }) > 0);
    assert.equal(AI_TOOLS[tool].price({}, { pages: null, turn: 1 }), 0);
    assert.match(cost(id), /بعد [^.]*فإعادة المحاولة دون خصم/, id);
    assert.match(cost(id), /تُخصم مرة واحدة عند البدء، ولا تُعاد إن توقفت/, id);
  }
  const STAGED = new Set<GuideId>(["advisor-chat", "drafter", "contract-draft", "contract-review"]);
  for (const id of GUIDE_IDS) {
    if (STAGED.has(id)) assert.doesNotMatch(cost(id), ONE_SHOT, id);
    else assert.match(cost(id), ONE_SHOT, id);
  }
  // the drafter's price follows the pleading kind alone (draftKindPrice)
  assert.doesNotMatch(toolGuide("drafter", { professional: true, priced: true }).start.join(" "), /منها يُعرف السعر/);
});

test("the conversation facts match the server's: messages per price, turns remembered", () => {
  const chat = toolGuide("advisor-chat", { professional: true, priced: true });
  assert.equal(ASSISTANT_MESSAGES_PER_CONVERSATION, 15);
  assert.match(chat.cost.join(" "), /لكل محادثة من ١٥ رسالة/);
  assert.equal(AI_TOOLS.assistant.conversation?.historyPairs, 3);
  assert.match(chat.follow.join(" "), /آخر ثلاثة أسئلة وأجوبتها/);
  assert.equal(AI_TOOLS["library-assistant"].conversation?.historyPairs, 6);
  assert.match(toolGuide("library-research", { professional: true, priced: true }).follow.join(" "), /آخر ستة أسئلة وأجوبتها/);
  assert.equal(AI_TOOLS["quick-answer"].conversation, undefined);
  assert.match(toolGuide("quick-answer", { professional: true, priced: true }).follow.join(" "), /كل سؤال هنا مستقل/);
});

test("sources: no tool promises the internet, and an account that gets the practical answer is not promised a list of texts", () => {
  for (const id of GUIDE_IDS) {
    const row = toolGuide(id, { professional: true, priced: true }).sources.find((s) => s.term === "نتائج الإنترنت");
    assert.match(row?.text ?? "", /لا تبحث هذه الأداة في الإنترنت/, id);
  }
  const check = (professional: boolean) => toolGuide("quick-answer", { professional, priced: true }).sources.at(-1)?.text ?? "";
  assert.match(check(true), /رابط/);
  assert.match(check(false), /لا يعرض نصوص المواد/);
  assert.notEqual(check(true), check(false));
});

test("the researcher's guide reuses the tour's own sentences and the owner's opening", () => {
  const tour = read("../../app/laws/research/_components/ResearchTour.tsx");
  const g = toolGuide("library-research", { professional: true, priced: true });
  assert.equal(g.intro, "اسأل عن مسألة، أو ابحث برقم مادة أو حكم. اذكر التاريخ والمطلوب إن كانا مؤثرين، وسأربط النتيجة بالمصادر المتاحة.");
  for (const line of [g.follow[1], g.sources[4].text, g.start[2]]) assert.ok(tour.includes(line.replace(/\.$/, "")), line);
});

test("formal, plain copy: no forbidden wording, no internals", () => {
  for (const id of GUIDE_IDS) for (const g of all(id)) {
    assert.doesNotMatch(textOf(g), /تأمين|تغطية|تعويض|ضمان مالي|escrow|n8n|SQL|خادم|سيرفر|توكن|Gemini|Claude/i, id);
  }
});

test("arrow keys on the tabs, right to left", () => {
  assert.equal(nextGuideTab(0, "ArrowLeft"), 1);
  assert.equal(nextGuideTab(0, "ArrowRight"), 4);
  assert.equal(nextGuideTab(4, "ArrowLeft"), 0);
  assert.equal(nextGuideTab(2, "Home"), 0);
  assert.equal(nextGuideTab(2, "End"), 4);
  assert.equal(nextGuideTab(2, "Enter"), null);
});

test("the dialog: labelled example, fills the box and never sends, asks before replacing typed text", () => {
  const ui = read("../../components/ai/HowToUseGuide.tsx");
  assert.equal(GUIDE_EXAMPLE_LABEL_AR, "مثال توضيحي — ليس إجابة حقيقية ولا يُخصم عنه شيء");
  assert.match(ui, /GUIDE_EXAMPLE_LABEL_AR/);
  assert.match(ui, /role="tablist"/);
  assert.match(ui, /role="tab"/);
  assert.match(ui, /role="tabpanel"/);
  assert.match(ui, /aria-selected=/);
  assert.match(ui, /createPortal\(/);
  assert.match(ui, /<ModalShell/);
  assert.doesNotMatch(ui, /fetch\(|onSend|submit|\.start\(|sendMessage/, "it has no way to send");
  assert.match(ui, /value\.trim\(\)/, "typed text is seen");
  assert.match(ui, /استبدال/);
  assert.match(ui, /إبقاء ما كتبته/);
  // a refresh of the numbers only: no price there (the free questions are the page's own)
  assert.match(ui, /<AiPointsBar tool=\{guide\.tool\} showCost=\{false\}/);
});
