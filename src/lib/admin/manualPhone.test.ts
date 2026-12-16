import assert from "node:assert/strict";
import test from "node:test";
import { readManualPhone } from "./manualPhone.ts";

const valid = { phone: "+966500000000", ownershipChecked: true, reason: "  تم التحقق باتصال مستقل  " };
test("manual phone confirmation requires explicit proof and a reason", () => {
  for (const patch of [{ ownershipChecked: false }, { ownershipChecked: "true" },
    { reason: "قصير" }, { reason: " ".repeat(20) }, { reason: "س".repeat(301) },
    { phone: "123" }, { phone: "+9665000000000" }, { phone: null }]) {
    assert.equal(readManualPhone({ ...valid, ...patch }), null);
  }
  assert.equal(readManualPhone(null), null);
});
test("manual phone confirmation preserves the exact stored format for the atomic comparison", () => {
  for (const phone of [valid.phone, "966500000000", "0500000000"]) {
    assert.deepEqual(readManualPhone({ ...valid, phone }), { phone, reason: valid.reason.trim() });
  }
});
