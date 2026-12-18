/**
 * W-11: the PDF export on the uploaded letterhead — what may be sent, who may
 * ask, and what is answered when the paper, its margins or the printer is not
 * there.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName, PDFRawStream, rgb } from "pdf-lib";
import { PDF_TOO_LARGE_AR } from "./letterheadPdfLimits.ts";
import { A4_PT, PDF_NOT_READABLE_AR } from "./letterheadPdf.ts";
import { fontFilesHaveArabic, fontListHasArabic, letterheadHtml, letterheadPdfAnswer, MAX_EXPORT_CHARS, parseExportDocument, type LetterheadPdfDeps } from "./letterheadPdfExport.ts";
import type { BrandingOwner } from "./brandingServer.ts";
import type { VaultForPrint } from "./vaultForPrint.ts";

const UID = "00000000-0000-0000-0000-0000000000a1";
const PATH = `u/${UID}/asset-letterhead-pdf-abcdef12.pdf`;
const owner = { scope: "lawyer", ownerId: UID, permissions: { print: true, manage: true } } as BrandingOwner;
const vault = (over: Partial<VaultForPrint> = {}): VaultForPrint => ({
  denied: false, row: { id: "v" } as never, docxPath: null, hasPdf: true, error: null,
  pdf: { path: PATH, margins: { topMm: 35, bottomMm: 25 } }, ...over,
});
async function a4(pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([A4_PT.width, A4_PT.height]).drawRectangle({ x: 1, y: 1, width: 9, height: 9, color: rgb(0, 0, 1) });
  return doc.save();
}
function deps(over: Partial<LetterheadPdfDeps> = {}) {
  const calls: string[] = [];
  const html: string[] = [];
  const d: LetterheadPdfDeps = {
    read: async () => { calls.push("read"); return vault(); },
    download: async (path) => { calls.push("download " + path); return a4(); },
    ready: () => true,
    render: async (h) => { calls.push("render"); html.push(h); return a4(3); },
    ...over,
  };
  return { d, calls, html };
}
const body = { blocks: [{ kind: "title", text: "مذكرة" }, { kind: "para", text: "نص" }] };

test("only the document's own shapes are accepted, within a size", () => {
  const ok = parseExportDocument({ blocks: [
    { kind: "title", text: "ع" }, { kind: "heading", text: "ع" }, { kind: "para", text: "ع" },
    { kind: "list", items: ["أ", "ب"], ordered: true }, { kind: "signature", lines: ["أ"] },
    { kind: "table", header: ["أ", "ب"], rows: [["١", "٢"], ["٣"]] },
  ] });
  assert.equal(ok?.length, 6);
  for (const bad of [null, {}, { blocks: "x" }, { blocks: [] }, { blocks: [{ kind: "html", text: "<b>" }] }, { blocks: [{ kind: "para" }] },
    { blocks: [{ kind: "para", text: 5 }] }, { blocks: [{ kind: "list", items: [1], ordered: true }] }, { blocks: [{ kind: "table", header: [], rows: [] }] },
    { blocks: [{ kind: "para", text: "ا".repeat(MAX_EXPORT_CHARS + 1) }] }, { blocks: Array.from({ length: 5001 }, () => ({ kind: "para", text: "ا" })) }]) {
    assert.equal(parseExportDocument(bad), null);
  }
  // unknown keys are not carried into the page
  assert.deepEqual(parseExportDocument({ blocks: [{ kind: "para", text: "ع", style: "x" }] }), [{ kind: "para", text: "ع" }]);
});

test("the page: the chosen margins on every page, see-through paper, nothing typed becomes markup", () => {
  const html = letterheadHtml([{ kind: "para", text: `<script>alert(1)</script> & "x"` }, { kind: "table", header: ["<i>"], rows: [["</td><img src=x>"]] }], { topMm: 45, bottomMm: 25 });
  assert.match(html, /@page\s*\{\s*size:\s*A4;\s*margin:\s*45mm 16mm 25mm/);
  assert.match(html, /background:\s*transparent/);
  assert.doesNotMatch(html, /<script|<img|<i>|background:\s*#fff/i);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;"));
  assert.match(html, /dir="rtl"/);
});

test("the document comes back on the letterhead, page for page, with the stored margins", async () => {
  const { d, calls, html } = deps();
  const r = await letterheadPdfAnswer(owner, body, d);
  assert.ok(r.status === 200);
  assert.equal((await PDFDocument.load(r.bytes)).getPageCount(), 3);
  assert.deepEqual(calls, ["read", "download " + PATH, "render"]);
  assert.match(html[0], /margin:\s*35mm 16mm 25mm/);
});

test("nothing is read, downloaded or printed before the caller may have it", async () => {
  const denied = deps({ read: async () => vault({ denied: true, row: null, pdf: null, hasPdf: false }) });
  assert.equal((await letterheadPdfAnswer(owner, body, denied.d)).status, 403);
  assert.deepEqual(denied.calls, []);
  const invalid = deps();
  assert.equal((await letterheadPdfAnswer(owner, { blocks: [] }, invalid.d)).status, 400);
  assert.deepEqual(invalid.calls, [], "a bad document never opens the vault");
});

test("no letterhead, no margins yet, or no printer: said plainly, and nothing is made up", async () => {
  for (const [over, status, calls] of [
    [{ read: async () => vault({ pdf: null, hasPdf: false }) }, 404, []],
    [{ read: async () => vault({ pdf: { path: PATH, margins: null } }) }, 409, []],
    [{ read: async () => vault({ error: { code: "XX000" }, row: null }) }, 500, []],
    [{ ready: () => false }, 503, ["read"]],
    [{ download: async () => null }, 404, ["read"]],
    [{ render: async () => null }, 503, ["read", "download " + PATH]],
    [{ render: async () => "busy" as const }, 503, ["read", "download " + PATH]],
  ] as const) {
    const { d, calls: seen } = deps(over as Partial<LetterheadPdfDeps>);
    const r = await letterheadPdfAnswer(owner, body, d);
    assert.equal(r.status, status);
    assert.ok("error" in r && r.error.length > 10);
    assert.deepEqual(seen, calls);
  }
  const broken = await letterheadPdfAnswer(owner, body, deps({ download: async () => new TextEncoder().encode("%PDF-1.4") }).d);
  assert.deepEqual(broken, { status: 422, error: PDF_NOT_READABLE_AR });
});

test("a stored letterhead past the size limit: refused at once, before the printer starts", async () => {
  const doc = await PDFDocument.create();
  const p = doc.addPage([A4_PT.width, A4_PT.height]);
  const z = new Uint8Array(deflateSync(Buffer.alloc(64 * 1024 * 1024, 32), { level: 9 }));
  p.node.set(PDFName.of("Contents"), doc.context.register(PDFRawStream.of(doc.context.obj({ Filter: "FlateDecode" }), z)));
  const bomb = await doc.save();
  const { d, calls } = deps({ download: async () => bomb });
  const t = performance.now();
  const r = await letterheadPdfAnswer(owner, body, d);
  assert.deepEqual(r, { status: 422, error: PDF_TOO_LARGE_AR });
  assert.ok(performance.now() - t < 1500);
  assert.ok(!calls.includes("render"));
});

test("the export reads the letterhead once, under the limit", () => {
  const src = readFileSync(new URL("./letterheadPdfExport.ts", import.meta.url), "utf8");
  assert.ok(src.includes("checkLetterheadPdfSize(letterhead)"));
  assert.ok(src.includes("stampOnLetterheadLimited(text, letterhead, { fileChecked: true })"));
  assert.doesNotMatch(src, /readLetterheadPdf\(|[^d]stampOnLetterhead\(/);
});

test("H3: the server's Arabic fonts come before the Windows ones, and the printer needs one", () => {
  const html = letterheadHtml([{ kind: "para", text: "نص" }], { topMm: 30, bottomMm: 20 });
  const stack = /font-family:([^;]+);/.exec(html)![1];
  for (const local of ["Tahoma", "Segoe UI"]) {
    assert.ok(stack.indexOf("Noto Naskh Arabic") < stack.indexOf(local) && stack.indexOf("Noto Sans Arabic") < stack.indexOf(local), local);
  }
  assert.equal(fontListHasArabic("Noto Naskh Arabic,Noto Naskh Arabic UI\nNoto Sans Arabic\n"), true);
  for (const none of ["", "\n", "  \n"]) assert.equal(fontListHasArabic(none), false);
});

test("H3 on a server without fc-list: an Arabic font file in the system font folders counts, a Latin-only folder does not", () => {
  // the live server has fonts-noto-core (NotoNaskhArabic-Regular.ttf …) but no fontconfig tools
  assert.equal(fontFilesHaveArabic(["DejaVuSans.ttf", "NotoNaskhArabic-Regular.ttf"]), true);
  assert.equal(fontFilesHaveArabic(["NotoSansArabicUI-Bold.ttf"]), true);
  assert.equal(fontFilesHaveArabic(["NotoKufiArabic-Regular.otf"]), true);
  assert.equal(fontFilesHaveArabic(["Amiri-Regular.ttf"]), true);
  for (const none of [[], ["DejaVuSans.ttf", "LiberationSerif-Regular.ttf"], ["NotoNaskhArabic-Regular.txt"], ["arabic-notes.md"]]) {
    assert.equal(fontFilesHaveArabic(none), false, none.join(","));
  }
});
