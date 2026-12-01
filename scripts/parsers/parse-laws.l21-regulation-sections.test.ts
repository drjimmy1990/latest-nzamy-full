// Delivery 30-Nov §2.3 (library plan «خطة ربط اللوائح» §4): REGULATION_SECTION
// («لائحة عامة»), implements_article + link_basis preferred over position, and
// the seeder's --regulation-sections. INERT until the full reload: without the
// flag the rows must be byte-identical to what the code of f7e88546 wrote for
// the same fixture (golden-flag-off-rows.json, committed before §2.3 was built).
//
// Run: node --import tsx --test scripts/parsers/parse-laws.l21-regulation-sections.test.ts
// (needs scripts/parsers/corpus-scope-registry.json as LF, as every parseLaws test:
// on a CRLF checkout `git show HEAD:scripts/parsers/corpus-scope-registry.json > …` first.)
//
// Negative controls (run by hand, each made the named test fail, then restored):
//   NC1 extractRegulationItems spreads regulationLinkFieldsOf without the
//       `regulationSectionsMode ?` guard → «flag OFF: rows identical …» fails;
//   NC2 seedLaws writes link_basis on every row (guard removed) → same test fails;
//   NC3 applyImplementsArticle skipped → «flag ON: implements_article wins …» fails;
//   NC4 the seeder's marker check removed → «the seeder refuses …» fails.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { FIXTURE_DIR, fixtureCopy, parseFixture, seedRows } from "./fixtures/l21-regulation-sections/harness.ts";

type Row = Record<string, any>;

const GOLDEN = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "golden-flag-off-rows.json"), "utf8"));
/** A refused parse sets process.exitCode for a CLI caller, as intended; the test runner must not read it as a failure. */
function assertRefused(fn: () => unknown): void {
  try {
    assert.throws(fn, /Law parse rejected/);
  } finally {
    process.exitCode = 0;
  }
}

const MECHANISM = "آلية العمل التنفيذية لنظام القضاء الاختباري ونظام الديوان الاختباري";

function lawOf(parsed: Row, slug: string): Row {
  const law = (parsed.laws as Row[]).find((l) => l.slug === slug);
  assert.ok(law, `law ${slug} parsed`);
  return law;
}
const articlesOf = (law: Row): Row[] => (law.chapters as Row[]).flatMap((c) => c.articles as Row[]);
const regNums = (a: Row): string[] => (a.regulations as Row[]).map((r) => `${r.regNum}${r.isSecondaryDisplay ? "*" : ""}`);

test("flag OFF: rows identical to the golden written before §2.3, and no new key in the parse", async () => {
  const { parsed } = parseFixture(fixtureCopy());
  // The raw frontmatter rides along in the parse (it holds the source's own
  // keys); what is checked is the output the parser builds: top level, law
  // keys, articles, items and merged_regulations.
  assert.ok(!("regulation_sections" in parsed));
  for (const law of parsed.laws as Row[]) {
    assert.ok(!("document_regulations" in law));
    const built = JSON.stringify({ merged: law.merged_regulations, chapters: law.chapters });
    for (const key of ["implements_article", "link_basis", "linked_laws", "enabling_article"]) {
      assert.ok(!built.includes(`"${key}"`), `no ${key} key without the flag`);
    }
  }
  const rows = await seedRows(parsed);
  assert.deepEqual(rows, GOLDEN);
  // Positional, as today: the two section items sit under article 1.
  assert.deepEqual(regNums(articlesOf(lawOf(parsed, "test-l21-judiciary"))[0]), ["1", "1", "2"]);
});

test("flag ON: the section becomes «لائحة عامة», attached to no article", () => {
  const { parsed, report } = parseFixture(fixtureCopy(), { regulationSections: true });
  assert.equal(parsed.regulation_sections, true);
  const law = lawOf(parsed, "test-l21-judiciary");
  assert.deepEqual((law.document_regulations as Row[]).map((r) => [r.ref, r.regNum, r.text]), [
    [MECHANISM, "1", "البند الأول من الآلية."],
    [MECHANISM, "2", "البند الثاني من الآلية."],
  ]);
  assert.deepEqual(regNums(articlesOf(law)[0]), ["1"], "article 1 keeps only its own item");
  assert.equal(report.counts.anchorProblems, 0, "the anchor gate counts the «لائحة عامة» items");
  // The law without sections parses as before (plus the empty list).
  assert.deepEqual(lawOf(parsed, "test-l21-grievances").document_regulations, []);
});

test("flag ON: implements_article wins over position; two articles → one primary + one display copy", () => {
  const { parsed, report } = parseFixture(fixtureCopy(), { regulationSections: true });
  const arts = articlesOf(lawOf(parsed, "test-l21-judiciary"));
  const byText = (n: string) => arts.filter((a) => a.number_text === n);
  assert.deepEqual(regNums(byText("المادة الثانية")[0]), ["1/2", "4*"], "«1/2» moved from article 3; «4» copied as secondary");
  assert.deepEqual(regNums(byText("المادة الثالثة")[0]), ["9"], "a number the law does not have: kept in place");
  assert.deepEqual(regNums(byText("المادة الرابعة")[0]), ["4"], "the first named article holds the primary row");
  assert.deepEqual(regNums(byText("المادة الخامسة")[1]), ["5", "6"], "a shared number (two articles 5): kept in place");
  const moved = byText("المادة الثانية")[0].regulations[0];
  assert.equal(moved.implements_article, "2");
  assert.equal(moved.link_basis, "explicit_numbering");
  assert.equal(byText("المادة الرابعة")[0].regulations[0].implements_article, "4,2", "«4، 2» read as a list");
  const problems: string[] = report.regulationSections.implementsArticleProblems;
  assert.ok(problems.some((p) => /«9» is not an article of this law/.test(p)), "Arabic-Indic ٩ normalised, then reported");
  assert.ok(problems.some((p) => /«5» names 2 articles/.test(p)));
  assert.ok(problems.some((p) => /link_basis "guessed"/.test(p)));
  assert.equal(byText("المادة الخامسة")[1].regulations[1].link_basis, undefined, "an unknown basis is stored as none");
  assert.equal(report.counts.anchorProblems, 0);
});

