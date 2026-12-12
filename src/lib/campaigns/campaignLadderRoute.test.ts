/**
 * campaignLadderRoute.test.ts — GET /api/v1/campaigns/ladder (owner package
 * v3, N-07): signed-in users only, every fact read on the server with its
 * clock, nothing written, and any failed read answers 503 (the card then
 * shows nothing — never a guessed state). Source pins: the route and its
 * server module import Next / Supabase aliases that `node --test` cannot load.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/campaigns/campaignLadderRoute.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const ROUTE = code(read("app/api/v1/campaigns/ladder/route.ts"));
const SERVER = code(read("lib/campaigns/campaignLadderServer.ts"));

test("signed out → 401 (requireApiUser), auth unavailable → 503; the route returns that answer as it is", () => {
  assert.match(ROUTE, /export async function GET\(/);
  assert.match(ROUTE, /requireApiUser\(supabase/);
  assert.match(ROUTE, /if \(auth instanceof NextResponse\)[\s\S]{0,160}return auth;/);
  // nothing is read for a visitor: the facts come after the session check
  assert.ok(ROUTE.indexOf("requireApiUser(") < ROUTE.indexOf("readLadderFacts("));
});

test("per viewer, never cached: dynamic, private no-store on every answer", () => {
  assert.match(ROUTE, /export const dynamic = "force-dynamic"/);
  assert.match(ROUTE, /"Cache-Control": "private, no-store"/);
  const jsonCalls = ROUTE.match(/NextResponse\.json\(/g) ?? [];
  const withHeaders = ROUTE.match(/NextResponse\.json\([^;]*headers: NO_STORE/g) ?? [];
  assert.ok(jsonCalls.length >= 3);
  assert.equal(withHeaders.length, jsonCalls.length);
});

test("any failed read → 503 (never a guessed state); a non-lawyer account → applies false", () => {
  assert.match(ROUTE, /if \(!facts\)[\s\S]{0,120}status: 503/);
  assert.match(ROUTE, /if \(!reply\)[\s\S]{0,120}status: 503/);
  assert.match(ROUTE, /catch[\s\S]{0,160}status: 503/);
  assert.match(SERVER, /if \(userType !== "lawyer"\) return \{ applies: false \}/);
  // review: a FAILED stage read (readLawsOfferSetting → undefined) is a failed read, not `legacy`
  assert.match(SERVER, /readLawsOfferSetting\(admin\)/);
  assert.match(SERVER, /setting === undefined/);
  assert.match(SERVER, /lawsOfferStageFromSetting\(setting, now\)/);
});

test("it writes nothing: no insert / update / upsert / delete, no rpc of its own", () => {
  for (const [name, src] of [["route", ROUTE], ["server", SERVER]] as const) {
    assert.doesNotMatch(src, /\.(insert|update|upsert|delete)\s*\(/, name);
    assert.doesNotMatch(src, /\.rpc\s*\(/, name);
    assert.doesNotMatch(src, /method:\s*["'](POST|PUT|PATCH|DELETE)/, name);
  }
  assert.doesNotMatch(ROUTE, /export async function (POST|PUT|PATCH|DELETE)/);
});

test("the one function it calls through readLawsOfferGate, laws_offer_paid_check, is STABLE and only reads", () => {
  const sql = read("../supabase/migrations/20261229_10_l28_laws_offer_stages.sql");
  const start = sql.indexOf("create or replace function public.laws_offer_paid_check(p_user uuid)");
  assert.ok(start > 0);
  const end = sql.indexOf("\n$$;", start);
  const fn = sql.slice(start, end).toLowerCase();
  assert.match(fn, /\n\s*stable\n/);
  assert.doesNotMatch(fn, /\b(insert into|update public\.|delete from|perform public\.)/);
  // no other migration (re)defines it: this file is its only definition
  const dir = join(SRC, "..", "supabase", "migrations");
  const defining = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .filter((f) => /function public\.laws_offer_paid_check\b/i.test(readFileSync(join(dir, f), "utf8")));
  assert.deepEqual(defining, ["20261229_10_l28_laws_offer_stages.sql"]);
});

test("the facts are the session's own: every table read is filtered to the user id", () => {
  for (const table of ["profiles", "laws_offer_claims", "library_trial_coupon_redemptions", "library_access_grants", "founder_seats"]) {
    const re = new RegExp(`from\\("${table}"\\)[^;]*\\.eq\\("(user_id|id)", userId\\)`);
    assert.match(SERVER, re, table);
  }
  assert.match(SERVER, /import "server-only"/);
  // one clock: the route's `now`, passed down
  assert.match(ROUTE, /const now = new Date\(\);/);
  assert.match(ROUTE, /readLadderFacts\(await createServiceClient\(\), auth\.user\.id, now\)/);
  assert.doesNotMatch(SERVER, /new Date\(\s*\)|Date\.now\(/);
});
