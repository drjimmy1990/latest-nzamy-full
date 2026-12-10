/**
 * A-56 (profile audit 2026-12-10, Wave 4): the finance case pickers list the
 * lawyer's real cases (service_requests — the ids the ledger stores), say when
 * the list was cut, and reach any case through a server-side search.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CASE_PICKER_LIMIT, caseOptionsFromList, caseSearchNote, caseSearchTerm, withSelectedCase } from "./casesServicePicker.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("only case rows become options — no consultation, client card, invoice, task or old hearing", () => {
  const r = caseOptionsFromList({
    data: [
      { id: "c1", title: " دعوى عمالية ", type: "service", metadata: {} },
      { id: "k1", title: "استشارة", type: "consultation", metadata: {} },
      { id: "cl", title: "موكل", type: "service", metadata: { client: true } },
      { id: "in", title: "فاتورة", type: "service", metadata: { invoice: true } },
      { id: "t1", title: "مهمة", type: "service", metadata: { task: true } },
      { id: "c2", title: "", type: "service", metadata: null },
    ],
    total: 6,
  });
  assert.deepEqual(r, { ok: true, options: [{ id: "c1", title: "دعوى عمالية" }, { id: "c2", title: "قضية بلا عنوان" }], cut: false });
});

test("cut = the server holds more rows than it sent", () => {
  const rows = [{ id: "c1", title: "أ", type: "service", metadata: {} }];
  assert.equal((caseOptionsFromList({ data: rows, total: 340 }) as { cut: boolean }).cut, true);
  assert.equal((caseOptionsFromList({ data: rows, total: 1 }) as { cut: boolean }).cut, false);
  assert.equal((caseOptionsFromList({ data: rows }) as { cut: boolean }).cut, false);
});

test("a failed or degraded read is a failure, never an empty list", () => {
  assert.deepEqual(caseOptionsFromList({ data: [], total: 0, degraded: true }), { ok: false });
  assert.deepEqual(caseOptionsFromList(null), { ok: false });
  assert.deepEqual(caseOptionsFromList({ error: "x" } as never), { ok: false });
});

test("the search term is the case list's own normalisation", () => {
  assert.equal(caseSearchTerm("  عقد   إيجار "), "عقد إيجار");
  assert.equal(caseSearchTerm('%_*"'), "");
  assert.equal(caseSearchTerm(undefined), "");
});

test("a picked case stays listed when a later search does not return it", () => {
  const picked = { id: "c9", title: "قديمة" };
  assert.deepEqual(withSelectedCase([{ id: "c1", title: "أ" }], "c9", picked), [picked, { id: "c1", title: "أ" }]);
  assert.deepEqual(withSelectedCase([{ id: "c9", title: "قديمة" }], "c9", picked), [{ id: "c9", title: "قديمة" }]);
  assert.deepEqual(withSelectedCase([{ id: "c1", title: "أ" }], "", picked), [{ id: "c1", title: "أ" }]);
  assert.deepEqual(withSelectedCase([{ id: "c1", title: "أ" }], "c9", null), [{ id: "c1", title: "أ" }]);
});

test("the service reads the lawyer's case list route, bounded, with q only when there is a term", () => {
  assert.equal(CASE_PICKER_LIMIT, 200);
  const svc = read("lib/services/casesService.ts");
  const fn = svc.slice(svc.indexOf("export async function getLawyerCaseOptions"));
  assert.match(fn, /await apiGet<ApiListResponse<Record<string, unknown>>>\(\s*"\/api\/v1\/service-requests",/);
  assert.match(fn, /receiver: "lawyer",/);
  assert.match(fn, /limit: CASE_PICKER_LIMIT,/);
  assert.match(fn, /\.\.\.\(term \? \{ q: term \} : \{\}\),/);
  assert.match(fn, /return caseOptionsFromList\(/);
});

test("the ledger pickers and the issue form's search read cases through it (not the unwritten `cases` table)", () => {
  const ui = read("components/dashboard/financeLedger/financeLedgerUi.tsx");
  assert.doesNotMatch(ui, /getCases\(/);
  assert.match(ui, /getLawyerCaseOptions\(/);
  const page = read("app/dashboard/lawyer/finance/page.tsx");
  assert.match(page, /getLawyerCaseOptions\(/);
});

test("the note under a cut picker: what the list is, then what the search found", () => {
  const base = { offered: true, query: "", searching: false, resultCount: 200, resultCut: true };
  assert.equal(caseSearchNote({ ...base, offered: false }), null);
  assert.match(caseSearchNote(base) ?? "", /أحدث قضاياك فقط/);
  assert.equal(caseSearchNote({ ...base, query: "عقد", searching: true }), null);
  assert.equal(caseSearchNote({ ...base, query: "عقد", resultCount: 0, resultCut: false }), "لا توجد قضايا مطابقة.");
  assert.match(caseSearchNote({ ...base, query: "عقد" }) ?? "", /زد كلمات البحث/);
  assert.equal(caseSearchNote({ ...base, query: "عقد", resultCount: 3, resultCut: false }), null);
});

test("the ledger hook searches on the server, debounced, and keeps its Wave 3 contract", () => {
  const ui = read("components/dashboard/financeLedger/financeLedgerUi.tsx");
  assert.match(ui, /getLawyerCaseOptions\(\{ q: caseTerm \}\)/);
  assert.match(ui, /setTimeout\(\(\) => setCaseTerm\(term\), term \? 300 : 0\)/);
  assert.match(ui, /\}, \[enabled, attempt, caseTerm\]\);/);
  assert.match(ui, /export function CaseSelect\(/);
  assert.match(ui, /withSelectedCase\(/);
  // TargetFields and the fee statement draw the case through CaseSelect
  const target = ui.slice(ui.indexOf("export function TargetFields"));
  assert.match(target, /<CaseSelect /);
  assert.match(read("components/dashboard/financeLedger/FeeStatementView.tsx"), /<CaseSelect isDark=\{isDark\} pickers=\{pickers\} value=\{caseId\} onChange=\{setCaseId\}/);
});

test("the issue form: a search box asks the server for any case; a picked case keeps its title", () => {
  const page = read("app/dashboard/lawyer/finance/page.tsx");
  assert.match(page, /onChange=\{\(e\) => searchCases\(e\.target\.value\)\}/);
  assert.match(page, /if \(term\) loadCaseSearch\(newInvClientId, term\);/);
  assert.match(page, /getLawyerCaseOptions\(\{ lawyerClientId: clientId \|\| undefined, q: term, timeoutMs: READ_TIMEOUT_MS \}\)/);
  // one guard for both reads: whichever was asked last fills the list
  assert.match(page, /const key = `\$\{clientId\}\\u0000\$\{term\}`;\s*casesFor\.current = key;/);
  assert.match(page, /if \(casesFor\.current !== key\) return;/);
  assert.match(page, /if \(id && title !== undefined\) setCaseTitles\(\(prev\) => \(\{ \.\.\.prev, \[id\]: title \}\)\);/);
  assert.match(page, /\?\? \(newInvCaseId \? \{ id: newInvCaseId, title: caseTitles\[newInvCaseId\] \?\? "" \} : null\);/);
  assert.match(page, /withSelectedCase\(\s*clientCases,/);
  // a zero-result search is not undone by reopening the form
  assert.match(page, /clientCases\.length === 0 && caseQuery === ""\) loadCases\(""\);/);
});

test("the issue form: loadCases and pickClient (HIGH in GitNexus) keep their Wave 3 bodies", () => {
  const page = read("app/dashboard/lawyer/finance/page.tsx").replace(/\r\n/g, "\n");
  assert.match(page, /const pickClient = \(id: string\) => \{\n    setNewInvClientId\(id\);\n    setNewInvCaseId\(""\);\n    setClientCases\(\[\]\);\n    loadCases\(id\);\n  \};/);
  const load = page.slice(page.indexOf("const loadCases = "), page.indexOf("const loadCaseSearch = "));
  assert.match(load, /const loadCases = \(clientId: string\) => \{/);
  assert.match(load, /limit: 100 \},/);
  assert.match(page, /if \(casesFailed\) loadCases\(newInvClientId\);/);
});

test("the contracts list route takes `q` (title, normalised like the case search)", () => {
  const route = read("app/api/v1/lawyer/contracts/route.ts");
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(get, /const q = normalizeCaseSearch\(searchParams\.get\("q"\)\);/);
  assert.match(get, /if \(q\) query = query\.ilike\("title", `%\$\{q\}%`\);/);
  assert.match(get, /Math\.min\(limitParam, 200\)/);
});

test("the issue form: a cut contract list offers a title search and reads the picked client's contracts", () => {
  const page = read("app/dashboard/lawyer/finance/page.tsx");
  assert.match(page, /setContractsCut\(read\.truncated\);/);
  assert.match(page, /\{\(contractsCut \|\| contractQuery !== ""\) && \(/);
  assert.match(page, /onChange=\{\(e\) => searchContracts\(e\.target\.value\)\}/);
  assert.match(page, /apiGet<ApiListResponse<Contract>>\("\/api\/v1\/lawyer\/contracts", \{ q: term, limit: 200 \}/);
  assert.match(page, /if \(contractSearchFor\.current !== term\) return;/);
  assert.match(page, /getContracts\(\{ lawyerClientId: clientId, limit: 200 \}\)/);
  assert.match(page, /if \(contractsCut && newInvClientId\) loadClientContracts\(newInvClientId\);/);
  assert.match(page, /لا توجد عقود مطابقة\./);
});

test("the issue form: a failed search is said under its own box, and its retry asks the same thing again", () => {
  const page = read("app/dashboard/lawyer/finance/page.tsx");
  assert.match(page, /onClick=\{\(\) => loadCaseSearch\(newInvClientId, caseSearchTerm\(caseQuery\)\)\}/);
  assert.match(page, /onClick=\{\(\) => loadContractSearch\(caseSearchTerm\(contractQuery\)\)\}/);
  assert.match(page, /onClick=\{\(\) => loadClientContracts\(newInvClientId\)\}/);
  // the searches do not raise the form-wide flag, whose retry re-reads only the first lists
  for (const fn of ["const loadCaseSearch = ", "const loadContractSearch = ", "const loadClientContracts = "]) {
    const body = page.slice(page.indexOf(fn), page.indexOf("\n  };", page.indexOf(fn)));
    assert.doesNotMatch(body, /setPickerFailed/, fn);
  }
});
