/**
 * outreachUi.test.ts — pure helpers of /dashboard/admin/outreach.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/outreach/outreachUi.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  activeFilterCount,
  campaignProgress,
  chunk,
  cleanFilters,
  contactsSearchBody,
  createdSkippedNote,
  previewSkippedNote,
  countInvalid,
  decodeCsvBytes,
  extraFiltersLabel,
  defaultMapping,
  fmtElapsed,
  greetingName,
  isHttpsUrl,
  isSpreadsheetFile,
  mediaLabel,
  optOutModeOf,
  pickNoteOf,
  withOptOutMode,
  withReplied,
  mappingProblems,
  parseKeywords,
  sameFilters,
  previewParams,
  renderBody,
  segmentTemplate,
  sortReplies,
} from "./outreachUi.ts";
import type { OutreachTemplate, VarSource } from "./types.ts";
// builder B's server module: the preview here mirrors its rules (it imports
// node:crypto, so the browser cannot use it directly). Parity is pinned below.
import * as server from "../../../../lib/outreach/zernioOutreach.ts";

const TEMPLATE: OutreachTemplate = {
  name: "lawyer_intro",
  language: "ar",
  status: "APPROVED",
  category: "MARKETING",
  header: { format: "IMAGE", sampleUrl: "https://example.test/h.jpg", varCount: 0 },
  body: { text: "حياك الله أ. {{1}}،\nنظامي في {{2}} يقدّم لك…", varCount: 2 },
  footer: "للإيقاف اضغط «إيقاف العرض»",
  buttons: [
    { type: "QUICK_REPLY", text: "الفيديو والبروشور", hasVar: false },
    { type: "QUICK_REPLY", text: "إيقاف العرض", hasVar: false },
  ],
  paramCount: 2,
  paramSlots: [
    { slot: 1, where: "body", label: "متغير النص {{1}}", example: "محمد" },
    { slot: 2, where: "body", label: "متغير النص {{2}}", example: "الرياض" },
  ],
};

const TEXT_HEADER: OutreachTemplate = {
  ...TEMPLATE,
  header: { format: "TEXT", text: "مرحباً {{1}}", varCount: 1 },
  body: { text: "أ. {{1}} من {{2}}", varCount: 2 },
  paramCount: 3,
  paramSlots: [
    { slot: 1, where: "header", label: "متغير العنوان {{1}}", example: "زميلنا" },
    { slot: 2, where: "body", label: "متغير النص {{1}}", example: "محمد" },
    { slot: 3, where: "body", label: "متغير النص {{2}}", example: "جدة" },
  ],
};

test("chunk splits an import into 500-row pieces, last one short", () => {
  const rows = Array.from({ length: 1203 }, (_, i) => i);
  const parts = chunk(rows, 500);
  assert.deepEqual(parts.map((p) => p.length), [500, 500, 203]);
  assert.equal(parts[2][0], 1000);
  assert.deepEqual(chunk([], 500), []);
  assert.throws(() => chunk([1], 0), RangeError);
});

test("spreadsheet files are recognised so the page can ask for CSV UTF-8", () => {
  for (const n of ["lawyers.xlsx", "LAWYERS.XLS", "a.xlsm", "b.ods"]) assert.equal(isSpreadsheetFile(n), true, n);
  for (const n of ["lawyers.csv", "x.txt", "xlsx.csv"]) assert.equal(isSpreadsheetFile(n), false, n);
});

test("decodeCsvBytes reads UTF-8 and falls back to Windows-1256 (Excel's Arabic CSV)", () => {
  const utf8 = new TextEncoder().encode("الاسم,الجوال\nمحمد,0551234567");
  assert.deepEqual(decodeCsvBytes(utf8), { text: "الاسم,الجوال\nمحمد,0551234567", encoding: "utf-8" });
  // «محمد» in Windows-1256: E3 CD E3 CF
  const cp1256 = new Uint8Array([0xe3, 0xcd, 0xe3, 0xcf, 0x2c, 0x35]);
  const r = decodeCsvBytes(cp1256);
  assert.equal(r.encoding, "windows-1256");
  assert.equal(r.text, "محمد,5");
});

test("countInvalid splits the importer's invalid rows by reason", () => {
  assert.deepEqual(countInvalid([{ reason: "no_phone" }, { reason: "bad_phone" }, { reason: "bad_phone" }]), { no_phone: 1, bad_phone: 2 });
});

test("cleanFilters keeps only what narrows the list; the query carries it as JSON", () => {
  const f = cleanFilters({
    q: "  ",
    regions: ["riyadh"],
    cities: [],
    kind: "any",
    sent: "never",
    sentCountMin: Number.NaN,
    template: "",
    templateMode: "not_sent",
    includeOptedOut: false,
    order: "created_desc",
  });
  assert.deepEqual(f, { regions: ["riyadh"], sent: "never" });
  assert.deepEqual(contactsSearchBody({ regions: ["riyadh"], q: "  ", kind: "any" }, 50, 100), {
    filters: { regions: ["riyadh"] },
    limit: 50,
    offset: 100,
  });
  assert.equal(activeFilterCount({ regions: ["riyadh"], template: "t", templateMode: "sent", order: "name" }), 2);
});

test("cleanFilters (review C1): a template with no mode is sent as templateMode not_sent, like the dropdown shows", () => {
  assert.deepEqual(cleanFilters({ template: "promo_b" }), { template: "promo_b", templateMode: "not_sent" });
  assert.deepEqual(cleanFilters({ template: "promo_b", templateMode: "sent" }), { template: "promo_b", templateMode: "sent" });
  assert.equal(sameFilters({ template: "promo_b" }, { template: "promo_b", templateMode: "not_sent" }), true);
  assert.equal(sameFilters({ template: "promo_b" }, { template: "promo_b", templateMode: "sent" }), false);
});

test("the contact list searches by POST (review M2): no filters, name or phone in a URL", () => {
  const src = readFileSync(new URL("./ContactsTab.tsx", import.meta.url), "utf8");
  assert.equal(/`contacts\?/.test(src), false, "no GET contacts?… left");
  assert.ok(src.includes('call<{ rows: ContactRow[]; total: number }>("contacts/search", jsonInit("POST", contactsSearchBody('), "the page list");
  assert.equal(/\bcontacts\?filters=/.test(src.replace(/\/\*[\s\S]*?\*\//g, "")), false);
  // the GET list is gone (a 405 now): no page of this folder may still ask for it
  for (const f of readdirSync(new URL(".", import.meta.url)).filter((n) => n.endsWith(".tsx"))) {
    const code = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    assert.equal(/["'`]contacts\?/.test(code), false, `${f} still calls GET contacts?…`);
    assert.equal(/call<[^>]*>\(\s*["'`]contacts["'`]\s*\)/.test(code), false, `${f} calls GET contacts`);
  }
});

test("SettingsTab (review I2 / M10): the shared-number note, and the interval floor of 2 s", () => {
  const src = readFileSync(new URL("./SettingsTab.tsx", import.meta.url), "utf8");
  // the exact note under the daily limit (the section hint already said "رموز التسجيل", and the stop label "اتركه")
  assert.ok(src.includes("هذا الرقم يرسل رموز التسجيل أيضاً، فاترك في الحد اليومي متسعاً لها"), "the note under the daily limit");
  assert.ok(src.includes("«إيقاف» و«ايقاف» تُضافان دائماً"), "M5: the keywords hint says the two words are always kept");
  assert.equal(src.includes("أدخل كلمة إيقاف واحدة على الأقل"), false, "M5: an empty list is fine — the server keeps the two words");
  assert.ok(src.includes("intervalMs < 2000"), "the page refuses under 2 s, like the server");
  assert.ok(/id="st-interval" type="number" min=\{2\}/.test(src));
  assert.equal(src.includes("intervalMs < 1000"), false);
});

test("sameFilters ignores blanks, defaults, key order and list order", () => {
  assert.equal(sameFilters({ q: "" }, {}), true, "typing then clearing the search is not a change");
  assert.equal(sameFilters({ kind: "any", order: "created_desc" }, {}), true);
  assert.equal(sameFilters({ regions: ["riyadh", "makkah"], sent: "never" }, { sent: "never", regions: ["makkah", "riyadh"] }), true);
  assert.equal(sameFilters({ regions: ["riyadh"] }, { regions: ["makkah"] }), false);
  assert.equal(sameFilters({ q: "محمد" }, {}), false);
});

test("replies: call requests, then un-answered video/brochure, then text, then answered, then stops", () => {
  const r = (id: string, kind: string, auto: string | null, at: string) => ({ id, kind, auto_reply_status: auto, received_at: at }) as never;
  const sorted = sortReplies([
    r("stop", "stop", null, "2026-12-07T10:00:00Z"),
    r("vb-sent", "video_brochure", "sent", "2026-12-07T10:00:00Z"),
    r("text", "text", null, "2026-12-07T10:00:00Z"),
    r("vb-none", "video_brochure", null, "2026-12-07T09:00:00Z"),
    r("call-old", "call_request", null, "2026-12-07T08:00:00Z"),
    r("call-new", "call_request", null, "2026-12-07T11:00:00Z"),
  ]) as unknown as { id: string }[];
  assert.deepEqual(sorted.map((x) => x.id), ["call-new", "call-old", "vb-none", "text", "vb-sent", "stop"]);
});

test("campaignProgress counts finished, waiting and the percentage", () => {
  const p = campaignProgress({ queued: 40, sending: 1, sent: 30, delivered: 20, read: 5, failed: 3, skipped: 1 }, 100);
  assert.equal(p.sentOk, 55);
  assert.equal(p.delivered, 25);
  assert.equal(p.waiting, 41);
  assert.equal(p.finished, 59);
  assert.equal(p.pct, 59);
  assert.equal(campaignProgress(undefined, 0).pct, 0);
});

test("settings helpers: https only, keywords split on commas and lines", () => {
  assert.equal(isHttpsUrl("https://nezamy.sa/video"), true);
  assert.equal(isHttpsUrl("http://nezamy.sa/video"), false);
  assert.equal(isHttpsUrl("javascript:alert(1)"), false);
  assert.equal(isHttpsUrl("nezamy.sa"), false);
  assert.deepEqual(parseKeywords("إيقاف، stop\n\nالغاء, stop ,  إيقاف   العرض"), ["إيقاف", "stop", "الغاء", "إيقاف العرض"]);
});

test("fmtElapsed", () => {
  assert.equal(fmtElapsed(0), "00:00");
  assert.equal(fmtElapsed(75_000), "01:15");
  assert.equal(fmtElapsed(3_725_000), "1:02:05");
});

test("greeting names: titles dropped, «عبد …» and «آل …» kept together, organisations get the fallback", () => {
  assert.equal(greetingName("محمد بن سعد العتيبي", "first"), "محمد");
  assert.equal(greetingName("محمد بن سعد العتيبي", "first_last"), "محمد العتيبي");
  assert.equal(greetingName("المحامي عبد الله  محمد القحطاني", "first"), "عبد الله");
  assert.equal(greetingName("عبد الله محمد القحطاني", "first_last"), "عبد الله القحطاني");
  assert.equal(greetingName("فهد بن عبدالعزيز آل سعود", "first_last"), "فهد آل سعود");
  assert.equal(greetingName("سارة", "first_last"), "سارة");
  assert.equal(greetingName("مكتب العدل للمحاماة", "first_last"), "");
  assert.equal(greetingName(null, "first_last"), "");
});

test("default mapping: body {{1}} is the first + last name with «الزميل»; others take the example", () => {
  assert.deepEqual(defaultMapping(TEMPLATE), [
    { kind: "field", field: "first_last", fallback: "الزميل" },
    { kind: "text", value: "الرياض" },
  ]);
  // with a text header, the body's {{1}} is slot 2
  assert.deepEqual(defaultMapping(TEXT_HEADER), [
    { kind: "text", value: "زميلنا" },
    { kind: "field", field: "first_last", fallback: "الزميل" },
    { kind: "text", value: "جدة" },
  ]);
});

test("preview fills the body, uses the fallback for a missing name, and leaves {{n}} for a missing param", () => {
  const mapping: VarSource[] = [
    { kind: "field", field: "first_last", fallback: "الزميل" },
    { kind: "field", field: "city", fallback: "مدينتك" },
  ];
  const named = previewParams(TEMPLATE, mapping, { full_name: "خالد بن فهد الدوسري", city: "الدمام", office_name: null });
  assert.deepEqual(named, ["خالد الدوسري", "الدمام"]);
  assert.equal(renderBody(TEMPLATE, named), "حياك الله أ. خالد الدوسري،\nنظامي في الدمام يقدّم لك…");
  const blank = previewParams(TEMPLATE, mapping, { full_name: null, city: "  ", office_name: null });
  assert.deepEqual(blank, ["الزميل", "مدينتك"]);
  assert.equal(renderBody(TEMPLATE, ["فقط"]), "حياك الله أ. فقط،\nنظامي في {{2}} يقدّم لك…");
  // whitespace inside a value is collapsed, as WhatsApp requires
  assert.deepEqual(previewParams(TEMPLATE, [{ kind: "text", value: " سطر\nثانٍ   هنا " }, { kind: "text", value: "x" }], blank as never), ["سطر ثانٍ هنا", "x"]);
  // a text header shifts the body's params by its own variables
  assert.equal(renderBody(TEXT_HEADER, ["زميلنا", "محمد", "جدة"]), "أ. محمد من جدة");
});

test("segmentTemplate marks each variable for highlighting", () => {
  assert.deepEqual(segmentTemplate("أ. {{1}} و{{ 2 }}.", null, 0), [
    { kind: "text", text: "أ. " },
    { kind: "var", n: 1, value: null },
    { kind: "text", text: " و" },
    { kind: "var", n: 2, value: null },
    { kind: "text", text: "." },
  ]);
});

test("mappingProblems blocks a blank fixed text, a field without fallback, and a short mapping", () => {
  assert.deepEqual(mappingProblems(TEMPLATE, defaultMapping(TEMPLATE)), []);
  const bad = mappingProblems(TEMPLATE, [
    { kind: "field", field: "first_last", fallback: "  " },
    { kind: "text", value: "\n\t" },
  ]);
  assert.equal(bad.length, 2);
  assert.match(bad[0], /متغير النص \{\{1\}\}/);
  assert.equal(mappingProblems(TEMPLATE, [{ kind: "text", value: "x" }]).length, 1, "a short mapping is refused");
});

test("parity with the server (builder B's zernioOutreach.ts): names, params and the rendered body", () => {
  const names = [
    "محمد بن سعد العتيبي",
    "المحامي عبد الرحمن بن محمد آل سعود",
    "الأستاذة نورة عبدالله الشهري",
    "د. خالد (المستشار) الحربي",
    "عبد",
    "مكتب العدل للمحاماة",
    "  سارة   ",
    "أبو بكر الصديق",
    "مُحَمَّد الـقحطاني",
    "",
    null,
  ];
  for (const n of names) {
    for (const mode of ["first", "first_last"] as const) {
      assert.equal(greetingName(n, mode), server.greetingName(n, mode), `${mode} of ${JSON.stringify(n)}`);
    }
  }
  const raw = {
    name: "lawyer_intro",
    language: "ar",
    status: "APPROVED",
    category: "MARKETING",
    components: [
      { type: "HEADER", format: "TEXT", text: "مرحباً {{1}}", example: { header_text: ["زميلنا"] } },
      { type: "BODY", text: "أ. {{1}} من {{3}}، ونظامي في {{3}} — {{2}}", example: { body_text: [["محمد", "شكراً", "جدة"]] } },
      { type: "BUTTONS", buttons: [{ type: "URL", text: "زيارة", url: "https://nezamy.sa/{{1}}", example: ["x"] }, { type: "QUICK_REPLY", text: "إيقاف العرض" }] },
    ],
  };
  const t = server.parseTemplate(raw);
  assert.ok(t, "the server parses the sample template");
  const mapping = defaultMapping(t);
  assert.equal(mapping.length, t.paramCount);
  const contacts = [
    { full_name: "المحامي فهد بن عبدالعزيز آل سعود", city: "الرياض", office_name: "مكتب فهد" },
    { full_name: null, city: null, office_name: null },
    { full_name: "شركة المحاماة الحديثة", city: " جدة ", office_name: null },
  ];
  for (const c of contacts) {
    for (const m of [mapping, mapping.map((x, i) => (i === 2 ? ({ kind: "field", field: "city", fallback: "مدينتك" } as VarSource) : x))]) {
      const built = server.buildParams(t, m, c);
      assert.ok(Array.isArray(built), JSON.stringify(built));
      assert.deepEqual(previewParams(t, m, c), built, `params for ${JSON.stringify(c.full_name)}`);
      assert.equal(renderBody(t, built), server.renderPreview(t, built));
    }
  }
  // defaultMapping and mappingProblems agree with what buildParams accepts
  assert.deepEqual(mappingProblems(t, mapping), []);
});

test("the outreach UI never uses the themed gray tokens for text (dark-mode trap)", () => {
  const dir = new URL("./", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
  assert.ok(files.length >= 5, "the page and its components are .tsx files here");
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.doesNotMatch(src, /\btext-(?:gray|slate)-(?:50|100|200)\b/, `${f} uses a themed gray text token`);
    assert.doesNotMatch(src, /dangerouslySetInnerHTML/, `${f} must not inject HTML`);
    assert.doesNotMatch(src, /console\.(log|info|debug)\(/, `${f} must not log contact data`);
  }
});

test("createdSkippedNote (review C3): the create result says who was left out, already-sent among them", () => {
  assert.equal(createdSkippedNote({ optedOut: 0, alreadySent: 0, missing: 0 }), null);
  assert.equal(createdSkippedNote(null), null);
  assert.equal(createdSkippedNote(undefined), null);
  const note = createdSkippedNote({ optedOut: 2, alreadySent: 5, missing: 1 }) ?? "";
  assert.match(note, /وصلهم هذا القالب من قبل/);
  assert.ok(note.includes("5") && note.includes("2") && note.includes("1"), note);
  const onlySent = createdSkippedNote({ optedOut: 0, alreadySent: 3, missing: 0 }) ?? "";
  assert.match(onlySent, /وصلهم هذا القالب من قبل/);
  assert.doesNotMatch(onlySent, /أوقف|حُذف/, "only the non-zero reasons");
});

test("the campaign pages (builder C's gap): the room left uses the server's dailyLimit and sent24h; the create shows skipped.alreadySent", () => {
  const tab = readFileSync(new URL("./CampaignsTab.tsx", import.meta.url), "utf8");
  assert.ok(tab.includes('setDailyLimit(typeof r.body.dailyLimit === "number" ? r.body.dailyLimit : null)'));
  assert.ok(tab.includes("dailyLimit={dailyLimit}"), "passed to the create form");
  assert.ok(tab.includes("createdSkippedNote("), "the create result notice");
  assert.equal(tab.includes("Not in the contract today"), false, "the route returns it now");
  const create = readFileSync(new URL("./CampaignCreate.tsx", import.meta.url), "utf8");
  assert.ok(create.includes("const limit = dailyLimit ?? settings?.daily_limit ?? null;"), "the server's number first");
  assert.ok(create.includes("onCreated(r.body.campaign, r.body.skipped ?? null)"), "skipped reaches the result notice");
});

// Owner's note 4 (2026-12-08): the confirmation said "10 recipients" while
// the create then dropped those who already had the template.
test("previewSkippedNote: the confirmation names who will not receive it, only the non-zero reasons", () => {
  assert.equal(previewSkippedNote({ optedOut: 0, alreadySent: 0, missing: 0 }), null);
  assert.equal(previewSkippedNote(null), null);
  const note = previewSkippedNote({ optedOut: 1, alreadySent: 4, missing: 0 }) ?? "";
  assert.match(note, /^لن يصل القالب إلى: /);
  assert.match(note, /4 وصلهم هذا القالب من قبل/);
  assert.match(note, /1 أوقفوا رسائل العرض/);
  assert.doesNotMatch(note, /حُذف/);
});

test("note 4 — the create form confirms the server's count (dryRun) and offers the super admin's re-test", () => {
  const create = readFileSync(new URL("./CampaignCreate.tsx", import.meta.url), "utf8");
  assert.ok(create.includes("dryRun: true"), "the confirmation asks the server who would receive it");
  assert.ok(create.includes("preview.eligible"), "the count shown is the server's");
  assert.ok(create.includes("previewSkippedNote("), "and who is left out");
  assert.match(create, /disabled=\{!ack \|\| creating \|\| !preview \|\| previewBusy \|\| preview\.eligible === 0\}/, "no create before the count arrived, nor for nobody");
  assert.ok(create.includes("preview?.retestOffer || retest"), "the re-test box shows only when the server offers it");
  assert.match(create, /retest,\s*\n/, "create sends the choice");
  assert.equal(create.includes("{fmtNum(recipients)}</span> بالضبط"), false, "the picked count is no longer presented as the recipients");
  const settings = readFileSync(new URL("./SettingsTab.tsx", import.meta.url), "utf8");
  assert.ok(settings.includes("test_phones"), "the test numbers field");
  assert.ok(settings.includes("disabled={!superAdmin}"), "editable by a super admin only");
  assert.ok(settings.includes("...(superAdmin && testPhonesSupported ? { test_phones:"), "only a super admin's save carries them");
});

// Owner's package 2026-12-07 §3 (P0 + item 2): the trigger buttons and the
// per-campaign auto-reply are edited in the settings; a campaign may choose.
test("§3 — the settings edit the triggers and each campaign kind's video, PDF, name, link and text", () => {
  const settings = readFileSync(new URL("./SettingsTab.tsx", import.meta.url), "utf8");
  assert.ok(settings.includes("كلمات/أزرار تشغيل الرد الآلي"), "the owner's field name");
  for (const field of ["video_url", "document_url", "document_name", "link_url"]) {
    assert.ok(settings.includes(`"${field}"`), field);
  }
  assert.ok(settings.includes("AUTO_REPLY_TRACKS.map("), "one editor per campaign kind");
  assert.ok(settings.includes("...(mediaSupported ? { trigger_keywords:"), "sent only once 20270101_20 ran");
  const create = readFileSync(new URL("./CampaignCreate.tsx", import.meta.url), "utf8");
  assert.ok(create.includes("autoReplyTrack: track || null"), "the create sends the chosen kind");
  assert.ok(create.includes("trackOfTemplate(t.name)"), "the choice starts at the kind the template's name gives");
});

// Owner's live test (2026-12-07): 12 replies showed as empty cards — they were
// voice notes (Zernio: message.attachments[0].type "audio", payload.voice true).
test("mediaLabel: what a reply with no text carried", () => {
  assert.equal(mediaLabel("audio", "true"), "رسالة صوتية");
  assert.equal(mediaLabel("audio", true), "رسالة صوتية");
  assert.equal(mediaLabel("audio", null), "مقطع صوتي");
  assert.equal(mediaLabel("image", null), "صورة");
  assert.equal(mediaLabel("video", null), "فيديو");
  assert.equal(mediaLabel("file", null), "ملف");
  assert.equal(mediaLabel("sticker", null), "ملصق");
  assert.equal(mediaLabel("share", null), "رابط مُشارَك");
  assert.equal(mediaLabel("location", null), "مرفق");
  assert.equal(mediaLabel(null, null), null);
  assert.equal(mediaLabel("", undefined), null);
});

test("the replies list reads the first attachment's type and voice flag from the stored event, and shows the label", () => {
  const route = readFileSync(new URL("../../../api/v1/admin/outreach/replies/route.ts", import.meta.url), "utf8");
  assert.ok(route.includes("media_type:raw->message->attachments->0->>type"), "media type");
  assert.ok(route.includes("media_voice:raw->message->attachments->0->payload->>voice"), "voice flag");
  assert.equal(/[\s,"]raw\s*[,"]/.test(route), false, "never the whole raw event");
  const tab = readFileSync(new URL("./RepliesTab.tsx", import.meta.url), "utf8");
  assert.ok(tab.includes("mediaLabel(r.media_type, r.media_voice)"));
});

// Owner's live test (2026-12-07): the «فلاتر إضافية» button promised العضوية
// and التوثيق, but those sections show only when the lists carry them.
test("extraFiltersLabel names only the extra filters that will show", () => {
  const base = { total: 1, optedOut: 0, regions: [], cities: [], templates: [] };
  assert.equal(
    extraFiltersLabel({ ...base, memberships: [], verifications: [] }),
    "فلاتر إضافية: القالب، عدد مرات الإرسال وتاريخه، المصدر",
  );
  assert.equal(
    extraFiltersLabel({ ...base, memberships: [{ value: "x", count: 1 }], verifications: [{ value: "y", count: 1 }] }),
    "فلاتر إضافية: القالب، عدد مرات الإرسال وتاريخه، العضوية، التوثيق، المصدر",
  );
  assert.equal(
    extraFiltersLabel({ ...base, memberships: [{ value: "x", count: 1 }], verifications: [] }),
    "فلاتر إضافية: القالب، عدد مرات الإرسال وتاريخه، العضوية، المصدر",
  );
  assert.equal(extraFiltersLabel(null), "فلاتر إضافية: القالب، عدد مرات الإرسال وتاريخه، المصدر");
  const panel = readFileSync(new URL("./FiltersPanel.tsx", import.meta.url), "utf8");
  assert.ok(panel.includes("extraFiltersLabel(facets)"));
  assert.equal(panel.includes("العضوية، التوثيق، المصدر\""), false, "no fixed label");
});

// Owner's live test (2026-12-07), on a phone: the tab row scrolled sideways
// with tabs out of sight, and the «جارٍ إرسال» banner hid under the fixed
// admin header (56 px + the safe area). And the template filter kept the
// templates of the page load: a campaign sent since did not appear.
test("the page: tabs wrap, the sending banner sits below the mobile header, the contacts tab reloads the lists", () => {
  const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
  const nav = page.slice(page.indexOf("<nav"), page.indexOf(">", page.indexOf("<nav")));
  assert.ok(nav.includes("flex-wrap"), "the tabs wrap");
  assert.equal(nav.includes("overflow-x-auto"), false, "no sideways scroll");
  assert.ok(page.includes("sticky top-[calc(56px+env(safe-area-inset-top))] z-20") && page.includes("lg:top-0"), "below the fixed mobile header");
  assert.ok(/if \(tab === "contacts"\) void loadFacets\(\)/.test(page), "the contacts tab reloads the facets");
});

/* ── «من أوقفوا العرض» and «طلب إيقاف العرض» in the contacts filters (20261231_20) ── */

