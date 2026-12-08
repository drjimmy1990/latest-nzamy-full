/**
 * contactImport.ts — the owner's lawyer CSV files → outreach contact rows.
 * Every row here is invented (no real name or number from the owner's files).
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/contactImport.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanText,
  detectFormat,
  EXTRA_MAX_KEYS,
  IMPORT_COLUMN_GUIDE,
  maskPhone,
  normalizeSaudiMobile,
  parseCsv,
  rowsToContacts,
  sanitizeContactInput,
  sampleImportCsv,
} from "./contactImport.ts";
import type { OutreachContactInput } from "./contactImport.ts";

const GOLD_HEADER = [
  "#", "# في المدينة", "الاسم الكامل", "رقم الجوال", "الجوال الدولي", "رابط واتساب", "مدينة الإقامة",
  "رقم الرخصة", "حالة الرخصة", "انتهاء الرخصة (هجري)", "انتهاء الرخصة (ميلادي)", "عضوية هيئة المحامين",
  "سجل المنشأة (الهيئة)", "اسم المكتب", "مدينة المكتب", "منطقة المكتب", "شارع المكتب", "المؤهل", "الكلية",
  "التخصص", "حالة التحقق والمطابقة", "نوع الكيان المهني (الهيئة)", "الاعتمادات المهنية (الهيئة)",
  "البريد الإلكتروني للمنشأة", "جوال المنشأة المعتمدة", "الموقع الإلكتروني للمنشأة", "العنوان الوطني للمنشأة",
  "تاريخ آخر تحديث",
];
const FIRMS_HEADER = [
  "#", "معرف المنشأة", "اسم المنشأة المعتمدة", "نوع الكيان المهني", "اسم المالك / المدير المسؤول", "المدينة",
  "جوال التواصل المباشر (محلي)", "جوال التواصل المباشر (دولي)", "رابط واتساب المنشأة", "البريد الإلكتروني الرسمي",
  "هاتف المنشأة الثابت", "الموقع الإلكتروني", "اسم ضابط الالتزام", "بريد ضابط الالتزام", "الحي", "الشارع",
  "رقم المبنى", "الرمز البريدي", "الرقم الإضافي", "العنوان الوطني الكامل (للفوترة الضريبية)", "فاكس",
  "الخدمات القانونية المعتمدة", "نبذة المنشأة", "رابط المنشأة في الهيئة",
];
const GENERIC_HEADER = [
  "#", "# في المدينة", "مدينة الإقامة", "الاسم الكامل", "رقم الجوال", "حالة الترخيص", "رقم الترخيص",
  "تاريخ انتهاء الترخيص (هجري)", "اسم المكتب", "مدينة المكتب", "منطقة المكتب", "شارع المكتب", "المؤهل", "الكلية", "التخصص",
];
// the SBA list the owner also has: names, no phone column
const NO_PHONE_HEADER = [
  "#", "الاسم", "رقم الترخيص", "حالة الترخيص", "المدينة", "المؤهل", "الكلية", "التخصص", "اسم المكتب",
  "مدينة المكتب", "منطقة المكتب", "شارع المكتب", "تاريخ الترخيص", "انتهاء الترخيص", "العضوية",
];

function goldRow(o: Record<string, string>): string[] {
  return GOLD_HEADER.map((h) => o[h] ?? "");
}
function firmsRow(o: Record<string, string>): string[] {
  return FIRMS_HEADER.map((h) => o[h] ?? "");
}

/* ── parseCsv ───────────────────────────────────────────────────────────── */

test("parseCsv: BOM, CRLF, quoted commas, escaped quotes and a line break inside quotes", () => {
  const text = '﻿a,b,c\r\n1,"x, y","he said ""hi"""\r\n2,"line one\nline two",z\r\n';
  assert.deepEqual(parseCsv(text), [
    ["a", "b", "c"],
    ["1", "x, y", 'he said "hi"'],
    ["2", "line one\nline two", "z"],
  ]);
});

