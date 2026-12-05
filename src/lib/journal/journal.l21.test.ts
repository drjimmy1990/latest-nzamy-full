/**
 * journal.l21.test.ts — «المجلة التشريعية», batch l21-journal (library/journal
 * delivery of 30 Nov §1, owner v4.5 file 06 §2). The pure rules executed and
 * the wiring pinned in the source. Docker: supabase/tests/rls/
 * journal_media_load_l21.test.sql.
 *
 * NEGATIVE CONTROLS (run once by hand, each made the named test fail, then
 * reverted):
 *   - shapeEntryForViewer's visitor base given `sectionCode` → «the visitor's
 *     entry carries exactly …» fails;
 *   - viewerForIssue returning "subscriber" for a signed-out account →
 *     «the open window opens to SIGNED-IN accounts only» fails;
 *   - cleanLibraryPath accepting any https host → «library links: …» fails.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ENTRY_COLUMNS,
  ENTRY_GATE_COLUMNS,
  ISSUE_COLUMNS,
  JOURNAL_SECTIONS,
  VISITOR_ENTRY_KEYS,
  cleanLibraryPath,
  cleanMediaPath,
  dayStampAr,
  daysLeftAr,
  issueOpenToRegistered,
  libraryLinksFrom,
  libraryLinksToText,
  openUntilAllowed,
  openUntilFromInput,
  openWindowOnSend,
  parseEntryInput,
  pickFeatured,
  plusOneMonth,
  sectionLabel,
  shapeEntryForViewer,
  storedLibraryLinks,
  viewerForIssue,
  type JournalEntryRow,
} from "./journal.ts";
import { renderIssueHtml } from "./journalRender.ts";
import { mediaFileFor } from "./journalMediaPath.ts";
import { journalMenuAudience, liveMonitorHref, withJournalMenuRow, withJournalNavLink } from "../../constants/navigation.journal.ts";
import { FIRM_SIDEBAR, LAWYER_SIDEBAR } from "../../constants/navigation.sidebars.legal.ts";
import { CORPORATE_SIDEBAR } from "../../constants/navigation.sidebars.business.ts";
import { PUBLIC_NAV, LAWYER_NAV } from "../../constants/navigation.navbar.ts";

const SRC = join(import.meta.dirname, "..", "..");
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

const LINKS = [
  { label: "نظام المعاملات التجارية", url: "/laws/commercial-transactions-law-1448h" },
  { label: "المادة 37", url: "/laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-37", article: true },
];

const row = (over: Partial<JournalEntryRow> = {}): JournalEntryRow => ({
  id: "00000000-0000-0000-0000-000000000001",
  title: "نظام المعاملات التجارية",
  published_on: "2026-11-13",
  issuing_body: "مرسوم ملكي",
  source_url: "https://www.uqn.gov.sa/x",
  impact_lines: ["سطر أثر سري"],
  badge: "imminent_effect",
  effective_on: "2027-05-13",
  status: "approved",
  section_code: "04",
  image_path: "/journal/2026-11/news_commercial.webp",
  library_links: LINKS,
  ...over,
});

// ── who sees what (owner 11-29) ─────────────────────────────────────────────

test("the visitor's entry carries exactly id, title, date and picture — no impact, effective date, badge, section or link", () => {
  const v = shapeEntryForViewer(row(), "visitor")!;
  assert.deepEqual(Object.keys(v).sort(), [...VISITOR_ENTRY_KEYS].sort());
  assert.equal(v.imagePath, "/journal/2026-11/news_commercial.webp");
  const wire = JSON.stringify(v);
  for (const secret of ["سطر أثر سري", "2027-05-13", "imminent_effect", "/laws/", "uqn.gov.sa", "مرسوم ملكي", '"04"']) {
    assert.equal(wire.includes(secret), false, secret);
  }
});

test("a subscriber gets the section and the library links (cleaned) as well", () => {
  const s = shapeEntryForViewer(row(), "subscriber")!;
  assert.equal(s.sectionCode, "04");
  assert.deepEqual(s.libraryLinks, LINKS);
  const bad = shapeEntryForViewer(row({ library_links: [{ label: "x", url: "javascript:alert(1)" }, LINKS[0]], section_code: "77", image_path: "https://evil.example/x.webp" }), "subscriber")!;
  assert.deepEqual(bad.libraryLinks, [LINKS[0]], "a bad stored link is dropped, the good one kept");
  assert.equal(bad.sectionCode, null);
  assert.equal(bad.imagePath, null, "a remote picture is never shown");
});

test("the open window opens to SIGNED-IN accounts only, and only while it lasts", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const open = { open_to_registered_until: "2027-01-10T12:00:00Z" };
  const closed = { open_to_registered_until: "2026-12-01T00:00:00Z" };
  assert.equal(viewerForIssue("visitor", true, open, now), "subscriber");
  assert.equal(viewerForIssue("visitor", false, open, now), "visitor", "a visitor stays a visitor");
  assert.equal(viewerForIssue("visitor", true, closed, now), "visitor", "after the month: subscribers only");
  assert.equal(viewerForIssue("visitor", true, { open_to_registered_until: null }, now), "visitor");
  assert.equal(viewerForIssue("visitor", true, null, now), "visitor", "an item in no issue");
  assert.equal(viewerForIssue("subscriber", false, closed, now), "subscriber");
  assert.equal(issueOpenToRegistered({ open_to_registered_until: "not a date" }, now), false);
});

test("the first issue ever sent opens for one calendar month; any other, or a set date, stamps nothing", () => {
  const now = new Date("2026-12-02T09:00:00Z");
  assert.equal(openWindowOnSend({ open_to_registered_until: null }, 0, now), "2027-01-02T09:00:00.000Z");
  assert.equal(openWindowOnSend({ open_to_registered_until: null }, 1, now), null, "not the first issue");
  assert.equal(openWindowOnSend({ open_to_registered_until: "2027-02-01T00:00:00Z" }, 0, now), null, "the admin's date wins");
  assert.equal(plusOneMonth(new Date("2027-01-31T10:00:00Z")).toISOString(), "2027-02-28T10:00:00.000Z");
  assert.equal(plusOneMonth(new Date("2026-12-15T00:00:00Z")).toISOString(), "2027-01-15T00:00:00.000Z");
  assert.equal(openUntilFromInput("2027-01-05"), "2027-01-05T20:59:59.000Z", "to the end of that Riyadh day");
  assert.equal(openUntilFromInput(""), null);
  assert.equal(openUntilFromInput("05/01/2027"), undefined);
});

test("the admin may shorten or close the open window, never stretch it past one month from the sending", () => {
  const now = new Date("2026-12-02T09:00:00Z");
  assert.equal(openUntilAllowed(null, null, now), true, "closing is always allowed");
  assert.equal(openUntilAllowed("2026-12-20T20:59:59Z", "2026-12-01T09:00:00Z", now), true);
  assert.equal(openUntilAllowed("2027-01-01T20:59:59Z", "2026-12-01T09:00:00Z", now), true, "the end of the month's last day");
  assert.equal(openUntilAllowed("2027-01-05T20:59:59Z", "2026-12-01T09:00:00Z", now), false, "past one month");
  assert.equal(openUntilAllowed("2027-06-01T20:59:59Z", null, now), false, "before sending: one month from today at most");
  assert.equal(openUntilAllowed("not a date", null, now), false);
  const route = read("app/api/v1/admin/journal/issues/[id]/route.ts");
  assert.ok(route.indexOf("openUntilAllowed(until, issue.send_started_at ?? null, new Date(), issue.approved_at ?? null)") > route.indexOf("openUntilFromInput(b.open_to_registered_until)"));
});

// ── the admin form (20261220_60 rules) ──────────────────────────────────────

test("library links: /laws/ paths or https://nezamy.sa/laws/… only; textarea and array forms; plain-Arabic errors", () => {
  assert.equal(cleanLibraryPath("https://nezamy.sa/laws/a#a__art-3"), "/laws/a#a__art-3");
  assert.equal(cleanLibraryPath("https://www.nezamy.sa/laws/orders/x"), "/laws/orders/x");
  assert.equal(cleanLibraryPath("/laws/a"), "/laws/a");
  for (const bad of ["https://evil.example/laws/a", "javascript:alert(1)", "/blog/a", "/laws/", "/laws/a b", "/laws/../admin", "//evil.example/laws/a", "https://nezamy.sa:8443/laws/a"]) {
    assert.equal(cleanLibraryPath(bad), null, bad);
  }
  const text = libraryLinksFrom("نظام المعاملات التجارية | https://nezamy.sa/laws/commercial-transactions-law-1448h\n\nالمادة 37 | /laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-37\n");
  assert.deepEqual(text, { ok: true, value: LINKS });
  assert.deepEqual(libraryLinksFrom(LINKS), { ok: true, value: LINKS });
  assert.equal(libraryLinksToText(LINKS).split("\n").length, 2);
  assert.deepEqual(libraryLinksFrom(libraryLinksToText(LINKS)), { ok: true, value: LINKS }, "round trip");
  const long = "ن".repeat(216);
  assert.equal(libraryLinksFrom([{ label: long, url: "/laws/a" }]).ok, true, "the delivery's 216-character label fits");
  const err = (v: unknown) => {
    const r = libraryLinksFrom(v);
    return r.ok ? "" : r.error;
  };
  assert.match(err([{ label: "ن".repeat(301), url: "/laws/a" }]), /تسمية الرابط/);
  assert.match(err([{ label: "", url: "/laws/a" }]), /تسمية/);
  assert.match(err("بلا فاصل /laws/a"), /التسمية \| الرابط/);
  assert.match(err([{ label: "x", url: "https://evil.example/laws/a" }]), /\/laws\//);
  assert.match(err(Array.from({ length: 31 }, (_, i) => ({ label: `${i}`, url: "/laws/a" }))), /30/);
  assert.deepEqual(storedLibraryLinks("not an array"), []);
});

test("parseEntryInput: section, picture and links — what the database checks refuse is refused first", () => {
  const ok = parseEntryInput({ title: "خبر", published_on: "2026-11-13", section_code: "24", image_path: " /journal/2026-11/news_awqaf.webp ", library_links: LINKS });
  assert.ok(ok.ok);
  assert.equal(ok.ok && ok.value.section_code, "24");
  assert.equal(ok.ok && ok.value.image_path, "/journal/2026-11/news_awqaf.webp");
  const bad = (over: Record<string, unknown>) => {
    const r = parseEntryInput({ title: "خبر صالح", published_on: "2026-11-13", ...over });
    return r.ok ? "" : r.error;
  };
  assert.match(bad({ section_code: "30" }), /القسم/);
  assert.match(bad({ section_code: "98" }), /القسم/, "the principles / books codes are not news sections");
  assert.match(bad({ image_path: "https://evil.example/a.webp" }), /مسار الصورة/);
  assert.match(bad({ image_path: "/journal/2026-11/../../a.webp" }), /مسار الصورة/);
  assert.match(bad({ library_links: [{ label: "x", url: "javascript:alert(1)" }] }), /\/laws\//);
  const partial = parseEntryInput({ image_path: "" }, true);
  assert.deepEqual(partial, { ok: true, value: { image_path: null } });
});

test("the thirty library sections 00–29, named as in the library", () => {
  assert.equal(Object.keys(JOURNAL_SECTIONS).length, 30);
  assert.equal(sectionLabel("04"), "التجاري والشركات");
  assert.equal(sectionLabel("24"), "الاجتماعي والقطاع الثالث والأوقاف");
  assert.equal(sectionLabel("98"), "");
  assert.equal(cleanMediaPath("/journal/2026-11/news_ip.webp"), "/journal/2026-11/news_ip.webp");
  assert.equal(cleanMediaPath("/journal/2026-11/News IP.webp"), null);
  assert.equal(cleanMediaPath("/journal/2026-11/x.svg"), null, "no SVG (scriptable)");
});

test("date stamps and days left are deterministic (no Intl): same on the server and in the browser", () => {
  assert.deepEqual(dayStampAr("2027-05-13"), { day: "١٣", month: "مايو", year: "٢٠٢٧" });
  assert.equal(dayStampAr("2027-02-30"), null);
  assert.equal(daysLeftAr("2026-12-28", "2026-12-01"), "بعد ٢٧ يوماً");
  assert.equal(daysLeftAr("2026-12-01", "2026-12-01"), "اليوم");
  assert.equal(daysLeftAr("2026-11-27", "2026-12-01"), "حلّ تاريخه");
  assert.equal(daysLeftAr("2026-12-28", ""), "", "unknown today (before mount) → nothing");
});

// ── the print page / PDF ────────────────────────────────────────────────────

test("the issue page: the visitor gets pictures but no link or impact; the subscriber the links, absolute in the PDF", () => {
  const visitor = renderIssueHtml({
    title: "عدد", periodMonth: "2026-11-01", viewer: "visitor", coverPath: "/journal/2026-11/cover_a4.webp",
    entries: [shapeEntryForViewer(row(), "visitor")!],
  });
  assert.ok(visitor.includes('src="/journal/2026-11/news_commercial.webp"'));
  assert.ok(visitor.includes('src="/journal/2026-11/cover_a4.webp"'));
  for (const hidden of ["سطر أثر سري", "/laws/", "على نظامي", "المادة 37", "uqn.gov.sa"]) assert.equal(visitor.includes(hidden), false, hidden);
  assert.ok(visitor.includes("روابط المكتبة لمشتركي"));

  const pdf = renderIssueHtml({
    title: "عدد", periodMonth: "2026-11-01", viewer: "subscriber", forPdf: true, coverPath: "/journal/2026-11/cover_a4.webp",
    entries: [shapeEntryForViewer(row(), "subscriber")!],
    mediaSrc: (p) => `data:image/webp;base64,${Buffer.from(p).toString("base64")}`,
    siteHref: (p) => `https://site.example${p}`,
  });
  assert.ok(pdf.includes('href="https://site.example/laws/commercial-transactions-law-1448h"'));
  assert.ok(pdf.includes("على نظامي: نظام المعاملات التجارية"));
  assert.ok(pdf.includes('class="chip" href="https://site.example/laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-37"'));
  assert.equal(/src="\/journal\//.test(pdf), false, "the PDF loads no picture over the network");
  assert.ok(pdf.includes('src="data:image/webp;base64,'));
  assert.ok(pdf.includes("القسم: التجاري والشركات"));
});

test("mediaFileFor: a picture path resolves inside public/journal/ only", () => {
  const pub = join(ROOT, "public");
  assert.equal(mediaFileFor("/journal/2026-11/news_ip.webp", pub), join(pub, "journal", "2026-11", "news_ip.webp"));
  assert.equal(mediaFileFor("/journal/2026-11/../../../etc/passwd", pub), null);
  assert.equal(mediaFileFor("/icons/x.png", pub), null);
  assert.equal(mediaFileFor(null, pub), null);
});

// ── the delivered issue (20261220_61) ───────────────────────────────────────

test("the loader SQL: 12 drafts whose pictures ship with the site, links turned into /laws/ paths, approved rows guarded", () => {
  const sql = readFileSync(join(ROOT, "supabase/migrations/20261220_61_journal_load_2026_11.sql"), "utf8");
  const payload = JSON.parse(sql.slice(sql.indexOf("$journal_2026_11$") + "$journal_2026_11$".length, sql.lastIndexOf("$journal_2026_11$"))) as Array<
    { source_key: string; image_path: string; section_code: string; library_links: Array<{ url: string; label: string }>; impact_lines: string[]; title: string }
  >;
  assert.equal(payload.length, 12);
  for (const r of payload) {
    assert.ok(existsSync(join(ROOT, "public", r.image_path)), r.image_path);
    assert.ok(Object.hasOwn(JOURNAL_SECTIONS, r.section_code), r.section_code);
    assert.ok(r.library_links.length > 0 && r.library_links.every((l) => cleanLibraryPath(l.url) === l.url), r.source_key);
    const parsed = parseEntryInput({ title: r.title, published_on: "2026-11-01", impact_lines: r.impact_lines, library_links: r.library_links, section_code: r.section_code, image_path: r.image_path });
    assert.ok(parsed.ok, `${r.source_key}: ${parsed.ok ? "" : parsed.error}`);
  }
  for (const f of ["cover_a4.webp", "banner_16x9.webp", "social_card_4x5.png"]) assert.ok(existsSync(join(ROOT, "public/journal/2026-11", f)), f);
  assert.ok(sql.includes("and e.status = 'draft'"), "only drafts are refreshed");
  assert.ok(sql.includes("e.source_key is null and e.published_on = l.published_on and btrim(e.title) = l.title"), "a typed-in twin is skipped");
  assert.ok(sql.includes("'draft')"), "new rows are drafts");
  assert.equal(/'approved'/.test(sql.slice(sql.indexOf("-- ── 2. load"))), false, "the loader never approves");
});

test("ENTRY_COLUMNS / ISSUE_COLUMNS name exactly the columns 20261220_60 adds", () => {
  const sql = readFileSync(join(ROOT, "supabase/migrations/20261220_60_journal_media_links.sql"), "utf8");
  for (const c of ["source_key", "section_code", "image_path", "library_links", "is_featured"]) {
    assert.ok(ENTRY_COLUMNS.split(", ").includes(c), c);
    assert.ok(sql.includes(`add column if not exists ${c}`), c);
  }
  for (const c of ["cover_path", "banner_path", "social_path", "open_to_registered_until"]) {
    assert.ok(ISSUE_COLUMNS.split(", ").includes(c), c);
    assert.ok(new RegExp(`add column if not exists ${c}\\b`).test(sql), c);
  }
});

test("l26: the journal gate's columns are read apart (ENTRY_GATE_COLUMNS) — never by the public reads, which run before 20261226_20", () => {
  const gateCols = ENTRY_GATE_COLUMNS.split(", ");
  assert.deepEqual(gateCols, ["id", "auto_review_state", "auto_review_reason", "auto_checked_at", "returned_at", "returned_by"]);
  for (const c of gateCols.slice(1)) {
    assert.equal(ENTRY_COLUMNS.split(", ").includes(c), false, `${c} would blank /journal until the SQL runs (42703)`);
  }
  const sql = readFileSync(join(ROOT, "supabase/migrations/20261226_20_l26_journal_gate.sql"), "utf8");
  for (const c of gateCols.slice(1)) assert.ok(sql.includes(`add column if not exists ${c}`), c);
});

test("«أبرز العدد»: the marked items in issue order (at most 3), else the first three; the loader marks the mock-up's three", () => {
  const f = (ids: string, marked: string) => ids.split("").map((id) => ({ id, featured: marked.includes(id) }));
  assert.deepEqual(pickFeatured(f("abcdef", "dbf")), ["b", "d", "f"]);
  assert.deepEqual(pickFeatured(f("abcdef", "")), ["a", "b", "c"]);
  assert.deepEqual(pickFeatured(f("abcdef", "abcde")), ["a", "b", "c"]);
  assert.deepEqual(pickFeatured([]), []);
  const sql = readFileSync(join(ROOT, "supabase/migrations/20261220_61_journal_load_2026_11.sql"), "utf8");
  const payload = JSON.parse(sql.slice(sql.indexOf("$journal_2026_11$") + "$journal_2026_11$".length, sql.lastIndexOf("$journal_2026_11$"))) as Array<{ source_key: string; is_featured: boolean }>;
  assert.deepEqual(payload.filter((r) => r.is_featured).map((r) => r.source_key).sort(), ["2026-11/news_commercial", "2026-11/news_consumer", "2026-11/news_vehicles"]);
});

// ── menus (delivery §1.5) ───────────────────────────────────────────────────

// l23 (owner 1-Dec س٢٩): the lawyer AND the law firm only; the business menu is as written again.
// NEGATIVE CONTROL (run, FAILED as expected): journalMenuAudience back to
// `"corporate"` instead of `"firm"` made the firm and corporate asserts below fail.
test("the menu row: the lawyer's «راصد التشريعات» becomes «المجلة التشريعية»; the law firm gets it after «/laws»; nobody else; only while the journal is on", () => {
  const hrefs = (g: typeof LAWYER_SIDEBAR) => g.flatMap((x) => x.items.map((i) => i.href));
  assert.equal(withJournalMenuRow(LAWYER_SIDEBAR, false, "lawyer"), LAWYER_SIDEBAR, "off → as written");
  const on = withJournalMenuRow(LAWYER_SIDEBAR, true, "lawyer");
  assert.ok(hrefs(on).includes("/journal"));
  assert.equal(hrefs(on).includes("/ai/monitor"), false, "replaced, not added beside");
  assert.equal(hrefs(on).length, hrefs(LAWYER_SIDEBAR).length);
  assert.deepEqual(withJournalMenuRow(on, true, "lawyer"), on, "never twice");
  // the law firm (l26, owner B6: «نقل المجلة التشريعية من قسم ذكاء نظامي إلى
  // التذييل/المعرفة»): the row sits in the bottom group right after «/laws», and
  // «راصد التشريعات» stays in «ذكاء نظامي» (the managing partner's full menu).
  const firm = withJournalMenuRow(FIRM_SIDEBAR, true, "firm");
  assert.ok(hrefs(firm).includes("/journal"), "the firm menu carries the row");
  assert.ok(hrefs(firm).includes("/ai/monitor"), "the monitor row stays where it was");
  assert.equal(hrefs(firm).length, hrefs(FIRM_SIDEBAR).length + 1, "added, nothing replaced");
  const aiGroup = firm.find((g) => g.title === "ذكاء نظامي");
  assert.ok(aiGroup?.items.some((i) => i.href === "/ai/monitor"), "«راصد التشريعات» is back in «ذكاء نظامي»");
  assert.equal(aiGroup?.items.some((i) => i.href === "/journal"), false, "the journal is not an AI tool row");
  const lawsGroup = firm.find((g) => g.items.some((i) => i.href === "/laws"));
  const at = lawsGroup?.items.findIndex((i) => i.href === "/laws") ?? -1;
  assert.equal(lawsGroup?.items[at + 1]?.href, "/journal", "right after «المكتبة القانونية»");
  assert.equal(lawsGroup?.items[at + 1]?.label, "المجلة التشريعية");
  assert.equal(lawsGroup?.items[at + 1]?.divider, undefined, "no divider copied in");
  assert.equal(lawsGroup?.title, undefined, "the untitled bottom group (community, blog, library…)");
  assert.deepEqual(withJournalMenuRow(firm, true, "firm"), firm, "never twice");
  assert.equal(withJournalMenuRow(FIRM_SIDEBAR, false, "firm"), FIRM_SIDEBAR, "off → as written");
  // the row follows the library row: a firm menu without «/laws» gets no journal row
  const noLaws = FIRM_SIDEBAR.map((g) => ({ ...g, items: g.items.filter((i) => i.href !== "/laws") }));
  assert.equal(withJournalMenuRow(noLaws, true, "firm"), noLaws);
  // a firm role whose list hides the monitor row still gets the journal (it no longer replaces it)
  const noMonitor = FIRM_SIDEBAR.map((g) => ({ ...g, items: g.items.filter((i) => i.href !== "/ai/monitor") }));
  assert.ok(hrefs(withJournalMenuRow(noMonitor, true, "firm")).includes("/journal"));
  // the lawyer keeps the swap
  const monitorGroup = LAWYER_SIDEBAR.findIndex((g) => g.items.some((i) => i.href === "/ai/monitor"));
  const monitorAt = LAWYER_SIDEBAR[monitorGroup].items.findIndex((i) => i.href === "/ai/monitor");
  assert.equal(on[monitorGroup].items[monitorAt].href, "/journal", "the lawyer's row is still in the monitor's place");
  // business / corporate and every other menu: exactly as written (the same array)
  assert.equal(withJournalMenuRow(CORPORATE_SIDEBAR, true, "corporate"), CORPORATE_SIDEBAR, "the business menu is as written");
  assert.equal(journalMenuAudience("corporate"), null);
  assert.equal(journalMenuAudience("firm"), "firm");
  assert.equal(journalMenuAudience("lawyer"), "lawyer");
  assert.equal(withJournalMenuRow(LAWYER_SIDEBAR, true, "individual"), LAWYER_SIDEBAR);
  assert.equal(withJournalMenuRow(LAWYER_SIDEBAR, true, "client"), LAWYER_SIDEBAR);
  assert.equal(journalMenuAudience("admin"), null);
  assert.equal(liveMonitorHref("corporate"), "/ai/corp/monitor");
  assert.equal(liveMonitorHref("lawyer"), "/ai/monitor");
});

test("the top bar: «المجلة التشريعية» right after the library inside a drop-down, only while on", () => {
  const flat = (n: readonly { href: string; children?: unknown[] }[]): string[] =>
    n.flatMap((i) => [i.href, ...flat((i.children ?? []) as { href: string; children?: unknown[] }[])]);
  assert.equal(flat(withJournalNavLink(PUBLIC_NAV, false)).includes("/journal"), false);
  const on = flat(withJournalNavLink(PUBLIC_NAV, true));
  assert.equal(on[on.indexOf("/laws") + 1], "/journal");
  assert.equal(on.filter((h) => h === "/journal").length, 1);
  assert.deepEqual(flat(withJournalNavLink(LAWYER_NAV, true)), flat(LAWYER_NAV), "a top-level library link stays alone");
});

// ── wiring pinned in the source ─────────────────────────────────────────────

test("the issue page, the PDF and the send path apply the open window; the PDF inlines its pictures", () => {
  const server = read("lib/journal/journalServer.ts");
  const view = server.slice(server.indexOf("export async function issueViewFor("));
  assert.ok(view.includes("viewerForIssue(await journalViewerFor(userId), !!userId, loaded.issue)"));
  const send = server.slice(server.indexOf("export async function sendIssueBatch("), server.indexOf("export interface SendCounts"));
  assert.ok(send.includes("openWindowOnSend(issue, sentBefore ?? 0)"));
  assert.ok(send.includes("sbErr ? null :"), "a failed count stamps nothing");
  const pdf = read("app/api/v1/journal/issues/[id]/pdf/route.ts");
  assert.ok(pdf.includes("mediaSrc: (path) => journalMediaDataUri(path)"));
  const media = read("lib/journal/journalMedia.ts");
  assert.ok(media.includes('import "server-only"'));
  assert.ok(media.includes("mediaFileFor(path, publicDir)"));
});

test("the status endpoint says only the switch and the newest approved issue", () => {
  const route = read("app/api/v1/journal/status/route.ts");
  assert.ok(route.includes("loadJournalStatus()"));
  assert.ok(route.includes('"Cache-Control": "public, max-age=60, s-maxage=60"'));
  const server = read("lib/journal/journalServer.ts");
  const fn = server.slice(server.indexOf("export async function loadJournalStatus("), server.indexOf("export async function journalPageAccess("));
  assert.ok(fn.indexOf("journalEnabled()") < fn.indexOf("createServiceClient("), "off → nothing read");
  assert.ok(fn.includes('.in("status", ["approved", "sending", "sent"])'), "never a draft");
  assert.ok(fn.includes('.select("id, title, period_month, cover_path")'));
});

test("placements: /laws card, menu row, top bar, monitor tabs, receipt offer — each behind the switch", () => {
  const laws = read("app/laws/(index)/page.tsx");
  assert.ok(laws.includes("<JournalNewIssueCard isDark={isDark} />"));
  const card = read("components/journal/JournalNewIssueCard.tsx");
  assert.ok(card.includes("if (!enabled || !latest) return null;"));
  const side = read("components/dashboard/SharedSidebar.tsx");
  assert.ok(side.includes("withJournalMenuRow(groups, journalStatus.enabled, userType)"));
  const bar = read("components/Navbar.tsx");
  assert.ok(bar.includes("withJournalNavLink(getNavForSession("));
  for (const p of ["app/ai/monitor/page.tsx", "app/ai/corp/monitor/page.tsx"]) assert.ok(read(p).includes('<JournalTabs active="live" />'), p);
  const receipt = read("app/payments/result/page.tsx");
  assert.ok(receipt.includes('journalOffer={view.tone === "success" && order.kind === "library"}'));
  const btn = read("components/journal/JournalNewsletterButton.tsx");
  assert.ok(btn.includes('body: JSON.stringify({ newsletter: next })'));
  assert.equal(/type="email"|name="email"/.test(btn), false, "no e-mail box without an account (owner)");
  const status = read("lib/journal/useJournalStatus.ts");
  assert.ok(status.includes("if (b.enabled !== true) return CLOSED;"), "a doubt never shows the journal");
});

test("/journal: an admin previews it while the switch is off; ?view=visitor shapes as a visitor", () => {
  const page = read("app/journal/page.tsx");
  assert.ok(page.includes('const asVisitor = admin && sp.view === "visitor";'));
  assert.ok(page.includes('const viewer: JournalViewer = asVisitor ? "visitor" : await journalViewerFor(userId);'));
  assert.ok(page.includes("signedIn: asVisitor ? false : !!userId"));
  const view = read("app/journal/JournalView.tsx");
  assert.equal(view.includes("createServiceClient"), false);
  assert.equal(/<script/i.test(view), false);
  assert.equal(/text-gray-(100|200)\b/.test(view), false, "dark-mode gray trap");
});

// l21 (review money L7 + re-review N1). NEGATIVE CONTROL (run by hand, FAILED as expected):
// counting an approved-unsent issue from `now` instead of approved_at → the «past one month
// after the approval» line fails.
test("L7/N1: the open window is counted from the sending or the approval, never pushed forward; re-saving inside the month is fine", () => {
  const now = new Date("2026-12-20T09:00:00Z");
  // sent 2026-12-01: any date up to one month after the sending saves, including the day shown again
  assert.equal(openUntilAllowed("2026-12-22T20:59:59Z", "2026-12-01T09:00:00Z", now), true);
  assert.equal(openUntilAllowed("2027-01-01T20:59:59Z", "2026-12-01T09:00:00Z", now), true, "re-saving the end-of-month day");
  assert.equal(openUntilAllowed("2027-01-10T20:59:59Z", "2026-12-01T09:00:00Z", now), false, "past one month after the sending");
  assert.equal(openUntilAllowed(null, "2026-12-01T09:00:00Z", now), true, "closing");
  // approved, not sent: the month counts from the approval, not from today
  assert.equal(openUntilAllowed("2027-01-01T20:59:59Z", null, now, "2026-12-01T09:00:00Z"), true);
  assert.equal(openUntilAllowed("2027-01-15T20:59:59Z", null, now, "2026-12-01T09:00:00Z"), false, "past one month after the approval");
  // a draft (no approval) still counts from today
  assert.equal(openUntilAllowed("2027-01-15T20:59:59Z", null, now, null), true);
  const route = readFileSync(new URL("../../app/api/v1/admin/journal/issues/[id]/route.ts", import.meta.url), "utf8");
  assert.ok(!route.includes("Date.parse(until) > Date.parse(current)"), "no shorten-only refusal (re-review N1)");
});
