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

// ── the reader's own allowance (release 33) ──

/** A one-page file written by hand around `part`, so every object is as the test says. */
function written(part: (put: (text: string | Uint8Array) => void) => void, tree = "2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n"): Uint8Array {
  const out: Buffer[] = [];
  const put = (text: string | Uint8Array) => out.push(typeof text === "string" ? Buffer.from(text, "latin1") : Buffer.from(text));
  put("%PDF-1.5\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  put(tree);
  put("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> /Contents 4 0 R >>\nendobj\n");
  put("4 0 obj\n<< /Length 3 >>\nstream\nq Q\nendstream\nendobj\n");
  part(put);
  put("trailer\n<< /Root 1 0 R /Size 10 >>\nstartxref\n0\n%%EOF\n");
  return new Uint8Array(Buffer.concat(out));
}
const streamObject = (dict: string, data: Uint8Array, gap = "\n") => (put: (text: string | Uint8Array) => void) => {
  put(`50 0 obj\n<< ${dict} /Length ${data.length} >>${gap}stream\n`);
  put(data);
  put("\nendstream\nendobj\n");
};
const flate = (text: string | Uint8Array) => new Uint8Array(deflateSync(text, { level: 9 }));
const OBJSTM = "/Type /ObjStm /First 4 /Filter /FlateDecode";

test("the reader stops at its own allowance", async () => {
  const kids = (n: number) => Array.from({ length: 22 }, (_, i) => `${100 + i} 0 obj\n<< /Type /Pages /Parent 2 0 R /Count 1 /Kids [${i === 21 ? "3 0 R" : `${101 + i} 0 R `.repeat(n)}] >>\nendobj\n`).join("");
  const files: Record<string, Uint8Array> = {
    "unpacked bytes": written(streamObject(`${OBJSTM} /N 1`, blanks(40), " % 1\n")),
    "other filters": written(streamObject("/Type /ObjStm /First 4 /N 1 /Filter [/LZWDecode /LZWDecode]", flate("x"), " % 1\n")),
    "values": written(streamObject(`${OBJSTM} /N 1`, flate(`7 0 [${"0 ".repeat(600_000)}]`))),
    "references": written(streamObject(`${OBJSTM} /N 1`, flate(`7 0 [${Array.from({ length: 120_000 }, (_, i) => `${i} 0 R`).join(" ")}]`))),
    "packed objects": written(streamObject("/Type /ObjStm /First 0 /N 120000 /Filter /FlateDecode", flate("1 0 ".repeat(120_000)), " % 1\n")),
    "cross-reference stream": written(streamObject("/Type /XRef /Size 1 /Index [0 120000] /W [0 0 0] /Root 1 0 R", flate("x"))),
    "cross-reference table": written((put) => put(`xref\n0 1\n${"0 0 n ".repeat(120_000)}\n`)),
    "page tree": written(() => {}, `2 0 obj\n<< /Type /Pages /Count 1 /Kids [100 0 R] >>\nendobj\n${kids(2)}`),
  };
  for (const [what, file] of Object.entries(files)) {
    assert.ok(file.length < MB, what);
    const { value, ms } = await timed(() => readLetterheadPdfLimited(file));
    assert.deepEqual(value, { ok: false, error: PDF_TOO_LARGE_AR }, what);
    assert.ok(ms < 1500, `${what}: answered in ${Math.round(ms)} ms`);
  }
  await assert.rejects(stampOnLetterheadLimited(await page(), files["unpacked bytes"], { fileChecked: true }), (err: Error) => err.message === PDF_TOO_LARGE_AR);
  // a tree of the same depth with one branch is an ordinary page
  assert.deepEqual(await readLetterheadPdfLimited(written(() => {}, `2 0 obj\n<< /Type /Pages /Count 1 /Kids [100 0 R] >>\nendobj\n${kids(1)}`)), { ok: true });
});

test("the allowance is one file's: two read at once do not share it, and nothing else that uses pdf-lib has one", async () => {
  const big = written(streamObject(`${OBJSTM} /N 1`, flate(`7 0 [${"0 ".repeat(300_000)}]`)));
  const refused = written(streamObject(`${OBJSTM} /N 1`, flate(`7 0 [${"0 ".repeat(600_000)}]`)));
  const answers = await Promise.all([big, refused, big, big].map((f) => readLetterheadPdfLimited(f)));
  assert.deepEqual(answers.map((a) => a.ok), [true, false, true, true]);
  assert.equal((await PDFDocument.load(refused, { updateMetadata: false })).getPageCount(), 1);
  assert.deepEqual(await readLetterheadPdf(refused), { ok: true });
});

test("a large ordinary file stays far from the allowance", async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 120; i++) {
    const p = doc.addPage([A4_PT.width, A4_PT.height]);
    p.drawRectangle({ x: 20, y: 20, width: 100, height: 20 });
    for (let k = 0; k < 10; k++) doc.context.register(doc.context.obj({ Type: "StructElem", S: "P", P: p.ref, K: [k, k + 1], Pg: p.ref }));
  }
  for (const useObjectStreams of [true, false]) {
    assert.deepEqual(await readLetterheadPdfLimited(await doc.save({ useObjectStreams })), { ok: true }, `object streams: ${useObjectStreams}`);
  }
});
