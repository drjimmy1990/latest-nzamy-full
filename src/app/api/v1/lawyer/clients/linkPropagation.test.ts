/**
 * Linking a card to an account fills the card on that client's cases. Owner
 * v10 (19 Dec 2026), R30 Q17: only on the cases of the card's own space — a
 * private card on an office case is one the office cannot read, and an expense
 * naming both is refused for everybody.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { propagateLink } from "./_link.ts";

/** Records the filters of each update, table by table. */
function recorder() {
  const seen: Record<string, string[]> = {};
  const db = {
    from(table: string) {
      const log: string[] = (seen[table] = []);
      const q: Record<string, unknown> = {};
      for (const m of ["update", "eq", "is", "or"]) {
        q[m] = (...a: unknown[]) => { if (m !== "update") log.push(`${m}:${a.join("=")}`); return q; };
      }
      q.select = () => Promise.resolve({ data: [{ id: "r" }], error: null });
      return q;
    },
  };
  return { seen, db: db as never };
}
const spaceOf = (filters: string[]) => filters.filter((f) => f.includes("firm_id"));

test("a card is put on the cases and consultations of its own space only", async () => {
  for (const [card, userType, want] of [
    [{ id: "c", firm_id: null }, "lawyer", ["is:firm_id="]],
    [{ id: "c", firm_id: "F" }, "lawyer", ["eq:firm_id=F"]],
    // the firm account's own cases on the platform carry no firm, and they are the office's
    [{ id: "c", firm_id: "F" }, "firm", ["or:firm_id.eq.F,firm_id.is.null"]],
    [{ id: "c", firm_id: null }, "firm", ["is:firm_id="]],
  ] as const) {
    const { seen, db } = recorder();
    const counts = await propagateLink(db, card, "client", userType);
    for (const t of ["service_requests", "consultations"]) {
      assert.deepEqual(spaceOf(seen[t]), [...want], `${t} ${card.firm_id} ${userType}`);
      assert.ok(seen[t].includes("eq:requester_user_id=client") && seen[t].includes("is:lawyer_client_id="), t);
    }
    // a contract already names the card
    assert.deepEqual(seen.contracts, ["eq:lawyer_client_id=c", "is:client_user_id="]);
    assert.deepEqual(counts, { contracts: 1, serviceRequests: 1, consultations: 1 });
  }
});
