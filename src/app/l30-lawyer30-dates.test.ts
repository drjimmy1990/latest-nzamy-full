/**
 * l30 (owner package v3, 11 Dec 2026, file 08 item 5) — LAWYER30 / the
 * /laws-offer stages on the owner's new dates: free until 31 Dec 2026
 * (exclusive end 2027-01-01 00:00 +03), 150 from 1 Jan 2027, and NO move to
 * 300 until an admin sets that date.
 *
 *   - the twin: lawsOfferStageBetween (TS) and public.laws_offer_stage_between
 *     (20270107_30) at the SAME rows — every row below is asserted on the TS
 *     side and must appear, word for word, in the migration's verify block;
 *   - the migration: SET search_path first; the stage reads the three keys;
 *     the keys are written once (a re-run never overwrites an admin's later
 *     date); the LAWYER30 row moves only from today's 20 Dec end; the l28
 *     functions the callers use keep their names and are not re-created
 *     (the redeem, paid-check and paid-grant functions are untouched); the
 *     stage-1 setter keeps the paid150 start; the new setter validates;
 *   - _verify.sql: an l30 block, and the l21 / l24 / l28 LAWYER30 checks
 *     accept the row ending at the paid150 start;
 *   - the server reads all three keys (one query) and the admin route too;
 *   - no offer surface types the old dates or a stage length.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l30-lawyer30-dates.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { lawsOfferStageBetween, type LawsOfferStage } from "../lib/campaigns/lawsOfferStage.ts";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");
const readRoot = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
/** Source without comments. */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const MIGRATION = "supabase/migrations/20270107_30_l30_lawyer30_stage_dates.sql";
/** The migration without its comment lines. */
const sqlBody = () => readRoot(MIGRATION).replace(/^\s*--.*$/gm, "");

// ── the twin ─────────────────────────────────────────────────────────────────

const S = "2026-12-10T00:00:00+03:00"; // the stage-1 start in production
const E = "2027-01-01T00:00:00+03:00"; // the owner's paid150 start = the free end
const P = "2027-02-01T00:00:00+03:00"; // a paid300 start an admin might set
type Row = [start: string | null, stage2: string | null, stage3: string | null, at: string, want: LawsOfferStage];
const TWIN: Row[] = [
  [null, E, null, "2026-12-25T00:00:00+03:00", "legacy"],
  [S, E, null, "2026-12-07T12:00:00+03:00", "free"],
  [S, E, null, "2026-12-20T00:00:00+03:00", "free"],
  [S, E, null, "2026-12-25T00:00:00+03:00", "free"],
  [S, E, null, "2026-12-31T23:59:59.999+03:00", "free"],
  [S, E, null, "2027-01-01T00:00:00+03:00", "paid150"],
  [S, E, null, "2027-01-05T00:00:00+03:00", "paid150"],
  [S, E, null, "2027-06-01T00:00:00+03:00", "paid150"],
  [S, E, null, "2031-01-01T00:00:00+03:00", "paid150"],
  [S, E, P, "2027-01-31T23:59:59.999+03:00", "paid150"],
  [S, E, P, "2027-02-01T00:00:00+03:00", "paid300"],
  [S, E, P, "2027-02-02T00:00:00+03:00", "paid300"],
  [S, null, null, "2026-12-19T23:59:59.999+03:00", "free"],
  [S, null, null, "2026-12-20T00:00:00+03:00", "paid150"],
  [S, null, null, "2027-01-19T00:00:00+03:00", "paid150"],
];
const ms = (iso: string | null) => (iso === null ? null : Date.parse(iso));
const sym = (iso: string | null) => (iso === null ? "n" : iso === S ? "s" : iso === E ? "e" : iso === P ? "p" : "?");
const sqlRow = ([start, stage2, stage3, at, want]: Row) =>
  `(${sym(start)}, ${sym(stage2)}, ${sym(stage3)}, timestamptz '${at.replace("T", " ").replace("+03:00", "+03")}', '${want}')`;

