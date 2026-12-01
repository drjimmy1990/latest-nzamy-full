/**
 * basisAlertsImport.test.ts — batch l21 (library delivery 30-Nov §2.2): the
 * «تغيّر السند النظامي بعد صدور الحكم» alerts importer and the reader's shaping.
 *
 * Negative controls (run by hand on 2026-12-01): accepting a row whose
 * reader_text differs, or keeping `effect.date` on the row, made the named
 * tests fail.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/library/basisAlertsImport.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  BASIS_ALERT_FORBIDDEN_WORDS,
  BASIS_ALERT_TEXT,
  basisAlertLink,
  buildBasisAlertRows,
  formatBasisAlertReport,
  groupBasisAlerts,
  readBasisAlertLinks,
  readBasisAlerts,
} from "./basisAlertsImport.ts";

// Two rows of his alerts_accepted_20261130.json, as delivered (shape only).
const HIS = [
  {
    edge_id: "eec4425940568ea9", type: "basis_changed_alert", jurisdiction: "SA",
    from: { doc: "FILE-50130905", principle: "7" }, to: { doc: "LAW-20-0236", article: "3" },
    resolved_by: "derived", evidence: { derived_from: ["4ba5fd8a2b63c889", "e67d86a28377cda5"] },
    provenance: { origin: "derived", extractor: "build_alerts", run: "20261127" },
    effect: { code: "instrument_superseded", in_force_after: false, date: "1445/02/14", calendar: "hijri" },
    ruling_latest_date: "1440/05/02", changing_instrument: "LAW-20-0234", confidence: "medium", status: "accepted",
    reader_text: "تغيّر السند النظامي بعد صدور الحكم",
  },
  {
    edge_id: "e5c035ff1adf2770", type: "basis_changed_alert", jurisdiction: "SA",
    from: { doc: "LAW-97-1428", principle: "٦٠" }, to: { doc: "LAW-19-0200", article: "12" },
    effect: { code: "instrument_repealed", in_force_after: false, date: "1446/01/16", calendar: "hijri" },
    ruling_latest_date: "1438/03/06", changing_instrument: "LAW-00-0824", confidence: "medium", status: "accepted",
    reader_text: "تغيّر السند النظامي بعد صدور الحكم",
  },
];

test("his accepted alerts become rows — no date of any kind is carried", () => {
  const { rows, report, rejected } = buildBasisAlertRows(readBasisAlerts(JSON.stringify(HIS)));
  assert.equal(rejected.length, 0);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    edge_id: "eec4425940568ea9", from_doc: "FILE-50130905", from_principle: "7", to_doc: "LAW-20-0236", to_article: "3",
    changing_instrument: "LAW-20-0234", effect_code: "instrument_superseded", confidence: "medium",
  });
  assert.equal(rows[1].from_principle, "60", "Eastern digits normalised");
  for (const r of rows) assert.ok(!/\d{4}\/\d{2}\/\d{2}/.test(JSON.stringify(r)), "no Hijri date on a row");
  assert.deepEqual(report.byEffect, { instrument_superseded: 1, instrument_repealed: 1 });
  assert.equal(report.principles, 2);
  assert.match(formatBasisAlertReport(report, "a".repeat(64)), /--apply would load this file\./);
});

test("only ACCEPTED basis_changed_alert rows with his exact wording; a reused edge_id with another alert refuses the file", () => {
  const bad = [
    { ...HIS[0], edge_id: "0000000000000001", status: "rejected" },
    { ...HIS[0], edge_id: "0000000000000002", reader_text: "النظام ملغى" },
    { ...HIS[0], edge_id: "0000000000000003", type: "cites_article" },
    { ...HIS[0], edge_id: "xyz" },
    { ...HIS[0], edge_id: "0000000000000005", changing_instrument: "" },
    { ...HIS[0], edge_id: "0000000000000006", from: {} },
    HIS[0],
    { ...HIS[0], changing_instrument: "LAW-99-9999" },
    HIS[0],
  ];
  const { rows, report } = buildBasisAlertRows(bad);
  assert.equal(rows.length, 1);
  assert.deepEqual(report.rejects, {
    not_accepted: 1, reader_text_differs: 1, not_an_alert: 1, bad_edge_id: 1, missing_instrument: 1, missing_from_doc: 1, duplicate_edge_id: 1,
  });
  assert.ok(report.refusals.some((r) => /two different alerts/.test(r)));
});

test("his file shapes: an array, {alerts}, JSONL", () => {
  assert.equal(readBasisAlerts(JSON.stringify({ alerts: HIS })).length, 2);
  assert.equal(readBasisAlerts(HIS.map((h) => JSON.stringify(h)).join("\n") + "\nnot json\n").length, 2);
  assert.throws(() => readBasisAlerts("nothing here"), /no alert found/);
});

test("the reader's wording is his, and never says «باطل» / «ملغى»", () => {
  assert.equal(BASIS_ALERT_TEXT, "تغيّر السند النظامي بعد صدور الحكم");
  for (const w of BASIS_ALERT_FORBIDDEN_WORDS) assert.ok(!BASIS_ALERT_TEXT.includes(w));
  const block = fs.readFileSync(new URL("../../app/precedents/[slug]/_basis-alert.tsx", import.meta.url), "utf8");
  for (const w of BASIS_ALERT_FORBIDDEN_WORDS) assert.ok(!block.includes(w), `the block never writes «${w}»`);
  assert.match(block, /BASIS_ALERT_TEXT/);
  assert.ok(!/date|تاريخ/i.test(block.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "the block shows no date");
});

test("links: a law slug or a decree uuid only; one per instrument per principle", () => {
  assert.deepEqual(basisAlertLink({ instrument_kind: "law", instrument_key: "law-new", instrument_title: " نظام  جديد " }), { instrumentTitle: "نظام جديد", href: "/laws/law-new" });
  assert.deepEqual(
    basisAlertLink({ instrument_kind: "decree", instrument_key: "22222222-2222-4222-8222-222222222222", instrument_title: "مرسوم" }),
    { instrumentTitle: "مرسوم", href: "/laws/orders/22222222-2222-4222-8222-222222222222" },
  );
  assert.equal(basisAlertLink({ instrument_kind: "law", instrument_key: "../x", instrument_title: "t" }), null);
  assert.equal(basisAlertLink({ instrument_kind: "decree", instrument_key: "not-a-uuid", instrument_title: "t" }), null);
  assert.equal(basisAlertLink({ instrument_kind: "law", instrument_key: "a", instrument_title: "" }), null);
  const g = groupBasisAlerts([
    { principle_id: "p1", instrument_kind: "law", instrument_key: "law-new", instrument_title: "نظام جديد" },
    { principle_id: "p1", instrument_kind: "law", instrument_key: "law-new", instrument_title: "نظام جديد" },
    { principle_id: "p2", instrument_kind: "law", instrument_key: "x y", instrument_title: "bad" },
  ]);
  assert.deepEqual([...g.keys()], ["p1"]);
  assert.equal(g.get("p1")?.length, 1);
  assert.deepEqual(readBasisAlertLinks([{ instrumentTitle: "نظام", href: "/laws/a" }, { instrumentTitle: "x", href: "https://evil.example/" }, null]), [
    { instrumentTitle: "نظام", href: "/laws/a" },
  ]);
});

test("the precedent route sends alerts only on UNLOCKED principles, through the service client", () => {
  const src = fs.readFileSync(new URL("../../app/api/library/precedents/[slug]/route.ts", import.meta.url), "utf8");
  assert.match(src, /library_principle_basis_alerts/);
  assert.match(src, /basisAlerts:\s*isLocked\s*\?\s*\[\]/);
});
