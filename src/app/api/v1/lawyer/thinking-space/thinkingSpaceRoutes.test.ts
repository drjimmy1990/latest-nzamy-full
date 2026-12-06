/**
 * thinkingSpaceRoutes.test.ts — ENH-15 «مساحة التفكير الحر» API.
 *
 * The owner reads and writes his own space through his RLS client (owner-only
 * RLS, 20261227_10). A colleague reads a SHARED space only through the two
 * `shared` routes: the service client reads the raw row, but which cases he
 * may see is asked of HIS OWN client, and redactSpace(…, "member") removes the
 * rest before anything leaves the server.
 *
 * Controls (noted): in shared/[ownerId]/route.ts, build the readable set with
 * `readCaseTitles(service, …)` → "readable cases come from the caller's own
 * client" goes red; pass "owner" to redactSpace → "member" pin goes red.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/lawyer/thinking-space/thinkingSpaceRoutes.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ownersStillInFirm, resolveOwnFirm, sharedNow } from "./_firm.ts";

const dir = import.meta.dirname;
const src = (rel: string) => {
  const p = join(dir, rel);
  return existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "";
};
const own = src("route.ts");
const list = src("shared/route.ts");
const one = src("shared/[ownerId]/route.ts");

/** The body of `export async function NAME(` up to the next top-level export. */
function handler(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  if (start < 0) return "";
  const next = source.indexOf("\nexport ", start + 1);
  return source.slice(start, next < 0 ? undefined : next);
}

// ── a fake Supabase client: each table answers from fixed rows ─────────────────
type Row = Record<string, unknown>;
function fakeClient(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const b = {
        select: () => b,
        eq: (col: string, v: unknown) => { rows = rows.filter((r) => r[col] === v); return b; },
        in: (col: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[col])); return b; },
        order: () => b,
        limit: (n: number) => { rows = rows.slice(0, n); return b; },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (ok: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
      };
      return b;
    },
  };
}

test("resolveOwnFirm: the firm he owns first, else his active membership, else none", async () => {
  const owner = fakeClient({
    firm_profiles: [{ id: "F", owner_user_id: "u1" }],
    firm_members: [{ firm_id: "G", user_id: "u1", role: "lawyer", status: "active" }],
  });
  assert.deepEqual(await resolveOwnFirm(owner as never, "u1"), { firmId: "F", role: null, isOwner: true });

  const member = fakeClient({
    firm_profiles: [],
    firm_members: [
      { firm_id: "F", user_id: "u2", role: "partner", status: "removed" },
      { firm_id: "G", user_id: "u2", role: "senior_lawyer", status: "active" },
    ],
  });
  assert.deepEqual(await resolveOwnFirm(member as never, "u2"), { firmId: "G", role: "senior_lawyer", isOwner: false });

  const solo = fakeClient({ firm_profiles: [], firm_members: [{ firm_id: "F", user_id: "u3", role: "lawyer", status: "suspended" }] });
  assert.equal(await resolveOwnFirm(solo as never, "u3"), null);
});

test("ownersStillInFirm: the firm's owner and its active members only", async () => {
  const service = fakeClient({
    firm_profiles: [{ id: "F", owner_user_id: "o" }],
    firm_members: [
      { firm_id: "F", user_id: "a", status: "active" },
      { firm_id: "F", user_id: "r", status: "removed" },
      { firm_id: "G", user_id: "x", status: "active" },
    ],
  });
  const still = await ownersStillInFirm(service as never, "F", ["o", "a", "r", "x"]);
  assert.deepEqual([...(still ?? [])].sort(), ["a", "o"]);
});

test("the service client is imported by the two `shared` routes only", () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f) && !f.endsWith(".test.ts")) files.push(p);
    }
  };
  walk(dir);
  const users = files.filter((f) => /createServiceClient/.test(readFileSync(f, "utf8"))).map((f) => relative(dir, f).replace(/\\/g, "/")).sort();
  assert.deepEqual(users, ["shared/[ownerId]/route.ts", "shared/route.ts"]);
  assert.doesNotMatch(own, /createServiceClient|createAdminClient/);
});

