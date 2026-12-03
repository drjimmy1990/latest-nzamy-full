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
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_KIND_SHORT_LABEL_AR,
  accountKindKey,
  accountTypeLabelAr,
  baseAccountTypeLabelAr,
  fullAccountTypeLabelAr,
} from "./accountTypeConvert.ts";
import { accountKindFields, countAccountKinds, kindFor, readAccountKinds } from "./accountKindServer.ts";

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

// ─── stats: advocates and consultants apart ──────────────────────────────────

test("countAccountKinds: advocates / consultants / no row apart; a failed read is «unknown», never an advocate", async () => {
  const rows = [
    { id: "a", user_type: "lawyer" },
    { id: "b", user_type: "lawyer" },
    { id: "f", user_type: "lawyer" },
    { id: "c", user_type: "provider" },
    { id: "d", user_type: "individual" },
  ];
  const { client } = fakeClient({
    lawyer_profiles: [{ user_id: "a", practice_kind: "consultant" }, { user_id: "f", practice_kind: "advocate" }],
    provider_profiles: [{ user_id: "c", sub_role: "bailiff" }],
  });
  const kinds = await readAccountKinds(client, rows);
  assert.deepEqual(countAccountKinds(rows, kinds), { consultant: 1, lawyer_unclassified: 1, advocate: 1, bailiff: 1 });
  // negative control: the lawyer table fails → all three lawyers are «unknown», none an advocate, none dropped
  const failing = fakeClient({ provider_profiles: [{ user_id: "c", sub_role: "bailiff" }] }, new Set(["lawyer_profiles"]));
  const kinds2 = await readAccountKinds(failing.client, rows);
  assert.deepEqual(countAccountKinds(rows, kinds2), { lawyer_unknown: 3, bailiff: 1 });
});

test("the stats route returns users_by_kind / active_paid_by_kind from the shared reader", () => {
  const src = readFileSync(new URL("../../app/api/v1/admin/stats/route.ts", import.meta.url), "utf8");
  assert.match(src, /users_by_kind: usersByKind/);
  assert.match(src, /active_paid_by_kind: activePaidByKind/);
  assert.match(src, /readAccountKinds\(adminClient, people\)/);
});

// ─── guard: no admin screen or API labels a lawyer «محامي» / «محامٍ» ─────────

/**
 * A `lawyer` key mapped to a bare singular «محامي» / «محامٍ» / «محام» —
 * `lawyer: "محامي"`, `lawyer:{ label:"محامٍ", … }`, `["lawyer", "محامٍ"]`.
 * user_type 'lawyer' holds advocates AND consultants (owner item ١٤), so a
 * bare «محامٍ» for that key mislabels every consultant.
 */
const BARE_LAWYER_LABEL =
  /(?:\blawyer\b["']?\s*:\s*(?:\{\s*label\s*:\s*)?|\[\s*["']lawyer["']\s*,\s*)["'](?:محامي|محامٍ|محام)["']/u;

export function bareLawyerLabelHits(text: string): number {
  return text.split(/\r?\n/).filter((l) => BARE_LAWYER_LABEL.test(l)).length;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

test("guard (negative control first): the scanner flags the old label maps", () => {
  assert.equal(bareLawyerLabelHits(`const TYPE_LABELS = {\n  lawyer: "محامي",\n};`), 1);
  assert.equal(bareLawyerLabelHits(`  lawyer:{ label:"محامي", color:"text-blue-400" },`), 1);
  assert.equal(bareLawyerLabelHits(`  lawyer:     { label: "محامٍ",        cls: "x" },`), 1);
  assert.equal(bareLawyerLabelHits(`  ["lawyer", "محامٍ"],`), 1);
  // the l24 wording passes
  assert.equal(bareLawyerLabelHits(`  lawyer: "محامٍ أو مستشار قانوني",`), 0);
  assert.equal(bareLawyerLabelHits(`  ["lawyer", "محامٍ أو مستشار قانوني"],`), 0);
  assert.equal(bareLawyerLabelHits(`  lawyer: "المحامون والمستشارون القانونيون",`), 0);
});

test("guard: no file under dashboard/admin or api/v1/admin maps lawyer to a bare «محامي»", () => {
  const srcDir = fileURLToPath(new URL("../../", import.meta.url));
  const dirs = [join(srcDir, "app", "dashboard", "admin"), join(srcDir, "app", "api", "v1", "admin")];
  const offenders: string[] = [];
  let scanned = 0;
  for (const d of dirs) {
    for (const f of walk(d)) {
      const rel = relative(srcDir, f).split("\\").join("/");
      // journal / sayegh belong to other l24 builders (l24 rules)
      if (rel.includes("/journal/") || rel.includes("/sayegh/")) continue;
      scanned += 1;
      if (bareLawyerLabelHits(readFileSync(f, "utf8")) > 0) offenders.push(rel);
    }
  }
  assert.ok(scanned > 100, `scanned only ${scanned} files`);
  assert.deepEqual(offenders, []);
});

test("every screen / API in owner item ١٤ §5 reads the shared helper", () => {
  const wired: Array<[string, RegExp]> = [
    ["app/dashboard/admin/users/[id]/view-as/page.tsx", /fullAccountTypeLabelAr/],
    ["app/dashboard/admin/entitlements/page.tsx", /account_type_label/],
    ["app/dashboard/admin/entitlements/requests/page.tsx", /account_type_label/],
    ["app/api/v1/admin/entitlements/requests/route.ts", /readAccountKinds/],
    ["app/dashboard/admin/service-orders/page.tsx", /accountBadgeLabel\(o\.profile\)/],
    ["app/api/v1/admin/service-orders/route.ts", /readAccountKinds/],
    ["app/dashboard/admin/subscriptions/coupons/page.tsx", /usedByLabel/],
    ["app/api/v1/admin/coupons/[id]/usage/route.ts", /readAccountKinds/],
    ["app/dashboard/admin/tabs/MarketplaceTab.tsx", /clientTypeLabel/],
    ["app/api/v1/admin/marketplace/route.ts", /readAccountKinds/],
    ["app/dashboard/admin/tabs/CommunityTab.tsx", /accountTypeLabelAr\("lawyer", e\.practiceKind\)/],
    ["app/api/v1/admin/marketplace/lawyers/route.ts", /account_type_label/],
    ["app/api/v1/admin/library-access/route.ts", /readAccountKinds/],
    ["app/api/v1/admin/library-grants/route.ts", /readAccountKinds/],
    ["app/api/v1/admin/subscriptions/route.ts", /readAccountKinds/],
    ["app/api/v1/admin/stats/route.ts", /countAccountKinds/],
    ["app/dashboard/admin/provider-verification/page.tsx", /accountTypeLabelAr\("lawyer", "advocate"\)/],
  ];
  for (const [rel, re] of wired) {
    const text = readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
    assert.match(text, re, rel);
  }
});
