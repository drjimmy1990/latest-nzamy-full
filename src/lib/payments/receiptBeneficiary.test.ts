import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BENEFICIARY_COLUMNS, readBeneficiaryWith, readOrderBeneficiaryWith } from "./receiptBeneficiary.ts";

type Reply = { data: unknown; error: { code: string } | null } | Error;
/** A fake client: records each read, answers from `replies` by table. */
function fake(replies: Record<string, Reply>) {
  const reads: Array<{ table: string; columns: string; eq: [string, unknown] }> = [];
  const client = {
    from(table: string) {
      const read = { table, columns: "", eq: ["", null] as [string, unknown] };
      const q = {
        select(columns: string) { read.columns = columns; return q; },
        eq(col: string, value: unknown) { read.eq = [col, value]; return q; },
        async maybeSingle() {
          reads.push(read);
          const r = replies[table];
          if (r instanceof Error) throw r;
          return r ?? { data: null, error: null };
        },
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, reads };
}

test("beneficiary: the profiles row's name, type and contact — trimmed, blanks as null", async () => {
  const { client, reads } = fake({ profiles: { data: { display_name: "  أ. سامي الاختبار ", user_type: "lawyer", phone: "", email: "sami@example.test" }, error: null } });
  assert.deepEqual(await readBeneficiaryWith(client, "u1"), { name: "أ. سامي الاختبار", userType: "lawyer", phone: null, email: "sami@example.test" });
  assert.deepEqual(reads, [{ table: "profiles", columns: BENEFICIARY_COLUMNS, eq: ["id", "u1"] }]);
});

test("beneficiary: no id, an error, no row or a throw — null, never a refused document", async () => {
  assert.equal(await readBeneficiaryWith(fake({}).client, ""), null);
  assert.equal(await readBeneficiaryWith(fake({}).client, null), null);
  assert.equal(await readBeneficiaryWith(fake({ profiles: { data: null, error: { code: "42501" } } }).client, "u1"), null);
  assert.equal(await readBeneficiaryWith(fake({ profiles: { data: null, error: null } }).client, "u1"), null);
  assert.equal(await readBeneficiaryWith(fake({ profiles: new Error("network") }).client, "u1"), null);
});

test("staff: the order's buyer, then his profile; a missing order or user id is null", async () => {
  const ok = fake({ payment_orders: { data: { user_id: "u9" }, error: null }, profiles: { data: { display_name: "عميل تجريبي", user_type: "individual" }, error: null } });
  assert.deepEqual(await readOrderBeneficiaryWith(ok.client, "o1"), { name: "عميل تجريبي", userType: "individual", phone: null, email: null });
  assert.deepEqual(ok.reads.map(r => [r.table, r.columns, r.eq]), [["payment_orders", "user_id", ["id", "o1"]], ["profiles", BENEFICIARY_COLUMNS, ["id", "u9"]]]);
  assert.equal(await readOrderBeneficiaryWith(fake({ payment_orders: { data: null, error: null } }).client, "o1"), null);
  assert.equal(await readOrderBeneficiaryWith(fake({ payment_orders: { data: { user_id: null }, error: null } }).client, "o1"), null);
  assert.equal(await readOrderBeneficiaryWith(fake({ payment_orders: new Error("down") }).client, "o1"), null);
});
