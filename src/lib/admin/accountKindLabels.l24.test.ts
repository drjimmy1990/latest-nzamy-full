/**
 * accountKindLabels.l24.test.ts — batch l24 (owner item ١٤, 2 Dec): one
 * vocabulary for «مستشار قانوني» / «محامٍ مرخّص» / «غير مصنّف» / the provider
 * sub-types, and the one server read (accountKindServer.ts) the admin routes
 * share. A failed read never becomes a kind or «غير مصنّف».
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/admin/accountKindLabels.l24.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACCOUNT_KIND_SHORT_LABEL_AR,
  accountKindKey,
  accountTypeLabelAr,
  baseAccountTypeLabelAr,
  fullAccountTypeLabelAr,
} from "./accountTypeConvert.ts";
import { accountKindFields, kindFor, readAccountKinds } from "./accountKindServer.ts";

test("short labels: consultant, advocate, no row, not read — never «محامي» for a consultant", () => {
  assert.equal(accountTypeLabelAr("lawyer", "consultant"), "مستشار قانوني");
  assert.equal(accountTypeLabelAr("lawyer", "advocate"), "محامٍ مرخّص");
  assert.equal(accountTypeLabelAr("lawyer", null), "محامٍ/مستشار (غير مصنّف)");
  assert.equal(accountTypeLabelAr("lawyer", undefined), "محامٍ أو مستشار قانوني");
  assert.doesNotMatch(accountTypeLabelAr("lawyer", "consultant"), /محام/);
  assert.doesNotMatch(fullAccountTypeLabelAr("lawyer", "consultant"), /محام/);
  // a kind that is not a practice kind is not read as one
  assert.equal(accountKindKey("lawyer", "notary"), "lawyer_unknown");
});

test("providers show their sub-type; a provider without a row says so", () => {
  assert.equal(accountTypeLabelAr("provider", "notary"), "مزوّد خدمة — موثّق");
  assert.equal(accountTypeLabelAr("provider", "arbitrator"), "مزوّد خدمة — محكّم");
  assert.equal(accountTypeLabelAr("provider", "bailiff"), "مزوّد خدمة — مراجع حكومي");
  assert.equal(accountTypeLabelAr("provider", null), "مزوّد خدمة (النوع غير محدد)");
  assert.equal(accountTypeLabelAr("provider", undefined), "مزوّد خدمة");
});

test("the full label is the owner's wording; other types are their base label", () => {
  assert.equal(fullAccountTypeLabelAr("lawyer", "advocate"), "محامٍ مرخّص — مترافع");
  assert.equal(fullAccountTypeLabelAr("lawyer", "consultant"), "مستشار قانوني");
  assert.equal(accountTypeLabelAr("firm", "consultant"), "مكتب محاماة", "a kind never decorates a type that has none");
  assert.equal(accountTypeLabelAr("strange", "advocate"), "نوع غير معروف");
  assert.equal(baseAccountTypeLabelAr("lawyer"), "محامٍ أو مستشار قانوني");
  for (const label of Object.values(ACCOUNT_KIND_SHORT_LABEL_AR)) {
    assert.doesNotMatch(label, /[A-Za-z]/, label);
    assert.notEqual(label, "محامي");
  }
});

// ─── the server read ─────────────────────────────────────────────────────────

type Rows = Record<string, Array<Record<string, unknown>>>;
function fakeClient(rows: Rows, failing: Set<string> = new Set()) {
  const calls: Array<{ table: string; cols: string; ids: string[] }> = [];
  const client = {
    from(table: string) {
      return {
        select(cols: string) {
          return {
            in(_col: string, ids: string[]) {
              calls.push({ table, cols, ids });
              if (failing.has(table)) return Promise.resolve({ data: null, error: { code: "57014" } });
              return Promise.resolve({ data: (rows[table] ?? []).filter((r) => ids.includes(r.user_id as string)), error: null });
            },
          };
        },
      };
    },
  };
  return { client: client as never, calls };
}

const people = [
  { id: "a", user_type: "lawyer" },
  { id: "b", user_type: "lawyer" },
  { id: "c", user_type: "provider" },
  { id: "d", user_type: "individual" },
  { id: "e", user_type: "provider" },
];

test("readAccountKinds: the kind, null for no row, nothing for other types", async () => {
  const { client, calls } = fakeClient({
    lawyer_profiles: [{ user_id: "a", practice_kind: "consultant" }],
    provider_profiles: [{ user_id: "c", sub_role: "notary" }],
  });
  const kinds = await readAccountKinds(client, people);
  assert.equal(kindFor(kinds, "a"), "consultant");
  assert.equal(kindFor(kinds, "b"), null, "a lawyer without a lawyer_profiles row");
  assert.equal(kindFor(kinds, "c"), "notary");
  assert.equal(kindFor(kinds, "e"), null);
  assert.equal(kindFor(kinds, "d"), undefined, "an individual has no kind");
  assert.deepEqual(accountKindFields(kinds, "a", "lawyer"), { account_kind: "consultant", account_type_label: "مستشار قانوني" });
  assert.deepEqual(accountKindFields(kinds, "d", "individual"), { account_type_label: "عميل فرد" });
  assert.deepEqual(calls.map((c) => [c.table, c.cols]).sort(), [
    ["lawyer_profiles", "user_id, practice_kind"],
    ["provider_profiles", "user_id, sub_role"],
  ]);
});

test("readAccountKinds: a FAILED read claims nothing (negative control: it is not «غير مصنّف»)", async () => {
  const { client } = fakeClient({ provider_profiles: [{ user_id: "c", sub_role: "arbitrator" }] }, new Set(["lawyer_profiles"]));
  const kinds = await readAccountKinds(client, people);
  assert.equal(kindFor(kinds, "a"), undefined);
  assert.equal(kindFor(kinds, "b"), undefined);
  assert.equal(accountKindFields(kinds, "b", "lawyer").account_type_label, "محامٍ أو مستشار قانوني");
  assert.equal(kindFor(kinds, "c"), "arbitrator", "the other table still answers");
});

test("readAccountKinds: no lawyer/provider ids → no read at all; ids are chunked", async () => {
  const none = fakeClient({});
  await readAccountKinds(none.client, [{ id: "d", user_type: "individual" }]);
  assert.equal(none.calls.length, 0);
  const many = Array.from({ length: 320 }, (_, i) => ({ id: `id${i}`, user_type: "lawyer" }));
  const big = fakeClient({ lawyer_profiles: [{ user_id: "id300", practice_kind: "advocate" }] });
  const kinds = await readAccountKinds(big.client, many);
  assert.equal(big.calls.length, 3, "150 + 150 + 20");
  assert.equal(kindFor(kinds, "id300"), "advocate");
  assert.equal(kindFor(kinds, "id5"), null);
});
