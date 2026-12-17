/**
 * W-11 (owner v9 decision 4, 16 Dec 2026): the margins of an uploaded PDF
 * letterhead — 3 cm top and 2 cm bottom unless the lawyer says otherwise, the
 * same limits in the form, the server and the table's CHECK.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { cmToMm, DEFAULT_PDF_MARGINS, marginsAr, mmToCmText, parsePdfMargins, PDF_MARGIN_LIMITS as L, uploadMargins, isMissingMarginColumns } from "./letterheadMargins.ts";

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

test("an upload that names no margins takes the owner's default; a bad one is refused, never replaced", () => {
  assert.deepEqual(uploadMargins(null, null), { ok: true, margins: { topMm: 30, bottomMm: 20 } });
  assert.deepEqual(uploadMargins("45", "25"), { ok: true, margins: { topMm: 45, bottomMm: 25 } });
  assert.equal(uploadMargins("45", null).ok, false);
  assert.equal(uploadMargins("", "").ok, false);
  assert.equal(uploadMargins("900", "20").ok, false);
});

test("only the missing columns mean «not active yet»; another failure is a failure", () => {
  assert.equal(isMissingMarginColumns({ code: "42703", message: "column branding_assets.margin_top_mm does not exist" }), true);
  assert.equal(isMissingMarginColumns({ code: "42703", message: "column branding_assets.path does not exist" }), false);
  assert.equal(isMissingMarginColumns({ code: "42501", message: "permission denied for margin_top_mm" }), false);
  assert.equal(isMissingMarginColumns(null), false);
});

const route = (rel: string) => readFileSync(new URL(`../../app/api/v1/branding/${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const handler = (src: string, verb: string) => {
  const start = src.indexOf(`export async function ${verb}(`);
  const next = src.indexOf("\nexport async function ", start + 1);
  return src.slice(start, next === -1 ? undefined : next);
};

test("the upload opens page 1 and checks the margins before anything is stored", () => {
  const post = handler(route("assets/route.ts"), "POST");
  // the size limit: a few uploads a minute, and the file measured before pdf-lib reads it
  assert.ok(post.indexOf("rateLimit(") > 0 && post.indexOf("rateLimit(") < post.indexOf("request.formData()"));
  assert.ok(!/readLetterheadPdf\(/.test(post), "never the unlimited reader");
  for (const step of ["readLetterheadPdfLimited(bytes)", "uploadMargins("]) {
    assert.ok(post.indexOf(step) > post.indexOf("sniffBrandingAsset(kind, bytes)"), step);
    assert.ok(post.indexOf(step) < post.indexOf(".upload(path, bytes"), step);
  }
  assert.ok(post.includes("existing.marginsActive"), "before the SQL the file is stored as it was, without margins");
});

test("changing the margins of a stored letterhead: the manager only, the same checks, the same file", () => {
  const patch = handler(route("assets/route.ts"), "PATCH");
  assert.match(patch, /resolveBrandingCaller\(request\.nextUrl\.searchParams\.get\("scope"\)\)/, "branding.manage, the default");
  assert.ok(patch.indexOf("parsePdfMargins(") < patch.indexOf("createServiceClient()"));
  assert.ok(patch.indexOf("rateLimit(") > 0 && patch.indexOf("rateLimit(") < patch.indexOf("request.json()"));
  assert.ok(!/readLetterheadPdf\(/.test(patch), "never the unlimited reader");
  assert.ok(patch.indexOf("readLetterheadPdfLimited(") < patch.indexOf(".update("));
  // a file that already has margins was measured when they were set: it is not downloaded and read again
  assert.match(patch, /if \(!checkedBefore\) \{\s*const stored = await service\.storage/);
  assert.ok(patch.indexOf("checkedBefore") < patch.indexOf(".download(row.path)"));
  assert.match(patch, /\.eq\("id", row\.id\)\.eq\("vault_id", vault\.row\.id\)\.eq\("path", row\.path\)/);
  assert.match(patch, /PDF_MARGINS_NOT_ACTIVE_AR \}, \{ status: 503/);
});

test("the export route: print permission, then limits, then the vouched path; nothing stored or logged", () => {
  const src = route("letterhead-pdf/route.ts");
  const post = handler(src, "POST");
  assert.match(post, /resolveBrandingCaller\([^)]*\), "letterhead\.print"\)/);
  assert.ok(post.indexOf("rateLimit(") < post.indexOf("request.json()"));
  assert.ok(post.indexOf("MAX_BODY_BYTES") < post.indexOf("request.json()"));
  assert.doesNotMatch(src, /\.insert\(|\.upload\(|\.update\(/);
  assert.doesNotMatch(src, /console\.\w+\([^)]*(body|blocks)/);
  assert.ok(route("route.ts").includes("letterheadPdf: pdf ? { margins: pdf.margins, ready: letterheadPrinterReady() } : null"));
});
