/**
 * Profile audit 2026-12-10 — lawyer consultations:
 * A-49 «اليوم» counts only scheduled bookings.
 * A-50 a re-schedule offers the booking modes, never «ai».
 * A-51 «السوابق والمبادئ القضائية» opens the precedents section, and the
 *      library catalogue reads `?tab=`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const page = read("src/app/dashboard/lawyer/consultations/page.tsx");
const modal = read("src/app/dashboard/lawyer/_components/consultations/ConsultationActionModal.tsx");
const laws = read("src/app/laws/(index)/page.tsx");

test("A-49: «اليوم» counts only scheduled consultations", () => {
  assert.match(page, /items\.filter\(\(c\) => c\.status === "scheduled" && c\.scheduledAt && localYMD\(c\.scheduledAt\) === todayYMD\)/);
});

test("A-50: the re-schedule mode chips exclude «ai», and an «ai» booking must pick a mode", () => {
  assert.match(modal, /const RESCHEDULE_MODES: ConsultationMode\[\] = CONSULTATION_MODES\.filter\(\(m\) => m !== "ai"\);/);
  assert.match(modal, /\{RESCHEDULE_MODES\.map\(\(m\) => chip\(/);
  assert.match(modal, /!!mode && mode !== "ai"/);
});

test("A-51: the precedents link goes where precedents are, and /laws reads ?tab=", () => {
  assert.ok(!page.includes(`"/laws?tab=precedents"`) || /searchParams|tabParam/.test(laws));
  assert.match(laws, /const tabParam = new URLSearchParams\(window\.location\.search\)\.get\("tab"\);/);
  assert.match(laws, /CONTENT_TYPES\.some\(\(t\) => t\.id === tabParam\)/);
});
