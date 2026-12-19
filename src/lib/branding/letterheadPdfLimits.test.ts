/**
 * The size limit on an uploaded PDF letterhead: what pdf-lib would unpack
 * (object streams, xref streams, page 1's content) is measured with zlib and a
 * hard cap BEFORE pdf-lib reads the file. Images are not unpacked. A refused
 * file is answered at once, in Arabic; a normal letterhead still passes.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, rgb } from "pdf-lib";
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
  for (const filter of [["ASCIIHexDecode", "FlateDecode"], ["FlateDecode", "ASCII85Decode"], ["ASCII85Decode", "FlateDecode", "FlateDecode"], ["ASCII85Decode", "LZWDecode"], "LZWDecode", "ASCII85Decode"]) {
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

// ── [/ASCII85Decode /FlateDecode]: how several PDF libraries write a page by default (release 32) ──

/** What a PDF writer does: five characters for four bytes, «z» for four zeros, «~>» at the end, a line every 76. */
function ascii85(data: Uint8Array): Uint8Array {
  let out = "";
  for (let i = 0; i < data.length; i += 4) {
    const left = Math.min(4, data.length - i);
    let n = 0;
    for (let k = 0; k < 4; k++) n = n * 256 + (data[i + k] ?? 0);
    if (n === 0 && left === 4) { out += "z"; continue; }
    let group = "";
    for (let k = 0; k < 5; k++) { group = String.fromCharCode(33 + (n % 85)) + group; n = Math.floor(n / 85); }
    out += group.slice(0, left + 1);
  }
  return new TextEncoder().encode(out.replace(/.{76}/g, "$&\n") + "~>");
}
const A85_FLATE = { Filter: ["ASCII85Decode", "FlateDecode"] };
const packed = (content: string | Uint8Array) => ascii85(new Uint8Array(deflateSync(content)));

test("a page written as ASCII85 over Flate is accepted, read and stamped, with its drawing kept", async () => {
  const drawing = `q 0.04 0.24 0.18 rg 20 700 555 80 re f Q\n${"0 0 m 5 5 l S\n".repeat(400)}`;
  const file = await page((doc, p) => p.node.set(PDFName.of("Contents"), contentOf(doc, A85_FLATE, packed(drawing))));
  assert.deepEqual(checkLetterheadPdfSize(file), { ok: true });
  assert.deepEqual(await readLetterheadPdfLimited(file), { ok: true });
  const stamped = await PDFDocument.load(await stampOnLetterheadLimited(await page(), file));
  const streams = stamped.context.enumerateIndirectObjects().flatMap(([, o]) => (o instanceof PDFRawStream ? [Buffer.from(decodePDFRawStream(o).decode()).toString("latin1")] : []));
  assert.ok(streams.some((s) => s.includes("20 700 555 80 re f")), "the letterhead's own drawing is in the stamped document");
});

test("the same packing is measured before pdf-lib reads it: a small file that unpacks hugely is refused at once", async () => {
  for (const [what, dict, data] of [
    ["page content", A85_FLATE, packed(Buffer.alloc(64 * MB, 32))],
    ["an object stream", { Type: "ObjStm", N: 1, First: 4, ...A85_FLATE }, packed(Buffer.alloc(64 * MB, 32))],
    // Zeros are one character for four bytes: the text layer itself has a limit too.
    ["zeros in the text layer", A85_FLATE, new TextEncoder().encode("z".repeat(9 * MB) + "~>")],
    ["no end mark", A85_FLATE, packed("q Q").slice(0, -2)],
  ] as const) {
    const file = await page((doc, p) => {
      const ref = contentOf(doc, dict as never, data);
      if (!("Type" in dict)) p.node.set(PDFName.of("Contents"), ref);
    });
    const { value, ms } = await timed(() => readLetterheadPdfLimited(file));
    assert.deepEqual(value, { ok: false, error: PDF_TOO_LARGE_AR }, what);
    assert.ok(ms < 1500, `${what}: answered in ${Math.round(ms)} ms`);
  }
});

test("ASCII85 parts share one total with the rest of the file", async () => {
  const twelve = packed(Buffer.alloc(12 * MB, 32));
  const file = (n: number) => page((doc) => { for (let i = 0; i < n; i++) contentOf(doc, A85_FLATE, twelve); });
  assert.deepEqual(checkLetterheadPdfSize(await file(2)), { ok: true });
  assert.deepEqual(checkLetterheadPdfSize(await file(3)), { ok: false, error: PDF_TOO_LARGE_AR });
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
