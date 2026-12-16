/**
 * governmentIdentity.test.ts — profile review 2026-12-10, item E-10.
 *
 * The government home's chip named a role the account may never have given
 * («مستشار حكومي» by default) and read the entity from the firm membership, so
 * it never showed the entity. It now names:
 *   - the entity from the account's own government_profiles row (or, for an
 *     active member, his entity's), never the signup trigger's stand-in;
 *   - the role from government_members when he is a member, else the role he
 *     chose at signup — and no role at all when neither is known.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/hooks/governmentIdentity.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GOVERNMENT_ENTITY_PLACEHOLDER, governmentChipParts } from "./governmentRole.ts";
import { readGovernmentIdentity } from "./userSession.ts";

test("E-10: no role is invented; a member's database role comes first; an unknown one is none", () => {
  assert.deepEqual(governmentChipParts({ memberRole: null, declaredRole: null, entityName: null }), { role: null, entityName: null });
  assert.deepEqual(governmentChipParts({ memberRole: null, declaredRole: "judge", entityName: null }), { role: "judge", entityName: null });
  assert.deepEqual(governmentChipParts({ memberRole: "counsel", declaredRole: "judge", entityName: null }), { role: "gov_counsel", entityName: null });
  // clerk / admin are database roles the app has no screen for: no role, not the declared one.
  assert.equal(governmentChipParts({ memberRole: "clerk", declaredRole: "judge", entityName: null }).role, null);
  assert.equal(governmentChipParts({ memberRole: null, declaredRole: "king", entityName: null }).role, null);
});

test("E-10: the entity is the account's own name, never the signup stand-in", () => {
  assert.equal(governmentChipParts({ memberRole: null, declaredRole: null, entityName: "  وزارة العدل " }).entityName, "وزارة العدل");
  assert.equal(governmentChipParts({ memberRole: null, declaredRole: null, entityName: GOVERNMENT_ENTITY_PLACEHOLDER }).entityName, null);
  assert.equal(governmentChipParts({ memberRole: null, declaredRole: null, entityName: "" }).entityName, null);
  assert.equal(governmentChipParts({ memberRole: null, declaredRole: null, entityName: 7 }).entityName, null);
});

/** A minimal PostgREST double: answers per table, records the filters. */
function fakeSupabase(answers: Record<string, { data: unknown; error: unknown }>) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      const q = {
        select(cols: string) { calls.push(`${table}.select(${cols})`); return q; },
        eq(col: string, val: unknown) { calls.push(`${table}.eq(${col},${String(val)})`); return q; },
        limit() { return q; },
        maybeSingle: async () => answers[table] ?? { data: null, error: null },
      };
      return q;
    },
  };
  return { client: client as never, calls };
}

test("E-10: the owner's entity is read from his own government_profiles row", async () => {
  const { client, calls } = fakeSupabase({ government_profiles: { data: { entity_name_ar: "ديوان المظالم" }, error: null } });
  assert.deepEqual(await readGovernmentIdentity(client, "u1"), { status: "found", entityName: "ديوان المظالم", memberRole: null, isOwner: true });
  assert.ok(calls.includes("government_profiles.eq(owner_user_id,u1)"));
  assert.ok(!calls.some((c) => c.startsWith("government_members")), "an owner needs no membership read");
});

test("a confirmed owner can also hold a verified role in the same entity", async () => {
  const { client, calls } = fakeSupabase({
    government_profiles: { data: { id: "g1", entity_name_ar: "جهة" }, error: null },
    government_members: { data: { role: "judge" }, error: null },
  });
  assert.deepEqual(await readGovernmentIdentity(client, "u"), { status: "found", entityName: "جهة", isOwner: true, memberRole: "judge" });
  assert.ok(calls.includes("government_members.eq(gov_id,g1)"));
  assert.ok(calls.includes("government_members.eq(user_id,u)"));
  assert.ok(calls.includes("government_members.eq(status,active)"));
});

test("E-10: a member's entity and role come from his active government_members row", async () => {
  const { client, calls } = fakeSupabase({
    government_profiles: { data: null, error: null },
    government_members: { data: { role: "judge", government_profiles: { entity_name_ar: "المحكمة العامة" } }, error: null },
  });
  assert.deepEqual(await readGovernmentIdentity(client, "u2"), { status: "found", entityName: "المحكمة العامة", memberRole: "judge" });
  assert.ok(calls.includes("government_members.eq(user_id,u2)"));
  assert.ok(calls.includes("government_members.eq(status,active)"));
});

test("E-10: a failed read is «unavailable», not an empty identity", async () => {
  const failed = fakeSupabase({ government_profiles: { data: null, error: { message: "x" } } });
  assert.deepEqual(await readGovernmentIdentity(failed.client, "u3"), { status: "unavailable" });
  const none = fakeSupabase({});
  assert.deepEqual(await readGovernmentIdentity(none.client, "u4"), { status: "found", entityName: null, memberRole: null });
});

test("E-10: the government home builds its chip from these parts and shows none when both are unknown", () => {
  const page = readFileSync(new URL("../app/dashboard/government/page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(page, /readGovernmentIdentity\(createClient\(\), user\.userId\)/);
  assert.match(page, /governmentChipParts\(\{ memberRole: govIdentity\?\.memberRole, declaredRole: user\.governmentRole, entityName: govIdentity\?\.entityName \}\)/);
  assert.match(page, /\{chipText && \(/);
  assert.doesNotMatch(page, /user\.affiliation\?\.entityName/, "the firm membership is not the government entity");
  assert.doesNotMatch(page, /— الجهة الحكومية/);
});
