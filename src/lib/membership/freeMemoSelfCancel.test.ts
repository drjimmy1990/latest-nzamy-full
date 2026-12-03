/**
 * freeMemoSelfCancel.test.ts — batch l23 «memo» (owner replies of 1 Dec 2026,
 * §٥ س٨): the lawyer cancels his LAWYER30 free-memo request himself, once,
 * before the team takes it. The code half; the SQL half is
 * supabase/tests/rls/l23_memo_self_cancel.test.sql (Docker).
 *
 * Negative controls (each was run and FAILED as expected, then restored — see
 * D:\nzwt\reports\l23-memo.md):
 *   - freeMemoSelfCancelCandidate without `|| order.assigned_to`     → "candidate: …" fails;
 *   - freeMemoSelfCancelReplyFromAnswer without `a.check_only !== true` → "a check-only answer never reads as a cancel" fails;
 *   - the SQL's v_limit set to 2                                      → "the limit is 1 …" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/membership/freeMemoSelfCancel.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as FM from "./freeMemo.ts";
import {
  FREE_MEMO_SELF_CANCEL_LIMIT,
  freeMemoSelfCancelBodyAr,
  freeMemoSelfCancelCandidate,
  freeMemoSelfCancelCheckFromAnswer,
  freeMemoSelfCancelReplyFromAnswer,
  parseFreeMemoSelfCancelCheck,
} from "./freeMemo.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const SQL = read("../supabase/migrations/20261223_30_l23_memo.sql");
const FN = SQL.slice(SQL.indexOf("create or replace function public.free_memo_self_cancel("), SQL.indexOf("comment on function public.free_memo_self_cancel("));

const ID = "c1c1c1c1-0000-4000-8000-000000000101";
const NOW = new Date("2026-12-10T09:00:00Z");

// ── the rule ────────────────────────────────────────────────────────────────

test("the limit is 1 («self_cancel_limit = 1») in the code and in the SQL, kept on the credit", () => {
  assert.equal(FREE_MEMO_SELF_CANCEL_LIMIT, 1);
  assert.match(FN, /v_limit\s+constant int := 1;/);
  assert.ok(FN.includes("if v_credit.self_cancel_count >= v_limit then"));
  assert.ok(FN.includes("set self_cancel_count = c.self_cancel_count + 1"));
  assert.match(SQL, /alter table public\.membership_credits add column if not exists self_cancel_count integer not null default 0;/);
});

test("before the team takes it: pending_manual_fulfillment, unassigned, undelivered — checked under the row locks", () => {
  const lock = FN.indexOf("pg_advisory_xact_lock(pg_catalog.hashtextextended('free_memo:' || p_user::text, 0))");
  const rowLock = FN.indexOf("where sr.id = p_request_id for update");
  const status = FN.indexOf("if v_sr.status is distinct from 'pending_manual_fulfillment' then");
  const assigned = FN.indexOf("if v_sr.assigned_to is not null then");
  const delivered = FN.indexOf("v_sr.metadata #>> '{deliverable,deliveredAt}'");
  const write = FN.indexOf("set status = 'cancelled'");
  assert.ok(lock > 0 && rowLock > lock, "the free_memo_request_create lock, then the request row");
  for (const [name, at] of [["status", status], ["assigned", assigned], ["delivered", delivered]] as const) {
    assert.ok(at > rowLock && at < write, `${name} is checked after the row lock and before the write`);
  }
  assert.ok(FN.includes("v_sr.requester_user_id is distinct from p_user"), "only his own request");
  assert.ok(FN.includes("coalesce(v_sr.metadata ->> 'free_memo', '') <> 'true'"), "only a free memo");
});

test("the credit comes back through trg_90 only (never a second restore), and a missing restore rolls the cancel back", () => {
  assert.equal(/set\s+remaining\s*=/.test(FN), false, "the function never writes remaining itself");
  assert.ok(FN.includes("raise exception 'free_memo_self_cancel_restore_failed'"));
  assert.ok(FN.indexOf("select u.restored_at into v_restored") > FN.indexOf("set status = 'cancelled'"));
});

test("server only: definer, search_path '', service role only; the l21 session lock is untouched", () => {
  assert.match(FN, /security definer\s+set search_path = ''/);
  assert.ok(SQL.includes("revoke all on function public.free_memo_self_cancel(uuid, text, boolean) from public, anon, authenticated;"));
  assert.ok(SQL.includes("grant execute on function public.free_memo_self_cancel(uuid, text, boolean) to service_role;"));
  assert.equal(SQL.includes("create or replace function public.guard_free_memo_request_status"), false, "trg_01 is not re-created");
  assert.equal(SQL.includes("drop trigger"), false, "no trigger is dropped");
  assert.ok(SQL.includes("raise notice 'l23_memo verify: OK"));
  const verify = read("../supabase/migrations/_verify.sql");
  assert.ok(verify.includes("-- >>> verify:l23_memo") && verify.includes("-- <<< verify:l23_memo"));
});

// ── the replies ─────────────────────────────────────────────────────────────

test("POST reply: ok → 200 with the order id; a replay → 200 replayed; each refusal its own code and Arabic sentence", () => {
  const ok = freeMemoSelfCancelReplyFromAnswer({ ok: true, replayed: false, check_only: false, request_id: ID, credit_ends_at: "2026-12-20T00:00:00Z" });
  assert.deepEqual(ok, { status: 200, body: { data: { id: ID, replayed: false, endsAt: "2026-12-20T00:00:00Z" } } });
  const replay = freeMemoSelfCancelReplyFromAnswer({ ok: true, replayed: true, check_only: false, request_id: ID });
  assert.equal(replay.status, 200);
  assert.equal(replay.status === 200 && replay.body.data.replayed, true);
  const cases: Array<[unknown, number, string, string]> = [
    [{ ok: false, error: "not_found" }, 404, "free_memo_cancel_not_found", FM.FREE_MEMO_SELF_CANCEL_NOT_FOUND_AR],
    [{ ok: false, error: "not_cancellable", reason: "status" }, 409, "free_memo_cancel_started", FM.FREE_MEMO_SELF_CANCEL_STARTED_AR],
    [{ ok: false, error: "not_cancellable", reason: "assigned" }, 409, "free_memo_cancel_started", FM.FREE_MEMO_SELF_CANCEL_STARTED_AR],
    [{ ok: false, error: "not_cancellable", reason: "delivered" }, 409, "free_memo_cancel_started", FM.FREE_MEMO_SELF_CANCEL_STARTED_AR],
    [{ ok: false, error: "not_cancellable", reason: "cancelled" }, 409, "free_memo_cancel_cancelled", FM.FREE_MEMO_SELF_CANCEL_CANCELLED_AR],
    [{ ok: false, error: "already_self_cancelled", limit: 1, used: 1 }, 409, "free_memo_cancel_once", FM.FREE_MEMO_SELF_CANCEL_ONCE_AR],
    [{ ok: false, error: "no_use" }, 503, "free_memo_cancel_unavailable", FM.FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR],
    [{ ok: false, error: "something_new" }, 503, "free_memo_cancel_unavailable", FM.FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR],
    [null, 503, "free_memo_cancel_unavailable", FM.FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR],
    [[{ ok: true }], 503, "free_memo_cancel_unavailable", FM.FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR],
    [{ ok: true, check_only: false, request_id: "not-a-uuid" }, 503, "free_memo_cancel_unavailable", FM.FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR],
  ];
  for (const [answer, status, code, error] of cases) {
    assert.deepEqual(freeMemoSelfCancelReplyFromAnswer(answer), { status, body: { error, code } }, JSON.stringify(answer));
  }
});

test("a check-only answer never reads as a cancel (POST), and a cancel never reads as a check (GET)", () => {
  const check = { ok: true, replayed: false, check_only: true, request_id: ID, credit_ends_at: "2026-12-20T00:00:00Z" };
  assert.equal(freeMemoSelfCancelReplyFromAnswer(check).status, 503);
  const done = { ok: true, replayed: false, check_only: false, request_id: ID };
  assert.equal(freeMemoSelfCancelCheckFromAnswer(done).status, 503);
});

test("GET reply: allowed with the end date; the team took it / already once / cancelled → allowed false with the sentence; not his → 404", () => {
  assert.deepEqual(
    freeMemoSelfCancelCheckFromAnswer({ ok: true, check_only: true, request_id: ID, credit_ends_at: "2026-12-20T00:00:00Z", limit: 1, used: 0 }),
    { status: 200, body: { allowed: true, code: null, reason: null, endsAt: "2026-12-20T00:00:00Z", limit: 1 } },
  );
  assert.deepEqual(
    freeMemoSelfCancelCheckFromAnswer({ ok: false, error: "already_self_cancelled", limit: 1, used: 1 }),
    { status: 200, body: { allowed: false, code: "free_memo_cancel_once", reason: FM.FREE_MEMO_SELF_CANCEL_ONCE_AR, endsAt: null, limit: 1 } },
  );
  const started = freeMemoSelfCancelCheckFromAnswer({ ok: false, error: "not_cancellable", reason: "assigned" });
  assert.equal(started.status === 200 && started.body.allowed, false);
  assert.equal(started.status === 200 && started.body.code, "free_memo_cancel_started");
  assert.equal(freeMemoSelfCancelCheckFromAnswer({ ok: false, error: "not_found" }).status, 404);
  assert.equal(freeMemoSelfCancelCheckFromAnswer("x").status, 503);
});

test("the page's parser: a boolean `allowed` or nothing (no button on a guess)", () => {
  assert.equal(parseFreeMemoSelfCancelCheck(null), null);
  assert.equal(parseFreeMemoSelfCancelCheck({ allowed: "true" }), null);
  assert.equal(parseFreeMemoSelfCancelCheck([]), null);
  assert.deepEqual(parseFreeMemoSelfCancelCheck({ allowed: true, endsAt: "2026-12-20T00:00:00Z" }),
    { allowed: true, code: null, reason: null, endsAt: "2026-12-20T00:00:00Z", limit: 1 });
});

// ── the order page ──────────────────────────────────────────────────────────

test("candidate: a free memo still being prepared, nobody assigned, nothing delivered — nothing else asks the server", () => {
  const base = { status: "pending_manual_fulfillment", assigned_to: null, metadata: { free_memo: true } };
  assert.equal(freeMemoSelfCancelCandidate(base), true);
  assert.equal(freeMemoSelfCancelCandidate({ ...base, assigned_to: "00000000-0000-0000-0000-0000000c0199" }), false, "routed to a team member");
  assert.equal(freeMemoSelfCancelCandidate({ ...base, status: "in_review" }), false, "claimed");
  assert.equal(freeMemoSelfCancelCandidate({ ...base, status: "cancelled" }), false);
  assert.equal(freeMemoSelfCancelCandidate({ ...base, metadata: { free_memo: true, deliverable: { deliveredAt: "2026-12-03T10:00:00Z" } } }), false, "delivered");
  assert.equal(freeMemoSelfCancelCandidate({ ...base, metadata: { free_memo: "true" } }), false, "not a free memo");
  assert.equal(freeMemoSelfCancelCandidate({ ...base, metadata: {} }), false);
  assert.equal(freeMemoSelfCancelCandidate(null), false);
});

test("the confirm dialog says: once only, the memo comes back (with its end), or that an ended memo cannot be asked for again", () => {
  const body = freeMemoSelfCancelBodyAr("2026-12-20T00:00:00Z", NOW);
  assert.ok(body.includes("مرة واحدة فقط"));
  assert.ok(body.includes("تعود إليك مذكرتك المجانية"));
  assert.ok(body.includes("٢٠ ديسمبر ٢٠٢٦"), body);
  const ended = freeMemoSelfCancelBodyAr("2026-12-01T00:00:00Z", NOW);
  assert.ok(ended.includes("انتهت") && ended.includes("فلن تتمكن من طلبها من جديد") && ended.includes("مرة واحدة فقط"));
  const unknown = freeMemoSelfCancelBodyAr(null, NOW);
  assert.ok(unknown.includes("مرة واحدة فقط") && !unknown.includes("undefined"));
  assert.ok(FM.FREE_MEMO_SELF_CANCEL_NOTE_AR.includes("مرة واحدة فقط"));
});

test("no internal terms (or English) in the self-cancel's customer copy", () => {
  const banned = ["يدوي", "المراجعة التشغيلية", "الصائغ v2", "lib-m1", "partner_ops", "n8n", "Gemini", "Email OTP",
    "pending_manual_fulfillment", "trg_", "credit", "LAWYER30", "self_cancel"];
  const copy = [
    FM.FREE_MEMO_SELF_CANCEL_BUTTON_AR, FM.FREE_MEMO_SELF_CANCEL_NOTE_AR, FM.FREE_MEMO_SELF_CANCEL_TITLE_AR,
    FM.FREE_MEMO_SELF_CANCEL_CONFIRM_AR, FM.FREE_MEMO_SELF_CANCEL_BACK_AR, FM.FREE_MEMO_SELF_CANCEL_STARTED_AR,
    FM.FREE_MEMO_SELF_CANCEL_ONCE_AR, FM.FREE_MEMO_SELF_CANCEL_CANCELLED_AR, FM.FREE_MEMO_SELF_CANCEL_NOT_FOUND_AR,
    FM.FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR, FM.FREE_MEMO_SELF_CANCEL_DONE_AR, FM.FREE_MEMO_SELF_CANCEL_AGAIN_AR,
    FM.FREE_MEMO_CANCEL_BY_TEAM_AR,
    freeMemoSelfCancelBodyAr("2026-12-20T00:00:00Z", NOW), freeMemoSelfCancelBodyAr("2026-12-01T00:00:00Z", NOW),
  ];
  for (const text of copy) {
    for (const b of banned) assert.equal(text.includes(b), false, `«${b}» in «${text}»`);
    assert.equal(/[A-Za-z]/.test(text), false, `English in «${text}»`);
  }
});

test("the route: the session's own id, one SQL call per method, check-only on GET, private no-store, never a direct write", () => {
  const route = strip(read("app/api/v1/ai/free-memo/cancel/route.ts"));
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  const post = route.slice(route.indexOf("export async function POST"));
  for (const [name, part] of [["GET", get], ["POST", post]] as const) {
    assert.equal(part.split(".rpc(").length - 1, 1, `${name}: one SQL call`);
    assert.ok(part.indexOf("requireApiUser(") < part.indexOf('.rpc("free_memo_self_cancel"'), `${name}: the session first`);
    assert.ok(part.indexOf("isRequestUuid(") < part.indexOf('.rpc("free_memo_self_cancel"'), `${name}: a uuid before the SQL`);
  }
  assert.ok(get.includes("p_user: auth.user.id") && get.includes("p_check_only: true"));
  assert.ok(post.includes("p_user: user.id") && post.includes("p_check_only: false"));
  assert.ok(route.includes('"Cache-Control": "private, no-store"'));
  assert.equal(/from\("(service_requests|membership_credits|free_memo_uses)"\)/.test(route), false, "the SQL writes, the route never does");
});

test("asking again after a cancel is a NEW request: the draft page drops its request id once a request is answered", () => {
  const hook = strip(read("hooks/useDraftState.ts"));
  const fn = hook.slice(hook.indexOf("async function submitFreeMemo("));
  const ok = fn.indexOf('json.data.href.startsWith("/ai/orders/")) {');
  const reset = fn.indexOf("freeMemoRequestId.current = null;", ok);
  const nav = fn.indexOf("window.location.href = json.data.href;", ok);
  assert.ok(ok > 0 && reset > ok && reset < nav, "the id is cleared before leaving for the order page");
  // a lost answer still retries with the same id (replay-safe)
  assert.ok(fn.indexOf("freeMemoRequestId.current ??= crypto.randomUUID();") < ok);
});

test("the order page mounts «إلغاء الطلب» for the free memo; it asks the server before it shows; OrderActions still hides the generic cancel", () => {
  const page = strip(read("app/ai/orders/[id]/page.tsx"));
  assert.ok(page.includes("<FreeMemoSelfCancel order={order} isDark={isDark} onChanged={load} />"));
  const comp = strip(read("app/ai/orders/[id]/_components/FreeMemoSelfCancel.tsx"));
  assert.ok(comp.includes("if (!candidate || !check?.allowed) return null;"));
  assert.ok(comp.includes("FREE_MEMO_CANCEL_ENDPOINT"));
  assert.ok(comp.includes("<ModalShell"), "a confirm dialog");
  assert.ok(comp.includes("freeMemoSelfCancelBodyAr(check.endsAt"));
  assert.equal(/text-gray-(100|200)\b/.test(comp), false, "dark-mode gray trap");
  const actions = strip(read("app/ai/orders/[id]/_components/OrderActions.tsx"));
  assert.ok(actions.includes("|| isFreeMemoRequest(order.metadata)) return null;"));
  assert.equal(FM.FREE_MEMO_CANCEL_ENDPOINT, "/api/v1/ai/free-memo/cancel");
});
