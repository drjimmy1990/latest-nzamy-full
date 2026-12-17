/**
 * Release 29, D1 + D2 (owner v9, OWN15-07 أ/ب): every merged regulation block
 * under a law article carries نسخ · أضف للمسودة · اشرح لي · مشاركة, each acting
 * on that block's own text and link; the container is «التشريعات الفرعية».
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  arrivalAnchorIds, regulationBlock, regulationBlockDraftEntry, regulationBlockKeys, regulationBlocksByCard, regulationExplainRequest, regulationItemOwner, textUnderName,
} from "./_regulation-block.ts";
import { buildRegulationItems } from "./_regulation-items.ts";
import { regulationCardId } from "./_reader-anchors.ts";
import { buildCitation } from "./_citation.ts";
import { articleShareUrl } from "./_share-card.ts";
import { articleRefs, bareArticleNumbers } from "../../../lib/ai/questionRefs.ts";
import { draftingRequestKind } from "../../../lib/ai/draftingRequest.ts";
import { entryToItem } from "../../../hooks/draftCartStore.ts";
import { buildCartRows } from "../../api/v1/drafts/cart/_cartRows.ts";

const read = (f: string) => readFileSync(join(import.meta.dirname, f), "utf8").replace(/\r\n/g, "\n");
const LAW = "نظام العمل";
const REG = "اللائحة التنفيذية لنظام العمل";
const item = (over: Record<string, unknown> = {}) => ({
  id: "regitem-labor-law__art-5-0", articleId: "labor-law__art-5", index: 0, instrument: REG, label: REG, slot: 1, card: null, repealed: false, ...over,
});
const row = (over: Record<string, unknown> = {}) => ({ id: "4a1582fb-eb45-5f95-9288-e743f9161535", ref: REG, regNum: "4", text: "**نص** اللائحة", ...over });

test("a block is named by its own number and its own regulation", () => {
  const b = regulationBlock(item(), row(), LAW);
  assert.equal(b.place, "المادة 4");
  assert.equal(b.name, REG);
  assert.equal(b.title, `المادة 4 من ${REG}`);
  assert.equal(b.text, "**نص** اللائحة");
  assert.equal(b.regulationId, "4a1582fb-eb45-5f95-9288-e743f9161535");
  assert.equal(b.articleId, "labor-law__art-5");
  // «9 مكرر», «3/166 مكرر», an ordinal; a heading stays a heading.
  assert.equal(regulationBlock(item(), row({ regNum: "9 مكرر" }), LAW).place, "المادة 9 مكرر");
  assert.equal(regulationBlock(item(), row({ regNum: "3/166 مكرر" }), LAW).place, "المادة 3/166 مكرر");
  assert.equal(regulationBlock(item(), row({ regNum: "الخامسة" }), LAW).place, "المادة الخامسة");
  assert.equal(regulationBlock(item(), row({ regNum: "أحكام عامة" }), LAW).place, "أحكام عامة");
  // No number: the regulation itself, never an invented number.
  const none = regulationBlock(item({ label: "قواعد العمل في مكاتب المصالحة" }), row({ regNum: null }), LAW);
  assert.equal(none.place, "");
  assert.equal(none.title, "قواعد العمل في مكاتب المصالحة");
});

test("a per-article ref gives the regulation's name; a nameless one is the law's executive regulation", () => {
  const b = regulationBlock(item({ label: "المادة العاشرة من اللائحة التنفيذية لنظام الإيجار التمويلي" }), row({ regNum: "10" }), "نظام الإيجار التمويلي");
  assert.equal(b.title, "المادة 10 من اللائحة التنفيذية لنظام الإيجار التمويلي");
  for (const label of ["", "الأولى", "لائحة تنفيذية", "اللائحة التنفيذية"]) {
    assert.equal(regulationBlock(item({ label }), row({ ref: label }), "نظام الأسلحة والذخائر ولوائحه التنفيذية").name, "اللائحة التنفيذية لنظام الأسلحة والذخائر", label);
  }
});

test("the copied citation names the block's own regulation, never «اللائحة التنفيذية» for rules", () => {
  const b = regulationBlock(item({ label: "قواعد السلوك المهني للمحامين" }), row({ regNum: "9 مكرر" }), "نظام المحاماة");
  const c = buildCitation({ docTitle: "نظام المحاماة", regulationName: b.name, regulationNum: b.regNum }, true);
  assert.equal(c.plain, "المادة (9 مكرر) من (قواعد السلوك المهني للمحامين) ونصه:");
  assert.equal(c.kind, "regulation");
  assert.equal(buildCitation({ docTitle: "نظام المحاماة", regulationName: b.name, regulationNum: null }, true).plain, "من (قواعد السلوك المهني للمحامين) ونصه:");
  assert.match(buildCitation({ docTitle: "نظام المحاماة", regulationName: b.name, regulationNum: "4", status: "repealed" }, true).plain, /ونصه قبل الإلغاء:$/);
});

test("«أضف للمسودة»: one entry per block — its own text, title and key, so two blocks of one article both survive the save", () => {
  const law = { title: LAW, slug: "labor-law" };
  const a = regulationBlockDraftEntry(regulationBlock(item(), row(), LAW), law);
  const b = regulationBlockDraftEntry(regulationBlock(item({ id: "regitem-labor-law__art-5-1", index: 1, label: "لائحة تنظيم العمل" }), row({ regNum: "4", text: "نص آخر" }), LAW), law);
  assert.equal(a.articleId, "regitem-labor-law__art-5-0");
  assert.equal(a.articleText, "**نص** اللائحة");
  assert.equal(a.articleNum, "المادة 4");
  assert.equal(a.lawName, REG, "the draft cites the regulation, linked to the law page it is merged in");
  assert.equal(a.lawSlug, "labor-law");
  assert.equal(a.isArticleAdded, true);
  const article = { ...a, articleId: "labor-law__art-4", lawName: LAW };
  const built = buildCartRows("u", [article, a, b].map(entryToItem));
  assert.ok(built.ok);
  assert.equal(built.rows.length, 3, "the cart's key is (law, article_number): «المادة 4» three times must not collapse");
  for (const r of built.rows) assert.ok(r.article_number.length <= 60);
  // A very long article id still fits the 60-character column rule.
  const long = regulationBlockDraftEntry(regulationBlock(item({ id: `regitem-${"x".repeat(180)}-12` }), row(), LAW), law);
  assert.ok(buildCartRows("u", [entryToItem(long)]).ok);
  // An article's own key is unchanged.
  assert.equal(entryToItem(article).article_number, "المادة 4");
  // No number: the entry is named by the regulation, from the law.
  const none = regulationBlockDraftEntry(regulationBlock(item(), row({ regNum: null }), LAW), law);
  assert.equal(none.articleNum, REG);
  assert.equal(none.lawName, LAW);
});

test("«اشرح لي» names the block, and never sends the server to another law's «المادة 4»", () => {
  const q = regulationExplainRequest(regulationBlock(item(), row(), LAW), true);
  assert.equal(q, `اشرح لي النص رقم 4 من «${REG}» بلغة واضحة، مع بيان ما يترتب عليه.`);
  assert.deepEqual(articleRefs(q), []);
  assert.deepEqual(bareArticleNumbers(q), []);
  assert.equal(draftingRequestKind(q), null);
  assert.equal(regulationExplainRequest(regulationBlock(item(), row({ regNum: null }), LAW), true), `اشرح لي نص «${REG}» بلغة واضحة، مع بيان ما يترتب عليه.`);
});

test("the shared link lands on the block in the default view, and on its article when the block is not shown", () => {
  // The flat card's share uses the box's id: `regview-…` does not exist in the view a link opens.
  const instruments = [{ ref: REG, articles: [{ regNum: "4", text: "نص أول" }, { regNum: "5", text: "نص ثان" }] }];
  const articles = [{ id: "labor-law__art-5", regulations: [{ ref: REG, regNum: "4", text: "نص أول", instrumentIndex: 0 }, { ref: REG, regNum: "5", text: "نص ثان", instrumentIndex: 0 }] }];
  const items = buildRegulationItems(instruments, articles);
  const block = regulationBlocksByCard(items, articles, LAW).get(regulationCardId(0, 1))!;
  assert.equal(block.text, "نص ثان", "the card's own text, not its neighbour's");
  assert.equal(block.title, `المادة 5 من ${REG}`);
  const id = block.id;
  assert.equal(id, "regitem-labor-law__art-5-1");
  const url = articleShareUrl("https://nezamy.sa", "/laws/labor-law", id);
  const hash = decodeURIComponent(new URL(url).hash.slice(1));
  assert.deepEqual(arrivalAnchorIds(hash), ["regitem-labor-law__art-5-1", "labor-law__art-5"]);
  assert.deepEqual(arrivalAnchorIds("labor-law__art-5"), ["labor-law__art-5"]);
  assert.deepEqual(arrivalAnchorIds(""), []);
  assert.equal(regulationItemOwner("regitem-a-1-b-12"), "a-1-b");
  assert.equal(regulationItemOwner("labor-law__art-5"), null);
  const page = read("page.tsx");
  const arrival = page.slice(page.indexOf("function ReaderArrivalScroll("), page.indexOf("const READER_ASIDE_FAB_CLEARANCE"));
  assert.match(arrival, /arrivalAnchorIds\(hash\)/);
});

test("which blocks of an article are in the draft, as one memo-friendly string", () => {
  const keys = regulationBlockKeys([{ articleId: "regitem-a-0" }, { articleId: "a" }, { articleId: "regitem-a-2" }, { articleId: "regitem-b-0" }]);
  assert.equal(keys.get("a"), "regitem-a-0\nregitem-a-2");
  assert.equal(keys.get("b"), "regitem-b-0");
});

test("D1: the container is «التشريعات الفرعية»; each block prints its own name, the container does not repeat it", () => {
  const card = read("_article-components.tsx");
  const section = card.slice(card.indexOf('{viewMode !== "law" && (mergedReg || historicRegulationDetails) && ('), card.indexOf("{/* Cart additions for this article */}"));
  assert.ok(section.length > 500);
  assert.match(section, /aria-label=\{isRTL \? "التشريعات الفرعية" : "Subordinate legislation"\}/);
  assert.match(section, /\{isRTL \? "التشريعات الفرعية" : "Subordinate legislation"\}\s*\{mergedReg\?\.repealed/);
  assert.doesNotMatch(section, /isRTL \? "اللائحة التنفيذية"/);
  assert.match(section, /\{!hasRegulationBoxes && regulationSubtitle && \(/, "the name is under the heading only when no box prints it");
});

test("D2: every box and every flat card carries the four actions of its own block, hidden in reading mode and print", () => {
  const card = read("_article-components.tsx");
  const bar = card.slice(card.indexOf("export function RegulationBlockActions("), card.indexOf("export function ArticleBlock("));
  assert.ok(bar.length > 500);
  assert.match(bar, /print:hidden/);
  assert.match(bar, /onExplain\(block\)/);
  assert.match(bar, /onToggleDraft\(block\)/);
  assert.match(bar, /<ArticleShareButton\s+articleId=\{block\.id\}/);
  assert.match(bar, /getSelectedTextWithin\(containerId, block\.text\)/);
  assert.match(bar, /regulationName: block\.name/);
  // Named for a screen reader: which block each button acts on.
  assert.equal((bar.match(/aria-label=/g) ?? []).length, 3);
  assert.match(bar, /label=\{`مشاركة \$\{block\.title\}`\}/);
  assert.doesNotMatch(bar, /(?:text|border|bg)-gray-/);
  assert.equal((card.match(/<RegulationBlockActions/g) ?? []).length, 1);
  const page = read("page.tsx");
  const flat = page.slice(page.indexOf("const RegulationCard = memo("), page.indexOf("function LawSystemPageContent("));
  assert.match(flat, /\{block && !isReadingMode && \(\s*<RegulationBlockActions/);
  assert.match(page, /onToggleRegulationBlock=\{toggleRegulationBlock\}/);
  assert.match(page, /onExplainRegulationBlock=\{setExplainBlock\}/);
  assert.match(page, /const toggleRegulationBlock = useCallback\(/, "stable: the memoised cards must not all re-render");
  // One box only: the container's own copy/draft pair would repeat the box's.
  assert.match(card, /const soleRegulationBox = regulationItems\?\.length === 1;/);
  assert.match(card, /!isReadingMode && mergedReg && \(!isLocked \|\| regInCart\) && \(!soleRegulationBox \|\| regInCart\) && \(/);
  // The draft drawer says «لائحة» of a block, not «نظام».
  const drawer = read("../../../components/laws/DraftDrawer.tsx");
  assert.match(drawer, /const isRegulationBlock = e\.articleId\.startsWith\("regitem-"\);/);
  assert.match(drawer, /\{e\.articleNum\} · \{isRegulationBlock \? \(isRTL \? "لائحة" : "Reg"\) : isRTL \? "نظام" : "Law"\}/);
});

test("D2: the explain window opens on the block: its own text, its own kept answer, the server told which block", () => {
  const modal = read("_ai-components.tsx");
  const body = modal.slice(modal.indexOf("export function ArticleExplainModal"), modal.indexOf("// ─── Community Question Modal"));
  assert.match(body, /explainSessionKey\(user\.userId, block\?\.id \?\? article\.id\)/);
  assert.match(body, /articleId: article\.id, regulationId: block\?\.regulationId \?\? null/);
  assert.match(body, /\{block \? stripMarkdownMarks\(block\.text\) : article\.text\}/);
  const page = read("page.tsx");
  assert.match(page, /block=\{explainBlock\}/);
});

test("OWN15-07 أ: the regulation's name is not printed twice — once by the box, once by the text's own first line", () => {
  const name = "قواعد السلوك المهني للمحامين";
  const text = `**${name}:**\n\n**القاعدة (1):**\nنص القاعدة`;
  assert.equal(textUnderName(text, name), "**القاعدة (1):**\nنص القاعدة");
  assert.equal(textUnderName(`### ${name}\nنص`, name), "نص");
  // Only that line, only when it says nothing else, and never the whole text.
  assert.equal(textUnderName(`${name} — ثانياً: الواجبات\nنص`, name), `${name} — ثانياً: الواجبات\nنص`);
  assert.equal(textUnderName("نص\nآخر", name), "نص\nآخر");
  assert.equal(textUnderName(name, name), name);
  assert.equal(textUnderName(text, ""), text);
  const src = read("./_article-components.tsx");
  // Display and image only: «نسخ» and the draft keep the text as it is stored.
  assert.match(src, /<MD text=\{textUnderName\(rows\[item\.index\]\?\.text \?\? "", item\.label\)\}/);
  assert.match(src, /text=\{textUnderName\(block\.text, block\.name\)\}/);
});
