import test from "node:test";
import assert from "node:assert/strict";
import { mergedNamesForViewer } from "./mergedRegulationNames.ts";
import { mergedReaderHref, mergedSelection } from "./mergedSearch.ts";
import { groupLawSearchCards } from "../../app/laws/lawSearchGroups.ts";
import { rankLawTitleCandidates } from "../../app/api/library/search/searchPlan.ts";
import { instantBoxItems } from "../../app/laws/instantBox.ts";

const title = "الأدلة الإجرائية لنظام الإثبات";
const slug = "evidence-law-qadha-edition";
const parentTitle = "نظام الإثبات";
test("a merged title has its own card and opens its instrument from autocomplete", () => {
  assert.deepEqual(mergedNamesForViewer([title], false), [title]);
  const query = "الادلة الاجرائية";
  const hits = rankLawTitleCandidates([{ slug, title: parentTitle }, { slug, title, parentTitle }], query, query.split(" "), 4);
  assert.equal(hits[0]?.title, title);
  const cards = groupLawSearchCards([
    { id: "merged:" + slug + ":" + title, slug, title, hitKind: "law", free: false },
    { id: "a1", slug, title: parentTitle, hitKind: "article", free: false },
  ]);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].title, title);
  assert.equal(cards[0].free, false);
  const href = mergedReaderHref(slug, title);
  const [suggestion] = instantBoxItems([{ title, section: "laws", slug, href }], query);
  const url = new URL(suggestion.href, "https://example.org");
  assert.equal(url.pathname, "/laws/" + slug);
  assert.equal(url.searchParams.get("viewMode"), "regulation");
  assert.equal(url.searchParams.get("q"), query);
  assert.equal(mergedSelection(url.searchParams.get("regulation")!, [
    { kind: "merged", label: "لائحة أخرى", key: "other" },
    { kind: "merged", label: title, key: "actual-ref" },
  ])?.key, "actual-ref");
});

test("never guess a sibling or open a locked or linked instrument", () => {
  const option = { kind: "merged", key: "one", label: title };
  assert.equal(mergedSelection("الأدلة", [option]), null);
  assert.equal(mergedSelection(title, [option, { ...option, key: "two" }]), null);
  assert.equal(mergedSelection(title, [{ ...option, kind: "linked" }]), null);
  assert.equal(mergedSelection(title, [{ ...option, kind: "locked" }])?.kind, "locked");
});
