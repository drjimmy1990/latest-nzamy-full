/**
 * importInput.ts — the bodies of import/start, import/[id]/chunk and
 * import/[id]/finish. Invented rows only.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/admin/outreach/import/importInput.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { auditFileExt, CHUNK_MAX_ROWS, finishCounts, parseChunkRows, parseFinishInput, parseStartInput } from "./importInput.ts";

test("start: format is gold / firms / generic; file name is the base name, ≤ 300 chars; rowsTotal a whole count", () => {
  assert.deepEqual(parseStartInput({ fileName: "C:\\Users\\x\\قائمة.csv", format: "gold", rowsTotal: 28467 }), {
    fileName: "قائمة.csv",
    format: "gold",
    rowsTotal: 28467,
  });
  assert.deepEqual(parseStartInput({ format: "firms" }), { fileName: null, format: "firms", rowsTotal: null });
  assert.equal((parseStartInput({ fileName: "a".repeat(400) + ".csv", format: "generic" }) as { fileName: string }).fileName.length, 300);
  assert.deepEqual(parseStartInput({ fileName: "a\u0000b.csv", format: "gold" }), { fileName: "ab.csv", format: "gold", rowsTotal: null });
  for (const bad of [{ format: "xlsx" }, { format: "manual" }, {}, null, [], "gold", { format: "gold", rowsTotal: -1 }, { format: "gold", rowsTotal: 1.5 }, { format: "gold", rowsTotal: "10" }]) {
    assert.ok("error" in (parseStartInput(bad) as object), JSON.stringify(bad));
  }
});

test("chunk: each row re-validated — a bad phone, an unknown source or a non-object is rejected and counted", () => {
  const good = { phone_e164: "+966501234001", full_name: "أ", source: "gold", is_lawyer: true, is_firm: false, city_raw: "جده", region: "riyadh", extra: {} };
  const r = parseChunkRows({
    rows: [good, { ...good, phone_e164: "0112345678" }, { ...good, source: "excel" }, "x", null, { ...good, phone_e164: "0559876543" }],
  });
  assert.ok(!("error" in r));
  if ("error" in r) return;
  assert.equal(r.rows.length, 2);
  assert.equal(r.rejected, 4);
  assert.equal(r.rows[0].region, "makkah", "the client's region is re-derived from the city");
  assert.equal(r.rows[1].phone_e164, "+966559876543");
});

test("chunk: not an array, empty, or over the limit → an error", () => {
  for (const bad of [null, {}, { rows: "x" }, { rows: [] }, [], { rows: Array.from({ length: CHUNK_MAX_ROWS + 1 }, () => ({})) }]) {
    assert.ok("error" in (parseChunkRows(bad) as object), JSON.stringify(bad)?.slice(0, 40));
  }
  assert.ok(!("error" in parseChunkRows({ rows: Array.from({ length: CHUNK_MAX_ROWS }, () => ({})) })));
});

test("finish: counts are whole numbers ≥ 0; samples keep { line, reason } only, at most 20", () => {
  const samples = Array.from({ length: 30 }, (_, i) => ({ line: i + 2, reason: i % 2 ? "bad_phone" : "no_phone", phone: "0501234567", name: "x" }));
  const r = parseFinishInput({ rowsInvalid: 13, dupInFile: 43, invalidSamples: [...samples, { line: 0, reason: "no_phone" }, { line: 5, reason: "other" }] });
  assert.ok(!("error" in r));
  if ("error" in r) return;
  assert.equal(r.rowsInvalid, 13);
  assert.equal(r.dupInFile, 43);
  assert.equal(r.invalidSamples.length, 20);
  for (const s of r.invalidSamples) assert.deepEqual(Object.keys(s).sort(), ["line", "reason"], "no phone, no name in a sample");
  assert.deepEqual(parseFinishInput({}), { rowsInvalid: 0, dupInFile: 0, invalidSamples: [] });
  for (const bad of [null, [], { rowsInvalid: -1 }, { dupInFile: 2.5 }, { rowsInvalid: "3" }]) {
    assert.ok("error" in (parseFinishInput(bad) as object), JSON.stringify(bad));
  }
});

test("finish: rows_invalid is the larger of the row's and the page's (the page's already includes the server's rejections); duplicates add", () => {
  // the server rejected 2 rows across the chunks (already on the row); the
  // page found 13 invalid itself and reports 13 + 2
  assert.deepEqual(finishCounts({ rows_invalid: 2, dup_in_file: 0 }, { rowsInvalid: 15, dupInFile: 43, invalidSamples: [] }), {
    rows_invalid: 15,
    dup_in_file: 43,
  });
  // a page that does not add the rejections back never lowers the count
  assert.deepEqual(finishCounts({ rows_invalid: 5, dup_in_file: 1 }, { rowsInvalid: 3, dupInFile: 2, invalidSamples: [] }), {
    rows_invalid: 5,
    dup_in_file: 3,
  });
  assert.deepEqual(finishCounts({ rows_invalid: null, dup_in_file: null }, { rowsInvalid: 0, dupInFile: 0, invalidSamples: [] }), {
    rows_invalid: 0,
    dup_in_file: 0,
  });
});

test("auditFileExt (review M9): the audit row keeps the extension only — never the file's name", () => {
  assert.equal(auditFileExt("قائمة المحامين الرياض.csv"), "csv");
  assert.equal(auditFileExt("Lawyers.CSV"), "csv");
  assert.equal(auditFileExt("export.final.tsv"), "tsv");
  for (const none of [null, "", "noext", ".csv", "a.", "x.ملف", "x.toolongextension", "x.c sv"]) {
    assert.equal(auditFileExt(none), null, String(none));
  }
});
