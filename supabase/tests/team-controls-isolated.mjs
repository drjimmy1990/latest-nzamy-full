// Isolated synthetic schema only. Requires @electric-sql/pglite 0.6.3 in a disposable workspace.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const root = new URL("../migrations/", import.meta.url);
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,email_change text default '',confirmation_token text default '',deleted_at timestamptz,banned_until timestamptz,updated_at timestamptz);
create table auth.mfa_factors(user_id uuid references auth.users(id),factor_type text,status text);
create table public.profiles(id uuid primary key references auth.users(id),user_type text,display_name text,phone text,phone_verified_at timestamptz,verified_at timestamptz);
create table public.platform_staff(user_id uuid primary key references auth.users(id),staff_role text check(staff_role in ('super_admin','operations','auditor')));
create table public.phone_otp_challenges(user_id uuid,consumed_at timestamptz,expires_at timestamptz);
create table public.admin_audit_events(id bigserial primary key,actor_id uuid references public.profiles(id),actor_type text not null,action text not null,target_type text not null,target_id text,before_state jsonb,after_state jsonb,metadata jsonb not null default '{}');
create table public.lawyer_profiles(user_id uuid primary key references public.profiles(id),license_number text,license_expiry date,verification_status text check(verification_status in ('pending','verified','rejected','suspended')),updated_at timestamptz);
create table public.subscriptions(id uuid primary key,user_id uuid references public.profiles(id),status text check(status in ('active','past_due','cancelled','expired','trialing')),current_period_start timestamptz,current_period_end timestamptz);
create table public.support_tickets(id uuid primary key,subject text not null,status text check(status in ('open','pending','resolved','closed')),created_at timestamptz default now());
`);
for (const f of ["20270115_40_manual_phone_verification.sql", "20270116_10_team_controls.sql"]) {
  await db.exec(await readFile(new URL(f, root), "utf8"));
  console.log("Loaded", f);
}
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const scalar = async (sql, args = []) => Object.values((await q(sql, args))[0])[0];
const check = async (name, fn) => {
  try {
    await fn();
    console.log("PASS", name);
  } catch (e) {
    console.error("FAIL", name, e.message);
    process.exitCode = 1;
    throw e;
  }
};
for (let n = 1; n <= 9; n++) {
  await q("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [
    id(n),
    n === 1 ? "ashraf@nezamy.sa" : n === 2 ? "rami@nezamy.sa" : "test" + n + "@nezamy.sa",
  ]);
  await q("insert into profiles(id,user_type,display_name,phone) values($1,$2,$3,$4)", [
    id(n),
    n <= 3 ? "admin" : "lawyer",
    "Test " + n,
    "+96650000000" + n,
  ]);
}
for (const [n, r] of [
  [1, "super_admin"],
  [2, "operations"],
  [3, "auditor"],
])
  await q("insert into platform_staff values($1,$2)", [id(n), r]);
for (const n of [1, 2, 3, 4]) await q("insert into auth.mfa_factors values($1,'totp','verified')", [id(n)]);
const reason = "Ownership checked by operator";
const change = async (actor, user, op, input = {}, why = reason) =>
  scalar("select public.team_control_change($1,$2,$3,$4::jsonb)", [
    actor === null ? null : id(actor),
    id(user),
    why,
    JSON.stringify({ op, ...input }),
  ]);
const task = async (n, t, ticket = null) => scalar("select public.team_task($1,$2,$3)", [id(n), t, ticket]);
const member = (m, address, enabled = true, tasks = ["tickets"], version = undefined) => ({
  member: m,
  address,
  enabled,
  tasks,
  version,
});
await check("role, self and reason denial", async () => {
  assert.equal(await change(null, 4, "email"), false);
  assert.equal(await change(2, 4, "email"), false);
  assert.equal(await change(3, 4, "email"), false);
  assert.equal(await change(1, 1, "email"), false);
  assert.equal(await change(1, 4, "email", {}, "short"), false);
  await q("update auth.mfa_factors set status='unverified' where user_id=$1", [id(1)]);
  assert.equal(await change(1, 4, "email"), false);
  await q("update auth.mfa_factors set status='verified' where user_id=$1", [id(1)]);
});
await check("membership binding, role and task constraints", async () => {
  assert.equal(await change(1, 2, "member", member("rami", "wrong@nezamy.sa")), false);
  assert.equal(await change(1, 2, "member", member("rami", "rami@nezamy.sa", true, ["resolve"])), false);
  assert.equal(await change(1, 5, "member", member("fawzan", "test5@example.test")), false);
  assert.equal(await change(1, 2, "member", member("rami", "rami@nezamy.sa", true, ["tickets", "resolve"])), true);
  assert.equal(await change(1, 1, "member", member("ashraf", "ashraf@nezamy.sa")), false);
  assert.equal(await change(1, 4, "member", member("fawzan", "test4@nezamy.sa", true, ["licenses"])), false);
  await q("update auth.users set email='fawzan@nezamy.sa' where id=$1", [id(4)]);
  assert.equal(await change(1, 4, "member", member("fawzan", "fawzan@nezamy.sa", true, ["licenses"])), true);
  assert.equal(await task(4, "tickets"), null);
  assert.deepEqual(await task(4, "licenses"), []);
  assert.deepEqual(await task(2, "tickets"), []);
  assert.equal(await task(2, "licenses"), null);
});
await check("membership version, ban and restore", async () => {
  assert.equal(await change(1, 2, "member", member("rami", "rami@nezamy.sa", false)), false);
  const version = await scalar("select updated_at::text from team_controls where user_id=$1", [id(2)]);
  assert.equal(await change(1, 2, "member", member("rami", "rami@nezamy.sa", false, ["tickets"], version)), true);
  assert.equal(await task(2, "tickets"), null);
  const version2 = await scalar("select updated_at::text from team_controls where user_id=$1", [id(2)]);
  assert.equal(await change(1, 2, "member", member("rami", "rami@nezamy.sa", true, ["tickets"], version2)), true);
  assert.deepEqual(await task(2, "tickets"), []);
});
await check("delegated ticket scope and audit", async () => {
  await q("insert into support_tickets(id,subject,status) values($1,'Synthetic ticket','open')", [id(20)]);
  assert.equal(await task(4, "resolve", id(20)), null);
  assert.equal(await task(2, "resolve", id(20)), null);
  const v = await scalar("select updated_at::text from team_controls where user_id=$1", [id(2)]);
  assert.equal(
    await change(1, 2, "member", member("rami", "rami@nezamy.sa", true, ["tickets", "resolve"], v)),
    true,
  );
  assert.equal(await task(2, "resolve", id(20)), true);
  assert.equal(await task(2, "resolve", id(20)), null);
  assert.equal(
    await scalar("select count(*)::int from admin_audit_events where action='delegated_ticket_resolved'"),
    1,
  );
});
await check("restore phone failure rolls back unban; success verifies and consumes OTP", async () => {
  await q("update auth.users set banned_until=now()+interval '1 day' where id=$1", [id(5)]);
  await q("insert into phone_otp_challenges values($1,null,now()+interval '1 hour')", [id(5)]);
  await assert.rejects(() => change(1, 5, "restore_phone", { value: "invalid" }));
  assert.equal(await scalar("select banned_until>now() from auth.users where id=$1", [id(5)]), true);
  assert.equal(await scalar("select phone_verified_at is null from profiles where id=$1", [id(5)]), true);
  assert.equal(await change(1, 5, "restore_phone", { value: "+966500000005" }), true);
  assert.equal(await scalar("select banned_until is null from auth.users where id=$1", [id(5)]), true);
  assert.equal(
    await scalar("select consumed_at is not null from phone_otp_challenges where user_id=$1", [id(5)]),
    true,
  );
  assert.equal(await change(1, 5, "restore_phone", { value: "+966500000005" }), false);
});
await check("phone duplicate rejection", async () => {
  await q("update profiles set phone=(select phone from profiles where id=$1) where id=$2", [id(5), id(6)]);
  await assert.rejects(() => change(1, 6, "phone", { value: "+966500000005" }));
  assert.equal(await scalar("select phone_verified_at is null from profiles where id=$1", [id(6)]), true);
});
await check("license requires verified phone and matching unexpired license", async () => {
  await q("insert into lawyer_profiles values($1,'LIC-7',current_date+1,'pending',now())", [id(7)]);
  assert.equal(await change(1, 7, "license", { value: "LIC-7" }), false);
  await q("update profiles set phone_verified_at=now() where id=$1", [id(7)]);
  assert.equal(await change(1, 7, "license", { value: "bad" }), false);
  await q("update lawyer_profiles set license_expiry=current_date-1 where user_id=$1", [id(7)]);
  assert.equal(await change(1, 7, "license", { value: "LIC-7" }), false);
  await q("update lawyer_profiles set license_expiry=current_date+1 where user_id=$1", [id(7)]);
  assert.equal(await change(1, 7, "license", { value: "LIC-7" }), true);
  assert.equal(await change(1, 7, "license", { value: "LIC-7" }), false);
});
await check("email only confirms current unconfirmed address", async () => {
  assert.equal(await change(1, 8, "email", { value: "test8@nezamy.sa" }), false);
  await q("update auth.users set email_confirmed_at=null where id=$1", [id(8)]);
  assert.equal(await change(1, 8, "email", { value: "other@example.test" }), false);
  assert.equal(await change(1, 8, "email", { value: "test8@nezamy.sa" }), true);
  assert.equal(await change(1, 8, "email", { value: "test8@nezamy.sa" }), false);
});
await check("plan and arrears require matching current subscription", async () => {
  for (const [n, s] of [
    [31, "trialing"],
    [32, "past_due"],
  ])
    await q("insert into subscriptions values($1,$2,$3,now()-interval '1 day',now()+interval '1 day')", [
      id(n),
      id(9),
      s,
    ]);
  assert.equal(await change(1, 8, "plan", { value: id(31) }), false);
  assert.equal(await change(1, 9, "arrears", { value: id(31) }), false);
  assert.equal(await change(1, 9, "plan", { value: id(31) }), true);
  assert.equal(await change(1, 9, "arrears", { value: id(32) }), false);
  await q("update subscriptions set status='expired' where id=$1", [id(31)]);
  assert.equal(await change(1, 9, "arrears", { value: id(32) }), true);
});
await check("function grants and audit metadata", async () => {
  assert.equal(
    await scalar(
      "select has_function_privilege('authenticated','public.team_control_change(uuid,uuid,text,jsonb)','execute')",
    ),
    false,
  );
  assert.equal(
    await scalar(
      "select has_function_privilege('service_role','public.team_control_change(uuid,uuid,text,jsonb)','execute')",
    ),
    true,
  );
  assert.equal(
    await scalar("select has_function_privilege('anon','public.team_task(uuid,text,uuid)','execute')"),
    false,
  );
  assert.equal(
    await scalar(
      "select count(*)::int from admin_audit_events where action like 'team_%' and metadata->>'reason' is null",
    ),
    0,
  );
});
await check("task limits and current identity checks", async () => {
  for (let n = 100; n < 160; n++)
    await q("insert into support_tickets(id,subject,status) values($1,'Synthetic ticket','open')", [id(n)]);
  assert.equal((await task(2, "tickets")).length, 50);
  assert.equal(await task(2, "unknown"), null);
  await q("update auth.mfa_factors set status='unverified' where user_id=$1", [id(2)]);
  assert.equal(await task(2, "tickets"), null);
  await q("update auth.mfa_factors set status='verified' where user_id=$1", [id(2)]);
  await q("update auth.users set email='changed@nezamy.sa' where id=$1", [id(2)]);
  assert.equal(await task(2, "tickets"), null);
  await q("update auth.users set email='rami@nezamy.sa' where id=$1", [id(2)]);
});
await db.close();