test("optOutModeOf / withOptOutMode: hide, show, only — only always carries includeOptedOut", () => {
  assert.equal(optOutModeOf({}), "hide");
  assert.equal(optOutModeOf({ includeOptedOut: true }), "show");
  assert.equal(optOutModeOf({ includeOptedOut: true, optedOutOnly: true }), "only");
  assert.equal(optOutModeOf({ optedOutOnly: true }), "only");
  assert.deepEqual(withOptOutMode({ kind: "lawyer", includeOptedOut: true, optedOutOnly: true }, "hide"), { kind: "lawyer" });
  assert.deepEqual(withOptOutMode({ optedOutOnly: true }, "show"), { includeOptedOut: true });
  assert.deepEqual(withOptOutMode({}, "only"), { includeOptedOut: true, optedOutOnly: true });
});

test("withReplied: «طلب إيقاف العرض» shows the opted-out (they all are), other choices leave the mode alone", () => {
  assert.deepEqual(withReplied({}, "stop"), { replied: "stop", includeOptedOut: true });
  assert.deepEqual(withReplied({ includeOptedOut: true, optedOutOnly: true }, "stop"), { replied: "stop", includeOptedOut: true, optedOutOnly: true });
  assert.deepEqual(withReplied({}, "call_request"), { replied: "call_request" });
  assert.deepEqual(withReplied({ replied: "stop", includeOptedOut: true }, "any"), { replied: "any", includeOptedOut: true });
});