test("parseCsv: LF and lone CR end records; no trailing empty record; a blank line stays so record numbers match", () => {
  assert.deepEqual(parseCsv("a,b\n1,2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseCsv("a,b\r1,2\r"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseCsv("a,b\n\n1,2\n"), [["a", "b"], [""], ["1", "2"]]);
  assert.deepEqual(parseCsv("a,,\n"), [["a", "", ""]]);
  assert.deepEqual(parseCsv(""), []);
});

/* ── cleanText ──────────────────────────────────────────────────────────── */

test("cleanText: trims, collapses spaces, drops zero-width marks and quotes, Arabic digits → Latin", () => {
  assert.equal(cleanText("  محمد   ‏ عبدالله  "), "محمد عبدالله");
  assert.equal(cleanText('"مكتب «العدل»"'), "مكتب «العدل»");
  assert.equal(cleanText("رخصة ٤٥١٢٣"), "رخصة 45123");
  assert.equal(cleanText("۱۲۳"), "123");
  assert.equal(cleanText("'0501234567"), "0501234567");
  assert.equal(cleanText(42), "42");
});

test("cleanText: placeholders and blanks → null", () => {
  for (const v of ["(غير محدد)", "غير محدد", "-", "لا يوجد", "null", "NULL", "  ", "", "—", "N/A", "(لا يوجد)", "nan", undefined, null, {}, []]) {
    assert.equal(cleanText(v), null, String(v));
  }
});

test("cleanText: capped at 500 chars", () => {
  assert.equal(cleanText("ا".repeat(900))?.length, 500);
});

/* ── normalizeSaudiMobile ───────────────────────────────────────────────── */

test("normalizeSaudiMobile: every local / international spelling of one mobile", () => {
  for (const v of [
    "0501234567",
    "501234567",
    "966501234567",
    "+966501234567",
    "+966 50 123 4567",
    "00966501234567",
    "050-123-4567",
    "٠٥٠١٢٣٤٥٦٧",
    "+٩٦٦٥٠١٢٣٤٥٦٧",
    "۰۵۰۱۲۳۴۵۶۷",
    "9660501234567",
    501234567,
    "https://wa.me/966501234567",
    "wa.me/+966501234567?text=%D8%B3%D9%84%D8%A7%D9%85",
    "https://api.whatsapp.com/send?phone=966501234567&text=x",
  ]) {
    assert.equal(normalizeSaudiMobile(v), "+966501234567", String(v));
  }
});

test("normalizeSaudiMobile: not a Saudi mobile → null", () => {
  for (const v of [
    "0112345678", // landline
    "05012345678", // 11 digits
    "050123456", // short
    "+971501234567", // UAE
    "abc",
    "",
    null,
    undefined,
    {},
    "https://example.test/profile/12345",
    "https://wa.me/971501234567",
  ]) {
    assert.equal(normalizeSaudiMobile(v), null, String(v));
  }
});

test("normalizeSaudiMobile: a cell with several numbers gives its first valid one", () => {
  assert.equal(normalizeSaudiMobile("0501111111 / 0552222222"), "+966501111111");
  assert.equal(normalizeSaudiMobile("0112345678 / 0552222222"), "+966552222222");
  assert.equal(normalizeSaudiMobile("0501111111 0552222222"), "+966501111111");
  assert.equal(normalizeSaudiMobile("0112345678 أو 0552222222"), "+966552222222");
  assert.equal(normalizeSaudiMobile("هاتف: 0112345678، جوال: 0552222222"), "+966552222222");
});

/* ── maskPhone ──────────────────────────────────────────────────────────── */

test("maskPhone: +9665•••••123 and nothing more", () => {
  assert.equal(maskPhone("+966501234123"), "+9665•••••123");
  assert.equal(maskPhone("966501234123"), "9665•••••123");
  assert.equal(maskPhone(""), "•••");
  assert.equal(maskPhone("12"), "•••");
  assert.ok(!maskPhone("+966501234123").includes("01234"));
});

/* ── detectFormat ───────────────────────────────────────────────────────── */

test("detectFormat: gold, firms, generic, and null for a list without a phone", () => {
  assert.equal(detectFormat(GOLD_HEADER), "gold");
  assert.equal(detectFormat(FIRMS_HEADER), "firms");
  assert.equal(detectFormat(GENERIC_HEADER), "generic");
  assert.equal(detectFormat(NO_PHONE_HEADER), null);
  assert.equal(detectFormat(["Name", "Mobile"]), "generic");
  assert.equal(detectFormat(["اسم المكتب", "رقم الجوال"]), null); // an office name is not a person's name
  assert.equal(detectFormat(["a", "b"]), null);
  assert.equal(detectFormat([]), null);
  // header cells with spaces / invisible marks still match
  assert.equal(detectFormat(GOLD_HEADER.map((h) => ` ${h}‏ `)), "gold");
});

test("detectFormat: the first header cell with the BOM parseCsv strips", () => {
  const rows = parseCsv(`﻿${GOLD_HEADER.join(",")}\n`);
  assert.equal(detectFormat(rows[0]), "gold");
});

/* ── rowsToContacts: gold ───────────────────────────────────────────────── */

test("rowsToContacts gold: fields mapped, region from the city, «منطقة المكتب» is the district", () => {
  const rows = [
    GOLD_HEADER,
    goldRow({
      "الاسم الكامل": "سعد بن فهد التجريبي",
      "رقم الجوال": "0501234001",
      "مدينة الإقامة": "جده",
      "رقم الرخصة": "٤٥١٢٣",
      "حالة الرخصة": "سارية",
      "انتهاء الرخصة (هجري)": "1450/01/01",
      "انتهاء الرخصة (ميلادي)": "2028-06-15",
      "عضوية هيئة المحامين": "محامي عضو أساسي في هيئة المحامين",
      "اسم المكتب": "مكتب التجربة للمحاماة",
      "مدينة المكتب": "الرياض",
      "منطقة المكتب": "حي النخيل",
      "المؤهل": "بكالوريوس",
      "حالة التحقق والمطابقة": "موثق بالكامل (ناجز + الهيئة)",
      "نوع الكيان المهني (الهيئة)": "شركة مهنية",
      "البريد الإلكتروني للمنشأة": "office@example.test",
      "تاريخ آخر تحديث": "2026-11-01",
    }),
  ];
  const { contacts, invalid, dupInFile } = rowsToContacts(rows, "gold");
  assert.equal(invalid.length, 0);
  assert.equal(dupInFile, 0);
  assert.equal(contacts.length, 1);
  const c = contacts[0];
  assert.equal(c.phone_e164, "+966501234001");
  assert.equal(c.full_name, "سعد بن فهد التجريبي");
  assert.equal(c.is_lawyer, true);
  assert.equal(c.is_firm, false);
  assert.equal(c.city_raw, "جده");
  assert.equal(c.city, "جدة");
  assert.equal(c.region, "makkah"); // from the residence city, not the office's
  assert.equal(c.office_city, "الرياض");
  assert.equal(c.district, "حي النخيل");
  assert.equal(c.licence_no, "45123");
  assert.equal(c.licence_expiry, "2028-06-15");
  assert.equal(c.membership, "محامي عضو أساسي في هيئة المحامين");
  assert.equal(c.verification, "موثق بالكامل (ناجز + الهيئة)");
  assert.equal(c.entity_type, "شركة مهنية");
  assert.equal(c.email, "office@example.test");
  assert.equal(c.source, "gold");
  assert.deepEqual(c.extra, { licence_expiry_hijri: "1450/01/01", qualification: "بكالوريوس", source_updated: "2026-11-01" });
});

test("rowsToContacts gold: the first valid of mobile / international / WhatsApp; residence city falls back to the office city", () => {
  const rows = [
    GOLD_HEADER,
    goldRow({ "الاسم الكامل": "أ", "رقم الجوال": "0112345678", "الجوال الدولي": "(غير محدد)", "رابط واتساب": "https://wa.me/966551234002", "مدينة الإقامة": "(غير محدد)", "مدينة المكتب": "الدمام" }),
  ];
  const [c] = rowsToContacts(rows, "gold").contacts;
  assert.equal(c.phone_e164, "+966551234002");
  assert.equal(c.city, "الدمام");
  assert.equal(c.region, "eastern");
  assert.equal(c.office_city, "الدمام");
});

test("rowsToContacts: invalid rows by reason with their record number (header = line 1); blank records skipped", () => {
  const rows = [
    GOLD_HEADER,
    goldRow({ "الاسم الكامل": "بلا رقم", "رقم الجوال": "(غير محدد)" }), // line 2: no_phone
    goldRow({ "الاسم الكامل": "رقم أرضي", "رقم الجوال": "0112345678" }), // line 3: bad_phone
    [""], // line 4: blank, skipped
    goldRow({ "الاسم الكامل": "سليم", "رقم الجوال": "0501234003" }), // line 5
  ];
  const { contacts, invalid } = rowsToContacts(rows, "gold");
  assert.deepEqual(invalid, [
    { line: 2, reason: "no_phone" },
    { line: 3, reason: "bad_phone" },
  ]);
  assert.equal(contacts.length, 1);
});

test("rowsToContacts: the same phone twice — the first row wins, later rows fill its blanks, dupInFile counts them", () => {
  const rows = [
    GOLD_HEADER,
    goldRow({ "الاسم الكامل": "الأول", "رقم الجوال": "0501234004", "رقم الرخصة": "111" }),
    goldRow({ "الاسم الكامل": "الثاني", "رقم الجوال": "+966501234004", "مدينة الإقامة": "أبها", "اسم المكتب": "مكتب ب", "المؤهل": "ماجستير", "رقم الرخصة": "222" }),
    goldRow({ "الاسم الكامل": "الثالث", "الجوال الدولي": "966501234004", "مدينة الإقامة": "الرياض", "اسم المكتب": "مكتب ج" }),
  ];
  const { contacts, dupInFile } = rowsToContacts(rows, "gold");
  assert.equal(contacts.length, 1);
  assert.equal(dupInFile, 2);
  const c = contacts[0];
  assert.equal(c.full_name, "الأول");
  assert.equal(c.licence_no, "111");
  assert.equal(c.office_name, "مكتب ب");
  assert.equal(c.city, "أبها"); // city, city_raw and region come together from the first row that has a city
  assert.equal(c.region, "asir");
  assert.equal(c.extra.qualification, "ماجستير");
});

/* ── rowsToContacts: firms ──────────────────────────────────────────────── */

test("rowsToContacts firms: is_firm, owner → full_name, firm name → office_name, city → office_city, firm id in extra", () => {
  const rows = [
    FIRMS_HEADER,
    firmsRow({
      "معرف المنشأة": "F-0001",
      "اسم المنشأة المعتمدة": "شركة التجربة للمحاماة",
      "نوع الكيان المهني": "شركة مهنية",
      "اسم المالك / المدير المسؤول": "نورة التجريبية",
      "المدينة": "الخبر",
      "جوال التواصل المباشر (محلي)": "(غير محدد)",
      "رابط واتساب المنشأة": "https://wa.me/966561234005",
      "البريد الإلكتروني الرسمي": "firm@example.test",
      "الحي": "العقربية",
      "فاكس": "0138000000",
      "نبذة المنشأة": "ن".repeat(800),
    }),
  ];
  const { contacts, invalid } = rowsToContacts(rows, "firms");
  assert.equal(invalid.length, 0);
  const c = contacts[0];
  assert.equal(c.phone_e164, "+966561234005");
  assert.equal(c.is_firm, true);
  assert.equal(c.is_lawyer, false);
  assert.equal(c.full_name, "نورة التجريبية");
  assert.equal(c.office_name, "شركة التجربة للمحاماة");
  assert.equal(c.city, "الخبر");
  assert.equal(c.region, "eastern");
  assert.equal(c.office_city, "الخبر");
  assert.equal(c.district, "العقربية");
  assert.equal(c.email, "firm@example.test");
  assert.equal(c.source, "firms");
  assert.equal(c.extra.firm_id, "F-0001");
  assert.equal(c.extra.fax, "0138000000");
  assert.equal(c.extra.about.length, 500);
});

/* ── rowsToContacts: generic ────────────────────────────────────────────── */

test("rowsToContacts generic: name and phone by header meaning, is_lawyer iff a licence number, the rest in extra by header", () => {
  const rows = [
    GENERIC_HEADER,
    GENERIC_HEADER.map((h) => ({ "مدينة الإقامة": "المدينة المنورة", "الاسم الكامل": "خالد", "رقم الجوال": "0591234006", "رقم الترخيص": "777", "تاريخ انتهاء الترخيص (هجري)": "1449/05/05", "منطقة المكتب": "قباء", "#": "1" } as Record<string, string>)[h] ?? ""),
    GENERIC_HEADER.map((h) => ({ "الاسم الكامل": "سارة", "رقم الجوال": "0591234007" } as Record<string, string>)[h] ?? ""),
  ];
  const { contacts } = rowsToContacts(rows, "generic");
  assert.equal(contacts.length, 2);
  const [a, b] = contacts;
  assert.equal(a.full_name, "خالد");
  assert.equal(a.region, "madinah");
  assert.equal(a.licence_no, "777");
  assert.equal(a.district, "قباء");
  assert.equal(a.is_lawyer, true);
  assert.equal(a.source, "generic");
  assert.deepEqual(a.extra, { "تاريخ انتهاء الترخيص (هجري)": "1449/05/05" }); // "#" columns are not kept
  assert.equal(b.is_lawyer, false);
  assert.equal(b.city, null);
});

/* ── sanitizeContactInput ───────────────────────────────────────────────── */

function base(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { phone_e164: "+966501234008", full_name: "اسم", source: "gold", is_lawyer: true, is_firm: false, extra: {}, ...over };
}

test("sanitizeContactInput: a parsed row survives unchanged", () => {
  const rows = [GOLD_HEADER, goldRow({ "الاسم الكامل": "سعد", "رقم الجوال": "0501234009", "مدينة الإقامة": "جده", "المؤهل": "بكالوريوس" })];
  const [c] = rowsToContacts(rows, "gold").contacts;
  assert.deepEqual(sanitizeContactInput(JSON.parse(JSON.stringify(c))), c);
});

test("sanitizeContactInput: rejects a non-object, a bad phone and an unknown source", () => {
  for (const v of [null, undefined, "x", 5, [base()]]) assert.equal(sanitizeContactInput(v), null);
  assert.equal(sanitizeContactInput(base({ phone_e164: "+971501234008" })), null);
  assert.equal(sanitizeContactInput(base({ phone_e164: undefined })), null);
  assert.equal(sanitizeContactInput(base({ source: "excel" })), null);
  assert.equal(sanitizeContactInput(base({ source: undefined })), null);
});

test("sanitizeContactInput: the client's region and city are ignored — both re-derived from city_raw", () => {
  const c = sanitizeContactInput(base({ city_raw: "جده", city: "الرياض", region: "riyadh" })) as OutreachContactInput;
  assert.equal(c.city, "جدة");
  assert.equal(c.region, "makkah");
  const d = sanitizeContactInput(base({ city: "الدمام", region: "jouf" })) as OutreachContactInput;
  assert.equal(d.city, "الدمام");
  assert.equal(d.region, "eastern");
  const e = sanitizeContactInput(base({ region: "riyadh" })) as OutreachContactInput;
  assert.equal(e.region, null);
  const f = sanitizeContactInput(base({ city_raw: "قرية مجهولة", region: "riyadh" })) as OutreachContactInput;
  assert.equal(f.city, "قرية مجهولة");
  assert.equal(f.region, null);
});

test("sanitizeContactInput: the phone is re-normalized; flags only when literally true; texts cleaned and capped", () => {
  const c = sanitizeContactInput(
    base({ phone_e164: "٠٥٠١٢٣٤٥٠٨", is_lawyer: "true", is_firm: 1, full_name: "  ا ".repeat(400), email: "(غير محدد)" }),
  ) as OutreachContactInput;
  assert.equal(c.phone_e164, "+966501234508");
  assert.equal(c.is_lawyer, false);
  assert.equal(c.is_firm, false);
  assert.ok((c.full_name as string).length <= 500);
  assert.equal(c.email, null);
});

test("sanitizeContactInput: extra — a plain object, ≤ 30 keys, values ≤ 500 chars, strings / numbers only", () => {
  const many: Record<string, unknown> = {};
  for (let i = 0; i < 50; i++) many[`k${i}`] = `v${i}`;
  const c = sanitizeContactInput(base({ extra: many })) as OutreachContactInput;
  assert.equal(Object.keys(c.extra).length, EXTRA_MAX_KEYS);
  const d = sanitizeContactInput(
    base({ extra: { long: "x".repeat(2000), n: 7, obj: { a: 1 }, arr: [1], blank: "  ", nul: null, ph: "(غير محدد)" } }),
  ) as OutreachContactInput;
  assert.deepEqual(Object.keys(d.extra).sort(), ["long", "n"]);
  assert.equal(d.extra.long.length, 500);
  assert.equal(d.extra.n, "7");
  assert.deepEqual(sanitizeContactInput(base({ extra: ["a"] }))?.extra, {});
  assert.deepEqual(sanitizeContactInput(base({ extra: "a" }))?.extra, {});
  // a "__proto__" key is a plain own key, never the prototype
  const p = sanitizeContactInput(base({ extra: JSON.parse('{"__proto__":{"polluted":"yes"},"ok":"1"}') })) as OutreachContactInput;
  assert.equal(Object.getPrototypeOf(p.extra), Object.prototype);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(p.extra.ok, "1");
});

test("sanitizeContactInput: manual is a valid source", () => {
  assert.equal(sanitizeContactInput(base({ source: "manual" }))?.source, "manual");
});

/* ── the import page's column guide and sample file (owner 2026-12-07 §2.4.4) ── */

test("IMPORT_COLUMN_GUIDE: every listed generic column is really read into its field", () => {
  for (const { header, field } of IMPORT_COLUMN_GUIDE.generic.optional) {
    const rows = [["الاسم الكامل", "رقم الجوال", header], ["محامٍ مثال", "0501234599", "قيمة-تجربة"]];
    assert.equal(detectFormat(rows[0]), "generic", header);
    const c = rowsToContacts(rows, "generic").contacts[0];
    assert.ok(c, header);
    if (field === "city") {
      const withCity = rowsToContacts([rows[0], ["محامٍ مثال", "0501234599", "الرياض"]], "generic").contacts[0];
      assert.equal(withCity.city, "الرياض", header);
      assert.equal(withCity.region !== null, true, header);
    } else {
      assert.equal(c[field], "قيمة-تجربة", `${header} → ${field}`);
      assert.equal(Object.keys(c.extra).length, 0, `${header} must not fall into extra`);
    }
  }
});

test("IMPORT_COLUMN_GUIDE: each listed name and phone column alone makes a generic file", () => {
  for (const name of IMPORT_COLUMN_GUIDE.generic.name) {
    for (const phone of IMPORT_COLUMN_GUIDE.generic.phone) {
      assert.equal(detectFormat([name, phone]), "generic", `${name} + ${phone}`);
      const c = rowsToContacts([[name, phone], ["محامٍ مثال", "0501234599"]], "generic").contacts[0];
      assert.equal(c?.full_name, "محامٍ مثال", `${name} + ${phone}`);
      assert.equal(c?.phone_e164, "+966501234599", `${name} + ${phone}`);
    }
  }
});

test("IMPORT_COLUMN_GUIDE: the gold and firms lists are the columns their detection needs", () => {
  assert.equal(detectFormat([...IMPORT_COLUMN_GUIDE.gold.required]), "gold");
  assert.equal(detectFormat([IMPORT_COLUMN_GUIDE.firms.name, IMPORT_COLUMN_GUIDE.firms.phones[0]]), "firms");
});

test("sampleImportCsv: UTF-8 BOM, CRLF, a generic file whose example rows never become contacts", () => {
  const csv = sampleImportCsv();
  assert.equal(csv.charCodeAt(0), 0xfeff, "BOM so Excel shows the Arabic");
  assert.ok(csv.includes(String.fromCharCode(13, 10)));
  const rows = parseCsv(csv);
  assert.equal(detectFormat(rows[0]), "generic");
  const out = rowsToContacts(rows, "generic");
  assert.equal(out.contacts.length, 0, "an unchanged upload of the sample adds nobody");
  assert.ok(out.invalid.length >= 1);
  assert.ok(out.invalid.every((r) => r.reason === "bad_phone"));
  // every header of the sample is one the guide lists
  const listed = new Set<string>([
    ...IMPORT_COLUMN_GUIDE.generic.name,
    ...IMPORT_COLUMN_GUIDE.generic.phone,
    ...IMPORT_COLUMN_GUIDE.generic.optional.map((o) => o.header),
  ]);
  for (const h of rows[0]) assert.ok(listed.has(h), h);
});

test("sampleImportCsv: filling in only the name and phone of an example row stores nothing else from the sample", () => {
  const rows = parseCsv(sampleImportCsv());
  for (let i = 1; i < rows.length; i++) {
    const row = [...rows[i]];
    row[0] = "محامٍ مثال";
    row[1] = "0501234599";
    const c = rowsToContacts([rows[0], row], "generic").contacts[0];
    assert.ok(c, `row ${i}`);
    assert.equal(c.is_lawyer, false, `row ${i}: no example licence makes him a lawyer`);
    for (const field of ["city", "city_raw", "office_name", "licence_no", "licence_status", "email"] as const) {
      assert.equal(c[field], null, `row ${i}: ${field} must not come from the example`);
    }
    assert.equal(Object.keys(c.extra).length, 0, `row ${i}`);
  }
});
