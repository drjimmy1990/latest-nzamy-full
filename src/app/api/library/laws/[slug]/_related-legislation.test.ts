/**
 * _related-legislation.test.ts — l26 (owner 4 Dec, task 10 part A): the law
 * page's «تشريعات مرتبطة (N)» list = the parent_law_id children, then the
 * owner's own `related` / `affects` / `repeals` links resolved against the
 * library (strictly, like the graph: graphOwnerLinks.resolveOwnerLinkTarget),
 * de-duplicated by slug. Synthetic fixtures only.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/app/api/library/laws/[slug]/_related-legislation.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RELATED_LAW_COLUMNS,
  RELATED_LOOKUP_CHUNK,
  RELATED_OWNER_LINKS_MAX,
  readRelatedOwnerTargets,
  relatedLegislationFor,
  relatedLookupKeys,
  relatedOwnerLinks,
} from "./_related-legislation.ts";

const SELF = { slug: "tourism-law", title: "نظام السياحة" };

const ROWS = [
  { slug: "tourism-law", title: "نظام السياحة", type: "نظام", status: "active", instrument_id: "LAW-00-0001" },
  { slug: "heritage-law", title: "نظام التراث", type: "نظام", status: "active", instrument_id: "LAW-00-0002" },
  { slug: "old-tourism", title: "نظام السياحة السابق", type: "نظام", status: "repealed", instrument_id: "LAW-00-0003" },
  { slug: "fees-decision", title: "قرار رسوم التراخيص", type: "قرار", status: "active", law_guid: "aaaa-bbbb", issuing_instrument: "قرار رقم (77)" },
  { slug: "dup-a", title: "لائحة مكررة", type: "لائحة", status: "active" },
  { slug: "dup-b", title: "لائحة مكررة", type: "لائحة", status: "active" },
  { slug: "exec-reg-file", title: "اللائحة التنفيذية لنظام السياحة", type: "لائحة تنفيذية", status: "active" },
  { slug: "guides-reg", title: "لائحة المرشدين", type: "لائحة", status: "active" },
];

const CHILDREN = [
  { slug: "guides-reg", title: "لائحة المرشدين", type: "لائحة", status: "active" as const },
  { slug: "inspection-reg", title: "لائحة التفتيش", type: "لائحة", status: "amended_unknown" as never },
];

test("only related / affects / repeals links are kept, malformed ones dropped, capped", () => {
  const links = relatedOwnerLinks([
    { kind: "related", slug: "heritage-law" },
    { kind: "affects", id: "law-00-0002", articles: ["3"] },
    { kind: "repeals", name: "نظام السياحة السابق" },
    { kind: "superseded_by", slug: "x" },
    { kind: "supersedes", slug: "y" },
    { kind: "repealed_by", slug: "z" },
    { kind: "related" },
    "junk",
    null,
  ]);
  assert.deepEqual(links.map((l) => l.kind), ["related", "affects", "repeals"]);
  assert.deepEqual(relatedOwnerLinks("not an array"), []);
  const many = Array.from({ length: RELATED_OWNER_LINKS_MAX + 30 }, (_, i) => ({ kind: "related", slug: `s-${i}` }));
  assert.ok(relatedOwnerLinks(many).length <= RELATED_OWNER_LINKS_MAX);
});

test("lookup keys: slugs, ids (as written and upper-cased), guids, and the owner's name with its decree details cut", () => {
  const keys = relatedLookupKeys([
    { kind: "related", slug: "heritage-law" },
    { kind: "affects", id: "law-00-0002" },
    { kind: "related", guid: "AAAA-BBBB" },
    { kind: "repeals", name: "نظام السياحة السابق (المرسوم الملكي رقم م/9 وتاريخ 1400/1/1هـ)" },
    { kind: "related", name: "نظام التراث ولائحته التنفيذية" },
  ]);
  assert.deepEqual(keys.slugs, ["heritage-law"]);
  assert.deepEqual(keys.ids, ["law-00-0002", "LAW-00-0002"]);
  assert.ok(keys.guids.includes("aaaa-bbbb"), JSON.stringify(keys.guids));
  assert.ok(keys.titles.includes("نظام السياحة السابق"), JSON.stringify(keys.titles));
  assert.ok(keys.titles.includes("نظام التراث"), JSON.stringify(keys.titles));
});

test("children first, then the owner's links resolved by slug, id, guid and title; deduped by slug", () => {
  const links = relatedOwnerLinks([
    { kind: "related", slug: "heritage-law" },
    { kind: "affects", guid: "AAAA-BBBB" },
    { kind: "repeals", name: "نظام السياحة السابق (المرسوم الملكي رقم م/9)" },
    // The same file as a child: listed once, as the child.
    { kind: "related", slug: "guides-reg" },
    // Repeated by id: once.
    { kind: "related", id: "LAW-00-0002" },
  ]);
  const out = relatedLegislationFor({ self: SELF, children: CHILDREN, links, rows: ROWS });
  assert.deepEqual(
    out.map((o) => [o.slug, o.relation]),
    [
      ["guides-reg", "child"],
      ["inspection-reg", "child"],
      ["heritage-law", "related"],
      ["fees-decision", "affects"],
      ["old-tourism", "repeals"],
    ],
  );
  const repealed = out.find((o) => o.slug === "old-tourism")!;
  assert.equal(repealed.status, "repealed");
  assert.equal(repealed.title, "نظام السياحة السابق", "the library's own title, never the owner's wording with its decree");
  assert.equal(out.find((o) => o.slug === "inspection-reg")!.status, "status_undeclared");
});

test("never self, never a merged regulation's own file, never an ambiguous or unknown target", () => {
  const links = relatedOwnerLinks([
    { kind: "related", slug: "tourism-law" },
    { kind: "related", name: "لائحة مكررة" },
    { kind: "related", name: "نظام لا وجود له" },
    { kind: "related", slug: "exec-reg-file" },
  ]);
  const out = relatedLegislationFor({
    self: SELF,
    children: [],
    links,
    rows: ROWS,
    mergedNames: ["اللائحة التنفيذية لنظام السياحة"],
  });
  assert.deepEqual(out, []);
});

test("each item carries slug, title, type, status, relation — no dates, guids, decrees or the owner's wording", () => {
  const links = relatedOwnerLinks([{ kind: "affects", guid: "aaaa-bbbb", name: "قرار رسوم التراخيص رقم (77)" }]);
  const [item] = relatedLegislationFor({
    self: SELF,
    children: [{ slug: "c", title: "ت", type: "قرار", status: "active", issueDate: "1445/01/01" }],
    links,
    rows: ROWS,
  });
  assert.deepEqual(Object.keys(item).sort(), ["relation", "slug", "status", "title", "type"]);
  const all = JSON.stringify(relatedLegislationFor({ self: SELF, children: [], links, rows: ROWS }));
  assert.doesNotMatch(all, /aaaa-bbbb|\(77\)|1445/);
});

type Call = { table: string; columns: string; op: string; column: string; values: unknown };

function fakeClient(ownerLinks: unknown, opts: { failOwner?: boolean; rows?: unknown[] } = {}) {
  const calls: Call[] = [];
  const client = {
    schema: (_s: string) => ({
      from: (table: string) => ({
        select: (columns: string) => ({
          eq: (column: string, value: string) => ({
            limit: async () => {
              calls.push({ table, columns, op: "eq", column, values: value });
              return opts.failOwner
                ? { data: null, error: { message: "column does not exist", code: "42703" } }
                : { data: [{ owner_links: ownerLinks }], error: null };
            },
          }),
          in: (column: string, values: string[]) => ({
            limit: async () => {
              calls.push({ table, columns, op: "in", column, values });
              const rows = (opts.rows ?? ROWS).filter((r) => values.includes(String((r as Record<string, unknown>)[column] ?? "")));
              return { data: rows, error: null };
            },
          }),
        }),
      }),
    }),
  };
  return { client, calls };
}

test("the read: owner_links on its own; no links → no further read; a failed read → nothing, never a throw", async () => {
  const none = fakeClient([]);
  assert.deepEqual(await readRelatedOwnerTargets(none.client, "tourism-law"), { links: [], rows: [] });
  assert.equal(none.calls.length, 1);
  assert.equal(none.calls[0].columns, "owner_links");

  const failed = fakeClient(null, { failOwner: true });
  assert.deepEqual(await readRelatedOwnerTargets(failed.client, "tourism-law"), { links: [], rows: [] });

  const some = fakeClient([{ kind: "related", slug: "heritage-law" }, { kind: "repeals", name: "نظام السياحة السابق" }]);
  const got = await readRelatedOwnerTargets(some.client, "tourism-law");
  assert.equal(got.links.length, 2);
  assert.deepEqual(got.rows.map((r) => (r as { slug: string }).slug).sort(), ["heritage-law", "old-tourism"]);
  assert.ok(some.calls.slice(1).every((c) => c.columns === RELATED_LAW_COLUMNS && c.op === "in"));
});

test("the read goes in short chunks (Arabic titles are long once URL-encoded)", async () => {
  const links = Array.from({ length: RELATED_LOOKUP_CHUNK + 5 }, (_, i) => ({ kind: "related", slug: `s-${i}` }));
  const { client, calls } = fakeClient(links, { rows: [] });
  await readRelatedOwnerTargets(client, "tourism-law");
  const slugReads = calls.filter((c) => c.column === "slug" && c.op === "in");
  assert.equal(slugReads.length, 2);
  assert.ok(slugReads.every((c) => (c.values as string[]).length <= RELATED_LOOKUP_CHUNK));
});

test("route: owner_links never in the main law read; the list is sent as relatedLegislation", () => {
  const route = readFileSync(new URL("./route.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const detail = route.match(/const LAW_DETAIL_COLUMNS =\s*'[^']*'/)?.[0] ?? "";
  assert.ok(detail);
  assert.doesNotMatch(detail, /owner_links/, "a missing column would fail the whole law");
  assert.match(route, /const relatedLookup = readRelatedOwnerTargets\(serverOnly as never, law\.slug\)/);
  assert.match(route, /relatedLegislation: relatedLegislationFor\(\{/);
  assert.match(route, /children: subLegislation\.children,/);
  // The children list itself stays for the regulation tab's linked chips.
  assert.match(route, /\n\s+subLegislation,\n/);
});
