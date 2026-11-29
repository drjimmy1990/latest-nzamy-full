/**
 * seo1 review (safety B1, S2): the library hub reads, run against a fake
 * PostgREST client — a page past the end is a 404 decided from the kind's
 * count before any page is read, a range past the last row (PGRST103) is
 * past-end too, any other failure throws, and the decree page is keyed on
 * the "reviewed summaries only" switch.
 *
 * Negative controls: against bd9a84f5 (one `count: "exact"` + `.range()` read
 * per page, thrown on PGRST103) this file does not load — libraryHubRead.ts
 * did not exist, and the old readRows threw HubReadError on PGRST103 (the
 * route answered 500 for /laws/orders/page/300 and read the database on every
 * such request). With `if (isHubRangePastEnd(res.error)) return "past-end";`
 * removed, "PGRST103 is past-end" fails; with the `page > pageCount` check
 * removed from loadHubPageWith, "past the last page: no page read" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/library/libraryHubRead.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HUB_TABLE,
  HubReadError,
  loadHubPageWith,
  readHubRows,
  readHubTotal,
  HUB_ORDER_VIEW,
  type HubLoadDeps,
  type HubQuery,
  type HubReadResult,
  type HubSchema,
} from "./libraryHubRead.ts";
import { HUB_PAGE_SIZE } from "./libraryHubs.ts";

interface Call {
  table: string;
  columns: string;
  options?: { count?: "exact"; head?: boolean };
  orders: string[];
  range?: [number, number];
}

/** A fake `supabase.schema("library")`: `answer(call)` decides each read's result. */
function fakeSchema(answer: (call: Call) => HubReadResult) {
  const calls: Call[] = [];
  const schema: HubSchema = {
    from(table) {
      return {
        select(columns, options) {
          const call: Call = { table, columns, options, orders: [] };
          calls.push(call);
          const q: HubQuery = {
            order(column) {
              call.orders.push(column);
              return q;
            },
            range(from, to) {
              call.range = [from, to];
              return q;
            },
            then(onFulfilled, onRejected) {
              return Promise.resolve(answer(call)).then(onFulfilled, onRejected);
            },
          };
          return q;
        },
      };
    },
  };
  return { schema, calls };
}

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `قرار ${i}`, type: "" }));

test("the count: one head read of the key column, no rows", async () => {
  const { schema, calls } = fakeSchema(() => ({ data: null, error: null, count: 4321 }));
  assert.equal(await readHubTotal(schema, "order"), 4321);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "decrees_circulars");
  assert.equal(calls[0].columns, "id");
  assert.deepEqual(calls[0].options, { count: "exact", head: true });
  assert.equal(calls[0].range, undefined);
});

test("the count: a failed read or no count throws (never a cached zero)", async () => {
  await assert.rejects(readHubTotal(fakeSchema(() => ({ data: null, error: { code: "57014", message: "timeout" } })).schema, "law"), HubReadError);
  await assert.rejects(readHubTotal(fakeSchema(() => ({ data: null, error: null, count: null })).schema, "book"), HubReadError);
});

test("a page: named columns, title then key order, the page's range, no count", async () => {
  const { schema, calls } = fakeSchema(() => ({ data: rows(3), error: null }));
  const got = await readHubRows(schema, "book", 3);
  assert.ok(Array.isArray(got) && got.length === 3);
  assert.equal(calls[0].table, "feqh_books");
  assert.equal(calls[0].columns, HUB_TABLE.book.columns);
  assert.deepEqual(calls[0].orders, ["title", "id"]);
  assert.deepEqual(calls[0].range, [2 * HUB_PAGE_SIZE, 3 * HUB_PAGE_SIZE - 1]);
  assert.equal(calls[0].options, undefined);
});

// LIVE-29-03 (batch l20). Negative control: with HUB_ORDER_VIEW.law removed
// (the old read) the first test fails — the read goes to "laws" by title.
test("the laws: the ordering view, Arabic group then the stripped title then the slug, one read, the page's range", async () => {
  const { schema, calls } = fakeSchema(() => ({ data: rows(3), error: null }));
  const got = await readHubRows(schema, "law", 3);
  assert.ok(Array.isArray(got) && got.length === 3);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, HUB_ORDER_VIEW.law!.view);
  assert.equal(calls[0].table, "laws_hub_order");
  assert.equal(calls[0].columns, HUB_TABLE.law.columns);
  // The same total order on every page: the slug (the primary key) breaks every tie.
  assert.deepEqual(calls[0].orders, ["hub_group", "hub_title", "slug"]);
  assert.deepEqual(calls[0].range, [2 * HUB_PAGE_SIZE, 3 * HUB_PAGE_SIZE - 1]);
  // Page 1 and page 2 ask for adjacent, non-overlapping ranges in that same order.
  const p = fakeSchema(() => ({ data: rows(1), error: null }));
  await readHubRows(p.schema, "law", 1);
  await readHubRows(p.schema, "law", 2);
  assert.deepEqual(p.calls.map((c) => c.orders), [["hub_group", "hub_title", "slug"], ["hub_group", "hub_title", "slug"]]);
  assert.equal(p.calls[0].range![1] + 1, p.calls[1].range![0]);
});

