/**
 * founderPlanReminders.test.ts — release 30 track A (owner v9, file 10 §2 and
 * §5 acceptance 6): the 30 / 7 / 1 day notices of the client and company
 * founder plans, once each, and the one that says the status ended.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";

import { founderPlanNoticeAr, founderPlanReminderStep, runFounderPlanReminders } from "./founderPlanReminders.ts";
import { fakeDb, type FakeHandler } from "../payments/fakeDb.test-helper.ts";

const NOW = new Date("2027-12-01T06:00:00Z");
const inDays = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString();

test("the step: the nearest one that is due, nothing before 30 days or after the end", () => {
  const step = (d: number) => founderPlanReminderStep(inDays(d), NOW);
  assert.deepEqual([31, 30, 8, 7, 1.5, 1, 0.2, 0, -3].map(step), [null, 30, 30, 7, 7, 1, 1, null, null]);
  assert.equal(founderPlanReminderStep("no date", NOW), null);
  assert.equal(founderPlanReminderStep(null, NOW), null);
});

test("the words: the date, the way to renew, the grace, what ends and what stays", () => {
  const c = founderPlanNoticeAr({ campaignId: "client-founder-2026", step: 30, endsAt: "2027-12-31T06:00:00Z", bps: 1500 });
  assert.match(c.title, /٣٠ يوماً/);
  assert.match(c.body, /الباقة الذكية السنوية/);
  assert.match(c.body, /«عميل مؤسس»/);
  assert.match(c.body, /٧ أيام/);
  assert.match(c.body, /١٥٪/);
  assert.match(c.body, /ملفاتك/);
  assert.equal(c.href, "/checkout?item=ind-ai&billing=yearly");
  assert.match(founderPlanNoticeAr({ campaignId: "client-founder-2026", step: 1, endsAt: "2027-12-02T06:00:00Z", bps: 1500 }).title, /يوم واحد|غداً/);
  const b = founderPlanNoticeAr({ campaignId: "business-founder-2026", step: 7, endsAt: "2027-12-08T06:00:00Z", bps: 1500 });
  assert.match(b.body, /«شركة مؤسسة»/);
  assert.equal(b.href, "/contact", "the company plan is renewed through sales: no buy link that does not exist");
  assert.doesNotMatch(b.body, /ind-ai|checkout/);
  const over = founderPlanNoticeAr({ campaignId: "client-founder-2026", step: 0, endsAt: "2027-11-24T06:00:00Z", bps: 1500 });
  assert.match(over.title, /انتهت صفة «عميل مؤسس»/);
  assert.match(over.body, /لا تعود/);
  // a rate an admin switched off is never promised
  assert.doesNotMatch(founderPlanNoticeAr({ campaignId: "client-founder-2026", step: 30, endsAt: inDays(30), bps: 0 }).body, /٪/);
  for (const n of [c, b, over]) assert.doesNotMatch(n.title + n.body, /تأمين|تغطية|تعويض|سنجدّد|تجديد تلقائي/);
});

function setup(over?: FakeHandler) {
  const marks = new Set<string>();
  const { client, log } = fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "founder_sync_continuity") return { data: { checked: 4, moved: 1, lapsed: [{}] } };
    if (q.table === "platform_settings") return { data: { value: 1500 } };
    if (q.table === "founder_seats" && q.filters.some(([, c, v]) => c === "status" && v === "active")) {
      return { data: [
        { id: "s30", user_id: "u30", campaign_id: "client-founder-2026", ends_at: inDays(29) },
        { id: "s7", user_id: "u7", campaign_id: "business-founder-2026", ends_at: inDays(6) },
        { id: "sf", user_id: "uf", campaign_id: "client-founder-2026", ends_at: inDays(6) },
      ] };
    }
    if (q.table === "founder_seats") return { data: [{ id: "s0", user_id: "u0", campaign_id: "client-founder-2026", ends_at: inDays(-7) }] };
    if (q.table === "account_suspension_freezes") return { data: [{ user_id: "uf" }] };
    return undefined;
  });
  // the helper knows no upsert / gte / lte: the marker table is played here
  const from = (client as unknown as { from: (t: string) => Record<string, unknown> }).from;
  const admin = {
    ...(client as unknown as object),
    from(t: string) {
      if (t === "founder_plan_reminders") {
        return { upsert: (row: { seat_id: string; cycle_end: string; days_before: number }, opts: unknown) => ({
          select: async () => {
            assert.deepEqual(opts, { onConflict: "seat_id,cycle_end,days_before", ignoreDuplicates: true });
            const key = `${row.seat_id}|${row.cycle_end}|${row.days_before}`;
            if (marks.has(key)) return { data: [], error: null };
            marks.add(key);
            return { data: [{ seat_id: row.seat_id }], error: null };
          },
        }) };
      }
      const chain = from(t);
      for (const op of ["gte", "lte"]) chain[op] = (c: string, v: unknown) => (chain.eq as (c: string, v: unknown) => unknown)(`${op}:${c}`, v);
      return chain;
    },
  } as unknown as SupabaseClient;
  const sent: string[] = [];
  const mails: string[] = [];
  const deps = {
    admin,
    notify: async (n: { userId: string; title: string }) => { sent.push(`${n.userId}: ${n.title}`); },
    mail: async (n: { userId: string }) => { mails.push(n.userId); },
  };
  return { deps, sent, mails, marks, log };
}

test("each due seat is told once, whatever the schedule; a suspended account is not told a date that will move", async () => {
  const s = setup();
  const first = await runFounderPlanReminders(s.deps, NOW);
  assert.deepEqual(first, { ok: true, moved: 1, lapsed: 1, due: 3, sent: 3, already: 0, errors: 0 });
  assert.deepEqual(s.sent.map((x) => x.split(":")[0]).sort(), ["u0", "u30", "u7"]);
  assert.deepEqual([...s.mails].sort(), ["u0", "u30", "u7"]);
  const second = await runFounderPlanReminders(s.deps, new Date(NOW.getTime() + 3_600_000));
  assert.ok("sent" in second);
  assert.deepEqual([second.sent, second.already], [0, 3]);
  assert.equal(s.sent.length, 3);
});

test("the status is brought up to date BEFORE anyone is told: no sync, no notice", async () => {
  const missing = setup((q) => (q.table === "founder_sync_continuity" ? { error: { code: "PGRST202" } } : undefined));
  assert.deepEqual(await runFounderPlanReminders(missing.deps, NOW), { ok: true, skipped: "schema_missing" });
  const broken = setup((q) => (q.table === "founder_sync_continuity" ? { error: { code: "57014" } } : undefined));
  assert.deepEqual(await runFounderPlanReminders(broken.deps, NOW), { ok: false, error: "sync_failed" });
  const seats = setup((q) => (q.table === "founder_seats" ? { error: { code: "57014" } } : undefined));
  assert.deepEqual(await runFounderPlanReminders(seats.deps, NOW), { ok: false, error: "seats_failed" });
  const frozen = setup((q) => (q.table === "account_suspension_freezes" ? { error: { code: "57014" } } : undefined));
  assert.deepEqual(await runFounderPlanReminders(frozen.deps, NOW), { ok: false, error: "freezes_failed" });
  for (const s of [missing, broken, seats, frozen]) assert.deepEqual([s.sent.length, s.mails.length, s.marks.size], [0, 0, 0]);
  // a mail that fails never loses the in-app notice, nor the next seat
  const mail = setup();
  mail.deps.mail = async () => { throw new Error("smtp"); };
  const r = await runFounderPlanReminders(mail.deps, NOW);
  assert.equal("sent" in r && r.sent, 3);
});

test("the existing daily job runs it before the lawyer renewal switch can end the run", () => {
  const route = readFileSync(new URL("../../app/api/v1/cron/founder-renewal-notice/route.ts", import.meta.url), "utf8");
  const run = route.indexOf("await runFounderPlanReminders(");
  assert.ok(run > route.indexOf("cronSecretMatches(") && run < route.indexOf('done({ ok: true, skipped: "off" })'));
  assert.match(route, /\{ \.\.\.body, founderPlans \}, \{ status: founderPlans\.ok \? 200 : 500 \}/, "a failed run is never a quiet 200");
});
