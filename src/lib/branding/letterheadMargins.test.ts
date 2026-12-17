/**
 * W-11 (owner v9 decision 4, 16 Dec 2026): the margins of an uploaded PDF
 * letterhead — 3 cm top and 2 cm bottom unless the lawyer says otherwise, the
 * same limits in the form, the server and the table's CHECK.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { cmToMm, DEFAULT_PDF_MARGINS, marginsAr, mmToCmText, parsePdfMargins, PDF_MARGIN_LIMITS as L } from "./letterheadMargins.ts";

test("the owner's default is 3 cm above and 2 cm below", () => {
  assert.deepEqual(DEFAULT_PDF_MARGINS, { topMm: 30, bottomMm: 20 });
  assert.equal(marginsAr(DEFAULT_PDF_MARGINS), "٣ سم أعلى و٢ سم أسفل");
  assert.equal(marginsAr({ topMm: 45, bottomMm: 25 }), "٤٫٥ سم أعلى و٢٫٥ سم أسفل");
});

test("centimetres as typed: Latin or Arabic digits, one decimal at most", () => {
  for (const [text, mm] of [["3", 30], ["2.5", 25], ["٣", 30], ["٢٫٥", 25], ["2,5", 25], [" 4 ", 40], ["12", 120]] as const) assert.equal(cmToMm(text), mm, text);
  for (const text of ["", "abc", "-3", "3.25", "1e2", "NaN", "Infinity", "3 4", "100"]) assert.equal(cmToMm(text), null, text);
  for (const mm of [10, 25, 30, 120]) assert.equal(cmToMm(mmToCmText(mm)), mm);
});

test("the server takes whole millimetres inside the limits, and room is always left for the text", () => {
  assert.deepEqual(parsePdfMargins(30, 20), { ok: true, margins: { topMm: 30, bottomMm: 20 } });
  assert.deepEqual(parsePdfMargins("30", "20"), { ok: true, margins: { topMm: 30, bottomMm: 20 } });
  const most = 297 - L.minBodyMm;
  for (const [t, b, ok] of [
    [L.minMm, L.minMm, true], [L.minMm - 1, 20, false], [30, L.minMm - 1, false],
    [L.maxTopMm, 20, true], [L.maxTopMm + 1, 20, false], [30, L.maxBottomMm, true], [30, L.maxBottomMm + 1, false],
    [most - L.maxBottomMm, L.maxBottomMm, true], [most - L.maxBottomMm + 1, L.maxBottomMm, false],
  ] as const) assert.equal(parsePdfMargins(t, b).ok, ok, `${t}/${b}`);
  for (const bad of [NaN, Infinity, -Infinity, 30.5, null, undefined, "", "30mm", "3e1", {}, [30], true]) {
    assert.equal(parsePdfMargins(bad, 20).ok, false, String(bad));
    assert.equal(parsePdfMargins(30, bad).ok, false, String(bad));
  }
});

test("the table holds the same limits", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20270119_40_letterhead_pdf_margins.sql", import.meta.url), "utf8");
  assert.ok(sql.includes(`margin_top_mm between ${L.minMm} and ${L.maxTopMm}`));
  assert.ok(sql.includes(`margin_bottom_mm between ${L.minMm} and ${L.maxBottomMm}`));
  assert.ok(sql.includes(`margin_top_mm + margin_bottom_mm <= ${297 - L.minBodyMm}`));
});
