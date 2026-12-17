/**
 * consultationOfficeLocks.test.ts — owner v9 (16 Dec 2026), rules ح١ and ح٤.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/consultations/consultationOfficeLocks.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { convertLocked } from "./consultationOfficeLocks.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("convert: only a market consultation is open on the free side", () => {
  const market = { lawyerUserId: "L", requesterUserId: "C", firmId: null };
  assert.equal(convertLocked(true, market, "L"), false);
  assert.equal(convertLocked(true, { ...market, requesterUserId: null }, "L"), true, "a walk-in");
  assert.equal(convertLocked(true, { ...market, requesterUserId: "L" }, "L"), true, "filed by himself");
  assert.equal(convertLocked(true, { ...market, firmId: "f" }, "L"), true, "a firm's");
  assert.equal(convertLocked(true, market, null), true);
  assert.equal(convertLocked(false, { ...market, requesterUserId: null }, "L"), false, "subscribed");
});

test("the booking form never opens for a locked account; the button and the note say it first", () => {
  const page = read("../../app/dashboard/lawyer/consultations/page.tsx");
  assert.ok(page.includes('const officeGate = useOfficeGateFor("office");'));
  assert.match(page, /\{showBooking && bookingControl === "open" && <BookingModal/);
  assert.match(page, /bookingControl === "locked" \? \(\s*<OfficeLockedAction label="استشارة جديدة"/);
  assert.ok(page.includes("WALK_IN_BOOKING_LOCKED_AR") && page.includes("NEZAMY_SERVICE_PATH_AR") && page.includes('href="/services"'));
  assert.ok(page.includes("convertLocked(") && read("../../app/dashboard/lawyer/_components/consultations/ConsultationDetail.tsx").includes("convertLocked("));
  assert.match(read("../../app/dashboard/lawyer/page.tsx"), /item\.href === BOOK_HREF && officeGate\.locked && <OfficeLockChip plan=\{lockAudience\} \/>/);
});
