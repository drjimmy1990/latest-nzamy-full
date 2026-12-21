/**
 * qualityGate.test.ts — C3: the four checks before a contract is handed over.
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/contracts/qualityGate.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { clauseSources, qualityGate, type GateContract, type GateSection } from "./qualityGate.ts";
import type { CitationResult } from "../ai/citationCheck.ts";

const CAP = "لا تتجاوز مسؤولية الطرف الثاني إجمالي ما دُفع خلال اثني عشر شهراً، ولا يشمل ذلك الغش أو الخطأ الجسيم.";
const CHECKS = [
  { cited: "", law: "نظام المعاملات المدنية", article: 107, status: "ok", law_title: "نظام المعاملات المدنية" },
  { cited: "", law: "نظام العمل", article: 74, status: "not_found" },
] as CitationResult[];
const contract = (sections: GateSection[], over: Partial<GateContract> = {}): GateContract => ({
  preamble: "اتفق الطرفان على ما يلي.", preamble_alt: "", primary: "العربية", alt: null, protection: null, sections, ...over,
});
const line = (d: GateContract, id: string) => qualityGate(d, CHECKS).find((l) => l.id === id);

test("a clean contract passes; review marks fail it and name the clause", () => {
  assert.equal(line(contract([{ heading: "المحل", body: "تصميم الموقع، والتسليم في الموعد [....]." }]), "clean")?.state, "ok", "a blank is not a review mark");
  for (const body of ["يلتزم [S1] بالدفع", "**يلتزم** بالدفع", "يلتزم ~~لا~~ بالدفع", "<b>يلتزم</b>", "القيمة [يحتاج تحقق]", "## المحل"]) {
    const l = line(contract([{ heading: "المحل", body }]), "clean");
    assert.equal(l?.state, "fail", body);
    assert.deepEqual(l?.clauses, ["المحل"], body);
  }
  assert.equal(line(contract([{ heading: "المحل", body: "س", heading_alt: "Subject", body_alt: "**design**" }], { alt: "الإنجليزية" }), "clean")?.state, "fail", "the translation too");
});

test("sources: only an article the library confirmed counts, and a contract from before C3 has no such line", () => {
  const sourced: GateSection = { heading: "التعويض", body: "س", basis: [{ law: "نظام المعاملات المدنية", article: 107 }] };
  const denied: GateSection = { heading: "الإجازة", body: "س", basis: [{ law: "نظام العمل", article: 74 }] };
  const bare: GateSection = { heading: "المحل", body: "س", basis: [] };
  assert.equal(clauseSources(sourced, CHECKS).length, 1);
  assert.equal(clauseSources(denied, CHECKS).length, 0);
  const l = line(contract([sourced, denied, bare]), "sources");
  assert.equal(l?.state, "check");
  assert.match(l!.text, /^سند البنود: ١ من ٣ /);
  assert.equal(line(contract([sourced]), "sources")?.state, "ok");
  assert.equal(line(contract([{ heading: "المحل", body: "س" }]), "sources"), undefined);
});

test("sources: an amended article counts, and the line asks for its current text", () => {
  const cited: GateSection = { heading: "التعويض", body: "س", basis: [{ law: "نظام المعاملات المدنية", article: 107 }] };
  const amended = CHECKS.map((c) => (c.article === 107 ? { ...c, status: "amended" as const } : c));
  const l = qualityGate(contract([cited]), amended).find((x) => x.id === "sources");
  assert.equal(l?.state, "check");
  assert.match(l!.text, /^سند البنود: ١ من ١ .*معدّلة: راجع نصها الحالي/);
  assert.deepEqual(l?.clauses, ["التعويض"]);
  assert.doesNotMatch(line(contract([cited]), "sources")!.text, /معدّلة/);
});

test("blanks are counted once, by clause", () => {
  const l = line(contract([
    { heading: "المقابل", body: "القيمة [....] ريال تُدفع في [....].", heading_alt: "Fees", body_alt: "SAR [....] on [....]." },
    { heading: "المدة", body: "ستة أشهر." }, { heading: "الإشعارات", body: "العنوان: (…)" },
  ], { alt: "الإنجليزية" }), "blanks");
  assert.equal(l?.state, "check");
  assert.match(l!.text, /٣ تنتظر/);
  assert.deepEqual(l?.clauses, ["المقابل", "الإشعارات"]);
  assert.equal(line(contract([{ heading: "المدة", body: "ستة أشهر." }]), "blanks")?.state, "ok");
});

test("the liability cap excludes fraud and gross error in the clause itself", () => {
  assert.equal(line(contract([{ heading: "المسؤولية", body: CAP }], { protection: "strong" }), "cap")?.state, "ok");
  const open = line(contract([{ heading: "المسؤولية", body: "لا تتجاوز مسؤولية المورد قيمة العقد." }, { heading: "أحكام", body: "الغش والخطأ الجسيم." }]), "cap");
  assert.equal(open?.state, "fail");
  assert.deepEqual(open?.clauses, ["المسؤولية"]);
  assert.equal(line(contract([{ heading: "المسؤولية", body: "تكون مسؤولية المورد بحدٍّ أقصى قيمة العقد عدا الغش." }]), "cap")?.state, "fail", "one of the two is not enough");
  const max = line(contract([{ heading: "المسؤولية", body: CAP }], { protection: "max" }), "cap");
  assert.equal(max?.state, "check");
  assert.match(max!.text, /مشروعيته/);
});

test("no cap: fine in a balanced contract, a question when the level promised one", () => {
  const none = [{ heading: "المدة", body: "لا تتجاوز مدة العقد سنة، ولا يزيد التمديد على شهر." }];
  assert.equal(line(contract(none, { protection: "balanced" }), "cap")?.state, "ok", "a limit on the term is not a cap on liability");
  assert.equal(line(contract(none, { protection: "strong" }), "cap")?.state, "check");
});

test("the cap is read in English too, on the side that has it; another language is left to the lawyer", () => {
  const en = "The Supplier's liability shall not exceed the fees paid, except for fraud or gross negligence.";
  assert.equal(line(contract([{ heading: "Liability", body: en }], { primary: "الإنجليزية" }), "cap")?.state, "ok");
  assert.equal(line(contract([{ heading: "Liability", body: "Liability is limited to the fees paid." }], { primary: "الإنجليزية" }), "cap")?.state, "fail");
  assert.equal(line(contract([{ heading: "ذمہ داری", body: "س", heading_alt: "Liability", body_alt: en }], { primary: "الأردية", alt: "الإنجليزية" }), "cap")?.state, "ok");
  assert.equal(line(contract([{ heading: "ذمہ داری", body: "س" }], { primary: "الأردية" }), "cap")?.state, "check");
});