test("the TS twin: every row (free until the paid150 start or start + 10 days; paid300 only from a set start)", () => {
  for (const r of TWIN) {
    const [start, stage2, stage3, at, want] = r;
    assert.equal(lawsOfferStageBetween(ms(start), ms(stage2), ms(stage3), Date.parse(at)).stage, want, sqlRow(r));
  }
});

test("the SQL twin: the migration's verify block holds the same rows, and only them", () => {
  const body = sqlBody();
  const open = body.indexOf("do $verify$");
  const close = body.indexOf("$verify$;", open);
  assert.ok(open > 0 && close > open, "one verify block");
  const block = body.slice(open, close);
  assert.ok(block.includes("s timestamptz := '2026-12-10 00:00:00+03';"));
  assert.ok(block.includes("e timestamptz := '2027-01-01 00:00:00+03';"));
  assert.ok(block.includes("p timestamptz := '2027-02-01 00:00:00+03';"));
  assert.ok(block.includes("n timestamptz := null;"));
  for (const r of TWIN) assert.ok(block.includes(sqlRow(r)), `SQL row missing: ${sqlRow(r)}`);
  assert.equal((block.match(/, timestamptz '/g) ?? []).length, TWIN.length, "no SQL row the TS side does not hold");
  assert.ok(block.includes("public.laws_offer_stage_between(r.st, r.s2, r.s3, r.at) is distinct from r.want"));
});

// ── the migration ────────────────────────────────────────────────────────────

test("the migration: SET search_path first, one transaction, the pure twin and the two key readers", () => {
  const body = sqlBody();
  const first = body.split("\n").find((l) => l.trim() !== "");
  assert.equal(first?.trim(), "SET search_path = public, extensions;");
  assert.match(body, /^begin;$/m);
  assert.match(body, /^commit;$/m);
  assert.ok(body.includes("notify pgrst, 'reload schema';"));
  assert.match(
    body,
    /create or replace function public\.laws_offer_stage_between\(p_start timestamptz, p_stage2 timestamptz, p_stage3 timestamptz, p_at timestamptz\)\s+returns text\s+language sql\s+immutable/,
  );
  assert.ok(body.includes("when p_start is null or p_at is null then 'legacy'"));
  assert.ok(body.includes("when p_at < coalesce(p_stage2, p_start + 240 * interval '1 hour') then 'free'"));
  assert.ok(body.includes("when p_stage3 is not null and p_at >= p_stage3 then 'paid300'"));
  assert.ok(body.includes("else 'paid150'"));
  assert.doesNotMatch(body, /960 \* interval/, "no duration ever moves the stage to 300");
  for (const f of ["laws_offer_stage2_start", "laws_offer_stage3_start"]) {
    assert.match(body, new RegExp(`create or replace function public\\.${f}\\(\\)\\s+returns timestamptz\\s+language plpgsql\\s+stable\\s+security definer\\s+set search_path = ''`), f);
  }
  assert.ok(body.includes("where ps.key = 'laws_offer_stage2_starts_at'"));
  assert.ok(body.includes("where ps.key = 'laws_offer_stage3_starts_at'"));
});

test("the migration: laws_offer_stage keeps its name and signature and reads the three keys; the callers are not re-created", () => {
  const body = sqlBody();
  assert.match(body, /create or replace function public\.laws_offer_stage\(p_at timestamptz default now\(\)\)\s+returns text/);
  assert.ok(
    body.includes(
      "select public.laws_offer_stage_between(public.laws_offer_stage1_start(), public.laws_offer_stage2_start(), public.laws_offer_stage3_start(), p_at)",
    ),
  );
  for (const f of ["laws_offer_stage_at", "laws_offer_stage1_start", "redeem_verified_lawyer_trial_coupon", "laws_offer_paid_check", "laws_offer_paid_grant"]) {
    assert.doesNotMatch(body, new RegExp(`create or replace function public\\.${f}\\(`), `${f} is left as it is`);
    assert.doesNotMatch(body, new RegExp(`drop function[^;]*public\\.${f}\\(`), `${f} is never dropped`);
  }
});

test("the migration: the owner's dates written once (a re-run never overwrites a later admin date), the LAWYER30 row moved only from today's end", () => {
  const body = sqlBody();
  assert.ok(body.includes("v_free_end constant timestamptz := '2027-01-01 00:00:00+03';"));
  assert.ok(body.includes("v_old_end  constant timestamptz := '2026-12-20 00:00:00+03';"));
  assert.match(
    body,
    /insert into public\.platform_settings \(key, value, description\)\s+values \('laws_offer_stage2_starts_at', pg_catalog\.to_jsonb\(pg_catalog\.to_char\(v_free_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS\.US"Z"'\)\),[\s\S]*?on conflict \(key\) do nothing;/,
  );
  assert.match(body, /insert into public\.platform_settings \(key, value, description\)\s+values \('laws_offer_stage3_starts_at', 'null'::jsonb,[\s\S]*?on conflict \(key\) do nothing;/);
  assert.match(
    body,
    /update public\.verified_library_trial_campaign c\s+set ends_at = v_free_end\s+where c\.slug = 'library_30d_launch_v3'\s+and c\.ends_at = v_old_end;/,
    "only the row that still ends 20 Dec 00:00 Riyadh, only its end",
  );
  assert.doesNotMatch(body, /\bdelete\b|\btruncate\b|insert into public\.verified_library_trial_campaign|update public\.coupons/i);
  const data = body.slice(body.indexOf("do $data$"), body.indexOf("$data$;"));
  assert.ok(data.length > 0, "one data block");
  assert.doesNotMatch(data, /2027-01-19|2027-01-18|2026-12-19 23:59|960/, "no l28 stage date is written");
});

test("the migration: the stage-1 setter keeps its signature and the stored paid150 start (a repair call never cuts the free stage back to start + 10 days)", () => {
  const body = sqlBody();
  assert.match(body, /create or replace function public\.laws_offer_set_stage1_start\(p_start timestamptz, p_force boolean default false\)\s+returns jsonb/);
  assert.doesNotMatch(body, /drop function if exists public\.laws_offer_set_stage1_start/);
  assert.ok(body.includes("v_end := coalesce(public.laws_offer_stage2_start(), p_start + 240 * interval '1 hour');"));
  assert.match(body, /set starts_at = least\(vc\.starts_at, p_start\), ends_at = v_end/);
  assert.ok(body.includes("'paid150_ends_at', public.laws_offer_stage3_start()"));
});

test("the migration: the new setter for the two instants — validated, service role only, moves the LAWYER30 row with the free end", () => {
  const body = sqlBody();
  assert.match(
    body,
    /create or replace function public\.laws_offer_set_stage_dates\(p_stage2 timestamptz, p_stage3 timestamptz, p_force boolean default false\)\s+returns jsonb\s+language plpgsql\s+volatile\s+security definer\s+set search_path = ''/,
  );
  for (const s of [
    "if v_start is null then",
    "if p_stage2 is null then",
    "if p_stage2 <= v_start then",
    "if p_stage3 is not null and p_stage3 <= p_stage2 then",
    "if p_stage2 <= now() and not coalesce(p_force, false) and public.laws_offer_stage2_start() is distinct from p_stage2 then",
    "if p_stage3 is not null and p_stage3 <= now() and not coalesce(p_force, false) and public.laws_offer_stage3_start() is distinct from p_stage3 then",
    "pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('laws_offer_stage1', 0))",
  ]) {
    assert.ok(body.includes(s), s);
  }
  assert.match(body, /update public\.verified_library_trial_campaign vc\s+set ends_at = p_stage2\s+where vc\.slug = 'library_30d_launch_v3'\s+and vc\.ends_at is distinct from p_stage2;/);
  for (const f of [
    "public.laws_offer_stage2_start()",
    "public.laws_offer_stage3_start()",
    "public.laws_offer_set_stage_dates(timestamp with time zone, timestamp with time zone, boolean)",
  ]) {
    assert.ok(body.includes(`'${f}'`), `privileges: ${f}`);
  }
  assert.ok(body.includes("execute format('revoke all on function %s from public, anon, authenticated', f);"));
});

test("the migration: a raising verify under the empty search_path", () => {
  const body = sqlBody();
  assert.ok(body.includes("do $verify$"));
  assert.ok(body.includes("set local search_path = '';"));
  assert.ok(body.includes("raise exception 'l30_laws_offer_dates verify:%', missing;"));
  assert.ok(body.includes("raise notice 'l30_laws_offer_dates verify: OK"));
});

// ── _verify.sql ──────────────────────────────────────────────────────────────

test("_verify.sql: one l30 block after l28's; the l21 / l24 / l28 LAWYER30 checks accept the row ending at the paid150 start", () => {
  const verify = readRoot("supabase/migrations/_verify.sql");
  const open = verify.indexOf("-- >>> verify:l30_laws_offer_dates");
  const close = verify.indexOf("-- <<< verify:l30_laws_offer_dates");
  assert.equal(verify.split("-- >>> verify:l30_laws_offer_dates").length, 2, "one l30 block");
  assert.ok(open > verify.indexOf("-- <<< verify:l28_laws_offer") && close > open);
  const block = verify.slice(open, close);
  for (const s of [
    "to_regprocedure('public.laws_offer_stage_between(timestamp with time zone, timestamp with time zone, timestamp with time zone, timestamp with time zone)')",
    "'laws_offer_stage_between'",
    "'laws_offer_stage2_start'",
    "'laws_offer_stage3_starts_at'",
    "'library_30d_launch_v3'",
  ]) {
    assert.ok(block.includes(s), `l30 block: ${s}`);
  }
  for (const id of ["l21_lawyer30_open", "l24_offer", "l28_laws_offer"]) {
    const b = verify.slice(verify.indexOf(`-- >>> verify:${id}`), verify.indexOf(`-- <<< verify:${id}`));
    assert.ok(b.includes("'laws_offer_stage2_starts_at'"), `${id} knows the paid150 start`);
  }
});

// ── the app reads the three keys ─────────────────────────────────────────────

test("the server reads the three keys in one query; readLawsOfferStage itself is unchanged", () => {
  const s = code("lib/campaigns/lawsOfferServer.ts");
  assert.match(s, /\.from\("platform_settings"\)\s*\.select\("key, value"\)\s*\.in\("key", \[\.\.\.LAWS_OFFER_STAGE_SETTING_KEYS\]\);/);
  assert.ok(s.includes("return lawsOfferStageSettingsFromRows(data);"));
  assert.ok(s.includes("return lawsOfferStageFromSetting(await readLawsOfferSetting(admin), now);"));
});

test("the admin LAWYER30 route reads the three keys too (a failed read stays a 503)", () => {
  const s = code("app/api/v1/admin/campaigns/lawyer30/route.ts");
  assert.match(s, /admin\.from\("platform_settings"\)\.select\("key, value"\)\.in\("key", \[\.\.\.LAWS_OFFER_STAGE_SETTING_KEYS\]\)/);
  assert.ok(s.includes("const stage = lawsOfferStageFromSetting(lawsOfferStageSettingsFromRows(setting.data), now);"));
  assert.ok(s.includes("if (setting.error) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });"));
});

test("no offer surface types a stage date or a stage length: the dates come from the settings and the campaign row", () => {
  for (const f of [
    "lib/campaigns/lawsOfferStageCopy.ts",
    "lib/campaigns/lawyer30Admin.ts",
    "lib/campaigns/lawsOfferTerms.ts",
    "lib/campaigns/lawsOfferCheckout.ts",
    "app/laws-offer/page.tsx",
    "app/laws-offer-terms/page.tsx",
    "app/laws-offer/_components/LawsOfferStatus.tsx",
    "app/laws-offer/_components/LawsOfferPaidStatus.tsx",
  ]) {
    const c = code(f);
    assert.doesNotMatch(c, /٢٠ ديسمبر|١٩ ديسمبر|٣١ ديسمبر|١ يناير|١٨ يناير|١٩ يناير|2026-12-20|2026-12-19|2027-01-18|2027-01-19|2027-01-01/, f);
    assert.doesNotMatch(c, /١٠ أيام|لمدة شهر واحد/, `${f}: no stage length is promised`);
  }
});
