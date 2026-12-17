import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeSeatPlanRefs, parseSeatPlanRefs, SEAT_PLAN_REFS } from "./librarySeatAccess.ts";
import { clampLibraryAccessDecision, libraryAccessDecision } from "./accountAccess.ts";
import { fullLibraryAccess } from "../libraryAccessDecision.ts";
import { libraryPointsGateDecision } from "./pointsGate.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Release 30, track B (owner v9, 16 Dec 2026, OWN16-08 / OWN16-15): a named library
// seat is ONE MORE way in. Every answer the gate gave before stays the same.

test("seat refs: only the three passes a seat can stand for, once each", () => {
  assert.deepEqual([...SEAT_PLAN_REFS], ["lib-q1", "lib-q2", "lib-annual"]);
  assert.deepEqual(parseSeatPlanRefs(["lib-annual", "lib-q1", "lib-annual"]), ["lib-annual", "lib-q1"]);
  assert.deepEqual(parseSeatPlanRefs(["lib-admin", "lib-founder", 7, null, "lib-trial"]), []);
  for (const odd of [null, undefined, "lib-q1", {}, 3]) assert.deepEqual(parseSeatPlanRefs(odd), []);
});

test("seat refs: merged with the grants; a failed grant read stays failed unless a seat answers", () => {
  assert.deepEqual(mergeSeatPlanRefs(["lib-q2"], []), ["lib-q2"]);
  assert.deepEqual(mergeSeatPlanRefs([], ["lib-annual"]), ["lib-annual"]);
  assert.deepEqual(mergeSeatPlanRefs(["lib-annual"], ["lib-annual", "lib-q1"]), ["lib-annual", "lib-q1"]);
  assert.equal(mergeSeatPlanRefs(null, []), null);
  assert.equal(mergeSeatPlanRefs(null, null), null);
  assert.deepEqual(mergeSeatPlanRefs(null, ["lib-q1"]), ["lib-q1"]);
  // a failed seat read is "no seat": the grants answer alone
  assert.deepEqual(mergeSeatPlanRefs(["lib-trial"], null), ["lib-trial"]);
  assert.deepEqual(mergeSeatPlanRefs([], null), []);
});

// The five cases the brief names, before and after the seat (no seat = []).
const full = (refs: string[] | null) => fullLibraryAccess({ isAdmin: false, hasLibraryGrant: (refs ?? []).length > 0 });

test("gate 1: a lawyer with a pass — open by type, full text by his grant, unchanged by the seat code", () => {
  const type = libraryAccessDecision({ userType: "lawyer", practiceKind: "advocate", map: null, override: null });
  assert.deepEqual(clampLibraryAccessDecision(type), { allowed: true, accountKey: "lawyer", via: "type" });
  assert.equal(full(mergeSeatPlanRefs(["lib-annual"], [])), true);
  assert.equal(full(mergeSeatPlanRefs(["lib-annual"], null)), true);
});

test("gate 2: a lawyer without a pass — open by type, no full text, unless a named seat holds him", () => {
  const type = libraryAccessDecision({ userType: "lawyer", practiceKind: null, map: null, override: null });
  assert.equal(clampLibraryAccessDecision(type).allowed, true);
  assert.equal(full(mergeSeatPlanRefs([], [])), false);
  assert.equal(full(mergeSeatPlanRefs([], null)), false);
  assert.equal(full(mergeSeatPlanRefs([], ["lib-q1"])), true);
});

test("gate 3: a firm owner with an old pass keeps it; the firm account never holds a seat (database rule)", () => {
  const type = libraryAccessDecision({ userType: "firm", practiceKind: null, map: null, override: null });
  assert.deepEqual(clampLibraryAccessDecision(type), { allowed: true, accountKey: "firm", via: "type" });
  assert.equal(full(mergeSeatPlanRefs(["lib-q2"], [])), true);
  const sql = read("../../../supabase/migrations/20270119_60_library_named_seats.sql");
  assert.match(sql, /if v_type is null or v_type not in \('lawyer', 'individual'\) then return false; end if;/);
});

test("gate 4: trial and invitation grants answer as before (the founder-invite trial stays outside the gate)", () => {
  const refs = mergeSeatPlanRefs(["lib-trial"], []);
  assert.deepEqual(refs, ["lib-trial"]);
  assert.equal(full(refs), true);
  const trial = libraryPointsGateDecision({ isAdmin: false, planRefs: refs ?? [], balance: 0, minPoints: 50, founderInviteTrial: true });
  const before = libraryPointsGateDecision({ isAdmin: false, planRefs: ["lib-trial"], balance: 0, minPoints: 50, founderInviteTrial: true });
  assert.deepEqual(trial, before);
  // a seat is gated exactly like the pass it stands for
  assert.deepEqual(
    libraryPointsGateDecision({ isAdmin: false, planRefs: mergeSeatPlanRefs([], ["lib-annual"]) ?? [], balance: 0, minPoints: 50, founderInviteTrial: false }),
    libraryPointsGateDecision({ isAdmin: false, planRefs: ["lib-annual"], balance: 0, minPoints: 50, founderInviteTrial: false }),
  );
});

test("gate 5: locked account types stay locked; only the database's seat answer opens the named holder", () => {
  const company = libraryAccessDecision({ userType: "corporate", practiceKind: null, map: null, override: null });
  assert.deepEqual(company, { allowed: false, accountKey: "business", via: "type" });
  const person = libraryAccessDecision({ userType: "individual", practiceKind: null, map: { individual: true }, override: true });
  assert.equal(person.allowed, false);
  // v3 clamp unchanged for a switch or an exception…
  assert.deepEqual(clampLibraryAccessDecision({ allowed: true, accountKey: "individual", via: "override" }),
    { allowed: false, accountKey: "individual", via: "type" });
  assert.deepEqual(clampLibraryAccessDecision({ allowed: true, accountKey: "individual", via: "type" }),
    { allowed: false, accountKey: "individual", via: "type" });
  // …and a named seat in a verified legal department is the one way in (owner v9, OWN16-15)
  const seat = { allowed: true, accountKey: "individual" as const, via: "seat" as const };
  assert.equal(clampLibraryAccessDecision(seat), seat);
  const companySeat = { allowed: true, accountKey: "business" as const, via: "seat" as const };
  assert.equal(clampLibraryAccessDecision(companySeat), companySeat);
});

test("wiring: the server readers add the seat and read it from the database only", () => {
  const server = read("./accountAccessServer.ts");
  assert.match(server, /row\.via === "seat"/);
  assert.match(server, /return clampLibraryAccessDecision\(\{ allowed: row\.allowed, accountKey: key, via \}\);/);
  const grants = read("../libraryAccessServer.ts");
  assert.match(grants, /rpc\('library_seat_plan_refs', \{ p_user: userId \}\)/);
  assert.match(grants, /return mergeSeatPlanRefs\(grantRefs, seatRefs\);/);
  assert.match(grants, /if \(seatRefs && seatRefs\.length > 0\) return true;/);
});
