import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AXIS_VIEW,
  SOURCE_LABEL,
  asSimResult,
  axesOpenByDefault,
  axisSummary,
  groupPoints,
  pointsCountAr,
  severityKey,
  simResultText,
  type SimResultPoint,
} from "./_simResult.ts";

const output = {
  summary: "الخصم سيركز على الإنذار",
  points: [
    { source: "court", severity: "low", title: "الإثبات", detail: "ستطلب المحكمة العقد", counter: "أحضره" },
    { source: "opponent", severity: "medium", title: "الإنذار", detail: "سيقول إنه أنذر", counter: "" },
    { source: "opponent", severity: "high", title: "التقادم", detail: "سيدفع بالتقادم", counter: "العلم تأخر" },
  ],
  plea_script: "",
  citation_check: [],
};

test("the points group by target in the wizard's order, the most serious first", () => {
  const g = groupPoints(asSimResult(output)!.points);
  assert.deepEqual(g.map((x) => [x.source, x.points.map((p) => p.title)]), [["opponent", ["التقادم", "الإنذار"]], ["court", ["الإثبات"]]]);
  assert.equal(asSimResult({ summary: "x" }), null);
});

test("the copied text has the targets in words and no probability", () => {
  const t = simResultText(asSimResult(output)!);
  assert.match(t, /محاكاة الخصم:\n• \[خطر عالٍ\] التقادم — سيدفع بالتقادم\n {2}ما تفعله: العلم تأخر/);
  assert.match(t, /ما ستفحصه المحكمة:/);
  assert.doesNotMatch(t, /سكريبت المرافعة|٪|%/);
});

// ── l27 (owner 6 Dec §٧.١): the result screen as comparison cards ───────────────
// «دفعك» against «هجوم الخصم» and «نظر المحكمة», a clear risk indicator in words
// and colour, each axis folding and unfolding on its own.

const mixed: SimResultPoint[] = [
  { source: "opponent", severity: "medium", title: "أ", detail: "د", counter: "" },
  { source: "opponent", severity: null, title: "ب", detail: "د", counter: "" },
  { source: "court", severity: "high", title: "ج", detail: "د", counter: "ر" },
  { source: "court", severity: "high", title: "د", detail: "د", counter: "" },
  { source: "court", severity: "low", title: "هـ", detail: "د", counter: "" },
  { source: "critique", severity: "low", title: "و", detail: "د", counter: "" },
];

test("l27: each axis is counted by severity — an unrated point stays «بلا تصنيف», never «متوسط»", () => {
  const [opp, court, crit] = groupPoints(mixed);
  assert.deepEqual(axisSummary(opp.points), { high: 0, medium: 1, low: 0, unrated: 1, total: 2, worst: "medium" });
  assert.deepEqual(axisSummary(court.points), { high: 2, medium: 0, low: 1, unrated: 0, total: 3, worst: "high" });
  assert.deepEqual(axisSummary(crit.points), { high: 0, medium: 0, low: 1, unrated: 0, total: 1, worst: "low" });
  assert.equal(axisSummary([{ ...mixed[1] }]).worst, "unrated");
  assert.equal(severityKey(null), "unrated");
  assert.equal(severityKey("high"), "high");
});

test("l27: the axes with a high-risk point open by themselves; with none, the first axis", () => {
  assert.deepEqual(axesOpenByDefault(groupPoints(mixed)), ["court"]);
  const calm = mixed.filter((p) => p.severity !== "high");
  assert.deepEqual(axesOpenByDefault(groupPoints(calm)), ["opponent"]);
  assert.deepEqual(axesOpenByDefault([]), []);
});

test("l27: each axis names its side and «دفعك» in the owner's words; the export keeps its own labels", () => {
  assert.equal(AXIS_VIEW.opponent.name, "هجوم الخصم");
  assert.equal(AXIS_VIEW.court.name, "نظر المحكمة");
  assert.match(AXIS_VIEW.opponent.reply, /^دفعك/);
  assert.match(AXIS_VIEW.court.reply, /^دفعك/);
  for (const s of ["opponent", "court", "critique", "plea"] as const) {
    assert.ok(AXIS_VIEW[s].name && AXIS_VIEW[s].side && AXIS_VIEW[s].reply, s);
    assert.match(AXIS_VIEW[s].reply, /ما تفعله/, "the counter is still «ما تفعله»");
  }
  // The copied / Word / printed text is unchanged (SOURCE_LABEL, «ما تفعله:»).
  assert.equal(SOURCE_LABEL.opponent, "محاكاة الخصم");
  assert.equal(SOURCE_LABEL.court, "ما ستفحصه المحكمة");
});