test("flag ON: the mechanism keeps its link to the second law (merged_regulations.linked_laws) and the enabling article", () => {
  const { parsed } = parseFixture(fixtureCopy(), { regulationSections: true });
  const merged = lawOf(parsed, "test-l21-judiciary").merged_regulations as Row[];
  assert.deepEqual(merged.find((m) => m.name === MECHANISM)?.linked_laws, ["TEST-L21-B"]);
  assert.equal(merged.find((m) => m.name === "اللائحة الاختبارية الأولى")?.enabling_article, "المادة الثالثة من نظام القضاء الاختباري");
});

test("flag ON: seeder rows — «لائحة عامة» with article_id NULL, the two new columns on every row", async () => {
  const { parsed } = parseFixture(fixtureCopy(), { regulationSections: true });
  const rows = await seedRows(parsed, { regulationSections: true });
  const regs = rows.article_regulations;
  assert.equal(regs.length, GOLDEN.article_regulations.length + 1, "the same items plus one display copy");
  for (const r of regs) {
    assert.ok("link_basis" in r && "implements_article" in r, "both columns on every row");
  }
  const general = regs.filter((r) => r.article_id === null);
  assert.deepEqual(general.map((r) => [r.ref, r.reg_num, r.system_article_number, r.law_slug]), [
    [MECHANISM, "1", null, "test-l21-judiciary"],
    [MECHANISM, "2", null, "test-l21-judiciary"],
  ]);
  const onTwo = regs.filter((r) => r.article_id === "test-l21-judiciary__art-2");
  assert.deepEqual(onTwo.map((r) => [r.reg_num, r.is_secondary_display, r.link_basis, r.implements_article, r.system_article_number]), [
    ["1/2", false, "explicit_numbering", "2", "2"],
    ["4", true, "explicit_text", "4,2", "2"],
  ]);
  assert.equal(new Set(regs.map((r) => r.id)).size, regs.length, "unique ids");
  // Article rows follow the moved items (executive_reg_* are built from the article's own list).
  const art1 = rows.articles.find((a) => a.id === "test-l21-judiciary__art-1");
  assert.equal(art1?.executive_reg_ref, "اللائحة الاختبارية الأولى");
});

test("the seeder refuses a laws.json whose marker disagrees with its flag, both ways", async () => {
  const off = parseFixture(fixtureCopy()).parsed;
  const on = parseFixture(fixtureCopy(), { regulationSections: true }).parsed;
  await assert.rejects(seedRows(off, { regulationSections: true }), /was not parsed with --regulation-sections/);
  await assert.rejects(seedRows(on), /seed it with the same flag/);
});

const sixPositional =
  `---\nid: TEST-L21-C\nslug: test-l21-overload\ntitle: نظام مثقل اختباري\ntype: نظام\nstatus: active\nsection_code: "00"\n---\n` +
  `<!-- ARTICLE_START {"number":"1","number_text":"المادة الأولى","status":"active"} -->\nمتن.\n<!-- ARTICLE_END -->\n` +
  [1, 2, 3, 4, 5, 6].map((n) => `<!-- REGULATION {"ref":"لائحة مثقلة","regNum":"${n}","status":"active"} -->\n> بند ${n}.\n`).join("");

test("flag ON: the plan's gate stops the run at 6 items on one article with no link_basis; flag OFF parses it as before", () => {
  assertRefused(() => parseFixture(fixtureCopy({ "law-c.md": sixPositional }), { regulationSections: true }));
  const { parsed } = parseFixture(fixtureCopy({ "law-c.md": sixPositional }));
  assert.equal(regNums(articlesOf(lawOf(parsed, "test-l21-overload"))[0]).length, 6);
  // The same six inside a section pass the gate.
  const sectioned = sixPositional.replace(`<!-- REGULATION {"ref":"لائحة مثقلة","regNum":"1"`, `<!-- REGULATION_SECTION_START -->\n<!-- REGULATION {"ref":"لائحة مثقلة","regNum":"1"`) + `<!-- REGULATION_SECTION_END -->\n`;
  const ok = parseFixture(fixtureCopy({ "law-c.md": sectioned }), { regulationSections: true }).parsed;
  assert.equal((lawOf(ok, "test-l21-overload").document_regulations as Row[]).length, 6);
});

test("flag ON: an unclosed or structural section stops the run; flag OFF ignores the markers as before", () => {
  const unclosed = sixPositional.slice(0, sixPositional.indexOf("<!-- REGULATION ")) + `<!-- REGULATION_SECTION_START -->\n<!-- REGULATION {"ref":"ل","regNum":"1"} -->\n> بند.\n`;
  assertRefused(() => parseFixture(fixtureCopy({ "law-c.md": unclosed }), { regulationSections: true }));
  assert.doesNotThrow(() => parseFixture(fixtureCopy({ "law-c.md": unclosed })));
});
