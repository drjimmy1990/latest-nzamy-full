/**
 * The size limit on an uploaded PDF letterhead: what pdf-lib would unpack
 * (object streams, xref streams, page 1's content) is measured with zlib and a
 * hard cap BEFORE pdf-lib reads the file. Images are not unpacked. A refused
 * file is answered at once, in Arabic; a normal letterhead still passes.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, rgb } from "pdf-lib";
import { checkLetterheadPdfSize, LETTERHEAD_PDF_LIMITS, PDF_TOO_LARGE_AR, readLetterheadPdfLimited, stampOnLetterheadLimited } from "./letterheadPdfLimits.ts";
import { A4_PT, readLetterheadPdf } from "./letterheadPdf.ts";

const MB = 1024 * 1024;
const blanks = (mb: number) => new Uint8Array(deflateSync(Buffer.alloc(mb * MB, 32), { level: 9 }));

async function page(build?: (doc: PDFDocument, page: ReturnType<PDFDocument["addPage"]>) => void) {
  const doc = await PDFDocument.create();
  const p = doc.addPage([A4_PT.width, A4_PT.height]);
  p.drawRectangle({ x: 20, y: A4_PT.height - 100, width: A4_PT.width - 40, height: 80, color: rgb(0.04, 0.24, 0.18) });
  build?.(doc, p);
  return doc.save();
}

function contentOf(doc: PDFDocument, dict: Record<string, unknown>, data: Uint8Array) {
  return doc.context.register(PDFRawStream.of(doc.context.obj(dict as never) as unknown as PDFDict, data));
}

async function timed<T>(run: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t = performance.now();
  const value = await run();
  return { value, ms: performance.now() - t };
}

test("a page whose content unpacks past the limit is refused at once, before pdf-lib reads it", async () => {
  const bomb = await page((doc, p) => {
    p.node.set(PDFName.of("Contents"), contentOf(doc, { Filter: "FlateDecode" }, blanks(64)));
  });
  assert.ok(bomb.length < 200 * 1024, "a small file");
  const { value, ms } = await timed(() => readLetterheadPdfLimited(bomb));
  assert.deepEqual(value, { ok: false, error: PDF_TOO_LARGE_AR });
  assert.ok(ms < 1500, `answered in ${Math.round(ms)} ms`);
  assert.deepEqual(checkLetterheadPdfSize(bomb), { ok: false, error: PDF_TOO_LARGE_AR });
});

test("the same content labelled as an image is still measured, because the page draws it", async () => {
  const hidden = await page((doc, p) => {
    p.node.set(PDFName.of("Contents"), contentOf(doc, { Type: "XObject", Subtype: "Image", Filter: "FlateDecode" }, blanks(64)));
  });
  const { value, ms } = await timed(() => readLetterheadPdfLimited(hidden));
  assert.deepEqual(value, { ok: false, error: PDF_TOO_LARGE_AR });
  assert.ok(ms < 1500, `answered in ${Math.round(ms)} ms`);
});

test("an object stream that unpacks past the limit is refused, referenced or not", async () => {
  const objstm = await page((doc) => {
    contentOf(doc, { Type: "ObjStm", N: 1, First: 4, Filter: "FlateDecode" }, blanks(64));
  });
  const { value, ms } = await timed(() => readLetterheadPdfLimited(objstm));
  assert.deepEqual(value, { ok: false, error: PDF_TOO_LARGE_AR });
  assert.ok(ms < 1500, `answered in ${Math.round(ms)} ms`);
});

test("content packed with another, a chained or an indirect filter is refused", async () => {
  const hex = new TextEncoder().encode(Buffer.from(deflateSync(Buffer.from("q Q"))).toString("hex") + ">");
  for (const filter of [["ASCIIHexDecode", "FlateDecode"], "LZWDecode", "ASCII85Decode"]) {
    const file = await page((doc, p) => {
      p.node.set(PDFName.of("Contents"), contentOf(doc, { Filter: filter }, hex));
    });
    assert.deepEqual(checkLetterheadPdfSize(file), { ok: false, error: PDF_TOO_LARGE_AR }, JSON.stringify(filter));
  }
  const indirect = await page((doc, p) => {
    const name = doc.context.register(PDFName.of("FlateDecode"));
    p.node.set(PDFName.of("Contents"), contentOf(doc, { Filter: name }, new Uint8Array(deflateSync(Buffer.from("q Q")))));
  });
  assert.deepEqual(checkLetterheadPdfSize(indirect), { ok: false, error: PDF_TOO_LARGE_AR });
});

test("too many objects is refused, counting the ones packed in object streams", async () => {
  const crowded = await page((doc) => {
    for (let i = 0; i <= LETTERHEAD_PDF_LIMITS.objects; i++) doc.context.register(PDFNumber.of(i));
  });
  assert.deepEqual(checkLetterheadPdfSize(crowded), { ok: false, error: PDF_TOO_LARGE_AR });
});

test("normal letterheads pass: vector, and a full-page scan whose image is larger than the limit", async () => {
  const vector = await page();
  assert.deepEqual(await readLetterheadPdfLimited(vector), { ok: true });

  const scan = await page((doc, p) => {
    const image = contentOf(doc, {
      Type: "XObject", Subtype: "Image", Width: 2480, Height: 3508 * 4, ColorSpace: "DeviceGray", BitsPerComponent: 8, Filter: "FlateDecode",
    }, blanks(LETTERHEAD_PDF_LIMITS.inflatedBytes / MB + 8));
    p.node.setXObject(PDFName.of("Scan"), image);
  });
  const { value, ms } = await timed(() => readLetterheadPdfLimited(scan));
  assert.deepEqual(value, { ok: true }, "images are not unpacked");
  assert.ok(ms < 1500, `${Math.round(ms)} ms`);
  // the unlimited reader agrees on both
  assert.deepEqual(await readLetterheadPdf(scan), { ok: true });
});

test("the export's stamp refuses a stored file past the limit the same way", async () => {
  const bomb = await page((doc, p) => {
    p.node.set(PDFName.of("Contents"), PDFArray.withContext(doc.context));
    (p.node.get(PDFName.of("Contents")) as PDFArray).push(contentOf(doc, { Filter: "FlateDecode" }, blanks(64)));
  });
  const content = await page();
  await assert.rejects(stampOnLetterheadLimited(content, bomb), (err: Error) => err.message === PDF_TOO_LARGE_AR);
  const ok = await stampOnLetterheadLimited(content, await page());
  assert.equal((await PDFDocument.load(ok)).getPageCount(), 1);
});
