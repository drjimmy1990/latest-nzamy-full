/**
 * exportLog.test.ts — owner v10 (19 Dec 2026), B 5.5 / R30 Q22: every copy,
 * print, download and shared image the library offers is logged (who, what,
 * when, how much) and shown on the monitor page; the text is never sent, and
 * nothing is classified or blocked (the owner has not set a number).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/library/exportLog.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { EXPORT_KIND_AR, EXPORT_KINDS, EXPORT_SOURCES, exportDocFromPath, exportDocHref, exportRowDto, parseExportLogBody } from "./exportLog.ts";
import { isLibraryGuardedRequest } from "./publicGuard.ts";
import { libraryQuotaTarget } from "./readQuota.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const migration = read("supabase/migrations/20270122_30_library_export_log.sql");

test("the document comes from the reader's own address", () => {
  assert.deepEqual(exportDocFromPath("/laws/companies-law"), { source: "law", ref: "companies-law" });
  assert.deepEqual(exportDocFromPath("/laws/orders/m-52"), { source: "order", ref: "m-52" });
  assert.deepEqual(exportDocFromPath("/book/%D9%83%D8%AA%D8%A7%D8%A8-1"), { source: "book", ref: "كتاب-1" });
  assert.deepEqual(exportDocFromPath("/precedents/tamyeez/"), { source: "precedent", ref: "tamyeez" });
  assert.deepEqual(exportDocFromPath("/laws/research"), { source: "research", ref: "" });
  for (const path of ["/laws", "/laws/my", "/laws/orders", "/laws/subscribe", "/laws/page/3", "/dashboard/lawyer", "/laws/%E0%A4%A"]) {
    assert.deepEqual(exportDocFromPath(path), { source: "library", ref: "" }, path);
  }
  assert.equal(exportDocHref("order", "m-52"), "/laws/orders/m-52");
  assert.equal(exportDocHref("draft", ""), null);
});

test("the body is counts and a reference: any other field, and any text, is refused", () => {
  const ok = { kind: "copy", source: "law", ref: "companies-law", items: 1, chars: 240 };
  assert.deepEqual(parseExportLogBody(ok), ok);
  assert.equal(parseExportLogBody({ ...ok, text: "المادة الأولى" }), null, "an extra field");
  assert.equal(parseExportLogBody({ ...ok, ref: "نص المادة كما نسخه القارئ" }), null, "words are not a reference");
  assert.equal(parseExportLogBody({ ...ok, ref: "x".repeat(201) }), null);
  assert.equal(parseExportLogBody({ ...ok, kind: "steal" }), null);
  assert.equal(parseExportLogBody({ ...ok, chars: "many" }), null);
  assert.equal(parseExportLogBody({ ...ok, chars: -1 }), null);
  assert.equal(parseExportLogBody([]), null);
  assert.deepEqual(parseExportLogBody({ ...ok, items: 99999, chars: 9e12 }), { ...ok, items: 10000, chars: 20000000 });
});

test("the kinds and sources are the table's own", () => {
  const list = (column: string) => [...(new RegExp(`${column}\\s+text not null check \\(${column} in \\(([^)]+)\\)\\)`).exec(migration)?.[1] ?? "").matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(list("kind"), [...EXPORT_KINDS]);
  assert.deepEqual(list("source"), [...EXPORT_SOURCES]);
  for (const kind of EXPORT_KINDS) assert.ok(EXPORT_KIND_AR[kind], kind);
});

test("a row for the page: who, what, when and how much, with no number invented", () => {
  const dto = exportRowDto(
    { user_id: "u1", kind: "print", source: "law", ref: "companies-law", times: "2", items: 2, chars: "0", last_at: "2026-12-20T08:00:00Z" },
    { name: "اسم", email: null },
  );
  assert.deepEqual(dto, {
    userId: "u1", user: { name: "اسم", email: null }, kind: "طباعة", source: "نظام", ref: "companies-law", href: "/laws/companies-law",
    times: 2, items: 2, chars: 0, lastAt: "2026-12-20T08:00:00Z",
  });
});

test("the endpoint: the account is the session's, a guest and a failure change nothing for the reader", () => {
  const route = read("src/app/api/library/export-log/route.ts");
  assert.match(route, /auth\.getUser\(\)/);
  assert.match(route, /recordLibraryExport\(user\.id, entry\)/);
  assert.doesNotMatch(route, /body\.user|userId:/, "never an account named by the browser");
  assert.equal(route.match(/status: 204/g)?.length ?? 0, 1, "one quiet answer");
  assert.equal(libraryQuotaTarget("POST", "/api/library/export-log"), null, "a log call is not a read: it costs no quota");
  // …and spends none of the visitor's request budget: copying must never bring the robot check or a refusal
  assert.equal(isLibraryGuardedRequest("POST", "/api/library/export-log"), false);
  assert.equal(isLibraryGuardedRequest("POST", "/api/library/export-log/x"), true, "that one path only");
  assert.equal(isLibraryGuardedRequest("POST", "/api/library/draft-export"), true, "the file itself is still counted");
  const server = read("src/lib/library/exportLogServer.ts");
  assert.match(server, /library_export_record/);
  assert.doesNotMatch(server, /throw /, "recording never breaks the copy");
});

test("Word from the draft is logged where it is built, and only once", () => {
  const route = read("src/app/api/library/draft-export/route.ts");
  assert.match(route, /void recordLibraryExport\(userId, \{ kind: "word", source: "draft"/);
  const drawer = read("src/components/laws/DraftDrawer.tsx");
  assert.doesNotMatch(drawer, /logLibraryExport\("word"/, "the browser does not log the server's file again");
});

test("print and selected text are watched in the one component every reader mounts", () => {
  const mark = read("src/app/laws/components/PrintWatermark.tsx");
  assert.match(mark, /watchReaderExports\(\)/);
  for (const reader of ["src/app/laws/[slug]/page.tsx", "src/app/laws/orders/[slug]/page.tsx", "src/app/book/[slug]/page.tsx", "src/app/precedents/[slug]/page.tsx"]) {
    assert.match(read(reader), /<PrintWatermark /, reader);
  }
});

// ─── the sweep: a copy or download button added tomorrow is not forgotten ─────

function sources(dir: string): string[] {
  return readdirSync(new URL(dir, root), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.tsx$/.test(e.name))
    .map((e) => relative(fileURLToPath(root), join(e.parentPath, e.name)).replace(/\\/g, "/"));
}

/** Not a library text: an address, or the reader's own activity numbers. */
const NOT_A_TEXT: Array<{ file: string; line: RegExp; why: string }> = [
  { file: "src/app/laws/[slug]/_article-share.tsx", line: /clipboard\.writeText\(link\(\)\)/, why: "the article's address" },
  { file: "src/components/laws/DraftDrawer.tsx", line: /clipboard\.writeText\(shareUrl\)/, why: "the document's address" },
  { file: "src/app/laws/components/GamificationCard.tsx", line: /clipboard\.writeText\(text\)|link\.download/, why: "the reader's own activity card" },
];

