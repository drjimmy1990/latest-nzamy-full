/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): the owner's lawyer CSV
 * files → contact rows for `outreach_merge_contacts` (migration 20261230_10).
 *
 * The browser parses the whole file with these functions (the file never goes
 * to the server whole); the import route re-validates every row it receives
 * with `sanitizeContactInput`, so a hand-made request cannot store a bad phone,
 * a made-up region or an oversized `extra`.
 *
 * Three formats (reports/outreach-PLAN.md):
 *   - gold     «قاعدة المحامين السعودية الموحدة الذهبية» (28 columns, one row per lawyer)
 *   - firms    «سجل المنشآت القانونية المعتمدة» (24 columns, one row per firm; is_firm)
 *   - generic  any file with a name-like and a phone-like column
 * «(غير محدد)» and the like are placeholders, never values. «منطقة المكتب» in
 * the gold file is a district (حي), not a region: the region always comes from
 * the city through `resolveCity` (saudiRegions.ts).
 *
 * Personal data: nothing here logs. `maskPhone` is the only way a phone may be
 * shown in a log or a sample («+9665•••••123»).
 *
 * Pure, imports only its sibling by relative `.ts` path, so `node --test`
 * loads it directly and the browser importer and the server routes share it.
 */
import { resolveCity } from "./saudiRegions.ts";
import type { RegionCode } from "./saudiRegions.ts";

export type ImportFormat = "gold" | "firms" | "generic";

export type OutreachContactInput = {
  phone_e164: string;
  full_name: string | null;
  is_lawyer: boolean;
  is_firm: boolean;
  city: string | null;
  city_raw: string | null;
  region: RegionCode | null;
  office_name: string | null;
  office_city: string | null;
  district: string | null;
  licence_no: string | null;
  licence_status: string | null;
  licence_expiry: string | null;
  membership: string | null;
  verification: string | null;
  entity_type: string | null;
  email: string | null;
  source: ImportFormat | "manual";
  extra: Record<string, string>;
};

export type InvalidRow = { line: number; reason: "no_phone" | "bad_phone" };

/** The longest text kept in any field (the migration caps at 500 as well). */
export const TEXT_CAP = 500;
/** `extra` limits (ruling R5): at most 30 keys, each value ≤ 500 chars. */
export const EXTRA_MAX_KEYS = 30;
const EXTRA_KEY_CAP = 100;

const SOURCES: ReadonlySet<string> = new Set(["gold", "firms", "generic", "manual"]);

/* ── digits and text ─────────────────────────────────────────────────────── */

/** Arabic-Indic (٠–٩) and Persian (۰–۹) digits → Latin. */
function latinDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (d) => {
    const c = d.charCodeAt(0);
    return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660);
  });
}

// zero-width and bidi marks, BOM, soft hyphen
const INVISIBLE = /[­​-‏‪-‮⁠-⁩﻿]/g;
// double quotes of every kind; a single quote only as Excel's leading text marker
const QUOTES = /["“”„‟＂]/g;

// placeholders, compared after cleaning, brackets dropped and lower-cased
const PLACEHOLDERS: ReadonlySet<string> = new Set([
  "غير محدد",
  "غير محدده",
  "غير متوفر",
  "غير متوفره",
  "غير معروف",
  "لا يوجد",
  "لايوجد",
  "-",
  "--",
  "---",
  "—",
  "–",
  "_",
  ".",
  "null",
  "undefined",
  "none",
  "nan",
  "n/a",
  "na",
]);

/**
 * Trim, collapse spaces, drop zero-width marks and quotes, Arabic digits →
 * Latin; placeholders («(غير محدد)», «غير محدد», «-», «لا يوجد», «null» …) → null;
 * capped at 500 chars.
 */
export function cleanText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") return null;
  let s = String(v).normalize("NFC");
  s = s.replace(INVISIBLE, "").replace(QUOTES, "");
  s = latinDigits(s);
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/^'+/, "").trim();
  if (!s) return null;
  const probe = s.replace(/^[(\[{]\s*(.*?)\s*[)\]}]$/u, "$1").trim().toLowerCase();
  if (!probe || PLACEHOLDERS.has(probe)) return null;
  return s.length > TEXT_CAP ? s.slice(0, TEXT_CAP).trim() : s;
}

