/**
 * toolStatusClient.test.ts — what a screen makes of GET /api/v1/ai/tool-status.
 * R31 and S3-07: only a 200 that says usable counts. Everything else is "not usable",
 * so a screen shows no price and no form on any doubt.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/toolStatusClient.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readToolUsable, toolStatusUrl } from "./toolStatusClient.ts";

const reply = (status: number, body: unknown) => async () =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("a 200 that says usable is the only yes", async () => {
  assert.equal(await readToolUsable("contract-review", reply(200, { usable: true })), true);
});

test("every other answer is no: refused, frozen, signed out, limited, broken, or a yes in another shape", async () => {
  const no: Array<[string, () => Promise<Response>]> = [
    ["usable false", reply(200, { usable: false })],
    ["401 signed out", reply(401, { error: "x" })],
    ["403 frozen, even saying usable", reply(403, { usable: true })],
    ["400 unknown tool", reply(400, { code: "unknown_tool" })],
    ["429", reply(429, { usable: true })],
    ["500", reply(500, { usable: true })],
    ["a 201 is not the route's answer", reply(201, { usable: true })],
    ["not JSON", reply(200, "<html>")],
    ["a truthy non-boolean", reply(200, { usable: "true" })],
    ["a number", reply(200, { usable: 1 })],
    ["no field", reply(200, {})],
    ["null body", reply(200, "null")],
    ["a network error", async () => { throw new TypeError("failed to fetch"); }],
  ];
  for (const [name, f] of no) assert.equal(await readToolUsable("contract-review", f as never, async () => {}), false, name);
});

test("it asks the real route, for that tool, and the browser may not cache the answer", async () => {
  assert.equal(toolStatusUrl("contract-review"), "/api/v1/ai/tool-status?tool=contract-review");
  const seen: Array<[string, RequestInit | undefined]> = [];
  await readToolUsable("contract-negotiator", (async (url: string, init?: RequestInit) => {
    seen.push([url, init]);
    return new Response("{}", { status: 200 });
  }) as never);
  assert.equal(seen[0][0], "/api/v1/ai/tool-status?tool=contract-negotiator");
  assert.equal(seen[0][1]?.cache, "no-store");
});

test("the hook starts unknown, and leaves a late answer out after unmount", () => {
  const hook = readFileSync(join(process.cwd(), "src/hooks/useToolUsable.ts"), "utf8");
  assert.match(hook, /useState<boolean \| null>\(null\)/);
  assert.match(hook, /readToolUsable\(tool\)/);
  assert.match(hook, /live = false/);
});

test("a limit is not a no: one wait for Retry-After, one more ask, and the second answer decides", async () => {
  const replies = [new Response("{}", { status: 429, headers: { "Retry-After": "7" } }), new Response(JSON.stringify({ usable: true }), { status: 200 })];
  const waits: number[] = [];
  let asked = 0;
  const yes = await readToolUsable("quick-answer", (async () => { asked += 1; return replies.shift()!; }) as never, async (ms) => { waits.push(ms); });
  assert.equal(yes, true);
  assert.equal(asked, 2);
  assert.deepEqual(waits, [7000]);
});

test("a second limit stays closed (no price on a doubt), and only one retry is ever made", async () => {
  let asked = 0;
  const waits: number[] = [];
  const answer = await readToolUsable("quick-answer", (async () => { asked += 1; return new Response(JSON.stringify({ usable: true }), { status: 429 }); }) as never, async (ms) => { waits.push(ms); });
  assert.equal(answer, false);
  assert.equal(asked, 2);
  assert.equal(waits.length, 1);
});

test("Retry-After is capped at the bucket's minute; nonsense waits a second; other refusals are not retried", async () => {
  const waitFor = async (retryAfter: string) => {
    const waits: number[] = [];
    await readToolUsable("quick-answer", (async () => new Response("{}", { status: 429, headers: { "Retry-After": retryAfter } })) as never, async (ms) => { waits.push(ms); });
    return waits[0];
  };
  assert.equal(await waitFor("86400"), 60_000);
  assert.equal(await waitFor("soon"), 1000);
  let asked = 0;
  await readToolUsable("quick-answer", (async () => { asked += 1; return new Response("{}", { status: 503 }); }) as never, async () => { throw new Error("no wait"); });
  assert.equal(asked, 1);
});

// ── owner س٢١٤ (batch l16) ──────────────────────────────────────────────────────

test("س٢١٤: the licence reason comes through with a same-site link only; everything else stays a plain no", async () => {
  const { readToolStatus } = await import("./toolStatusClient.ts");
  assert.deepEqual(await readToolStatus("legal-drafter", reply(200, { usable: false, reason: "licence", verifyHref: "/register/provider/verify" })), {
    usable: false,
    licence: { verifyHref: "/register/provider/verify" },
  });
  assert.deepEqual(await readToolStatus("legal-drafter", reply(200, { usable: false, reason: "licence", verifyHref: null })), {
    usable: false,
    licence: { verifyHref: null },
  });
  for (const bad of ["https://evil.example/x", "//evil.example", "//evil", "javascript:alert(1)"]) {
    assert.deepEqual((await readToolStatus("legal-drafter", reply(200, { usable: false, reason: "licence", verifyHref: bad }))).licence, { verifyHref: null }, bad);
  }
  assert.deepEqual(await readToolStatus("legal-drafter", reply(403, { usable: false, reason: "licence" })), { usable: false, licence: null });
  assert.deepEqual(await readToolStatus("legal-drafter", reply(200, { usable: true, reason: "licence" })), { usable: true, licence: null });
  assert.equal(await readToolUsable("legal-drafter", reply(200, { usable: false, reason: "licence" })), false);
});

// ── owner 2026-12-08 note 1: the reason of a refusal, for /laws ─────────────────

test("note 1: readToolAccess passes the server's reason through; anything else is unavailable or signed out", async () => {
  const { readToolAccess } = await import("./toolStatusClient.ts");
  const noWait = async () => {};
  assert.deepEqual(await readToolAccess("library-assistant", reply(200, { usable: true }), noWait), { usable: true, reason: null, verifyHref: null });
  for (const reason of ["role", "consultant_blocked", "tool_off", "unavailable"]) {
    assert.deepEqual(await readToolAccess("library-assistant", reply(200, { usable: false, reason }), noWait), { usable: false, reason, verifyHref: null }, reason);
  }
  assert.deepEqual(
    await readToolAccess("legal-drafter", reply(200, { usable: false, reason: "licence", verifyHref: "/register/provider/verify" }), noWait),
    { usable: false, reason: "licence", verifyHref: "/register/provider/verify" },
  );
  // a link off the site is dropped, the reason kept
  assert.deepEqual(
    await readToolAccess("legal-drafter", reply(200, { usable: false, reason: "licence", verifyHref: "//evil.example" }), noWait),
    { usable: false, reason: "licence", verifyHref: null },
  );
  // a verifyHref is only read with the licence reason
  assert.deepEqual(
    await readToolAccess("library-assistant", reply(200, { usable: false, reason: "role", verifyHref: "/register/provider/verify" }), noWait),
    { usable: false, reason: "role", verifyHref: null },
  );
  assert.deepEqual(await readToolAccess("library-assistant", reply(401, { error: "x" }), noWait), { usable: false, reason: "signed_out", verifyHref: null });
  const unavailable: Array<[string, () => Promise<Response>]> = [
    ["no reason", reply(200, { usable: false })],
    ["an unknown reason", reply(200, { usable: false, reason: "maybe" })],
    ["403 frozen", reply(403, { usable: true })],
    ["429 twice", reply(429, {})],
    ["500", reply(500, {})],
    ["not JSON", reply(200, "<html>")],
    ["a network error", async () => { throw new TypeError("failed to fetch"); }],
  ];
  for (const [name, f] of unavailable) {
    assert.deepEqual(await readToolAccess("library-assistant", f as never, noWait), { usable: false, reason: "unavailable", verifyHref: null }, name);
  }
});

test("note 1: readToolUsable / readToolStatus answer exactly as before (the other screens are untouched)", async () => {
  const { readToolStatus } = await import("./toolStatusClient.ts");
  assert.deepEqual(await readToolStatus("library-assistant", reply(200, { usable: false, reason: "tool_off" })), { usable: false, licence: null });
  assert.equal(await readToolUsable("library-assistant", reply(200, { usable: false, reason: "role" })), false);
});

// ── 2026-12-13: the free office's reason ─────────────────────────────────────

test("2026-12-13: the office reason comes through with the prices link (a foreign link falls back to it)", async () => {
  const { readToolStatus, readToolAccess } = await import("./toolStatusClient.ts");
  assert.deepEqual(await readToolStatus("case-brief", reply(200, { usable: false, reason: "office_plan", linkHref: "/pricing" })), {
    usable: false,
    licence: null,
    officePlan: { linkHref: "/pricing" },
  });
  assert.deepEqual((await readToolStatus("case-brief", reply(200, { usable: false, reason: "office_plan", linkHref: "https://evil.example" }))).officePlan, {
    linkHref: "/pricing",
  });
  assert.deepEqual(await readToolStatus("case-brief", reply(403, { usable: false, reason: "office_plan" })), { usable: false, licence: null });
  const noWait = async () => {};
  assert.deepEqual(await readToolAccess("brief-check", reply(200, { usable: false, reason: "office_plan", linkHref: "/pricing" }), noWait), {
    usable: false,
    reason: "office_plan",
    verifyHref: null,
  });
});
