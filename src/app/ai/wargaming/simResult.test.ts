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
  assert.match(view, /\{p\.detail\}/);
  assert.match(view, /\{p\.counter\}/);
  // The plea script, the library's verdicts, the export and the charge line stay.
  assert.match(view, /result\.plea_script/);
  assert.match(view, /<CitationCheckList/);
  assert.match(view, /<AiResultActions text=\{simResultText\(result\)\}/);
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
