import test from "node:test";
import assert from "node:assert/strict";
import { parseControl, readNewMember } from "./teamControl.ts";
const input = {
  reason: "تمت المراجعة مع صاحب الحساب",
  confirmed: true,
  op: "member",
  member: "rami",
  address: "rami@nezamy.sa",
  tasks: ["tickets"],
  version: null,
  enabled: true,
};
test("team controls accept only the confirmed identity and allowed tasks", () => {
  assert.ok(parseControl(input));
  for (const changes of [
    { member: "constructor" },
    { address: "other@nezamy.sa" },
    { enabled: "true" },
    { tasks: ["payments.refund"] },
    { tasks: ["resolve"] },
    { tasks: ["staff.manage"] },
    { tasks: ["__proto__"] },
    { reason: "  " },
    { confirmed: false },
    { version: "x" },
    { member: "ashraf", address: "ashraf@nezamy.sa", enabled: false },
  ])
    assert.equal(parseControl({ ...input, ...changes }), null);
});
test("override requires explicit action, evidence and reason; extra fields are discarded", () => {
  for (const op of ["phone", "restore_phone", "plan", "arrears", "license", "email"]) {
    const b = { ...input, op, value: "sample", role: "super_admin" };
    assert.deepEqual(parseControl(b)?.payload, { op, value: "sample" });
    assert.equal(parseControl({ ...b, confirmed: false }), null);
    assert.equal(parseControl({ ...b, reason: "قصير" }), null);
  }
  assert.equal(parseControl({ ...input, op: "constructor", value: "x" }), null);
});
test("every team member has exactly one official mailbox", () => {
  for (const member of ["ashraf", "rami", "fawzan", "bassam", "majed"]) {
    assert.ok(parseControl({ ...input, member, address: member + "@nezamy.sa" }));
    assert.equal(parseControl({ ...input, member, address: "other@nezamy.sa" }), null);
  }
});
test("prepare only a new official identity after checking mailbox ownership", () => {
  const b = { ...input, op: "prepare", mailboxVerified: true, password: "synthetic test input" };
  assert.equal(readNewMember(b)?.address, input.address);
  for (const changes of [
    { member: "majed" },
    { password: "short" },
    { mailboxVerified: false },
    { address: "rami@example.org" },
    { reason: "" },
    { member: "__proto__" },
  ])
    assert.equal(readNewMember({ ...b, ...changes }), null);
});
