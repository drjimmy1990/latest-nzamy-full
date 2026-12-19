import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { finishRestoreWith, RESTORE_ACCESS_FAILED_AR, restoreDoneAr } from "./restoreSuspended.ts";
import { readAccountBanWith } from "../accountDeletion/accountBanServer.ts";
import { isSuspendedUser } from "../auth/accountSuspension.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const text = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");
const NOW = "2026-12-19T10:00:00.000Z";

/** The account as the SQL leaves it: GoTrue's ban gone, the app's own copy still «suspended». */
function fake(over: { update?: boolean; thaw?: unknown; thawError?: unknown; appealsError?: boolean } = {}) {
  const calls: string[] = [];
  const user = {
    id: "u",
    banned_until: null as string | null,
    app_metadata: { provider: "email", account_suspension: { status: "suspended", until: "2027-02-01T00:00:00Z" } } as Record<string, unknown>,
  };
  const admin = {
    auth: {
      admin: {
        getUserById: async () => ({ data: { user }, error: null }),
        updateUserById: async (_id: string, patch: { ban_duration?: string; app_metadata?: Record<string, unknown> }) => {
          calls.push(`update:${patch.ban_duration}`);
          if (over.update === false) return { error: { message: "down" } };
          user.app_metadata = patch.app_metadata ?? user.app_metadata;
          return { error: null };
        },
      },
    },
    rpc: async (fn: string) => {
      calls.push(fn);
      if (over.thawError) return { data: null, error: over.thawError };
      return { data: over.thaw ?? { state: "lifted", reason: "admin", extended_days: 4, extended: { subscriptions: 1 } }, error: null };
    },
    from: (table: string) => {
      const q = {
        update: () => q,
        eq: () => q,
        select: async () => {
          calls.push(table);
          return over.appealsError ? { data: null, error: { code: "XX000" } } : { data: [{ id: "a" }], error: null };
        },
      };
      return q;
    },
  };
  const mails: Array<{ extended: boolean }> = [];
  const devices: string[] = [];
  const run = () =>
    finishRestoreWith(
      admin as never,
      { userId: "u", actorId: "boss", nowIso: NOW },
      {
        resetDevices: async () => {
          devices.push("reset");
          return true;
        },
        sendNotice: async (extended) => {
          mails.push({ extended });
          return "sent";
        },
      },
    );
  return { run, user, calls, mails, devices };
}

test("the restore ends the app's own suspension, gives the frozen days back, answers the appeals and tells the account", async () => {
  const f = fake();
  assert.equal(isSuspendedUser(f.user, Date.parse(NOW)), true, "what the SQL alone leaves behind");
  const r = await f.run();
  assert.equal(r.ok, true);
  assert.equal(isSuspendedUser(f.user, Date.parse(NOW)), false);
  assert.deepEqual(f.calls, ["update:none", "account_freeze_lift", "account_suspension_appeals"]);
  assert.deepEqual(f.mails, [{ extended: true }]);
  assert.deepEqual(f.devices, []);
  assert.deepEqual(r.after, { banned: false, freeze: "lifted", extended_days: 4, extended: { subscriptions: 1 }, appeals_closed: 1, email: "sent" });
  assert.deepEqual(r.notDone, []);
});

test("a device-limit suspension also resets the library devices, as the ordinary lift does", async () => {
  const f = fake({ thaw: { state: "lifted", reason: "device_limit", extended_days: 0, extended: {} } });
  await f.run();
  assert.deepEqual(f.devices, ["reset"]);
  assert.deepEqual(f.mails, [{ extended: false }]);
});