test("l27: the screen — accessible fold per axis, severity in words, every point's content kept, printable folded", () => {
  const view = readFileSync(new URL("./_SimResultView.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(view, /aria-expanded=\{isOpen\}/);
  assert.match(view, /aria-controls=\{bodyId\}/);
  assert.match(view, /id=\{bodyId\}/);
  assert.match(view, /isOpen \? "" : "hidden print:block"/, "a folded axis is still printed");
  assert.match(view, /axesOpenByDefault\(groups\)/);
  assert.match(view, /فتح المحاور كلها/);
  assert.match(view, /طيّ المحاور كلها/);
  // Severity always in words beside the colour.
  assert.match(view, /\{severityLabel\(severity\)\}/);
  assert.match(view, /<SeverityBadge severity=\{p\.severity\} isDark=\{isDark\} \/>/);
  // Every field of a point is still shown: title, detail, counter.
  assert.match(view, /\{p\.title\}/);
  assert.match(view, /text=\{p\.detail\}/);
  assert.match(view, /text=\{p\.counter\}/);
  // The plea script, the library's verdicts, the export and the charge line stay.
  assert.match(view, /result\.plea_script/);
  assert.match(view, /<CitationCheckList/);
  // SIM-3: the copy carries «حالة الجاهزية».
  assert.match(view, /<AiResultActions text=\{withReadinessText\(simResultText\(result\), readiness\)\}/);
  assert.match(view, /خُصمت/);
  assert.match(view, /onClick=\{onReset\}/);
  // Dark mode: no surface gray as text.
  assert.doesNotMatch(view, /text-(?:gray|slate)-(?:50|100|200)\b/);
});

test("l27: an axis's count in Arabic", () => {
  assert.equal(pointsCountAr(1), "نقطة واحدة");
  assert.equal(pointsCountAr(2), "نقطتان");
  assert.equal(pointsCountAr(3), "٣ نقاط");
  assert.equal(pointsCountAr(10), "١٠ نقاط");
  assert.equal(pointsCountAr(11), "١١ نقطة");
});

// ── owner 20 Dec 2026 (release SIM-1): the result on the office letterhead ─────

test("SIM-1: the letterhead copy — a title, the summary, one heading per target with its points, the disclaimer last; no marker, no percentage", async () => {
  const { simResultBlocks, SIM_DISCLAIMER } = await import("./_simResult.ts");
  const blocks = simResultBlocks({ ...asSimResult(output)!, summary: "الموقف متماسك [S1]", plea_script: "يا أصحاب الفضيلة" });
  assert.deepEqual(blocks[0], { kind: "title", text: "المحاكاة الشاملة للقضية" });
  assert.deepEqual(blocks[1], { kind: "para", text: "الموقف متماسك" });
  const headings = blocks.filter((b) => b.kind === "heading").map((b) => (b as { text: string }).text);
  assert.deepEqual(headings, ["محاكاة الخصم", "ما ستفحصه المحكمة", "سكريبت المرافعة"]);
  const list = blocks.find((b) => b.kind === "list") as { items: string[] };
  assert.deepEqual(list.items, ["[خطر عالٍ] التقادم — سيدفع بالتقادم — ما تفعله: العلم تأخر", "[خطر متوسط] الإنذار — سيقول إنه أنذر"]);
  assert.deepEqual(blocks.at(-1), { kind: "para", text: SIM_DISCLAIMER });
  assert.doesNotMatch(JSON.stringify(blocks), /\[S\d|٪|%/);
});

test("SIM-1: both result screens hand the letterhead copy to the export bar", () => {
  const view = readFileSync(new URL("./_SimResultView.tsx", import.meta.url), "utf8");
  assert.match(view, /letterhead=\{\{ title: "المحاكاة الشاملة للقضية", blocks: withReadinessBlocks\(simResultBlocks\(result\), readiness\) \}\}/);
  assert.match(view, /\{SIM_DISCLAIMER\}/);
  const strength = readFileSync(new URL("./_StrengthPath.tsx", import.meta.url), "utf8");
  assert.match(strength, /letterhead=\{\{ title: "تقييم قوة الموقف", blocks: strengthReportBlocks\(report\) \}\}/);
});

test("SIM-1: the full simulation's last step — the AI simulation first, then the divider, then the optional team order; honest words", () => {
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "");
  const page = strip(readFileSync(new URL("./page.tsx", import.meta.url), "utf8"));
  const submit = page.slice(page.indexOf('{step==="submit" && ('));
  const ai = submit.indexOf("onClick={runAi}");
  const divider = submit.indexOf("<TeamOrderDivider");
  const order = submit.indexOf("<SubmitReview");
  assert.ok(ai > 0 && ai < divider && divider < order, "AI → divider → team order");
  assert.match(submit, /ولا يراجعها محامٍ من فريق نظامي إلا إذا طلبت المراجعة أدناه/);
  assert.doesNotMatch(page, /سيراجع الفريق كل هدف|أو: محاكاة فورية/);
  // an account the AI is not open to sees the team order alone: no «المحاكاة» step, no «شغّل المحاكاة»
  assert.match(page, /submit: aiUsable === true \? "المحاكاة" : "مراجعة وإرسال"/);
  assert.match(page, /aiUsable === true \? "حدد القضية → اختر الأهداف → شغّل المحاكاة" : "حدد القضية → اختر الأهداف → راجع الطلب وأرسله"/);
  const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(layout, /يراجع فريق نظامي بيانات قضيتك|prepared manually/);
});

test("SIM-1: a past simulation reopens in its own screen (cards, letterhead export), not as plain text", () => {
  const page = readFileSync(new URL("../runs/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /run\.tool === "wargaming" \? asSimResult\(/);
  assert.match(page, /<SimResultView result=\{simResult\} cites=\{cites\} isDark=\{isDark\} chargedPoints=\{charged\}/);
  assert.match(page, /run\.tool === "analyze-strength" \? asStrengthReport\(/);
  assert.match(page, /<StoredStrengthReport report=\{strengthReport\}[^>]*runId=\{run\.id\}/);
  assert.match(page, /<SimResultView [^>]*runId=\{run\.id\}/, "«حفظ في القضية» keeps linking the run to the case");
  const view = readFileSync(new URL("./_SimResultView.tsx", import.meta.url), "utf8");
  assert.match(view, /collectorSource="other" runId=\{runId\}/);
  assert.match(page, /!sayeghMemo && !ownView && view\.blocks\.length > 0/, "the plain reading is not drawn twice");
  const strength = readFileSync(new URL("./_StrengthPath.tsx", import.meta.url), "utf8");
  assert.match(strength, /export function StoredStrengthReport\(/);
  assert.match(strength, /collectorSource="other" runId=\{runId\}/);
});

// ── SIM-2 (owner 20 Dec 2026): the library texts the simulation relied on ─────
test("SIM-2: the copied text and the letterhead carry no source marker, in any field", async () => {
  const { simResultBlocks } = await import("./_simResult.ts");
  const marked = asSimResult({
    ...output,
    summary: "الموقف متماسك [S1]",
    points: [{ source: "opponent", severity: "high", title: "التقادم [S2]", detail: "سيدفع بالتقادم [S1][S2]", counter: "العلم تأخر [S1]" }],
    plea_script: "يا أصحاب الفضيلة [S1]",
  })!;
  assert.equal(marked.points[0].detail, "سيدفع بالتقادم [S1][S2]", "the screen keeps them: they become the chips");
  assert.equal(marked.points[0].title, "التقادم", "a title is a heading: no marker");
  assert.doesNotMatch(simResultText(marked), /\[S\d/);
  assert.doesNotMatch(JSON.stringify(simResultBlocks(marked)), /\[S\d/);
});

test("SIM-2: the screen shows each point's sources and the list of texts, live and from «سجلّي»", () => {
  const view = readFileSync(new URL("./_SimResultView.tsx", import.meta.url), "utf8");
  for (const field of ["result.summary", "p.detail", "p.counter", "result.plea_script"]) assert.ok(view.includes(`<CitedText text={${field}}`), field);
  assert.match(view, /<SourceList cites=\{cites\}/);
  assert.match(view, /نصوص المكتبة التي استندت إليها المحاكاة/);
  const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
  assert.match(page, /<SimResultView result=\{simResult\} cites=\{asCitations\(ai\.citations\)\}/);
  const run = readFileSync(new URL("../runs/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(run, /<SimResultView result=\{simResult\} cites=\{cites\}/);
});