/* ── phones ─────────────────────────────────────────────────────────────── */

/** One run of digits → "+9665XXXXXXXX" or null. */
function mobileFromDigits(digits: string): string | null {
  let d = digits;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^5\d{8}$/.test(d) ? `+966${d}` : null;
}

/**
 * A Saudi mobile in E.164, or null. Arabic-Indic digits → Latin; non-digits
 * dropped; a leading 00 / 966 / 0 dropped; valid iff what is left is 5 and 8
 * digits. A wa.me / api.whatsapp.com link gives the number in it; a cell with
 * several numbers («0501111111 / 0552222222») gives its first valid one.
 */
export function normalizeSaudiMobile(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const s = latinDigits(String(raw)).replace(INVISIBLE, "");
  if (!/\d/.test(s)) return null;

  // a WhatsApp link: the number after wa.me/ or phone=, nothing else in the URL
  const link = /wa\.me\/\+?(\d{6,15})/i.exec(s) ?? /[?&]phone=\+?(\d{6,15})/i.exec(s);
  if (link) return mobileFromDigits(link[1]);
  if (/https?:\/\//i.test(s)) {
    const run = /(\d{9,15})/.exec(s);
    return run ? mobileFromDigits(run[1]) : null;
  }

  // the whole cell as one number («+966 50 123 4567», «050-123-4567»)
  const whole = mobileFromDigits(s.replace(/\D/g, ""));
  if (whole) return whole;

  // several numbers in one cell: split on separators, then on spaces
  for (const part of s.split(/[\/\\,;|،؛\n\r\t]+|\s+(?:او|أو|or)\s+/i)) {
    const one = mobileFromDigits(part.replace(/\D/g, ""));
    if (one) return one;
    for (const token of part.split(/\s+/)) {
      const t = mobileFromDigits(token.replace(/\D/g, ""));
      if (t) return t;
    }
  }
  return null;
}

/** "+9665•••••123" — the only form a phone may take in a log or a sample. */
export function maskPhone(e164: string): string {
  const s = String(e164 ?? "").trim();
  const digits = s.replace(/\D/g, "");
  if (digits.length < 7) return "•••";
  return `${s.startsWith("+") ? "+" : ""}${digits.slice(0, 4)}•••••${digits.slice(-3)}`;
}

/* ── CSV ────────────────────────────────────────────────────────────────── */

/**
 * RFC 4180: quoted fields with "" escapes and line breaks inside quotes; the
 * BOM is stripped; CRLF, LF and lone CR all end a record. A trailing line
 * break does not add an empty record. Blank lines stay (as [""]) so record
 * numbers keep matching the file; `rowsToContacts` skips them.
 */