test("every copy, download and share in the library is logged, or named here with its reason", () => {
  const files = ["src/app/laws", "src/app/book", "src/app/precedents", "src/components/laws", "src/components/library"].flatMap(sources);
  assert.ok(files.length > 40, `files read: ${files.length}`);
  const missed: string[] = [];
  let points = 0;
  for (const file of files) {
    const lines = read(file).split("\n");
    lines.forEach((line, i) => {
      if (!/navigator\.clipboard\.write|navigator\.share\(|\.download\s*=/.test(line)) return;
      points += 1;
      if (NOT_A_TEXT.some((a) => a.file === file && a.line.test(line))) return;
      const near = lines.slice(Math.max(0, i - 12), i + 13).join("\n");
      const serverLogged = file === "src/components/laws/DraftDrawer.tsx" && /\.download\s*=/.test(line);
      if (!/logLibraryExport\(/.test(near) && !serverLogged) missed.push(`${file}:${i + 1} ${line.trim().slice(0, 90)}`);
    });
  }
  assert.ok(points >= 28, `copy and download points found: ${points}`);
  assert.deepEqual(missed, []);
  for (const a of NOT_A_TEXT) assert.match(read(a.file), a.line, `the exception is stale: ${a.file}`);
});

test("the monitor shows it, says it only counts, and sets no threshold", () => {
  const route = read("src/app/api/v1/admin/library-monitor/exports/route.ts");
  assert.match(route, /requireStaff\("read", \{ area: "library" \}\)/);
  assert.match(route, /library_export_top/);
  const panel = read("src/app/dashboard/admin/security/LibraryExportsSection.tsx");
  assert.match(panel, /\/api\/v1\/admin\/library-monitor\/exports/);
  assert.match(panel, /لا يُصنَّف أي حساب ولا يُوقَف/);
  assert.match(panel, /الحد الأدنى/);
  assert.match(read("src/app/dashboard/admin/security/LibraryActivityPanel.tsx"), /<LibraryExportsSection /);
});
