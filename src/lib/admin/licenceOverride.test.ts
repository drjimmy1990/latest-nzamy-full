import assert from "node:assert/strict";
import test from "node:test";
import { finishLicenceOverride, type ApprovalSteps } from "./licenceOverride.ts";

function fixture(calls: string[]): ApprovalSteps {
  return {
    async founder() {
      calls.push("founder");
      return { outcome: "activated" };
    },
    async plans() {
      calls.push("plans");
      return { activated: ["p1"], review: [] };
    },
    async pending() {
      calls.push("pending");
      return false;
    },
    refresh() {
      calls.push("refresh");
    },
    async notify() {
      calls.push("notify");
    },
  };
}

test("manual licence approval settles founder then paid plans once, refreshes and notifies", async () => {
  const calls: string[] = [];
  const result = await finishLicenceOverride(fixture(calls));
  assert.deepEqual(calls, ["founder", "plans", "pending", "refresh", "notify"]);
  assert.doesNotMatch(result, /يلزم مراجعة/);
});
test("no prior purchase requires no payment intervention", async () => {
  const steps = fixture([]);
  steps.founder = async () => ({ outcome: "none" });
  steps.plans = async () => ({ activated: [], review: [] });
  assert.doesNotMatch(await finishLicenceOverride(steps), /يلزم مراجعة/);
});
test("failed founder settlement does not skip the plan or notify step", async () => {
  const calls: string[] = [];
  const steps = fixture(calls);
  steps.founder = async () => {
    throw Error("offline");
  };
  assert.match(await finishLicenceOverride(steps), /عضوية المؤسس/);
  assert.deepEqual(calls, ["plans", "pending", "refresh", "notify"]);
});
test("review flag and founder failure are shown together after approval", async () => {
  const steps = fixture([]);
  steps.founder = async () => ({ outcome: "failed" });
  steps.plans = async () => ({ activated: ["one"], review: ["other"] });
  const message = await finishLicenceOverride(steps);
  assert.match(message, /تم اعتماد الرخصة/);
  assert.match(message, /عضوية المؤسس/);
  assert.match(message, /الباقات والمدفوعات/);
});
test("remaining paid hold or unreadable state requires attention", async () => {
  for (const pending of [
    async () => true,
    async () => {
      throw Error("offline");
    },
  ]) {
    assert.match(await finishLicenceOverride({ ...fixture([]), pending }), /الباقات والمدفوعات/);
  }
});
test("a notice failure does not report the committed approval as rejected", async () => {
  const steps = fixture([]);
  steps.notify = async () => {
    throw Error("offline");
  };
  const message = await finishLicenceOverride(steps);
  assert.match(message, /تم اعتماد الرخصة/);
  assert.match(message, /إشعار المحامي/);
  assert.doesNotMatch(message, /الباقات والمدفوعات/);
});
