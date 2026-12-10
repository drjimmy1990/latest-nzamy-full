/**
 * Profile audit 2026-12-10, Wave 3 (3d) — the lawyer's home and the smaller
 * lawyer pages: a failed read or write is said, never shown as empty.
 *   A-28  the consultant's home shows his pending invitations (join-office
 *         promises «ستظهر الدعوة هنا وفي لوحتك»).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("A-28: ConsultantHome renders the pending-invitations banner", () => {
  const src = read("app/dashboard/lawyer/_components/ConsultantHome.tsx");
  assert.match(src, /import PendingInvitationsBanner from "@\/components\/dashboard\/PendingInvitationsBanner";/);
  assert.match(src, /<PendingInvitationsBanner \/>/);
});