export function parseCsv(text: string): string[][] {
  const src = String(text ?? "").replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += ch === "\r" && src[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/* ── formats ────────────────────────────────────────────────────────────── */

/** A header cell as compared: invisible marks and quotes dropped, spaces collapsed. */
function headKey(h: unknown): string {
  return String(h ?? "")
    .normalize("NFC")
    .replace(INVISIBLE, "")
    .replace(QUOTES, "")
    .replace(/\s+/g, " ")
    .trim();
}

const GOLD_REQUIRED = ["الاسم الكامل", "رقم الجوال", "الجوال الدولي", "رابط واتساب", "مدينة الإقامة"];
const FIRMS_NAME = "اسم المنشأة المعتمدة";
const FIRMS_PHONES = ["جوال التواصل المباشر (محلي)", "جوال التواصل المباشر (دولي)", "رابط واتساب المنشأة"];

const PHONE_LIKE = /جوال|هاتف|موبايل|واتس|رقم التواصل|phone|mobile|whats|\bcell\b|\btel\b/i;
const NOT_PHONE = /فاكس|fax|رابط المنشأة في الهيئة/i;
const NAME_EXACT = ["الاسم الكامل", "الاسم", "اسم المحامي", "اسم المحامية", "الاسم الثلاثي", "الاسم الرباعي", "full name", "full_name", "name"];
const NAME_LIKE = /الاسم|اسم المحامي|\bname\b/i;
const NOT_NAME = /المكتب|المنشأ|الشركة|الملف|المدينة|office|firm|company|file|city|user ?name/i;

function nameColumn(keys: string[]): number {
  for (const want of NAME_EXACT) {
    const i = keys.findIndex((k) => k.toLowerCase() === want);
    if (i >= 0) return i;
  }
  return keys.findIndex((k) => NAME_LIKE.test(k) && !NOT_NAME.test(k));
}

function phoneColumns(keys: string[]): number[] {
  const out: number[] = [];
  keys.forEach((k, i) => {
    if (PHONE_LIKE.test(k) && !NOT_PHONE.test(k)) out.push(i);
  });
  return out;
}

/** gold / firms by their own columns; generic when a name-like and a phone-like column exist. */
export function detectFormat(header: string[]): ImportFormat | null {
  if (!Array.isArray(header)) return null;
  const keys = header.map(headKey);
  const has = (k: string) => keys.includes(k);
  if (GOLD_REQUIRED.every(has)) return "gold";
  if (has(FIRMS_NAME) && FIRMS_PHONES.some(has)) return "firms";
  if (nameColumn(keys) >= 0 && phoneColumns(keys).length > 0) return "generic";
  return null;
}

/* ── the import page's column guide and sample file (owner 2026-12-07 §2.4.4) ── */

/**
 * The columns the importer reads, for the «الاستيراد» tab's guide. Gold and
 * firms are the detection's own lists; the generic list is one usual header
 * per field (the importer also takes close variants). contactImport.test.ts
 * checks that every generic entry really lands in its field, so the guide
 * cannot drift from buildPlan.
 */
export const IMPORT_COLUMN_GUIDE = Object.freeze({
  gold: Object.freeze({ required: Object.freeze([...GOLD_REQUIRED]) }),
  firms: Object.freeze({ name: FIRMS_NAME, phones: Object.freeze([...FIRMS_PHONES]) }),
  generic: Object.freeze({
    name: Object.freeze(["الاسم الكامل", "الاسم", "اسم المحامي"]),
    phone: Object.freeze(["رقم الجوال", "الجوال", "واتساب", "رقم التواصل"]),
    optional: Object.freeze([
      { header: "المدينة", field: "city" },
      { header: "مدينة الإقامة", field: "city" },
      { header: "اسم المكتب", field: "office_name" },
      { header: "مدينة المكتب", field: "office_city" },
      { header: "الحي", field: "district" },
      { header: "رقم الرخصة", field: "licence_no" },
      { header: "حالة الرخصة", field: "licence_status" },
      { header: "انتهاء الرخصة (ميلادي)", field: "licence_expiry" },
      { header: "عضوية هيئة المحامين", field: "membership" },
      { header: "حالة التحقق", field: "verification" },
      { header: "نوع الكيان", field: "entity_type" },
      { header: "البريد الإلكتروني", field: "email" },
    ] as const satisfies readonly { header: string; field: TextField | "city" }[]),
  }),
});

const SAMPLE_HEADER = ["الاسم الكامل", "رقم الجوال", "المدينة", "اسم المكتب", "رقم الرخصة", "حالة الرخصة", "البريد الإلكتروني"];
/**
 * The example rows' phone is a placeholder that is never a valid mobile, so a
 * sample uploaded unchanged adds nobody (each row is reported «رقم غير صالح»).
 * Their optional cells stay empty: a row whose name and phone alone were filled
 * in must not carry an example city, office, licence (which would also make it
 * a lawyer) or e-mail into the list.
 */
const SAMPLE_ROWS = [
  ["اكتب الاسم الكامل هنا", "05XXXXXXXX", "", "", "", "", ""],
  ["احذف هذين الصفين قبل الرفع", "05XXXXXXXX", "", "", "", "", ""],
];

/** The «نموذج CSV» download: UTF-8 with a BOM (Excel shows the Arabic), CRLF, a generic-format file. */
export function sampleImportCsv(): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [SAMPLE_HEADER, ...SAMPLE_ROWS].map((r) => r.map(cell).join(","));
  return String.fromCharCode(0xfeff) + lines.join(String.fromCharCode(13, 10)) + String.fromCharCode(13, 10);
}

/* ── column maps ─────────────────────────────────────────────────────────── */

type TextField =
  | "full_name"
  | "office_name"
  | "office_city"
  | "district"
  | "licence_no"
  | "licence_status"
  | "licence_expiry"
  | "membership"
  | "verification"
  | "entity_type"
  | "email";

type Plan = {
  phones: number[];
  cityRaw: number[]; // first non-blank wins
  fields: Partial<Record<TextField, number>>;
  extra: [key: string, col: number][];
  isLawyer: (c: OutreachContactInput) => boolean;
  isFirm: boolean;
  officeCityFromCity: boolean;
};

function col(keys: string[], name: string): number {
  return keys.indexOf(name);
}

function buildPlan(header: string[], format: ImportFormat): Plan {
  const keys = header.map(headKey);
  const c = (name: string) => col(keys, name);
  const present = (xs: number[]) => xs.filter((i) => i >= 0);
  const fieldsOf = (m: Partial<Record<TextField, string>>) => {
    const out: Partial<Record<TextField, number>> = {};
    for (const [f, name] of Object.entries(m) as [TextField, string][]) {
      const i = c(name);
      if (i >= 0) out[f] = i;
    }
    return out;
  };
  const extraOf = (m: [string, string][]) =>
    m.map(([k, name]) => [k, c(name)] as [string, number]).filter(([, i]) => i >= 0);

  if (format === "gold") {
    return {
      phones: present([c("رقم الجوال"), c("الجوال الدولي"), c("رابط واتساب")]),
      cityRaw: present([c("مدينة الإقامة"), c("مدينة المكتب")]),
      fields: fieldsOf({
        full_name: "الاسم الكامل",
        licence_no: "رقم الرخصة",
        licence_status: "حالة الرخصة",
        licence_expiry: "انتهاء الرخصة (ميلادي)",
        membership: "عضوية هيئة المحامين",
        office_name: "اسم المكتب",
        office_city: "مدينة المكتب",
        district: "منطقة المكتب",
        verification: "حالة التحقق والمطابقة",
        entity_type: "نوع الكيان المهني (الهيئة)",
        email: "البريد الإلكتروني للمنشأة",
      }),
      extra: extraOf([
        ["licence_expiry_hijri", "انتهاء الرخصة (هجري)"],
        ["firm_registry", "سجل المنشأة (الهيئة)"],
        ["office_street", "شارع المكتب"],
        ["qualification", "المؤهل"],
        ["college", "الكلية"],
        ["specialty", "التخصص"],
        ["accreditations", "الاعتمادات المهنية (الهيئة)"],
        ["firm_mobile", "جوال المنشأة المعتمدة"],
        ["website", "الموقع الإلكتروني للمنشأة"],
        ["national_address", "العنوان الوطني للمنشأة"],
        ["source_updated", "تاريخ آخر تحديث"],
      ]),
      isLawyer: () => true,
      isFirm: false,
      officeCityFromCity: false,
    };
  }

  if (format === "firms") {
    return {
      phones: present(FIRMS_PHONES.map(c)),
      cityRaw: present([c("المدينة")]),
      fields: fieldsOf({
        office_name: FIRMS_NAME,
        full_name: "اسم المالك / المدير المسؤول",
        email: "البريد الإلكتروني الرسمي",
        entity_type: "نوع الكيان المهني",
        district: "الحي",
      }),
      extra: extraOf([
        ["firm_id", "معرف المنشأة"],
        ["landline", "هاتف المنشأة الثابت"],
        ["website", "الموقع الإلكتروني"],
        ["compliance_officer", "اسم ضابط الالتزام"],
        ["compliance_email", "بريد ضابط الالتزام"],
        ["street", "الشارع"],
        ["building_no", "رقم المبنى"],
        ["postal_code", "الرمز البريدي"],
        ["additional_no", "الرقم الإضافي"],
        ["national_address", "العنوان الوطني الكامل (للفوترة الضريبية)"],
        ["fax", "فاكس"],
        ["services", "الخدمات القانونية المعتمدة"],
        ["about", "نبذة المنشأة"],
        ["sba_url", "رابط المنشأة في الهيئة"],
      ]),
      isLawyer: () => false,
      isFirm: true,
      officeCityFromCity: true,
    };
  }

  // generic: by header meaning; every other non-blank column goes to extra
  const name = nameColumn(keys);
  const phones = phoneColumns(keys);
  const find = (re: RegExp, not?: RegExp) => keys.findIndex((k) => re.test(k) && !(not && not.test(k)));
  const residence = find(/مدينة الإقامة|مدينة الاقامة/);
  const officeCity = find(/مدينة المكتب|office city/i);
  const city = find(/^(المدينة|مدينة|city)$/i);
  const expiryGreg = find(/انتهاء.*(ميلادي)|expiry|expiration/i);
  const fields: Partial<Record<TextField, number>> = {};
  const put = (f: TextField, i: number) => {
    if (i >= 0) fields[f] = i;
  };
  put("full_name", name);
  put("office_name", find(/اسم المكتب|اسم المنشأ|office name|firm name/i));
  put("office_city", officeCity);
  put("district", find(/منطقة المكتب|^الحي$|district/i));
  put("licence_no", find(/رقم الترخيص|رقم الرخصة|licen[cs]e (no|number)/i));
  put("licence_status", find(/حالة الترخيص|حالة الرخصة|licen[cs]e status/i));
  put("licence_expiry", expiryGreg);
  put("membership", find(/عضوية/));
  put("verification", find(/التحقق|verification/i));
  put("entity_type", find(/نوع الكيان/));
  put("email", find(/البريد|e-?mail/i, /ضابط/));
  const used = new Set<number>([...phones, ...Object.values(fields), residence, officeCity, city].filter((i) => i >= 0));
  const extra: [string, number][] = [];
  keys.forEach((k, i) => {
    if (used.has(i) || !k || /^#/.test(k)) return;
    extra.push([k.slice(0, EXTRA_KEY_CAP), i]);
  });
  return {
    phones,
    cityRaw: [residence, city, officeCity].filter((i) => i >= 0),
    fields,
    extra,
    isLawyer: (x) => Boolean(x.licence_no),
    isFirm: false,
    officeCityFromCity: false,
  };
}

/* ── rows → contacts ─────────────────────────────────────────────────────── */

const FILLABLE: readonly TextField[] = [
  "full_name",
  "office_name",
  "office_city",
  "district",
  "licence_no",
  "licence_status",
  "licence_expiry",
  "membership",
  "verification",
  "entity_type",
  "email",
];

/** Later rows of the same phone fill the first row's blanks (city, city_raw and region together). */
function fillBlanks(into: OutreachContactInput, from: OutreachContactInput): void {
  for (const f of FILLABLE) if (into[f] === null && from[f] !== null) into[f] = from[f];
  if (into.city_raw === null && into.city === null && (from.city_raw !== null || from.city !== null)) {
    into.city = from.city;
    into.city_raw = from.city_raw;
    into.region = from.region;
  }
  into.is_lawyer = into.is_lawyer || from.is_lawyer;
  into.is_firm = into.is_firm || from.is_firm;
  for (const [k, v] of Object.entries(from.extra)) {
    if (Object.keys(into.extra).length >= EXTRA_MAX_KEYS) break;
    if (!Object.prototype.hasOwnProperty.call(into.extra, k)) into.extra = { ...into.extra, [k]: v };
  }
}

/**
 * `rows` is the parsed file, header first. `line` in `invalid` is the record
 * number with the header as line 1 (a blank record is skipped, not invalid).
 * A row with no phone value at all is `no_phone`; one whose phone cells hold
 * no valid Saudi mobile is `bad_phone`. The same phone twice in the file: the
 * first row wins, later rows fill its blanks, `dupInFile` counts them.
 */
export function rowsToContacts(
  rows: string[][],
  format: ImportFormat,
): { contacts: OutreachContactInput[]; invalid: InvalidRow[]; dupInFile: number } {
  const contacts: OutreachContactInput[] = [];
  const invalid: InvalidRow[] = [];
  let dupInFile = 0;
  if (!Array.isArray(rows) || rows.length === 0) return { contacts, invalid, dupInFile };
  const plan = buildPlan(rows[0] ?? [], format);
  const byPhone = new Map<string, OutreachContactInput>();

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.every((cell) => cleanText(cell) === null)) continue;
    const line = r + 1;

    let phone: string | null = null;
    let anyPhone = false;
    for (const i of plan.phones) {
      const cell = row[i];
      if (cleanText(cell) === null) continue;
      anyPhone = true;
      phone = normalizeSaudiMobile(cell);
      if (phone) break;
    }
    if (!phone) {
      invalid.push({ line, reason: anyPhone ? "bad_phone" : "no_phone" });
      continue;
    }

    let cityRaw: string | null = null;
    for (const i of plan.cityRaw) {
      cityRaw = cleanText(row[i]);
      if (cityRaw) break;
    }
    const resolved = resolveCity(cityRaw);
    const contact: OutreachContactInput = {
      phone_e164: phone,
      full_name: null,
      is_lawyer: false,
      is_firm: plan.isFirm,
      city: resolved.city,
      city_raw: resolved.city ? cityRaw : null,
      region: resolved.region,
      office_name: null,
      office_city: null,
      district: null,
      licence_no: null,
      licence_status: null,
      licence_expiry: null,
      membership: null,
      verification: null,
      entity_type: null,
      email: null,
      source: format,
      extra: {},
    };
    for (const [f, i] of Object.entries(plan.fields) as [TextField, number][]) contact[f] = cleanText(row[i]);
    if (plan.officeCityFromCity && contact.office_city === null) contact.office_city = resolved.city;
    contact.is_lawyer = plan.isLawyer(contact);
    const extra = new Map<string, string>();
    for (const [k, i] of plan.extra) {
      if (extra.size >= EXTRA_MAX_KEYS) break;
      const v = cleanText(row[i]);
      if (v !== null) extra.set(k, v);
    }
    contact.extra = Object.fromEntries(extra);

    const first = byPhone.get(phone);
    if (first) {
      dupInFile += 1;
      fillBlanks(first, contact);
      continue;
    }
    byPhone.set(phone, contact);
    contacts.push(contact);
  }
  return { contacts, invalid, dupInFile };
}

