/**
 * A-03 (display half): a walk-in consultation shows the client typed into the
 * booking on the list and on the detail card — never the lawyer's own name,
 * email or phone (the requester's profile is the lawyer's).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { walkInClientFields, walkInRows, withWalkInClients } from "./_walkInClient.ts";

const HERE = import.meta.dirname;
const read = (p: string) => readFileSync(join(HERE, p), "utf8");

test("the typed client comes from the booking only", () => {
  assert.deepEqual(walkInClientFields({ name: " سارة ", phone: "0550000000", email: "s@x.sa", role: "individual" }), {
    clientName: "سارة", clientEmail: "s@x.sa", clientPhone: "0550000000",
  });
  // Missing fields stay empty: never filled from the lawyer's profile.
  assert.deepEqual(walkInClientFields({ name: "خالد" }), { clientName: "خالد", clientEmail: null, clientPhone: null });
  assert.deepEqual(walkInClientFields(null), { clientName: "عميل نظامي", clientEmail: null, clientPhone: null });
  assert.deepEqual(walkInClientFields({ name: "  " }), { clientName: "عميل نظامي", clientEmail: null, clientPhone: null });
});

test("only rows booked by their own lawyer are walk-ins", () => {
  const rows = [
    { id: "a", requester_user_id: "L", lawyer_user_id: "L" },
    { id: "b", requester_user_id: "C", lawyer_user_id: "L" },
    { id: "c", requester_user_id: null, lawyer_user_id: "L" },
  ];
  assert.deepEqual(walkInRows(rows).map((r) => r.id), ["a"]);
});

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      calls.push(table);
      return { select: () => ({ in: async () => result }) };
    },
  };
  return { client: client as never, calls };
}

const row = (id: string, requester: string | null, lawyer: string | null, requestId = `r-${id}`) => ({
  id, request_id: requestId, requester_user_id: requester, lawyer_user_id: lawyer,
}) as never;

test("walk-ins take the booking's client over the hydrated profile; others are left alone", async () => {
  const extras = new Map([
    ["a", { clientName: "المحامي نفسه", clientEmail: "lawyer@x.sa", clientPhone: "0500000000", title: "استشارة" }],
    ["b", { clientName: "عميل حقيقي", clientEmail: "c@x.sa", clientPhone: null }],
  ]);
  const { client } = fakeSupabase({ data: [{ id: "r-a", requester: { name: "سارة" } }], error: null });
  await withWalkInClients(client, [row("a", "L", "L"), row("b", "C", "L")], extras);
  assert.deepEqual(extras.get("a"), { clientName: "سارة", clientEmail: null, clientPhone: null, title: "استشارة" });
  assert.equal(extras.get("b")?.clientName, "عميل حقيقي");
});

test("a failed booking read fails closed: generic name, no contact", async () => {
  const extras = new Map([["a", { clientName: "المحامي نفسه", clientEmail: "lawyer@x.sa", clientPhone: "0500000000" }]]);
  const { client } = fakeSupabase({ data: null, error: { message: "boom", code: "57014" } });
  const origError = console.error;
  console.error = () => {};
  try {
    await withWalkInClients(client, [row("a", "L", "L")], extras);
  } finally {
    console.error = origError;
  }
  assert.deepEqual(extras.get("a"), { clientName: "عميل نظامي", clientEmail: null, clientPhone: null });
});

test("no walk-in on the page: no extra read", async () => {
  const { client, calls } = fakeSupabase({ data: [], error: null });
  await withWalkInClients(client, [row("b", "C", "L")], new Map());
  assert.equal(calls.length, 0);
});

test("every consultation DTO the lawyer routes return passes through withWalkInClients", () => {
  const sites: Array<[string, number]> = [
    ["route.ts", 1],
    ["[id]/route.ts", 2],
    ["[id]/opinion/route.ts", 1],
    ["[id]/convert/route.ts", 1],
  ];
  for (const [p, n] of sites) {
    const src = read(p);
    const wrapped = src.match(/await withWalkInClients\(supabase, \[?\w+\]?, await hydrateConsultations\(supabase, \[?\w+\]?\)\)/g) ?? [];
    assert.equal(wrapped.length, n, `${p}: ${n} wrapped hydration(s)`);
  }
});
