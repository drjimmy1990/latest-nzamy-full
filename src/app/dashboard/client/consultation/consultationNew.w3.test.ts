/**
 * consultationNew.w3.test.ts — the booking wizard (profile audit 2026-12-10,
 * wave 3: C-18, D-11, C-16).
 *
 *   - C-18: a lawyer is named as the one the request is made «مع» only for a
 *     profile link (?lawyer=…&via=profile) — the one booking the server
 *     assigns to him. A bare ?lawyer= stays an office booking.
 *   - D-11: the wizard is shared with company and micro accounts, so its
 *     "back to dashboard" links and the attachment-recovery link go where
 *     that account may go.
 *   - C-16: no catalogue price while the price list is still loading.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/client/consultation/consultationNew.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..", "..", "..");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (rel: string) => strip(readFileSync(join(SRC, rel), "utf8"));
const WIZARD = "app/dashboard/client/consultation/new/page.tsx";

test("C-18: only a profile link books «مع» a named lawyer", () => {
  const wizard = read(WIZARD);
  assert.match(wizard, /const bookedLawyer = fromProfileLink \? selectedLawyer : null;/);
  // every place that names the lawyer reads bookedLawyer, never the raw ?lawyer= resolution
  assert.doesNotMatch(wizard, /selectedLawyer\.name|selectedLawyer\?\.(id|name)/);
  assert.match(wizard, /`حجز استشارة مع \$\{bookedLawyer\.name\}`/);
  assert.match(wizard, /`تم تسجيل طلبك مع \$\{bookedLawyer\.name\}\. سيتم تأكيد الموعد من داخل المنصة\.`/);
  assert.match(wizard, /lawyerId: bookedLawyer\?\.id \?\? null,/);
  assert.match(wizard, /\.\.\.\(bookedLawyer\?\.name \? \{ lawyerName: bookedLawyer\.name \} : \{\}\),/);
  assert.match(wizard, /\{bookedLawyer \? bookedLawyer\.name : "يحدد من قبل المنصة"\}/);
  // the server is still named the lawyer only for a profile link (unchanged)
  assert.match(wizard, /\.\.\.\(path === "lawyer" && urlLawyerId && fromProfileLink \? \{ lawyer: urlLawyerId \} : \{\}\),/);
});
