/**
 * l21 regs — library delivery 30-Nov §2.3 (regulationSections.ts) and its
 * wiring: the seeder / loader / route / page / graph pins. The parser +
 * seeder behaviour on fixture files (flag OFF byte-identical to the rows the
 * code wrote before §2.3; flag ON) is pinned by
 * scripts/parsers/parse-laws.l21-regulation-sections.test.ts (run by hand:
 * node --import tsx --test …; test:unit only runs src/**).
 *
 * Negative controls (run by hand, each made the named test fail, then restored):
 *   - applyImplementsArticle without the `found.length !== 1` check → «a shared number …» fails;
 *   - cutRegulationSections cutting a span that holds ARTICLE_START → «a structural anchor …» fails;
 *   - resolveRegulationEdges without the requireLinkBasis line → «IMPLEMENTED_BY: by position …» fails;
 *   - the linked_laws filter passed as an array again → «no rows (today) …» fails.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  applyImplementsArticle,
  articleNumberKey,
  cutRegulationSections,
  groupGeneralRegulations,
  implementsArticleNumbers,
  isMechanismInstrument,
  linkBasisOf,
  mergedInstrumentLinksOf,
  positionalOverloads,
  relatedMechanismsFor,
  textBeforeFirstItem,
  type PlannedArticle,
  type PlannedRegulation,
} from "./regulationSections.ts";
import { rowsCarryRegulationSections, withRegulationSectionColumns, OWNER_LOADER_TABLES } from "./ownerLoaderTables.ts";
import { normalizeArabicKey, resolveRegulationEdges, type LawIndexEntry, type LawIndexMap } from "../ai/graphBuilder.ts";
import { lawGeneralRegulations } from "../../app/api/library/laws/[slug]/_general-regulations.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(path.join(here, "../../..", p), "utf8").replace(/\r\n/g, "\n");

test("linkBasisOf: the three values only", () => {
  assert.equal(linkBasisOf("explicit_text"), "explicit_text");
  assert.equal(linkBasisOf(" explicit_numbering "), "explicit_numbering");
  assert.equal(linkBasisOf("parallel_documented"), "parallel_documented");
  for (const bad of ["guessed", "", null, undefined, 3, "EXPLICIT_TEXT"]) assert.equal(linkBasisOf(bad), null);
});

test("implements_article: a list of article numbers, Arabic-Indic digits normalised", () => {
  assert.deepEqual(implementsArticleNumbers("17"), ["17"]);
  assert.deepEqual(implementsArticleNumbers("١٧، ١٨"), ["17", "18"]);
  assert.deepEqual(implementsArticleNumbers(17), ["17"]);
  assert.deepEqual(implementsArticleNumbers(["4", "2", "4"]), ["4", "2"]);
  assert.deepEqual(implementsArticleNumbers("23  مكرر"), ["23 مكرر"]);
  assert.deepEqual(implementsArticleNumbers(""), []);
  assert.deepEqual(implementsArticleNumbers(null), []);
  assert.equal(articleNumberKey("٥"), "5");
});

test("cutRegulationSections: well-formed spans are cut, their inner text returned", () => {
  const body = `A\n<!-- REGULATION_SECTION_START {"basis":"x"} -->\n<!-- REGULATION {"ref":"r"} -->\nنص\n<!-- REGULATION_SECTION_END -->\nB`;
  const cut = cutRegulationSections(body);
  assert.deepEqual(cut.problems, []);
  assert.equal(cut.body, "A\n\n\nB");
  assert.equal(cut.sections.length, 1);
  assert.match(cut.sections[0], /REGULATION \{"ref":"r"\}/);
  // No marker: the body is returned as it is.
  assert.equal(cutRegulationSections("plain").body, "plain");
});

test("cutRegulationSections: unbalanced, nested, or a structural anchor inside → a problem, nothing cut", () => {
  const S = "<!-- REGULATION_SECTION_START -->";
  const E = "<!-- REGULATION_SECTION_END -->";
  for (const body of [`${S}\nx`, `x\n${E}`, `${S}\n${S}\n${E}`, `${S}\n<!-- ARTICLE_START {"number":"1"} -->\n${E}`]) {
    const cut = cutRegulationSections(body);
    assert.ok(cut.problems.length > 0, body);
    assert.equal(cut.body, body, "a malformed file is left as written");
    assert.deepEqual(cut.sections, []);
  }
});

test("textBeforeFirstItem: a heading written before the first item", () => {
  assert.equal(textBeforeFirstItem(`\n## عنوان\n<!-- REGULATION {"ref":"r"} -->\nنص`), "## عنوان");
  assert.equal(textBeforeFirstItem(`\n<!-- note -->\n<!-- REGULATION {"ref":"r"} -->\nنص`), "");
});

function art(number: string, regs: PlannedRegulation[] = [], extra: Partial<PlannedArticle> = {}): PlannedArticle {
  return { number, number_text: `المادة ${number}`, regulations: regs, ...extra };
}

test("applyImplementsArticle: the named article wins over position and over «لائحة عامة»", () => {
  const a = art("1", [{ ref: "r", regNum: "1/2", implements_article: "2", link_basis: "explicit_numbering" }, { ref: "r", regNum: "x" }]);
  const b = art("2");
  const general: PlannedRegulation[] = [{ ref: "r", regNum: "g", implements_article: "1" }];
  const plan = applyImplementsArticle([a, b], general);
  assert.equal(plan.moved, 2);
  assert.deepEqual(a.regulations.map((r) => r.regNum), ["x", "g"]);
  assert.deepEqual(b.regulations.map((r) => r.regNum), ["1/2"]);
  assert.deepEqual(general, []);
});

test("applyImplementsArticle: two articles → primary on the first, a display copy on the second", () => {
  const a = art("4", [{ ref: "r", regNum: "4", implements_article: "4,2" }]);
  const b = art("2");
  const plan = applyImplementsArticle([a, b], []);
  assert.equal(plan.secondaryCopies, 1);
  assert.deepEqual(a.regulations.map((r) => [r.regNum, r.isSecondaryDisplay === true]), [["4", false]]);
  assert.deepEqual(b.regulations.map((r) => [r.regNum, r.isSecondaryDisplay === true]), [["4", true]]);
});

test("applyImplementsArticle: a shared number, a missing number, an attached-regulation article → kept in place", () => {
  const items = [
    { ref: "r", regNum: "a", implements_article: "5" },
    { ref: "r", regNum: "b", implements_article: "9" },
    { ref: "r", regNum: "c", implements_article: "7" },
  ];
  const host = art("1", [...items]);
  const plan = applyImplementsArticle([host, art("5"), art("5"), art("7", [], { regulation_ref: "لائحة مرفقة" })], []);
  assert.equal(plan.moved, 0);
  assert.deepEqual(host.regulations.map((r) => r.regNum), ["a", "b", "c"]);
  assert.equal(plan.problems.length, 3);
  assert.match(plan.problems[0], /names 2 articles/);
  assert.match(plan.problems[1], /not an article of this law/);
});

test("positionalOverloads: more than 5 items without link_basis on one own article (copies not counted)", () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ ref: "r", regNum: String(i) }));
  assert.equal(positionalOverloads([art("1", six)]).length, 1);
  assert.equal(positionalOverloads([art("1", six.map((r) => ({ ...r, link_basis: "explicit_text" })))]).length, 0);
  assert.equal(positionalOverloads([art("1", [...six.slice(0, 5), { ref: "r", regNum: "c", isSecondaryDisplay: true }])]).length, 0);
  assert.equal(positionalOverloads([art("1", six, { regulation_ref: "x" })]).length, 0);
});

test("mechanisms: by the instrument's type, else a name opening with «آلية/آليات»", () => {
  assert.ok(isMechanismInstrument("آلية العمل التنفيذية لنظام القضاء ونظام ديوان المظالم"));
  assert.ok(isMechanismInstrument("آليات التواصل"));
  assert.ok(isMechanismInstrument("قواعد", "آلية"));
  assert.ok(!isMechanismInstrument("اللائحة التنفيذية لنظام العمل"));
  assert.ok(!isMechanismInstrument("الآلية"), "only the opening word");
});

test("mergedInstrumentLinksOf: enabling_article and linked_laws per named entry, nothing else", () => {
  assert.deepEqual(
    mergedInstrumentLinksOf([
      { name: "أ", enabling_article: "المادة 39", note: "x" },
      { title: "ب", linked_laws: ["LAW-00-0996", " LAW-00-0996 ", ""] },
      { name: "ج", type: "لائحة" },
      "junk",
    ]),
    [{ name: "أ", enabling_article: "المادة 39" }, { name: "ب", linked_laws: ["LAW-00-0996"] }],
  );
  assert.equal(mergedInstrumentLinksOf(null), null);
});

const groupOptions = (locked: boolean) => ({
  locked,
  textOf: (r: { text?: unknown }) => String(r.text ?? "").trim(),
  compareSortKey: (a: unknown, b: unknown) => String(a).localeCompare(String(b)),
  toArticle: (r: { reg_num?: unknown }, text: string) => ({ regNum: String(r.reg_num), text }),
});

test("groupGeneralRegulations: by ref in first-seen order, sorted, mechanism + enabling from merged_regulations", () => {
  const rows = [
    { ref: "لائحة أ", reg_num: "2", sort_key: "b", text: "ثانية" },
    { ref: "آلية ب", reg_num: "1", sort_key: "a", text: "بند" },
    { ref: "لائحة أ", reg_num: "1", sort_key: "a", text: "أولى" },
    { ref: "لائحة أ", reg_num: "3", sort_key: "c", text: "  " },
    { ref: "لائحة أ", reg_num: "4", sort_key: "d", text: "نسخة", is_secondary_display: true },
  ];
  const groups = groupGeneralRegulations(rows, [{ name: "لائحة أ", enabling_article: "المادة التاسعة والثلاثون" }], groupOptions(false));
  assert.deepEqual(groups.map((g) => [g.ref, g.isMechanism, g.count, g.enablingArticle ?? null]), [
    ["لائحة أ", false, 2, "المادة التاسعة والثلاثون"],
    ["آلية ب", true, 1, null],
  ]);
  assert.deepEqual(groups[0].articles.map((a) => a.regNum), ["1", "2"]);
  const locked = groupGeneralRegulations(rows, [], groupOptions(true));
  assert.deepEqual(locked.map((g) => [g.count, g.articles.length]), [[2, 0], [1, 0]], "locked: counts, no text");
});

test("relatedMechanismsFor: another law's merged entry that lists this law (LAW-00-1095), never itself", () => {
  const hosts = [
    { slug: "judiciary-law", title: "نظام القضاء", merged_regulations: [
      { name: "آلية العمل التنفيذية لنظام القضاء ونظام ديوان المظالم", linked_laws: ["LAW-00-0996"] },
      { name: "لائحة أخرى" },
    ] },
    { slug: "board-of-grievances-law", title: "نظام ديوان المظالم", merged_regulations: [{ name: "x", linked_laws: ["LAW-00-0996"] }] },
  ];
  assert.deepEqual(relatedMechanismsFor("LAW-00-0996", "board-of-grievances-law", hosts), [
    { name: "آلية العمل التنفيذية لنظام القضاء ونظام ديوان المظالم", hostSlug: "judiciary-law", hostTitle: "نظام القضاء" },
  ]);
  assert.deepEqual(relatedMechanismsFor("", "x", hosts), []);
  assert.deepEqual(relatedMechanismsFor("LAW-00-0897", "x", hosts), []);
});

// ── The route helper, with a fake client ─────────────────────────────────────

function fakeClient(answers: { general?: unknown; generalError?: boolean; merged?: unknown; hosts?: unknown }, calls: string[] = []) {
  const result = (data: unknown, error: unknown = null) => Promise.resolve({ data, error: error as never });
  return {
    schema() {
      return {
        from(table: string) {
          return {
            select(cols: string) {
              return {
                eq(_c: string, _v: string) {
                  return {
                    is() {
                      calls.push(`${table}:general`);
                      return { order: () => ({ limit: () => (answers.generalError ? result(null, { code: "42703", message: "x" }) : result(answers.general ?? [])) }) };
                    },
                    limit() {
                      calls.push(`${table}:${cols}`);
                      return result(answers.merged ?? []);
                    },
                  };
                },
                contains(column: string, value: unknown) {
                  calls.push(`${table}:contains:${column}:${typeof value === "string" ? value : "NOT-A-STRING"}`);
                  return { limit: () => result(answers.hosts ?? []) };
                },
              };
            },
          };
        },
      };
    },
  };
}

const helperOptions = (locked: boolean) => ({
  locked,
  labelOf: (ref: string) => ref,
  textOf: (r: Record<string, unknown>) => String(r.text ?? ""),
  compareSortKey: (a: unknown, b: unknown) => String(a).localeCompare(String(b)),
  statusOf: () => "active",
});

test("lawGeneralRegulations: no rows (today) → no section, no link, and merged_regulations is not even read", async () => {
  const calls: string[] = [];
  const out = await lawGeneralRegulations(fakeClient({}, calls) as never, { slug: "s", instrument_id: "LAW-1" }, helperOptions(false));
  assert.deepEqual(out, { generalRegulations: null, relatedMechanisms: [] });
  // The jsonb filter goes as JSON text (an array would become `cs.{[object Object]}` and fail on every page).
  assert.deepEqual(calls, ["article_regulations:general", 'laws:contains:merged_regulations:[{"linked_laws":["LAW-1"]}]']);
});

test("lawGeneralRegulations: a read error is no section — never a failure", async () => {
  const out = await lawGeneralRegulations(fakeClient({ generalError: true }) as never, { slug: "s" }, helperOptions(false));
  assert.equal(out.generalRegulations, null);
});

test("lawGeneralRegulations: rows → groups; locked → names and counts only", async () => {
  const general = [{ ref: "لائحة", reg_num: "1", sort_key: "a", text: "نص" }];
  const open = await lawGeneralRegulations(fakeClient({ general, merged: [{ merged_regulations: [{ name: "لائحة", enabling_article: "م3" }] }] }) as never, { slug: "s" }, helperOptions(false));
  assert.deepEqual(open.generalRegulations, {
    locked: false,
    groups: [{ ref: "لائحة", label: "لائحة", isMechanism: false, enablingArticle: "م3", count: 1, articles: [{ regNum: "1", text: "نص", status: "active" }] }],
  });
  const closed = await lawGeneralRegulations(fakeClient({ general }) as never, { slug: "s" }, helperOptions(true));
  assert.equal(closed.generalRegulations?.locked, true);
  assert.deepEqual(closed.generalRegulations?.groups[0].articles, []);
  assert.ok(!JSON.stringify(closed).includes("نص"), "no item text for a locked viewer");
});

// ── Graph: IMPLEMENTED_BY by position only stops after the reload ────────────

test("IMPLEMENTED_BY: by position (no link_basis) is kept before the reload and dropped after it", () => {
  const reg: LawIndexEntry = {
    slug: "reg-doc", title: "اللائحة", normalizedTitle: "اللائحة", status: "active",
    articleKeyByNumber: new Map([[3, "article:reg-doc__art-3"]]),
  } as unknown as LawIndexEntry;
  const law = { slug: "law", title: "النظام", normalizedTitle: "النظام", status: "active", articleKeyByNumber: new Map() } as unknown as LawIndexEntry;
  const lawMap = new Map([["law", law], ["reg-doc", reg]]) as unknown as LawIndexMap;
  const titleIndex = new Map([[normalizeArabicKey("اللائحة"), [reg]]]);
  const positional = [{ article_key: "article:law__art-1", law_slug: "law", ref: "اللائحة", reg_num: "3", status: "active" }];
  assert.equal(resolveRegulationEdges(positional, lawMap, titleIndex).length, 1, "before the reload: as today");
  assert.equal(resolveRegulationEdges(positional, lawMap, titleIndex, { requireLinkBasis: true }).length, 0);
  assert.equal(
    resolveRegulationEdges([{ ...positional[0], link_basis: "explicit_text" }], lawMap, titleIndex, { requireLinkBasis: true }).length,
    1,
    "after the reload: an item with a basis keeps its link",
  );
});

// ── Owner loader preflight ───────────────────────────────────────────────────

test("owner loader: link_basis / implements_article are required only when the rows carry them", () => {
  assert.equal(rowsCarryRegulationSections(`{"id":"x","article_id":"a","text":"t"}\n`), false);
  assert.equal(rowsCarryRegulationSections(`{"id":"x","article_id":null,"text":"t"}\n`), true);
  assert.equal(rowsCarryRegulationSections(`{"id":"x","article_id":"a","link_basis":null}\n`), true);
  const req = (carries: boolean) =>
    withRegulationSectionColumns(OWNER_LOADER_TABLES, carries).find((t) => t.name === "article_regulations")?.requiredColumns ?? [];
  assert.deepEqual([...req(false)], []);
  assert.deepEqual([...req(true)], ["link_basis", "implements_article"]);
  const loader = read("scripts/seed-library-from-owner.mjs");
  const guard = loader.indexOf("preflightRequiredColumns(tablesToSeed");
  assert.ok(loader.indexOf("tablesToSeed = withRegulationSectionColumns(tablesToSeed, carriesSections);") < guard, "added before the probe");
});

// ── Source pins: the flag, default off ───────────────────────────────────────

test("seeder: --regulation-sections is opt-in, the new keys only under it, and the marker must agree", () => {
  const seeder = read("scripts/seed-library.ts");
  assert.match(seeder, /allowedFlags\.add\(REGULATION_SECTIONS_FLAG\);/);
  assert.match(seeder, /const regulationSections = args\.includes\(REGULATION_SECTIONS_FLAG\);/);
  assert.match(seeder, /\.\.\.\(regulationSections\s*\?\s*\{\s*link_basis: linkBasisOf\(r\.link_basis\),/);
  assert.match(seeder, /if \(regulationSections\) \{\s*const docRegs = /);
  assert.match(seeder, /if \(regulationSections !== \(\(data as Record<string, unknown>\)\.regulation_sections === true\)\) \{/);
});

test("parser: every §2.3 path sits behind regulationSectionsMode (default false)", () => {
  const parser = read("scripts/parsers/parse-laws.ts");
  assert.match(parser, /let regulationSectionsMode = false;/);
  assert.match(parser, /regulationSectionsMode = options\.regulationSections === true;/);
  assert.match(parser, /const sectionCut = regulationSectionsMode \? cutRegulationSections\(anchors\.body\) : null;/);
  assert.match(parser, /\.\.\.\(regulationSectionsMode\s*\? regulationLinkFieldsOf\(/);
  assert.match(parser, /\.\.\.\(regulationSectionsMode \? \{ document_regulations: documentRegulations \} : \{\}\),/);
  assert.match(parser, /\.\.\.\(regulationSectionsMode \? \{ regulation_sections: true as const \} : \{\}\),/);
});

test("route + page: the keys only when there is data; the page block only when sent", () => {
  const route = read("src/app/api/library/laws/[slug]/route.ts");
  assert.match(route, /\.\.\.\(generalRegulations \? \{ generalRegulations \} : \{\}\),/);
  assert.match(route, /\.\.\.\(relatedMechanisms\.length \? \{ relatedMechanisms \} : \{\}\),/);
  assert.match(route, /locked: !hasFullAccess,/);
  const page = read("src/app/laws/[slug]/page.tsx");
  assert.match(page, /\(viewMode === "all" \|\| viewMode === "regulation"\) && hasGeneralRegulations && \(/);
  const helper = read("src/app/api/library/laws/[slug]/_general-regulations.ts");
  assert.match(helper, /export const GENERAL_REGULATION_COLUMNS = "ref, reg_num, sort_key, text, status, is_secondary_display";/, "pre-_75 columns only");
});

test("graph watchdog: link_basis read with a fallback before 20261220_75", () => {
  const w = read("scripts/graph-watchdog.mjs");
  assert.match(w, /if \(!regulationLinkBasisColumn \|\| !\/link_basis\/i\.test/);
  assert.match(w, /regulationSections: regs\.some\(\(r\) => r\.article_id === null \|\| \(r\.link_basis \?\? null\) !== null\),/);
  const core = read("src/lib/ai/graphWatchdogCore.ts");
  assert.match(core, /requireLinkBasis: regulationSectionsLoaded,/);
});

test("migration 20261220_75: additive, idempotent, reload-only, with its _verify block", () => {
  const sql = read("supabase/migrations/20261220_75_l21_regulation_sections.sql");
  assert.match(sql, /alter column article_id drop not null;/);
  assert.match(sql, /add column if not exists link_basis text;/);
  assert.match(sql, /add column if not exists implements_article text;/);
  assert.match(sql, /set local lock_timeout/);
  assert.match(sql, /raise notice 'l21_regulation_sections verify: OK/);
  assert.match(sql, /NOT part of the l21 deploy's run order/);
  assert.doesNotMatch(sql, /\b(drop table|drop column|delete from|update library\.)/i);
  assert.doesNotMatch(sql, /^s*(grant|revoke)s/im);
  const verify = read("supabase/migrations/_verify.sql");
  // l22: later batches append their own blocks after this one (the block is whole, not necessarily last).
  assert.match(verify, /-- >>> verify:l21_regulation_sections[\s\S]*-- <<< verify:l21_regulation_sections\r?\n/);
});
