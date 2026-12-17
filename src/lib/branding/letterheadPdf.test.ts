/**
 * W-11: what is accepted as a PDF letterhead, and the stamping — the office's
 * page under every page of the document.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { decodePDFRawStream, degrees, PDFDocument, PDFName, PDFRawStream, rgb } from "pdf-lib";
import { A4_PT, readLetterheadPdf, stampOnLetterhead } from "./letterheadPdf.ts";

async function pdf(size: [number, number], opts: { pages?: number; rotate?: number; empty?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < (opts.pages ?? 1); i++) {
    const page = doc.addPage(size);
    if (opts.rotate) page.setRotation(degrees(opts.rotate));
    if (!opts.empty) page.drawRectangle({ x: 5, y: 5, width: 50, height: 20, color: rgb(1, 0, 0) });
  }
  return doc.save();
}
const A4: [number, number] = [A4_PT.width, A4_PT.height];

test("page 1 must open and be an upright A4 page; the rest of the file is ignored", async () => {
  assert.deepEqual(await readLetterheadPdf(await pdf(A4)), { ok: true });
  assert.deepEqual(await readLetterheadPdf(await pdf(A4, { pages: 3 })), { ok: true });
  // the same shape at another scale (a design exported at 150 dpi) is drawn at A4
  assert.deepEqual(await readLetterheadPdf(await pdf([1240, 1754])), { ok: true });
  // a scan stored sideways and turned upright by the file itself
  assert.deepEqual(await readLetterheadPdf(await pdf([A4[1], A4[0]], { rotate: 90 })), { ok: true });
  for (const [why, bytes] of [
    ["landscape", await pdf([A4[1], A4[0]])],
    ["A4 turned sideways", await pdf(A4, { rotate: 90 })],
    ["US Letter", await pdf([612, 792])],
    ["square", await pdf([500, 500])],
  ] as const) {
    const r = await readLetterheadPdf(bytes);
    assert.ok(!r.ok && /A4/.test(r.error), why);
  }
});

test("a broken, empty or locked file is refused in plain words, never thrown", async () => {
  const good = Buffer.from(await pdf(A4)).toString("latin1");
  for (const bytes of [new Uint8Array(), new TextEncoder().encode("%PDF-1.4\n"), new TextEncoder().encode("%PDF-1.7 not a pdf at all"), await pdf(A4, { empty: true })]) {
    const r = await readLetterheadPdf(bytes);
    assert.ok(!r.ok && r.error.length > 10);
  }
  const doc = await PDFDocument.load(Buffer.from(good, "latin1"));
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: "Standard", V: 1, R: 2 }));
  const locked = await readLetterheadPdf(await doc.save({ useObjectStreams: false }));
  assert.ok(!locked.ok && /كلمة مرور|حماية/.test(locked.error));
});

/** The form objects a page paints, in drawing order (the first one lies underneath). */
function painted(doc: PDFDocument, index: number): string[] {
  const { Contents, XObject } = doc.getPage(index).node.normalizedEntries();
  let text = "";
  for (let i = 0; i < Contents!.size(); i++) {
    const s = Contents!.lookup(i);
    if (s instanceof PDFRawStream) text += Buffer.from(decodePDFRawStream(s).decode()).toString("latin1");
  }
  return [...text.matchAll(/\/(\S+) Do/g)].map((m) => String(XObject.get(PDFName.of(m[1]))));
}

test("every page of the document carries the letterhead, under the text", async () => {
  const content = await pdf(A4, { pages: 4 });
  const out = await PDFDocument.load(await stampOnLetterhead(content, await pdf([A4[1], A4[0]], { rotate: 90, pages: 2 })));
  assert.equal(out.getPageCount(), 4);
  const under = new Set<string>();
  const over = new Set<string>();
  for (let i = 0; i < 4; i++) {
    const page = out.getPage(i);
    assert.deepEqual([Math.round(page.getWidth()), Math.round(page.getHeight())], [595, 842]);
    const order = painted(out, i);
    assert.equal(order.length, 2, "the letterhead and the text");
    under.add(order[0]);
    over.add(order[1]);
  }
  assert.equal(under.size, 1, "one letterhead, shared by the pages");
  assert.equal(over.size, 4, "each page's own text on top of it");
});
