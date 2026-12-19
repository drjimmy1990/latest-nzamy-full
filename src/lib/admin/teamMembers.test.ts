import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notLinkedAr, readTeamMembersWith } from "./teamMembers.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const text = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");

const CONTROLS = [
  { user_id: "a1", member: "ashraf", enabled: true },
  { user_id: "r1", member: "rami", enabled: true },
  { user_id: "f1", member: "fawzan", enabled: true },
  { user_id: "b1", member: "bassam", enabled: false },
];
const PROFILES = [
  { id: "a1", user_type: "admin", display_name: "أشرف بن خالد" },
  { id: "r1", user_type: "admin", display_name: "مستخدم جديد" },
  { id: "f1", user_type: "lawyer", display_name: "مستخدم جديد" },
  { id: "b1", user_type: "lawyer", display_name: "بسام بن علي" },
];
function fake(over: { controls?: unknown; profiles?: unknown; factors?: Record<string, unknown> } = {}) {
  const asked: string[] = [];
  const columns: Record<string, string> = {};
  const table = (name: string) => {
    const answer = name === "team_controls" ? over.controls ?? { data: CONTROLS, error: null } : over.profiles ?? { data: PROFILES, error: null };
    const q = {
      select: (c: string) => { columns[name] = c; return q; },
      in: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok),
    };
    return q;
  };
  return {
    asked,
    columns,
    db: {
      from: table,
      auth: { admin: { getUserById: async (id: string) => {
        asked.push(id);
        const f = over.factors?.[id];
        return f === "down" ? { data: null, error: { message: "down" } } : { data: { user: { id, factors: f ?? [] } }, error: null };
      } } },
    } as never,
  };
}

test("the linked members come back with their names: the two admins and the lawyers of the team", async () => {
  const f = fake({ factors: { f1: [{ status: "verified" }], b1: [{ status: "unverified" }] } });
  const rows = await readTeamMembersWith(f.db, true);
  assert.deepEqual(rows, [
    { id: "a1", member: "ashraf", name: "أشرف بن خالد", lawyer: false, enabled: true, authenticator: false },
    { id: "r1", member: "rami", name: "رامي", lawyer: false, enabled: true, authenticator: false },
    { id: "f1", member: "fawzan", name: "فوزان", lawyer: true, enabled: true, authenticator: true },
    { id: "b1", member: "bassam", name: "بسام بن علي", lawyer: true, enabled: false, authenticator: false },
  ]);
  assert.equal(notLinkedAr(rows ?? []), "لم يُربط حسابه بعد: ماجد.");
});

test("who is not the super admin is never told who has an authenticator, and GoTrue is not asked", async () => {
  const f = fake();
  const rows = await readTeamMembersWith(f.db, false);
  assert.deepEqual(rows?.map((r) => r.authenticator), [null, null, null, null]);
  assert.deepEqual(f.asked, []);
});

test("an unread authenticator is unknown, never «not enrolled»; a failed read is null, never an empty team", async () => {
  const error = console.error;
  console.error = () => {};
  try {
    const rows = await readTeamMembersWith(fake({ factors: { f1: "down" } }).db, true);
    assert.equal(rows?.find((r) => r.id === "f1")?.authenticator, null);
    assert.equal(await readTeamMembersWith(fake({ controls: { data: null, error: { code: "XX000" } } }).db, true), null);
    assert.equal(await readTeamMembersWith(fake({ profiles: { data: null, error: { code: "XX000" } } }).db, true), null);
  } finally {
    console.error = error;
  }
});

test("no mobile and no licence number is ever read for this list", async () => {
  const f = fake();
  await readTeamMembersWith(f.db, true);
  assert.deepEqual(f.columns, { team_controls: "user_id,member,enabled", profiles: "id,user_type,display_name" });
});

test("the team page shows them under their own role, apart from the admins other screens assign work to", () => {
  const route = text("src", "app", "api", "v1", "admin", "teams", "route.ts");
  assert.match(route, /\.eq\("user_type", "admin"\)/, "`team` stays the admins only");
  assert.match(route, /linkedMembers: await readTeamMembersWith\(adminClient, adminCheck\.role === "super_admin"\)/);
  const page = text("src", "app", "dashboard", "admin", "team", "page.tsx");
  assert.ok(page.includes("محامٍ في فريق الإدارة"));
  assert.ok(page.includes("تعذّرت قراءة محامي الفريق الآن"));
  assert.doesNotMatch(page, /phone|license|licence/i);
});