test("the laws: before 20261215_72 runs (the view missing) the old order, never an error", async () => {
  for (const code of ["42P01", "PGRST205", "PGRST106"]) {
    const { schema, calls } = fakeSchema((c) =>
      c.table === "laws_hub_order" ? { data: null, error: { code, message: "relation does not exist" } } : { data: rows(2), error: null },
    );
    const got = await readHubRows(schema, "law", 1);
    assert.ok(Array.isArray(got) && got.length === 2, code);
    assert.deepEqual(calls.map((c) => c.table), ["laws_hub_order", "laws"]);
    assert.deepEqual(calls[1].orders, ["title", "slug"]);
  }
});

test("the laws: past the end on the view is past-end; any other view failure throws", async () => {
  assert.equal(await readHubRows(fakeSchema(() => ({ data: null, error: { code: "PGRST103", message: "range" } })).schema, "law", 9), "past-end");
  await assert.rejects(readHubRows(fakeSchema(() => ({ data: null, error: { code: "57014", message: "timeout" } })).schema, "law", 1), HubReadError);
});

test("PGRST103 (a range past the last row) is past-end, not a failed read", async () => {
  const { schema } = fakeSchema(() => ({ data: null, error: { code: "PGRST103", message: "Requested range not satisfiable" } }));
  assert.equal(await readHubRows(schema, "order", 300), "past-end");
});

test("any other failed page read throws", async () => {
  const { schema } = fakeSchema(() => ({ data: null, error: { code: "PGRST000", message: "down" } }));
  await assert.rejects(readHubRows(schema, "collection", 2), HubReadError);
});

test("a decree page without the review column reads again without it", async () => {
  const { schema, calls } = fakeSchema((c) =>
    c.columns.includes("summary_status")
      ? { data: null, error: { code: "42703", message: "column decrees_circulars.summary_status does not exist" } }
      : { data: rows(2), error: null },
  );
  const got = await readHubRows(schema, "order", 1);
  assert.ok(Array.isArray(got) && got.length === 2);
  assert.deepEqual(calls.map((c) => c.columns), [HUB_TABLE.order.columns, "id, title, type"]);
});

/** Deps that count each read. */
function deps(over: Partial<HubLoadDeps> & { totalValue?: number } = {}) {
  const seen = { closed: 0, total: 0, reviewedOnly: 0, items: [] as Array<[string, number, boolean]> };
  const d: HubLoadDeps = {
    closed: async () => {
      seen.closed++;
      return false;
    },
    total: async () => {
      seen.total++;
      return over.totalValue ?? 250;
    },
    reviewedOnly: async () => {
      seen.reviewedOnly++;
      return true;
    },
    items: async (kind, page, reviewedOnly) => {
      seen.items.push([kind, page, reviewedOnly]);
      return [{ href: `/laws/orders/x${page}`, name: "قرار" }];
    },
    ...over,
  };
  return { d, seen };
}

test("past the last page: a 404 from the count, and no page is read", async () => {
  // 250 documents = 3 pages of 100.
  for (const page of [4, 300, 500]) {
    const { d, seen } = deps();
    assert.deepEqual(await loadHubPageWith(d, "order", page), { status: "past-end" });
    assert.equal(seen.total, 1);
    assert.deepEqual(seen.items, [], `page ${page}: no page read`);
  }
});

test("a real page: count, then the page; pageCount and total from the count", async () => {
  const { d, seen } = deps();
  const got = await loadHubPageWith(d, "law", 3);
  assert.equal(got.status, "ok");
  if (got.status !== "ok") return;
  assert.equal(got.hub.pageCount, 3);
  assert.equal(got.hub.total, 250);
  assert.equal(got.hub.page, 3);
  assert.deepEqual(seen.items, [["law", 3, false]]);
  assert.equal(seen.reviewedOnly, 0, "the switch is read for decrees only");
});

test("a decree page is read with the current reviewed-only switch (it is in the page's key)", async () => {
  const { d, seen } = deps();
  await loadHubPageWith(d, "order", 2);
  assert.equal(seen.reviewedOnly, 1);
  assert.deepEqual(seen.items, [["order", 2, true]]);
});

test("closed library: nothing else is read", async () => {
  const { d, seen } = deps({ closed: async () => true });
  assert.deepEqual(await loadHubPageWith(d, "book", 1), { status: "closed" });
  assert.equal(seen.total, 0);
  assert.deepEqual(seen.items, []);
});

test("a PGRST103 page is past-end; page 1 with no rows is an empty hub, not a 404", async () => {
  const past = deps({ items: async () => "past-end" });
  assert.deepEqual(await loadHubPageWith(past.d, "order", 2), { status: "past-end" });
  const first = deps({ items: async () => "past-end", totalValue: 0 });
  const got = await loadHubPageWith(first.d, "book", 1);
  assert.equal(got.status, "ok");
  if (got.status === "ok") assert.deepEqual(got.hub.items, []);
});

test("a stale count: a page after the first with no rows is past-end, not an empty 200 hub", async () => {
  const stale = deps({ items: async () => [] });
  assert.deepEqual(await loadHubPageWith(stale.d, "law", 2), { status: "past-end" });
  const first = deps({ items: async () => [] });
  const got = await loadHubPageWith(first.d, "law", 1);
  assert.equal(got.status, "ok");
});

test("a failed count or page read throws through (an error page, never an empty hub)", async () => {
  await assert.rejects(loadHubPageWith(deps({ total: async () => { throw new HubReadError("law", "x"); } }).d, "law", 1), HubReadError);
  await assert.rejects(loadHubPageWith(deps({ items: async () => { throw new HubReadError("law", "x"); } }).d, "law", 1), HubReadError);
});