test("when the access itself is not opened nothing else runs and the answer says it plainly", async () => {
  const f = fake({ update: false });
  const r = await f.run();
  assert.equal(r.ok, false);
  assert.deepEqual(f.calls, ["update:none"], "no thaw, no appeal, no notice for an account still closed");
  assert.deepEqual(f.mails, []);
  assert.equal(isSuspendedUser(f.user, Date.parse(NOW)), true);
  assert.match(RESTORE_ACCESS_FAILED_AR, /ما زال موقوفًا/);
  assert.doesNotMatch(RESTORE_ACCESS_FAILED_AR, /حُفظ|تم الحفظ/);
});

test("a part that fails after the access is open is named, never reported as saved", async () => {
  const f = fake({ thawError: { code: "XX000" }, appealsError: true });
  const r = await f.run();
  assert.equal(r.ok, true);
  assert.deepEqual(r.notDone, ["freeze", "appeals"]);
  const line = restoreDoneAr(r.notDone);
  assert.match(line, /تعذّر/);
  assert.match(line, /أيام الإيقاف/);
  assert.match(line, /الاعتراض/);
  assert.equal(restoreDoneAr([]), "فُكّ الإيقاف ووُثّق الجوال، وأُعيدت مدة الإيقاف إلى ما كان مجمّدًا، وأُبلغ صاحب الحساب.");
});

test("a permanent ban is read before anything is written, and an unreadable one counts as unknown", async () => {
  const db = (answer: unknown) => ({ from: () => { const q = { select: () => q, eq: () => q, is: () => q, maybeSingle: async () => answer }; return q; } });
  assert.equal(await readAccountBanWith(db({ data: { id: "b" }, error: null }) as never, "u"), "banned");
  assert.equal(await readAccountBanWith(db({ data: null, error: null }) as never, "u"), "none");
  assert.equal(await readAccountBanWith(db({ data: null, error: { code: "PGRST205" } }) as never, "u"), "none", "no table, no bans");
  const error = console.error;
  console.error = () => {};
  try {
    assert.equal(await readAccountBanWith(db({ data: null, error: { code: "XX000" } }) as never, "u"), "unknown");
  } finally {
    console.error = error;
  }
});

test("the card's route refuses a banned or unreadable account before the SQL, then finishes the lift, and answers an error when it did not", () => {
  const route = text("src", "app", "api", "v1", "admin", "team-controls", "route.ts");
  const ban = route.indexOf("await readAccountBanWith(db, userId)");
  const sql = route.indexOf('db.rpc("team_control_change"');
  const finish = route.indexOf("await finishRestoreWith(");
  assert.ok(ban > 0 && ban < sql && sql < finish, "ban check, SQL, lift");
  assert.match(route, /if \(ban === "banned"\) return noStore\(\{ error: BANNED_NO_RESTORE_AR \}, 409\);/);
  assert.match(route, /if \(ban === "unknown"\) return noStore\(\{ error: [A-Z_]+ \}, 503\);/);
  const tail = route.slice(finish);
  assert.match(tail, /if \(!restored\.ok\) return noStore\(\{ error: RESTORE_ACCESS_FAILED_AR \}, 500\);/);
  assert.match(tail, /message: restoreDoneAr\(restored\.notDone\)/);
});

test("the SQL refuses a banned account too, and keeps every other rule of the function", () => {
  const strip = (s: string) => s.replace(/^\s*--.*$/gm, "");
  const body = (file: string) => {
    const s = strip(text("supabase", "migrations", file));
    const from = s.indexOf("create or replace function public.team_control_change(");
    return s.slice(from, s.indexOf("\n$$;", from)).replace(/\s+/g, " ");
  };
  const before = body("20270118_20_team_two_step.sql");
  const after = body("20270121_41_restore_phone_not_banned.sql");
  const guard = " if exists(select 1 from public.account_bans b where b.account_id=p_user and b.lifted_at is null) then return false; end if;";
  assert.ok(after.includes(guard));
  assert.equal(after.replace(guard, ""), before);
  assert.ok(after.indexOf(guard) < after.indexOf("update auth.users set banned_until=null,updated_at=now() where id=p_user; end if; if not public.admin_verify_phone_manually"));
});
