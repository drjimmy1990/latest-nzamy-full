/**
 * strengthSources.test.ts — l28 Track M fix round 1, item 11 (owner ٩:
 * «إمدادهما بالجراف والمكتبة»), the analysis screen.
 *
 * analyze-strength may now cite the library texts it was sent as [S1] inside a
 * field. The screen and every export (copy, PDF, Word) read the report through
 * asStrengthReport, so the markers are taken out there — the model's variants
 * too ([S1، S2]). The texts the run cited (the run's citations, only ids the
 * app sent: runCore.mapCitations) are listed under the report with SourceList,
 * the sheet every AI result uses; none, no list.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/wargaming/strengthSources.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asStrengthReport, strengthReportText } from "./_strengthReport.ts";

const cited = {
  grounds: {
    level: "medium",
    summary: "الفصل دون إنذار يخالف النظام [S1]",
    strengths: ["مدة الخدمة سبع سنوات [S1، S2]"],
    weaknesses: ["لا شاهد على الإنذار【S2】"],
    recommendations: ["طالب بالتعويض [s١]"],
  },
  opponent: [{ kind: "attack", move: "الدفع بالإخلال [S2]", counter: "لا دليل [S1]" }],
  risks: [{ risk: "التقادم [S1]", level: "high", mitigation: "رفع الدعوى قريباً [S1]" }],
  devil: [{ label: "سؤال [S2]", text: "ماذا لو ثبت الإنذار؟ [S1]", severity: "high" }],
  citation_check: [{ cited: "المادة ٨٠", status: "ok" }],
};

test("item 11: no [S…] marker reaches the screen or the exported text, whatever form the model wrote it in", () => {
  const r = asStrengthReport(cited)!;
  const all = JSON.stringify(r);
  assert.doesNotMatch(all, /\[\s*[Ss]\s*[0-9٠-٩]|【S/, all);
  assert.equal(r.grounds.summary, "الفصل دون إنذار يخالف النظام");
  assert.deepEqual(r.grounds.strengths, ["مدة الخدمة سبع سنوات"]);
  assert.equal(r.opponent[0].move, "الدفع بالإخلال");
  assert.equal(r.risks[0].mitigation, "رفع الدعوى قريباً");
  assert.equal(r.devil[0].text, "ماذا لو ثبت الإنذار؟");
  assert.equal(r.risks[0].level, "high", "a field that is not text is kept as it was");
  assert.equal(r.opponent[0].kind, "attack");
  assert.doesNotMatch(strengthReportText(r), /\[S/);
});

test("item 11: a report with no marker reads exactly as before", () => {
  const plain = { grounds: { level: "weak", summary: "لا عقد مكتوب", strengths: ["شاهد"], weaknesses: [], recommendations: [] }, opponent: [{ kind: "attack", move: "م", counter: "ر" }], risks: [], devil: [], citation_check: [] };
  const r = asStrengthReport(plain)!;
  assert.equal(r.grounds.summary, "لا عقد مكتوب");
  assert.deepEqual(r.grounds.strengths, ["شاهد"]);
  assert.deepEqual(r.opponent, plain.opponent);
});

test("item 11: the screen lists the library texts the run cited, with the sheet every AI result uses", () => {
  const src = readFileSync(join(process.cwd(), "src/app/ai/wargaming/_StrengthPath.tsx"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /import \{[^}]*\basCitations\b[^}]*\bSourceList\b[^}]*\} from "@\/components\/ai\/CitedAnswer"/);
  assert.match(src, /<StrengthReportView[^>]*cites=\{asCitations\(ai\.citations\)\}/);
  const view = src.slice(src.indexOf("function StrengthReportView"));
  assert.match(view, /cites\.length > 0 &&/, "no texts cited, no list");
  assert.match(view, /<SourceList cites=\{cites\} isDark=\{isDark\}/);
  assert.ok(view.includes("نصوص المكتبة التي استند إليها التحليل"));
});
