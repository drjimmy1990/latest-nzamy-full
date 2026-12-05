/**
 * l26 (task 10 part B, library note 03 «طلب عرض اللوائح», نظام السياحة as
 * the first example): in «عرض الكل» each regulation item under a law article
 * is its own box with an id; each instrument has one colour (from its key,
 * regulationInstruments[i].ref — never the per-article, viewer-cleaned ref);
 * choosing one regulation filters the view and the index to it; scrolling to
 * or clicking an item selects it and the index marks it.
 * Pure logic in _regulation-items.ts, then source contracts on the page, the
 * article card and the sidebar (client modules). Synthetic fixtures only.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "src/app/laws/[slug]/_regulation-items.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  REGULATION_COLORS,
  buildRegulationItems,
  instrumentFilterKey,
  instrumentKeyHash,
  regulationColorClasses,
  regulationColorSlots,
  regulationFilterOptions,
  regulationIndexGroups,
  regulationItemId,
  regulationItemsForFilter,
  mergedRegulationOf,
} from "./_regulation-items.ts";
import { regulationCardId } from "./_reader-anchors.ts";
import { regulationOptions } from "./_regulation-options.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// A tourism-like law with two merged instruments. The raw names carry a decree
// (the key); a guest's per-article refs are cleaned and differ from them.
const RAW_A = "اللائحة التنفيذية لنظام السياحة الصادرة بالقرار رقم (1)";
const RAW_B = "لائحة المرشدين السياحيين الصادرة بالقرار رقم (2)";
const INSTRUMENTS = [
  {
    ref: RAW_A,
    label: "اللائحة التنفيذية لنظام السياحة",
    articles: [
      { regNum: "1", text: "نص أ1" },
      { regNum: "2", text: "نص أ2" },
      { regNum: "3", text: "نص أ3" },
    ],
  },
  { ref: RAW_B, label: "لائحة المرشدين السياحيين", articles: [{ regNum: "1", text: "نص ب1" }] },
];
const ARTICLES = [
  {
    id: "art-1",
    regulations: [
      { ref: "اللائحة التنفيذية لنظام السياحة", regNum: "1", text: "نص أ1", instrumentIndex: 0 },
      { ref: "لائحة المرشدين السياحيين", regNum: "1", text: "نص ب1", instrumentIndex: 1, status: "repealed" },
    ],
  },
  { id: "art-2" },
  {
    id: "art-3",
    regulations: [
      { ref: "اللائحة التنفيذية لنظام السياحة", regNum: "2", text: "نص أ2", instrumentIndex: 0 },
      { ref: "  ", regNum: "x", text: "   ", instrumentIndex: 0 }, // no text: no item (as getMergedReg)
      { ref: "اللائحة التنفيذية لنظام السياحة", regNum: "3", text: "نص أ3", instrumentIndex: 0 },
    ],
  },
  // A dual-linked duplicate of أ3 (left out of the flat view): its own box, the primary's card.
  { id: "art-4", regulations: [{ ref: "اللائحة التنفيذية لنظام السياحة", regNum: "3", text: "نص أ3", instrumentIndex: 0, isSecondaryDisplay: true }] },
  // Locked: the API sends no regulations for it — nothing to box, nothing inferred.
  { id: "art-9", free: false },
];

test("each item has its own id, apart from cards and articles", () => {
  assert.equal(regulationItemId("art-1", 0), "regitem-art-1-0");
  assert.notEqual(regulationItemId("art-1", 10), regulationItemId("art-11", 0));
  assert.ok(!regulationItemId("art-1", 0).startsWith("regview-"));
});

test("items per article: the instrument key is regulationInstruments[i].ref (never the cleaned per-article ref)", () => {
  const items = buildRegulationItems(INSTRUMENTS, ARTICLES);
  const a1 = items.byArticle.get("art-1")!;
  assert.deepEqual(a1.map((i) => [i.id, i.instrument, i.label, i.card, i.repealed]), [
    ["regitem-art-1-0", RAW_A, "اللائحة التنفيذية لنظام السياحة", regulationCardId(0, 0), false],
    ["regitem-art-1-1", RAW_B, "لائحة المرشدين السياحيين", regulationCardId(1, 0), true],
  ]);
  const a3 = items.byArticle.get("art-3")!;
  assert.deepEqual(a3.map((i) => [i.id, i.card]), [
    ["regitem-art-3-0", regulationCardId(0, 1)],
    ["regitem-art-3-1", regulationCardId(0, 2)],
  ], "the text-less row is skipped and the indexes follow the rows shown");
  assert.equal(items.byArticle.has("art-2"), false);
  assert.equal(items.byArticle.has("art-9"), false, "a locked article has no rows: no box");
  // The duplicate gets a box and the primary's card; the card still names the primary's box.
  assert.equal(items.byArticle.get("art-4")![0].card, regulationCardId(0, 2));
  assert.equal(items.itemIdByCard.get(regulationCardId(0, 2)), "regitem-art-3-1");
  assert.equal(items.cardByItemId.get("regitem-art-1-1"), regulationCardId(1, 0));
  assert.equal(items.articleIdByItemId.get("regitem-art-3-1"), "art-3");
});

test("an older payload (no instrumentIndex) still matches by the raw ref, or a unique label", () => {
  const old = buildRegulationItems(INSTRUMENTS, [
    { id: "a", regulations: [{ ref: RAW_A, regNum: "1", text: "نص أ1" }] },
    { id: "b", regulations: [{ ref: "لائحة المرشدين السياحيين", regNum: "1", text: "نص ب1" }] },
    { id: "c", regulations: [{ ref: "لائحة أخرى", regNum: "1", text: "نص" }] },
  ]);
  assert.equal(old.byArticle.get("a")![0].instrument, RAW_A);
  assert.equal(old.byArticle.get("b")![0].instrument, RAW_B);
  const unknown = old.byArticle.get("c")![0];
  assert.deepEqual([unknown.instrument, unknown.slot, unknown.card, unknown.label], [null, null, null, "لائحة أخرى"]);
});

test("colour: one instrument keeps its colour under every law article; two instruments never share one", () => {
  const items = buildRegulationItems(INSTRUMENTS, ARTICLES);
  const slotOf = (article: string, i: number) => items.byArticle.get(article)![i].slot;
  assert.equal(slotOf("art-1", 0), slotOf("art-3", 0));
  assert.equal(slotOf("art-1", 0), slotOf("art-4", 0));
  assert.notEqual(slotOf("art-1", 0), slotOf("art-1", 1));
  assert.equal(regulationColorClasses(slotOf("art-1", 0), true).stripe, regulationColorClasses(slotOf("art-3", 0), true).stripe);
});

test("colour: from a hash of the key (the same on every page), probing past a slot another instrument holds", () => {
  const N = REGULATION_COLORS.length;
  assert.ok(N >= 8);
  const alone = "لائحة منفردة";
  assert.equal(regulationColorSlots([alone]).get(alone), instrumentKeyHash(alone) % N, "no collision: the hashed slot");
  assert.equal(instrumentKeyHash(alone), instrumentKeyHash(alone));
  // A forced collision: two keys hashing to the same slot still differ.
  const byBucket = new Map<number, string[]>();
  for (let i = 0; i < 400; i++) {
    const k = `لائحة رقم ${i}`;
    const b = instrumentKeyHash(k) % N;
    byBucket.set(b, [...(byBucket.get(b) ?? []), k]);
  }
  const [x, y] = [...byBucket.values()].find((l) => l.length >= 2)!;
  const slots = regulationColorSlots([x, y]);
  assert.notEqual(slots.get(x), slots.get(y));
  // Order-independent.
  assert.deepEqual([...regulationColorSlots([y, x]).entries()].sort(), [...slots.entries()].sort());
  // Up to N instruments: all distinct; past N, every one still has a colour.
  const many = Array.from({ length: N }, (_, i) => `أداة ${i}`);
  assert.equal(new Set(regulationColorSlots(many).values()).size, N);
  const more = Array.from({ length: N + 3 }, (_, i) => `أداة ${i}`);
  assert.equal(regulationColorSlots(more).size, N + 3);
});

test("palette: literal classes, light and dark, never the dark-mode-remapped grays (or the reader's state colours)", () => {
  for (const c of REGULATION_COLORS) {
    assert.match(c.stripe.light, /^border-s-[a-z]+-500$/);
    assert.match(c.stripe.dark, /^border-s-[a-z]+-400$/);
    assert.match(c.dot.light, /^bg-[a-z]+-500$/);
    assert.match(c.dot.dark, /^bg-[a-z]+-400$/);
    assert.match(c.text.light, /^text-[a-z]+-700$/);
    assert.match(c.text.dark, /^text-[a-z]+-300$/);
    for (const cls of [c.stripe.light, c.stripe.dark, c.dot.light, c.dot.dark, c.text.light, c.text.dark]) {
      assert.doesNotMatch(cls, /gray|slate|zinc|neutral|stone|emerald|red|amber/);
    }
  }
  assert.equal(new Set(REGULATION_COLORS.map((c) => c.name)).size, REGULATION_COLORS.length);
  // Tailwind only builds classes it finds in the source: each one is written out.
  const src = read("./_regulation-items.ts");
  for (const c of REGULATION_COLORS) {
    for (const cls of [c.stripe.light, c.stripe.dark, c.dot.light, c.dot.dark, c.text.light, c.text.dark]) {
      assert.ok(src.includes(`"${cls}"`), cls);
    }
  }
  // No instrument → a neutral stripe, still with both modes.
  assert.notEqual(regulationColorClasses(null, true).stripe, regulationColorClasses(null, false).stripe);
});

test("filter: one instrument keeps only its items, and only articles that carry it", () => {
  const items = buildRegulationItems(INSTRUMENTS, ARTICLES);
  assert.equal(regulationItemsForFilter(items, null), items.byArticle, "«الكل»: the same map (memo-safe)");
  const onlyB = regulationItemsForFilter(items, RAW_B);
  assert.deepEqual([...onlyB.keys()], ["art-1"]);
  assert.deepEqual(onlyB.get("art-1")!.map((i) => i.id), ["regitem-art-1-1"]);
  const onlyA = regulationItemsForFilter(items, RAW_A);
  assert.deepEqual([...onlyA.keys()], ["art-1", "art-3", "art-4"]);
  assert.equal(onlyA.has("art-9"), false, "a locked article never shows under a filter");
  // The filter key must be one of this law's instruments; anything else filters nothing.
  assert.equal(instrumentFilterKey(RAW_A, INSTRUMENTS), RAW_A);
  assert.equal(instrumentFilterKey("اللائحة التنفيذية", INSTRUMENTS), null);
  assert.equal(instrumentFilterKey(null, INSTRUMENTS), null);
});

test("index: the chosen regulation's group only, with its colour; locked entries stay locks", () => {
  const index = [
    { name: "اللائحة التنفيذية لنظام السياحة", entries: [{ label: "المادة 1", locked: false, card: [0, 0] as [number, number] }, { label: "المادة 4", locked: true, card: null }] },
    { name: "لائحة المرشدين السياحيين", entries: [{ label: "المادة 1", locked: false, card: [1, 0] as [number, number] }] },
    { name: "لائحة كلها مقفلة", entries: [{ label: "المادة 1", locked: true, card: null }] },
  ];
  const slots = regulationColorSlots(INSTRUMENTS.map((i) => i.ref));
  const all = regulationIndexGroups(index, INSTRUMENTS, null, slots);
  assert.deepEqual(all.map((g) => [g.name, g.instrument]), [
    [index[0].name, RAW_A],
    [index[1].name, RAW_B],
    [index[2].name, null],
  ]);
  assert.equal(all[0].slot, slots.get(RAW_A));
  assert.equal(all[2].slot, null);
  const onlyA = regulationIndexGroups(index, INSTRUMENTS, RAW_A, slots);
  assert.deepEqual(onlyA.map((g) => g.name), [index[0].name]);
  assert.deepEqual(onlyA[0].entries, index[0].entries, "the lock entry is the index's own, unchanged");
});

test("the «عرض الكل» chooser lists the merged (and locked) regulations, never a linked file", () => {
  const options = regulationOptions({
    instruments: INSTRUMENTS,
    index: [
      { name: "أ", entries: [{ card: [0, 0] }] },
      { name: "ب", entries: [{ card: [1, 0] }] },
      { name: "مقفلة", entries: [{ card: null }] },
    ],
    children: [{ slug: "separate", title: "لائحة مستقلة" }],
  });
  assert.deepEqual(regulationFilterOptions(options).map((o) => o.kind), ["merged", "merged", "locked"]);
});

test("fix round 1: the section's merge is over the rows shown — a filter copies, drafts and names only its regulation", () => {
  // One law article carrying two instruments: A (in force, then repealed) and B (repealed).
  const regulations = [
    { ref: "لائحة أ", regNum: "1", text: "نص أ1", status: "in_force", instrumentIndex: 0 },
    { ref: "لائحة ب", regNum: "7", text: "نص ب7", status: "repealed", instrumentIndex: 1 },
    { ref: "", regNum: "x", text: "  ", instrumentIndex: 0 }, // no text: never merged (as getMergedReg)
    { ref: "لائحة أ", regNum: "2", text: "نص أ2", status: "repealed", instrumentIndex: 0 },
  ];
  const instruments = [
    { ref: "لائحة أ الخام", label: "لائحة أ", articles: [{ regNum: "1", text: "نص أ1" }, { regNum: "2", text: "نص أ2" }] },
    { ref: "لائحة ب الخام", label: "لائحة ب", articles: [{ regNum: "7", text: "نص ب7" }] },
  ];
  const items = buildRegulationItems(instruments, [{ id: "art-5", regulations }]);

  // No filter: exactly the old merge — every row with text, both names, «ملغاة» only if all are.
  const whole = { ref: "لائحة أ، لائحة ب", text: "نص أ1\n\nنص ب7\n\nنص أ2", repealed: false, regNum: "1" };
  assert.deepEqual(mergedRegulationOf(regulations), whole);
  assert.deepEqual(mergedRegulationOf(regulations, regulationItemsForFilter(items, null).get("art-5")), whole, "all items = no filter");

  // Filter to A: A's rows only — no B text, no B name, and A is not all repealed.
  assert.deepEqual(mergedRegulationOf(regulations, regulationItemsForFilter(items, "لائحة أ الخام").get("art-5")), {
    ref: "لائحة أ", text: "نص أ1\n\nنص أ2", repealed: false, regNum: "1",
  });
  // Filter to B: B's row only — and it is repealed even though the article's whole merge is not.
  assert.deepEqual(mergedRegulationOf(regulations, regulationItemsForFilter(items, "لائحة ب الخام").get("art-5")), {
    ref: "لائحة ب", text: "نص ب7", repealed: true, regNum: "7",
  });
  // Nothing to merge: null (no section), as before.
  assert.equal(mergedRegulationOf([{ ref: "لائحة أ", text: "  " }]), null);
  assert.equal(mergedRegulationOf(undefined), null);
});

// ── Wiring (source contracts) ────────────────────────────────────────────────

const PAGE = read("./page.tsx");
const CARD = read("./_article-components.tsx");
const SIDEBAR = read("./_sidebar.tsx");
const OPTIONS_UI = read("./_sub-legislation.tsx");

test("page: items and colours built once per law, filtered by the chosen instrument (all view only)", () => {
  assert.match(PAGE, /const regulationItems = useMemo\(\s*\(\) => buildRegulationItems\(law\?\.regulationInstruments \?\? \[\], allArticles\),\s*\[law\?\.regulationInstruments, allArticles\],\s*\);/);
  assert.match(PAGE, /const chosenInstrument = flatRegulationData \? instrumentFilterKey\(selectedRegName, law\?\.regulationInstruments \?\? \[\]\) : null;/);
  assert.match(PAGE, /const allRegFilter = viewMode === "all" \? chosenInstrument : null;/);
  assert.match(PAGE, /const regulationItemsShown = useMemo\(\s*\(\) => regulationItemsForFilter\(regulationItems, allRegFilter\),/);
  // «عرض الكل» under a filter: only the articles that carry that regulation.
  assert.match(PAGE, /const visibleArticlesOf = \(ch: LawChapter\) =>\s*allRegFilter \? ch\.articles\.filter\(\(a\) => regulationItemsShown\.has\(a\.id\)\) : ch\.articles;/);
  // The chooser under the tabs in «عرض الكل», from the same options (no linked files).
  // Two or more to choose from — or a filter already on (chosen in the regulation
  // tab, where a linked file makes even one regulation a chip): «الكل» must stay reachable.
  assert.match(PAGE, /\{viewMode === "all" && \(allViewRegOptions\.length >= 2 \|\| allRegFilter !== null\) && \(\s*<SubLegislationOptions/);
  assert.match(PAGE, /selectedKey=\{allRegFilter\}/);
});

test("page: every card gets stable props; only the owner of the active item gets it", () => {
  const blocks = PAGE.match(/<ArticleBlock\b[\s\S]*?\/>/g) ?? [];
  const all = blocks.find((b) => b.includes("regulationItems="));
  assert.ok(all, "the all view's card gets its items");
  assert.match(all!, /regulationItems=\{flatRegulationData \? regulationItemsShown\.get\(article\.id\) : undefined\}/);
  assert.match(all!, /activeRegulationItem=\{activeRegItemOwner === article\.id \? activeRegulationItem : null\}/);
  assert.match(all!, /onRegulationItemActive=\{selectRegulationItem\}/);
  assert.match(PAGE, /const selectRegulationItem = useCallback\(\(articleId: string, itemId: string\) => \{\s*setActiveId\(articleId\);\s*setActiveRegItemRaw\(itemId\);\s*\}, \[\]\);/);
  // An item is active only while its article is: a later article (scroll, click, index) clears it.
  assert.match(PAGE, /const activeRegItem = activeRegItemRaw && regItemOwnerOf\(activeRegItemRaw\) === activeId \? activeRegItemRaw : null;/);
  // Either view reads the same choice: a box stands for its card, a card for its box.
  assert.match(PAGE, /const activeRegulationCard = !activeRegItem \? null\s*: regulationAnchors\.articleIdByCardId\.has\(activeRegItem\) \? activeRegItem\s*: regulationItems\.cardByItemId\.get\(activeRegItem\) \?\? null;/);
  assert.match(PAGE, /const activeRegulationItem = !activeRegItem \? null\s*: regulationItems\.articleIdByItemId\.has\(activeRegItem\) \? activeRegItem\s*: regulationItems\.itemIdByCard\.get\(activeRegItem\) \?\? null;/);
});

test("page: one observer for every item box; the flat cards set the active card too", () => {
  const start = PAGE.indexOf("// l26 (task 10): the item boxes of «عرض الكل»");
  assert.ok(start > 0);
  const end = PAGE.indexOf("}, [law, viewMode, regulationItemsShown, selectRegulationItem]);", start);
  assert.ok(end > start);
  const effect = PAGE.slice(start, end);
  assert.equal((effect.match(/new IntersectionObserver\(/g) ?? []).length, 1, "one shared observer, not one per box");
  assert.match(effect, /\{ rootMargin: "-20% 0px -60% 0px", threshold: 0 \}/);
  assert.match(effect, /if \(isScrolling\.current\) return;/);
  assert.match(effect, /selectRegulationItem\(owner, id\)/);
  assert.match(effect, /setActiveRegItemRaw\(\(prev\) => \(prev === id \? null : prev\)\)/);
  const flat = PAGE.slice(PAGE.indexOf("// Same for the flat regulation view"), PAGE.indexOf("}, [law, flatRegulationView, regulationAnchors]);"));
  assert.match(flat, /setActiveId\(articleId\);\s*setActiveRegItemRaw\(cardId\);/);
  // A filter mounts other article cards: the article observer runs again on it.
  assert.match(PAGE, /return \(\) => observers\.forEach\(o => o\?\.disconnect\(\)\);\s*\}, \[law, viewMode, allRegFilter\]\);/);
});

test("page: the flat cards are coloured, clickable, and only the active one is marked", () => {
  assert.match(PAGE, /<RegulationCard\s+key=\{`\$\{inst\.ref\}-\$\{a\.regNum \?\? i\}`\}\s+cardId=\{cardId\}/);
  assert.match(PAGE, /stripeClass=\{regulationColorClasses\(regulationItems\.slots\.get\(inst\.ref\), isDark\)\.stripe\}/);
  assert.match(PAGE, /onSelect=\{selectRegulationCard\}/);
  assert.match(PAGE, /const isActiveCard = activeRegulationCard \? activeRegulationCard === cardId : regulationAnchors\.articleIdByCardId\.get\(cardId\) === activeId;/);
  const card = PAGE.slice(PAGE.indexOf("const RegulationCard = memo("), PAGE.indexOf("function LawSystemPageContent()"));
  assert.match(card, /onClick=\{\(\) => onSelect\(cardId\)\}/);
  assert.match(card, /border-s-4 \$\{stripeClass\}/);
});

test("page: the index shows the chosen regulation in «عرض الكل» too, jumps to its boxes, marks the active one", () => {
  assert.equal((PAGE.match(/onRegulationCardJump=\{regulationIndexShown \? onRegulationCardJump : undefined\}/g) ?? []).length, 2);
  assert.equal((PAGE.match(/regulationIndexGroups=\{regulationIndexShown \? regIndexGroups : undefined\}/g) ?? []).length, 2);
  assert.equal((PAGE.match(/activeRegulationCard=\{activeRegulationCard\}/g) ?? []).length, 2);
  assert.match(PAGE, /const regulationIndexShown = flatRegulationView \|\| allRegFilter !== null;/);
  const jump = PAGE.slice(PAGE.indexOf("const onRegulationCardJump = useCallback("), PAGE.indexOf("const regOptions = useMemo("));
  assert.match(jump, /const itemId = flatRegulationView \? null : regulationItems\.itemIdByCard\.get\(cardId\);/);
  assert.match(jump, /jumpToReaderAnchor\(isScrolling, itemId\)/);
});

test("article card: one box per item inside the copy wrapper, its own id, stripe, click to select", () => {
  // The «عرض الكل» section: the last copy wrapper (the regulation view's comes first).
  const start = CARD.lastIndexOf("<div id={`exec-reg-${article.id}`}");
  const section = CARD.slice(start, CARD.indexOf("{historicRegulationDetails}\n              </section>", start));
  assert.ok(start > 0 && section.length > 0);
  assert.match(section, /regulationItems && regulationItems\.length > 0 \?/);
  assert.match(section, /id=\{item\.id\}/);
  assert.match(section, /data-reg-item=\{article\.id\}/);
  assert.match(section, /style=\{\{ scrollMarginTop: READER_SCROLL_MARGIN_TOP \}\}/);
  assert.match(section, /onClick=\{\(\) => onRegulationItemActive\?\.\(article\.id, item\.id\)\}/);
  assert.match(section, /rounded-lg border border-s-4 \$\{colors\.stripe\}/);
  assert.match(section, /<MD text=\{rows\[item\.index\]\?\.text \?\? ""\}/);
  // Dark mode: no remapped gray as text or border in the new boxes.
  assert.doesNotMatch(section, /(?:text|border)-gray-(?:50|100|200)\b/);
  // Without items (an older page or the regulation tab), the merged text as before.
  assert.match(section, /<MD text=\{mergedReg\.text\} isDark=\{isDark\} isRTL=\{isRTL\} fontClass=\{fontClass\} \/>/);
});

test("sidebar: the index groups the page hands it, a colour dot per group, the active entry marked", () => {
  assert.match(SIDEBAR, /regulationIndexGroups && onRegulationCardJump && regulationIndexGroups\.length > 0 \?/);
  assert.match(SIDEBAR, /const active = !!e\.card && activeRegulationCard === regulationCardId\(e\.card\[0\], e\.card\[1\]\);/);
  assert.match(SIDEBAR, /aria-current=\{active \? "true" : undefined\}/);
  assert.match(SIDEBAR, /regulationColorClasses\(g\.slot, isDark\)\.dot/);
});

test("the options row can show each regulation's colour", () => {
  assert.match(OPTIONS_UI, /dotClassFor\?: \(key: string\) => string \| null;/);
  assert.match(OPTIONS_UI, /const dot = dotClassFor\?\.\(o\.key\);/);
});

test("fix round 1: the card's copy, draft, subtitle and «ملغاة» read the merge of the rows shown", () => {
  assert.match(CARD, /function getMergedReg\(a: LawArticle, items\?: readonly \{ index: number \}\[\]\): MergedRegulation \| null \{\s*return mergedRegulationOf\(a\.regulations, items\);\s*\}/);
  assert.match(CARD, /const mergedReg   = getMergedReg\(article, regulationItems\);/);
  const copy = CARD.slice(CARD.indexOf("const handleCopyReg = useCallback("), CARD.indexOf("const mainBadgeText"));
  assert.match(copy, /regulationNum: mergedReg\.regNum,/);
  assert.doesNotMatch(copy, /article\.regulations\?\.\[0\]/, "never the first row of a hidden instrument");
  // «أضف للمسودة» hands the page the shown merge under a filter; otherwise nothing (the page's merge, as before).
  assert.match(CARD, /onAddExecReg: \(a: LawArticle, execReg\?: \{ ref: string; text: string \}\) => void;/);
  assert.match(CARD, /const regDraft = regulationFiltered && mergedReg \? \{ ref: mergedReg\.ref, text: mergedReg\.text \} : undefined;/);
  assert.equal((CARD.match(/onAddExecReg\(article, regDraft\)/g) ?? []).length, 2);
  assert.doesNotMatch(CARD, /onAddExecReg\(article\)/);
  // A filter narrower than the article's rows: the subtitle names the shown regulation, not the lifted heading over all.
  assert.match(CARD, /const regulationFiltered = !!regulationItems && regulationItems\.length < rows\.length;/);
  assert.match(CARD, /const regulationSubtitle = \(\(regulationFiltered \? "" : article\.regulationHeading\) \|\| regulationNameFromRefs\(mergedReg\?\.ref\) \|\| ""\)\.trim\(\);/);
});

test("fix round 1: the page's draft keeps the card's shown merge, for a new entry and an existing one", () => {
  const add = PAGE.slice(PAGE.indexOf("const addExecReg = useCallback("), PAGE.indexOf("const removeExecReg = useCallback("));
  assert.match(add, /\(a: LawArticle, execReg\?: \{ ref: string; text: string \}\) =>/);
  assert.match(add, /\{ \.\.\.e, isExecRegAdded: true, \.\.\.\(execReg \? \{ execReg \} : \{\}\) \}/);
  assert.match(add, /\{ \.\.\.getOrCreateEntry\(a\), isExecRegAdded: true, \.\.\.\(execReg \? \{ execReg \} : \{\}\) \}/);
  // The jump box's comment no longer says the body never filters (a regulation filter does).
  assert.doesNotMatch(PAGE, /The page body never\s+\/\/\s*filters/);
});
