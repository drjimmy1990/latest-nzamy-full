/**
 * B 5.7 (owner v10, 19 Dec 2026): members of government bodies and
 * associations. The rules of the two new rosters, and the source contract of
 * their routes and screens.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/entityMembers/publicEntityMembers.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PUBLIC_ENTITY,
  PUBLIC_ENTITY_KINDS,
  decidePublicEntityMemberPatch,
  isPublicEntityKind,
  parseInviteContact,
  publicEntityMemberDto,
  publicEntityRoleLabel,
  usersLineAr,
} from "./publicEntityMembers.ts";
import { getSidebarByUserType, withoutOtherSectorItems } from "../../constants/navigation.sidebars.ts";
import { limitLinkForMessage, limitRefusal } from "../api/dbErrorCore.ts";

const read = (rel: string) => readFileSync(new URL(`../../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const entities = read("supabase/migrations/20260603_phase1_002_entities.sql");
const sql52 = read("supabase/migrations/20270122_52_public_entity_members.sql");

test("the roles are the database's own, each with an Arabic label", () => {
  for (const kind of PUBLIC_ENTITY_KINDS) {
    const block = entities.slice(entities.indexOf(`create table if not exists public.${PUBLIC_ENTITY[kind].table}`));
    const check = block.slice(block.indexOf("role"), block.indexOf("permissions"));
    const inSql = [...check.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(Object.keys(PUBLIC_ENTITY[kind].roles).sort(), inSql, kind);
    for (const label of Object.values(PUBLIC_ENTITY[kind].roles)) assert.match(label, /[؀-ۿ]/);
  }
  assert.equal(publicEntityRoleLabel("government", "counsel"), PUBLIC_ENTITY.government.roles.counsel);
  assert.equal(publicEntityRoleLabel("ngo", "x"), "x");
  assert.equal(isPublicEntityKind("ngo"), true);
  assert.equal(isPublicEntityKind("firm"), false);
  assert.equal(isPublicEntityKind("constructor"), false);
});

test("a person is found by one exact e-mail or one Saudi mobile", () => {
  assert.deepEqual(parseInviteContact("  a.b@x.sa "), { ok: true, by: "email", value: "a.b@x.sa" });
  assert.deepEqual(parseInviteContact("0512345678"), { ok: true, by: "phone", value: "+966512345678" });
  assert.deepEqual(parseInviteContact("٠٥١٢٣٤٥٦٧٨"), { ok: true, by: "phone", value: "+966512345678" });
  for (const bad of ["", "   ", undefined, 5, "0112345678", "x@", "@x.sa", "a b@x.sa", "ahmed"]) {
    const r = parseInviteContact(bad);
    assert.equal(r.ok, false, String(bad));
    if (!r.ok) assert.match(r.error, /[؀-ۿ]/);
  }
});

test("the owner never accepts for the invited person, and never sets an unknown role or status", () => {
  const p = (b: Record<string, unknown>) => decidePublicEntityMemberPatch("government", b);
  assert.equal(p({}).ok, false);
  assert.equal(p({ status: "invited" }).ok, false);
  assert.equal(p({ role: "director" }).ok, false, "an association's role is not a government role");
  assert.deepEqual(p({ role: "judge" }), { ok: true, patch: { role: "judge" } });
  assert.deepEqual(p({ status: "removed" }), { ok: true, patch: { status: "removed" } });
  assert.equal(decidePublicEntityMemberPatch("ngo", { role: "director" }).ok, true);
});

test("before he accepts, the owner sees only a hint of the contact he typed", () => {
  const profile = { id: "u", display_name: "الاسم", email: "person@example.sa", phone: "+966512345678" };
  const row = { id: "m", user_id: "u", role: "counsel", created_at: "2026-12-01", updated_at: "2026-12-19" };
  const invited = publicEntityMemberDto({ ...row, status: "invited", accepted_at: null, metadata: { invited_by: "phone" } }, profile);
  assert.equal(invited.displayName, null);
  assert.equal(invited.email, null);
  assert.ok(invited.contactHint && !invited.contactHint.includes("512345") && !invited.contactHint.includes("@"));
  assert.ok(invited.contactHint.endsWith("78"));
  assert.equal(invited.invitedAt, "2026-12-19");
  const byMail = publicEntityMemberDto({ ...row, status: "removed", accepted_at: null, metadata: { invited_by: "email" } }, profile);
  assert.equal(byMail.displayName, null, "one who declined is not named either");
  assert.ok(byMail.contactHint?.includes("@") && !byMail.contactHint.includes("person@"));
  const active = publicEntityMemberDto({ ...row, status: "active", accepted_at: "2026-12-19", metadata: {} }, profile);
  assert.equal(active.displayName, "الاسم");
  assert.equal(active.email, "person@example.sa");
  assert.equal(active.contactHint, null);
  const left = publicEntityMemberDto({ ...row, status: "removed", accepted_at: "2026-12-19", metadata: { invited_by: "email" } }, profile);
  assert.equal(left.displayName, null, "one who left is no longer followed by name");
  assert.equal(left.email, null);
  assert.ok(left.contactHint?.includes("@") && !left.contactHint.includes("person@"));
  assert.equal(JSON.stringify(invited).includes("\"u\""), false, "no account id leaves the server");
});

test("the number of users is said as the plan has it, and nothing when there is none", () => {
  assert.equal(usersLineAr({ used: 1, cap: null }), null);
  assert.equal(usersLineAr(null), null);
  assert.match(usersLineAr({ used: 3, cap: 10 }) ?? "", /٣ من ١٠/);
  assert.match(usersLineAr({ used: 1, cap: 1 }) ?? "", /مستخدم واحد/);
  const full = limitRefusal({ message: "government_seats_full" });
  assert.equal(full?.status, 403);
  assert.equal(full?.linkHref, "/contact?type=government");
  assert.deepEqual(limitLinkForMessage(full?.message), { href: "/contact?type=government", label: full?.linkLabel });
  assert.ok(sql52.includes("raise exception 'government_seats_full'"));
});

test("the published number of users and the database's are the same", () => {
  const ar = read("src/constants/pricing/pricing.government.ts");
  const row = ar.split("\n").find((l) => l.includes('feature: "عدد المستخدمين"')) ?? "";
  assert.match(row, /"gov-eval": "١"/);
  assert.match(row, /"gov-department": "حتى ١٠"/);
  assert.match(row, /"gov-enterprise": "حتى ١٠٠"/);
  assert.match(sql52, /p_plan = 'gov-eval'\s+then 1\n/);
  assert.match(sql52, /p_plan in \('gov-department', 'government-pro'\)\s+then 10\n/);
  assert.match(sql52, /p_plan = 'gov-enterprise'\s+then 100\n/);
  assert.doesNotMatch(read("src/constants/pricing/pricing.ngo.ts"), /مستخدم(?!ين الأوائل)/, "the association plans name no number of users: no limit");
});

test("the server half: the owner under RLS first, a confirmed mobile only, an invitation only", () => {
  const src = read("src/lib/entityMembers/publicEntityMembersServer.ts");
  const post = src.slice(src.indexOf("export async function inviteMember"), src.indexOf("export async function patchMember"));
  assert.ok(post.indexOf("readOwnEntity(") < post.indexOf("createServiceClient()"), "ownership is proved before the service key");
  assert.ok(post.indexOf("rateLimit(") > 0 && post.indexOf("rateLimit(") < post.indexOf("findAccount("), "a limit on look-ups");
  const full = post.indexOf("if (usersFull(users.users))");
  assert.ok(full > 0 && full < post.indexOf("findAccount("), "a full plan answers the same for every contact");
  assert.match(post, /status: "invited",\s*accepted_at: null/);
  assert.doesNotMatch(post, /status: "active"/);
  const find = src.slice(src.indexOf("async function findAccount"), src.indexOf("export async function listMembers"));
  assert.match(find, /\.eq\("phone", contact\.value\)\.not\("phone_verified_at", "is", null\)/);
  assert.match(find, /escapeLikePattern\(contact\.value\)/);
  assert.match(find, /\.in\("user_type", \[\.\.\.INVITABLE_ACCOUNT_TYPES\]\)/);
  assert.match(src, /INVITABLE_ACCOUNT_TYPES = \["individual", "lawyer"\] as const/);
  const patch = src.slice(src.indexOf("export async function patchMember"));
  assert.match(patch, /status === "active" && !existing\.accepted_at/);
  for (const kind of PUBLIC_ENTITY_KINDS) {
    assert.match(read(`src/app/api/v1/${kind}/members/route.ts`), new RegExp(`listMembers\\("${kind}"\\)[\\s\\S]*inviteMember\\("${kind}", request\\)`));
    assert.match(read(`src/app/api/v1/${kind}/members/[memberId]/route.ts`), new RegExp(`patchMember\\("${kind}", request, `));
  }
});

test("a member leaves by himself, from his own settings", () => {
  const route = read("src/app/api/v1/me/public-entities/route.ts");
  assert.match(route, /rpc\("leave_public_entity", \{ p_kind: kind, p_entity: entityId \}\)/);
  assert.match(route, /"PGRST202"\) return fail\("[^"]+", 503\)/);
  assert.match(route, /\.in\("status", \["active", "suspended"\]\)/, "a suspended member is offered the way out too");
  assert.match(sql52, /user_id = v_uid and status in \('active', 'suspended'\)/);
  const tab = read("src/app/settings/components/tabs/ProfileTab.tsx");
  assert.match(tab, /<LeavePublicEntityCard\s/);
});

test("both accounts have the page, its link, and the seats page points at it", () => {
  for (const kind of PUBLIC_ENTITY_KINDS) {
    // the menu as the owner's account really gets it: it has no professional role
    const menu = withoutOtherSectorItems(getSidebarByUserType(kind, "full"), kind).flatMap((g) => g.items.map((i) => i.href));
    for (const page of ["team", "library-seats"]) {
      assert.equal(menu.filter((h) => h === `/dashboard/${kind}/${page}`).length, 1, `${kind} ${page}`);
    }
    assert.match(read(`src/app/dashboard/${kind}/team/page.tsx`), new RegExp(`<PublicEntityTeam kind="${kind}" />`));
  }
  assert.match(read("src/components/payments/LibrarySeatsManager.tsx"), /href=\{`\/dashboard\/\$\{overview\.entity_kind\}\/team`\}/);
});