test("pickNoteOf: «هم فقط» blocks the pick; «طلب إيقاف العرض» with the opted-out shown says the pick leaves them out", () => {
  assert.equal(pickNoteOf({}), null);
  assert.equal(pickNoteOf({ includeOptedOut: true }), null);
  assert.equal(pickNoteOf({ replied: "call_request", includeOptedOut: true }), null);
  assert.equal(pickNoteOf({ includeOptedOut: true, optedOutOnly: true }), "only");
  assert.equal(pickNoteOf({ replied: "stop", includeOptedOut: true, optedOutOnly: true }), "only");
  // the list shows every stop-replier, the pick only those brought back in
  assert.equal(pickNoteOf({ replied: "stop", includeOptedOut: true }), "stop");
  assert.equal(pickNoteOf({ replied: "stop" }), null);
});

test("ContactsTab: the pick buttons follow pickNoteOf and say why", () => {
  const src = readFileSync(new URL("./ContactsTab.tsx", import.meta.url), "utf8");
  assert.match(src, /pickNoteOf\(applied\)/);
  assert.ok(src.includes("لا يشمل الاختيار من أوقفوا العرض"));
});

test("cleanFilters: optedOutOnly always goes with includeOptedOut; activeFilterCount counts the pair once", () => {
  assert.deepEqual(cleanFilters({ optedOutOnly: true }), { optedOutOnly: true, includeOptedOut: true });
  assert.equal(activeFilterCount({ optedOutOnly: true, includeOptedOut: true }), 1);
  assert.equal(activeFilterCount({ includeOptedOut: true }), 1);
  assert.equal(activeFilterCount({ replied: "stop", includeOptedOut: true }), 2);
});

test("FiltersPanel offers «طلب إيقاف العرض» in الردود and the three opt-out modes", () => {
  const src = readFileSync(new URL("./FiltersPanel.tsx", import.meta.url), "utf8");
  assert.match(src, /value="stop"/);
  assert.match(src, /withReplied\(/);
  assert.match(src, /withOptOutMode\(/);
  for (const m of ['value="hide"', 'value="show"', 'value="only"']) assert.ok(src.includes(m), m);
});
