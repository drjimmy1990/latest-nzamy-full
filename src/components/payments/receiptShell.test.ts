/**
 * receiptShell.test.ts — <NezamyReceiptShell /> (owner 2026-12-07 package,
 * Section 2): its stylesheet survives globals.css's print rules and prints one
 * clean A4 page, and every platform document page draws on it while reading
 * and gating its document exactly as before.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COLOUR_CSS, printColours, RECEIPT_SHELL_CSS } from "./receiptShellCss.ts";

const SRC = join(import.meta.dirname, "../..");
const strip = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/).filter(l => !l.trimStart().startsWith("//")).join("\n");
const read = (rel: string) => strip(readFileSync(join(SRC, rel), "utf8"));

const shell = read("components/payments/NezamyReceiptShell.tsx");
const docs = read("components/payments/TaxDocuments.tsx");

test("print: A4 portrait with no page margin (no browser URL / date headers), one 210 × 297 mm sheet, nothing outside the page content", () => {
  assert.match(RECEIPT_SHELL_CSS, /@page \{ size: A4 portrait; margin: 0; \}/);
  const print = RECEIPT_SHELL_CSS.slice(RECEIPT_SHELL_CSS.indexOf("@media print"));
  assert.match(print, /body > :not\(#main-content\) \{ display: none !important; \}/, "floating buttons, widgets, the skip link");
  assert.match(print, /\.nzr-print-hidden \{ display: none !important; \}/);
  // the page shells around it (DocumentShell's pt-32/pb-12, the admin console) cannot push it to a second page
  assert.match(print, /#main-content:has\(#nzr-receipt\), #main-content :has\(#nzr-receipt\) \{\s*margin: 0 !important; padding: 0 !important;[^}]*min-height: 0 !important;/);
  assert.match(print, /#main-content #nzr-receipt \.nzr-sheet \{[^}]*width: 210mm !important; height: 297mm !important;[^}]*zoom: 1 !important; overflow: hidden !important;/);
  // the phone scaling is screen-only
  assert.match(RECEIPT_SHELL_CSS, /@media screen \{\s*@container \(max-width: 793px\)/);
});

test("print: every colour rule is repeated behind #main-content with !important — globals.css's transparent backgrounds and the admin console's black text lose", () => {
  const rules = [...COLOUR_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const copy = printColours(COLOUR_CSS);
  assert.equal(copy.split("\n").length, rules.length);
  for (const line of copy.split("\n")) {
    const [sel, body] = line.split(" { ");
    for (const s of sel.split(", ")) assert.match(s, /^#main-content #nzr-receipt/, s);
    for (const d of body.replace(/ \}$/, "").split(";").map(x => x.trim()).filter(Boolean)) assert.match(d, /!important$/, d);
  }
  assert.ok(RECEIPT_SHELL_CSS.includes("#main-content #nzr-receipt .nzr-items th { background: #0B3D2E !important; color: #FFFFFF !important; border-bottom: 1.6pt solid #C8A762 !important; }"));
  assert.ok(RECEIPT_SHELL_CSS.includes("#main-content #nzr-receipt .nzr-grand-val { color: #FFFFFF !important; }"));
  // a bdi / span with no colour of its own inherits its box's, not the console's black
  assert.ok(RECEIPT_SHELL_CSS.includes("#main-content #nzr-receipt * { color: inherit !important; }"));
  // globals.css's rules this relies on outranking are still the ones it was written against
  const globals = readFileSync(join(SRC, "app/globals.css"), "utf8").replace(/\r\n/g, "\n");
  assert.match(globals, /#main-content \.admin-console \* \{\s*color: #000 !important;/);
  assert.match(globals, /\* \{\s*background-color: transparent !important;/);
});

test("the sheet escapes globals.css's print hiding and bg-white reset: no header/footer/nav/aside/button tag, no such class", () => {
  assert.doesNotMatch(shell, /<(header|footer|nav|aside|button)[\s>]/);
  assert.doesNotMatch(`${shell}\n${RECEIPT_SHELL_CSS}`, /bg-white|bg-zinc-900|card-surface/);
  assert.doesNotMatch(shell, /from "next\//, "renderable outside Next (the static preview renders this very component)");
  assert.match(shell, /<div id="nzr-receipt" dir="rtl" lang="ar">/);
  assert.match(shell, /data-document=\{model\.kind\}/);
  // the template's look in both themes: light paper, explicit colours, no theme utilities
  assert.doesNotMatch(shell, /(?<![\w-])dark:/);
  assert.match(COLOUR_CSS, /#nzr-receipt \.nzr-sheet \{ background: #FFFFFF;/);
});

test("TaxDocuments draws every document on the shell; the QR is the view's payload, drawn on the server", () => {
  assert.match(docs, /import \{ NezamyReceiptShell \} from "@\/components\/payments\/NezamyReceiptShell"/);
  // L-09 (v3 12-11): the order's discount is handed to the shell (receiptDiscountLine.test.ts)
  assert.match(docs, /const model = invoiceShell\(view, order, beneficiary, discount \?\? null\);\s*return <>\s*<NezamyReceiptShell model=\{model\} qrSvg=\{await receiptQrSvg\(model\.qr\?\.payload\)\} \/>/);
  assert.match(docs, /const model = creditNoteShell\(view, note, beneficiary\);\s*return <>\s*<NezamyReceiptShell model=\{model\} qrSvg=\{null\} \/>/);
  assert.match(docs, /const model = freeActivationShell\(view, row, company, beneficiary\);[\s\S]*?<NezamyReceiptShell model=\{model\} qrSvg=\{await receiptQrSvg\(model\.qr\?\.payload\)\} \/>/);
  // screen-only links stay off the paper
  for (const m of docs.matchAll(/<p className="([^"]*)"><Link/g)) assert.match(m[1], /print:hidden/);
});

test("the pages read and gate their documents as before; the beneficiary is read only after the document", () => {
  const activation = read("app/dashboard/billing/activation/[id]/page.tsx");
  assert.match(activation, /const \{ data, error \} = await supabase\.from\("coupon_redemptions"\)\.select\(FREE_ACTIVATION_COLUMNS\)\.eq\("id", id\)\.maybeSingle\(\);/);
  assert.doesNotMatch(activation, /<article/, "the inline document is gone");
  assert.match(activation, /<FreeActivationDocument view=\{view\} row=\{row\} company=\{company\} beneficiary=\{beneficiary\} \/>/);
  assert.ok(activation.indexOf("readBeneficiaryWith(supabase, user.id)") > activation.indexOf("if (!view || !row) notFound();"));

  const receipt = read("app/dashboard/billing/receipt/[orderId]/page.tsx");
  assert.match(receipt, /result = await readReceiptWith\(supabase, await createServiceClient\(\), user\.id, orderId\);/);
  assert.match(receipt, /<InvoiceDocument view=\{view\} order=\{result\.order\} beneficiary=\{beneficiary\}/);
  assert.ok(receipt.indexOf("readBeneficiaryWith(supabase, user.id)") > receipt.indexOf("if (!view) notFound();"));

  const note = read("app/dashboard/billing/credit-note/[orderId]/page.tsx");
  assert.match(note, /result = await readCreditNoteWith\(supabase, await createServiceClient\(\), user\.id, orderId\);/);
  assert.match(note, /<CreditNoteDocument view=\{view\} note=\{result\.note\} beneficiary=\{beneficiary\}/);
  assert.ok(note.indexOf("readBeneficiaryWith(supabase, user.id)") > note.indexOf("if (!view) notFound();"));

  for (const [file, doc] of [["app/dashboard/admin/subscriptions/orders/[id]/invoice/page.tsx", "<InvoiceDocument view={view} order={result.order} beneficiary={beneficiary}"], ["app/dashboard/admin/subscriptions/orders/[id]/credit-note/page.tsx", "<CreditNoteDocument view={view} note={result.note} beneficiary={beneficiary}"]] as const) {
    const page = read(file);
    assert.match(page, /const gate = await requireStaff\("payments\.read"\);[\s\S]{0,400}?if \(!gate\.ok && gate\.response\.status >= 500\) return <DocumentShell[^\n]*تعذّر التحقق من صلاحيتك الآن[^\n]*\n\s*if \(!gate\.ok\) notFound\(\);/, file);
    assert.ok(page.includes(doc), file);
    assert.ok(page.indexOf("readOrderBeneficiaryWith(") > page.indexOf("if (!view)"), `${file}: the buyer only after the document`);
  }
});