test("a colleague's view: readable cases come from the caller's own client, and the space is redacted as a member", () => {
  const get = handler(one, "GET");
  assert.ok(get.length > 0, "shared/[ownerId] GET exists");
  assert.match(get, /readCaseTitles\(supabase, /);
  assert.doesNotMatch(get, /readCaseTitles\(service/);
  assert.match(get, /redactSpace\([\s\S]{0,80}?,\s*"member"\)/);
  assert.doesNotMatch(get, /"owner"/);
  assert.match(get, /canReadSharedSpaces\(/);
  assert.match(get, /ownersStillInFirm\(/, "a space whose owner left the firm is not shown");
  assert.match(one, /const NOT_SHARED = \{ error: "المساحة غير موجودة أو لم تُشارك معك\." \}/);
  assert.match(get, /return NextResponse\.json\(NOT_SHARED, \{ status: 404 \}\)/, "anyone else gets the not-found answer");
  // the raw row never leaves: the response is built from the redacted value
  assert.doesNotMatch(get, /NextResponse\.json\(\{\s*data:\s*row\b/);
});

test("the shared list: empty for a role that does not read the firm's cases; never the caller's own space", () => {
  const get = handler(list, "GET");
  assert.match(get, /canReadSharedSpaces\(/);
  assert.match(get, /\.eq\("shared_with_firm", true\)/);
  assert.match(get, /\.neq\("owner_user_id", /);
  assert.match(get, /ownersStillInFirm\(/);
});

test("PUT checks the space before any database write, and keeps the version check", () => {
  const put = handler(own, "PUT");
  const check = put.indexOf("checkThinkingSpace(");
  const write = put.indexOf('.from("thinking_spaces")');
  assert.ok(check > 0 && write > 0 && check < write, "checkThinkingSpace runs before the table is touched");
  assert.match(put, /if \(!checked\.ok\) return NextResponse\.json\(\{ error: checked\.error \}, \{ status: 400 \}\)/);
  assert.match(put, /code: "space_conflict"/);
  assert.match(put, /status: 409/);
  assert.match(put, /if \(error\.code === "23514"\) return NextResponse\.json\(TOO_BIG, \{ status: 400 \}\)/);
  assert.match(own, /const TOO_BIG = \{ error: "امتلأت المساحة: اختصر نصوص بعض البطاقات أو احذف بعضها ثم تُحفظ\.", code: "space_too_big" \}/);
  assert.match(put, /officePlanRefusal\(/);
});

test("PATCH: sharing needs a firm (403 without one); unsharing never does", () => {
  const patch = handler(own, "PATCH");
  assert.match(patch, /if \(!firm\) return NextResponse\.json\(\{ error: NO_FIRM \}, \{ status: 403 \}\)/);
  assert.match(own, /const NO_FIRM = "المشاركة متاحة لحسابات مكاتب المحاماة فقط\.";/);
  const share = patch.indexOf("if (!firm)");
  const wantsShare = patch.indexOf("if (sharedWithFirm)");
  assert.ok(wantsShare > 0 && share > wantsShare, "the firm is required only on the sharing branch");
  assert.match(patch, /updatedAt/, "PATCH returns the new version, so the next save is not a false conflict");
});

test("the owner's switch shows the share as it is NOW: shared, with the firm he is in today (CP2)", () => {
  const F = { firmId: "F", role: "lawyer", isOwner: false };
  assert.equal(sharedNow({ shared_with_firm: true, firm_id: "F" }, F), true);
  assert.equal(sharedNow({ shared_with_firm: true, firm_id: "F" }, { ...F, firmId: "K" }), false, "shared with a firm he has left, now in another");
  assert.equal(sharedNow({ shared_with_firm: true, firm_id: "F" }, null), false, "no firm today");
  assert.equal(sharedNow({ shared_with_firm: false, firm_id: "F" }, F), false);
  assert.equal(sharedNow({ shared_with_firm: true, firm_id: null }, F), false);
  const get = handler(own, "GET");
  assert.match(get, /\.select\("cards, links, updated_at, shared_with_firm, firm_id"\)/);
  assert.match(get, /sharedWithFirm: sharedNow\(row, firm\)/);
});

test("no source outside this folder reads the table (the service client reads it only in shared/) — CP2 ruling", () => {
  const root = join(dir, "..", "..", "..", "..", "..");
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && readFileSync(p, "utf8").includes('from("thinking_spaces")')) hits.push(relative(root, p).split("\\").join("/"));
    }
  };
  walk(root);
  assert.ok(hits.length > 0, "the walk found the routes");
  for (const h of hits) assert.match(h, /^app\/api\/v1\/lawyer\/thinking-space\//, h);
});

test("GET (owner) reads with his own client and lists the cases he can no longer open", () => {
  const get = handler(own, "GET");
  assert.match(get, /redactSpace\([\s\S]{0,80}?,\s*"owner"\)/);
  assert.match(get, /readCaseTitles\(supabase, /);
  assert.match(get, /canShare/);
});