/* ── server-side re-validation ───────────────────────────────────────────── */

function bool(v: unknown): boolean {
  return v === true;
}

/**
 * A client row re-validated on the server: the phone re-normalized (null →
 * the row is rejected), every text cleaned and capped, city / region
 * re-derived from `city_raw` (or `city`) with `resolveCity` — the client's
 * region is ignored — `source` one of gold / firms / generic / manual, and
 * `extra` a plain object of at most 30 string values ≤ 500 chars.
 */
export function sanitizeContactInput(x: unknown): OutreachContactInput | null {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  const phone = normalizeSaudiMobile(o.phone_e164);
  if (!phone) return null;
  const source = typeof o.source === "string" && SOURCES.has(o.source) ? (o.source as OutreachContactInput["source"]) : null;
  if (!source) return null;

  const cityRaw = cleanText(o.city_raw) ?? cleanText(o.city);
  const resolved = resolveCity(cityRaw);

  const extra = new Map<string, string>();
  const rawExtra = o.extra;
  if (rawExtra && typeof rawExtra === "object" && !Array.isArray(rawExtra)) {
    for (const [k, v] of Object.entries(rawExtra as Record<string, unknown>)) {
      if (extra.size >= EXTRA_MAX_KEYS) break;
      const key = cleanText(k);
      const val = typeof v === "string" || typeof v === "number" ? cleanText(v) : null;
      if (key === null || val === null) continue;
      const kk = key.slice(0, EXTRA_KEY_CAP);
      if (!extra.has(kk)) extra.set(kk, val);
    }
  }

  return {
    phone_e164: phone,
    full_name: cleanText(o.full_name),
    is_lawyer: bool(o.is_lawyer),
    is_firm: bool(o.is_firm),
    city: resolved.city,
    city_raw: resolved.city ? cityRaw : null,
    region: resolved.region,
    office_name: cleanText(o.office_name),
    office_city: cleanText(o.office_city),
    district: cleanText(o.district),
    licence_no: cleanText(o.licence_no),
    licence_status: cleanText(o.licence_status),
    licence_expiry: cleanText(o.licence_expiry),
    membership: cleanText(o.membership),
    verification: cleanText(o.verification),
    entity_type: cleanText(o.entity_type),
    email: cleanText(o.email),
    source,
    extra: Object.fromEntries(extra),
  };
}
