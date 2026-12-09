/**
 * receiptShellCss.ts — the stylesheet of <NezamyReceiptShell />, adapted from
 * the owner's approved template (03_قالب_الفواتير_والإيصالات_المعتمد_
 * NezamyReceiptShell.html, 2026-12-07). Rendered in a <style> by the shell
 * itself, so it exists only on the receipt pages (its @page rule included)
 * and the static preview carries exactly the same CSS.
 *
 * Everything is scoped under #nzr-receipt with nzr-* classes: the sheet is a
 * light paper document in both site themes and in print, whatever
 * globals.css says. Three of its print rules would otherwise wreck it:
 *   - `header, footer, nav, aside, button { display: none }` — the shell uses
 *     none of those tags;
 *   - `* { background-color: transparent !important }` and, in the admin
 *     console, `#main-content .admin-console * { color: #000 !important;
 *     border-color: … !important }` — so every colour rule below is written
 *     once (COLOUR_CSS) and repeated for print with `#main-content` in front
 *     and `!important` on each declaration (two ids outrank the console's one);
 *   - `[class*="bg-white"]` — no class here contains that text.
 * Print: A4 portrait, margin 0 (no browser URL / date headers), one sheet
 * exactly 210 × 297 mm, everything outside #main-content hidden.
 *
 * Pure: no imports, so `node --test` loads it.
 */

const LAYOUT_CSS = `
#nzr-receipt {
  --nzr-font: var(--font-ibm-plex-sans-arabic, 'IBM Plex Sans Arabic'), 'Cairo', 'Segoe UI', Tahoma, sans-serif;
  --nzr-font-head: var(--font-cairo, 'Cairo'), 'IBM Plex Sans Arabic', sans-serif;
  --nzr-font-mono: var(--font-jetbrains-mono, 'JetBrains Mono'), 'IBM Plex Sans Arabic', monospace;
  container-type: inline-size;
  overflow-x: auto;
  direction: rtl;
  font-family: var(--nzr-font);
  font-size: 9.5pt;
  line-height: 1.48;
  text-align: right;
  -webkit-font-smoothing: antialiased;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
#nzr-receipt *, #nzr-receipt *::before, #nzr-receipt *::after { box-sizing: border-box; margin: 0; padding: 0; }
#nzr-receipt .nzr-mono { font-family: var(--nzr-font-mono); font-variant-numeric: tabular-nums; }
#nzr-receipt .nzr-sheet {
  width: 210mm; min-height: 297mm; margin: 0 auto; border-radius: 4px;
  display: flex; flex-direction: column; overflow: hidden; position: relative;
}
#nzr-receipt .nzr-top-ribbon, #nzr-receipt .nzr-bottom-ribbon { display: flex; flex-direction: column; flex-shrink: 0; }
#nzr-receipt .nzr-ribbon-emerald { height: 4.5mm; }
#nzr-receipt .nzr-ribbon-gold { height: 1.4mm; }
#nzr-receipt .nzr-bottom-gold { height: 0.8mm; }
#nzr-receipt .nzr-bottom-emerald { height: 2.5mm; }
#nzr-receipt .nzr-body { flex: 1 1 auto; display: flex; flex-direction: column; padding: 8.5mm 12mm 6.5mm; gap: 4.8mm; }
#nzr-receipt .nzr-banner { padding: 1.8mm 3.4mm; border-radius: 2mm; font-weight: 700; font-size: 8.6pt; }

#nzr-receipt .nzr-masthead { display: flex; align-items: flex-start; justify-content: space-between; gap: 8mm; padding-bottom: 4.8mm; }
#nzr-receipt .nzr-brand { display: flex; align-items: center; gap: 3.8mm; }
#nzr-receipt .nzr-medallion { width: 14.5mm; height: 14.5mm; border-radius: 3mm; display: flex; align-items: center; justify-content: center; padding: 2.2mm; flex-shrink: 0; }
#nzr-receipt .nzr-medallion img { width: 100%; height: 100%; object-fit: contain; display: block; }
#nzr-receipt .nzr-brand-name { font-family: var(--nzr-font-head); font-size: 15.5pt; font-weight: 800; line-height: 1.1; letter-spacing: -0.01em; }
#nzr-receipt .nzr-entity { margin-top: 1mm; font-size: 9.2pt; font-weight: 700; }
#nzr-receipt .nzr-entity-sub { margin-top: 0.4mm; font-size: 7.8pt; }
#nzr-receipt .nzr-docmeta { text-align: left; min-width: 70mm; }
#nzr-receipt .nzr-classification { display: flex; align-items: center; justify-content: flex-end; gap: 2.5mm; }
#nzr-receipt .nzr-doc-title { font-family: var(--nzr-font-head); font-size: 13.5pt; font-weight: 800; line-height: 1.15; text-align: left; }
#nzr-receipt .nzr-doc-title-en { font-size: 7pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; margin-top: 0.5mm; text-align: left; direction: ltr; }
#nzr-receipt .nzr-pill { display: inline-flex; align-items: center; gap: 1.4mm; padding: 0.9mm 2.8mm; border-radius: 999px; font-size: 7.8pt; font-weight: 700; white-space: nowrap; }
#nzr-receipt .nzr-pill-dot { width: 1.7mm; height: 1.7mm; border-radius: 50%; }
#nzr-receipt .nzr-meta { margin-top: 2.4mm; display: grid; grid-template-columns: auto auto; justify-content: flex-end; column-gap: 4.5mm; row-gap: 0.7mm; font-size: 8.1pt; }
#nzr-receipt .nzr-meta dt { text-align: right; }
#nzr-receipt .nzr-meta dd { font-weight: 700; text-align: left; }

#nzr-receipt .nzr-parties { display: grid; grid-template-columns: 1fr 1fr; gap: 4.5mm; }
#nzr-receipt .nzr-party { border-radius: 2mm; overflow: hidden; }
#nzr-receipt .nzr-party-head { padding: 1.8mm 3.4mm; font-family: var(--nzr-font-head); font-size: 8.5pt; font-weight: 700; display: flex; align-items: center; justify-content: space-between; }
#nzr-receipt .nzr-en-tag { font-size: 6.6pt; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; direction: ltr; }
#nzr-receipt .nzr-party-body { padding: 2.6mm 3.4mm; display: flex; flex-direction: column; gap: 1.2mm; font-size: 8.2pt; }
#nzr-receipt .nzr-kv { display: flex; justify-content: space-between; align-items: baseline; gap: 3mm; }
#nzr-receipt .nzr-kv dt { white-space: nowrap; }
#nzr-receipt .nzr-kv dd { font-weight: 600; text-align: left; }
#nzr-receipt .nzr-party-notice { font-weight: 700; font-size: 8.2pt; }

#nzr-receipt .nzr-strip { border-radius: 2mm; padding: 2.8mm 3.8mm; display: grid; grid-template-columns: 1.38fr 1.1fr 0.8fr 0.95fr; gap: 2.8mm; align-items: center; }
#nzr-receipt .nzr-kpi-label { font-size: 7.2pt; font-weight: 600; }
#nzr-receipt .nzr-kpi-val { margin-top: 0.5mm; font-size: 8.1pt; font-weight: 700; line-height: 1.3; }

#nzr-receipt .nzr-table-wrap { border-radius: 2mm; overflow: hidden; }
#nzr-receipt .nzr-items { width: 100%; border-collapse: collapse; font-size: 8.2pt; }
#nzr-receipt .nzr-items th { font-family: var(--nzr-font-head); font-weight: 700; font-size: 7.9pt; padding: 2.4mm 2.6mm; text-align: right; white-space: nowrap; }
#nzr-receipt .nzr-items td { padding: 2.8mm 2.6mm; vertical-align: middle; }
#nzr-receipt .nzr-items .nzr-num { text-align: left; direction: ltr; font-family: var(--nzr-font-mono); font-variant-numeric: tabular-nums; }
#nzr-receipt .nzr-items .nzr-center { text-align: center; }
#nzr-receipt .nzr-item-main { font-weight: 700; font-size: 8.6pt; }
#nzr-receipt .nzr-item-sub { margin-top: 0.4mm; font-size: 7.4pt; }
#nzr-receipt .nzr-strong { font-weight: 700; }

#nzr-receipt .nzr-settlement { display: grid; grid-template-columns: 1.42fr 0.78fr; gap: 5mm; align-items: stretch; }
#nzr-receipt .nzr-settlement-solo { grid-template-columns: 1fr; }
#nzr-receipt .nzr-totals { border-radius: 2mm; display: flex; flex-direction: column; overflow: hidden; }
#nzr-receipt .nzr-totals-rows { padding: 2.8mm 4mm; display: flex; flex-direction: column; gap: 1.6mm; flex: 1 1 auto; }
#nzr-receipt .nzr-t-row { display: flex; justify-content: space-between; align-items: center; gap: 4mm; font-size: 8.4pt; padding-bottom: 1.2mm; }
#nzr-receipt .nzr-t-row:last-child { padding-bottom: 0; }
#nzr-receipt .nzr-t-val { font-family: var(--nzr-font-mono); font-weight: 600; direction: ltr; white-space: nowrap; }
#nzr-receipt .nzr-grand { padding: 2.8mm 4mm; display: flex; justify-content: space-between; align-items: center; gap: 4mm; }
#nzr-receipt .nzr-grand-label { font-family: var(--nzr-font-head); font-size: 9.2pt; font-weight: 700; white-space: nowrap; }
#nzr-receipt .nzr-grand-val { font-family: var(--nzr-font-mono); font-size: 11.4pt; font-weight: 800; white-space: nowrap; direction: ltr; }
#nzr-receipt .nzr-words { padding: 1.7mm 4mm; font-size: 7.6pt; }
#nzr-receipt .nzr-words strong { font-weight: 700; }
#nzr-receipt .nzr-qr-card { border-radius: 2mm; padding: 3mm 3.5mm; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 1.8mm; }
#nzr-receipt .nzr-qr-frame { width: 28mm; height: 28mm; padding: 1.5mm; border-radius: 1.6mm; display: flex; align-items: center; justify-content: center; }
#nzr-receipt .nzr-qr-frame svg { display: block; width: 100%; height: 100%; }
#nzr-receipt .nzr-qr-title { font-family: var(--nzr-font-head); font-size: 8.1pt; font-weight: 700; }
#nzr-receipt .nzr-qr-sub { font-size: 7pt; line-height: 1.35; }
#nzr-receipt .nzr-notes { list-style: none; display: flex; flex-direction: column; gap: 0.8mm; font-size: 7.9pt; }

#nzr-receipt .nzr-legal { border-radius: 2mm; padding: 2.6mm 3.8mm; font-size: 7.9pt; line-height: 1.5; }
#nzr-receipt .nzr-legal strong { font-weight: 700; }
#nzr-receipt .nzr-footer { margin-top: auto; padding-top: 3mm; display: flex; align-items: center; justify-content: space-between; gap: 4mm; font-size: 7.4pt; }
#nzr-receipt .nzr-footer-brand { font-weight: 700; }
#nzr-receipt bdi { unicode-bidi: isolate; }
`;

/** Every colour of the sheet, once: repeated for print with !important (see printColours). Flat rules only. */
export const COLOUR_CSS = `
#nzr-receipt { color: #111827; }
#nzr-receipt * { color: inherit; }
#nzr-receipt .nzr-sheet { background: #FFFFFF; box-shadow: 0 12px 34px rgba(7, 42, 31, 0.12); }
#nzr-receipt .nzr-ribbon-emerald { background: linear-gradient(90deg, #072A1F 0%, #0B3D2E 55%, #0F5A43 100%); }
#nzr-receipt .nzr-ribbon-gold { background: linear-gradient(90deg, #9D7D3C 0%, #C8A762 50%, #D9BD82 100%); }
#nzr-receipt .nzr-bottom-gold { background: #C8A762; }
#nzr-receipt .nzr-bottom-emerald { background: #072A1F; }
#nzr-receipt .nzr-banner { background: #FEF3C7; border: 0.8pt solid #F5C451; color: #7C4A03; }
#nzr-receipt .nzr-masthead { border-bottom: 1.2pt solid #DCE4E0; }
#nzr-receipt .nzr-medallion { background: linear-gradient(145deg, #0B3D2E 0%, #072A1F 100%); border: 1.2pt solid #C8A762; }
#nzr-receipt .nzr-brand-name { color: #0B3D2E; }
#nzr-receipt .nzr-entity { color: #111827; }
#nzr-receipt .nzr-entity-sub { color: #6B7280; }
#nzr-receipt .nzr-doc-title { color: #072A1F; }
#nzr-receipt .nzr-doc-title-en { color: #9D7D3C; }
#nzr-receipt .nzr-pill { border: 1px solid #D1D5DB; background: #F3F4F6; color: #374151; }
#nzr-receipt .nzr-pill-free { background: #EDF4F1; border-color: #9BC3B1; color: #0B3D2E; }
#nzr-receipt .nzr-pill-paid { background: #FBF8F1; border-color: #C8A762; color: #72561C; }
#nzr-receipt .nzr-pill-dot { background: #374151; }
#nzr-receipt .nzr-pill-free .nzr-pill-dot { background: #0B3D2E; }
#nzr-receipt .nzr-pill-paid .nzr-pill-dot { background: #72561C; }
#nzr-receipt .nzr-meta dt { color: #6B7280; }
#nzr-receipt .nzr-meta dd { color: #111827; }
#nzr-receipt .nzr-party { border: 0.8pt solid #DCE4E0; border-top: 2pt solid #C8A762; background: #FFFFFF; }
#nzr-receipt .nzr-party-head { background: #F8FAF9; border-bottom: 0.6pt solid #EDF1EF; color: #0B3D2E; }
#nzr-receipt .nzr-en-tag { color: #6B7280; }
#nzr-receipt .nzr-kv dt { color: #6B7280; }
#nzr-receipt .nzr-kv dd { color: #111827; }
#nzr-receipt .nzr-party-notice { color: #92400E; }
#nzr-receipt .nzr-strip { background: #EDF4F1; border: 0.8pt solid #C4DAD0; border-right: 3pt solid #0B3D2E; }
#nzr-receipt .nzr-kpi-label { color: #426356; }
#nzr-receipt .nzr-kpi-val { color: #072A1F; }
#nzr-receipt .nzr-table-wrap { border: 0.8pt solid #DCE4E0; }
#nzr-receipt .nzr-items th { background: #0B3D2E; color: #FFFFFF; border-bottom: 1.6pt solid #C8A762; }
#nzr-receipt .nzr-items td { border-bottom: 0.6pt solid #EDF1EF; color: #111827; }
#nzr-receipt .nzr-items tr:last-child td { border-bottom: 0 none #EDF1EF; }
#nzr-receipt .nzr-items tbody tr:nth-child(even) td { background: #FAFCFB; }
#nzr-receipt .nzr-item-sub { color: #6B7280; }
#nzr-receipt .nzr-discount { color: #0F5A43; }
#nzr-receipt .nzr-totals { border: 0.8pt solid #DCE4E0; background: #FFFFFF; }
#nzr-receipt .nzr-t-row { color: #374151; border-bottom: 0.5pt dashed #EDF1EF; }
#nzr-receipt .nzr-t-row:last-child { border-bottom: 0 none #EDF1EF; }
#nzr-receipt .nzr-t-val { color: #111827; }
#nzr-receipt .nzr-t-row.nzr-discount .nzr-t-val { color: #0F5A43; }
#nzr-receipt .nzr-grand { background: linear-gradient(90deg, #072A1F 0%, #0B3D2E 100%); border-top: 1.5pt solid #C8A762; color: #FFFFFF; }
#nzr-receipt .nzr-grand-label { color: #F4EAD2; }
#nzr-receipt .nzr-grand-val { color: #FFFFFF; }
#nzr-receipt .nzr-words { background: #F8FAF9; border-top: 0.6pt solid #EDF1EF; color: #6B7280; }
#nzr-receipt .nzr-words strong { color: #374151; }
#nzr-receipt .nzr-qr-card { border: 0.8pt solid #DCE4E0; border-top: 2pt solid #0B3D2E; background: #FFFFFF; }
#nzr-receipt .nzr-qr-frame { border: 0.8pt solid #C4DAD0; background: #FFFFFF; }
#nzr-receipt .nzr-qr-title { color: #0B3D2E; }
#nzr-receipt .nzr-qr-sub { color: #6B7280; }
#nzr-receipt .nzr-notes { color: #374151; }
#nzr-receipt .nzr-legal { background: #FBF8F1; border: 0.7pt solid #E7D6B1; border-right: 3pt solid #C8A762; color: #4A3B1B; }
#nzr-receipt .nzr-legal strong { color: #072A1F; }
#nzr-receipt .nzr-footer { border-top: 0.8pt solid #DCE4E0; color: #6B7280; }
#nzr-receipt .nzr-footer-brand { color: #0B3D2E; }
`;

/**
 * COLOUR_CSS for print: each selector behind `#main-content` and each
 * declaration `!important`, so globals.css's print resets (transparent
 * backgrounds; the admin console's black text and grey borders) lose to it.
 */
export function printColours(css: string): string {
  const out: string[] = [];
  for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = selectors.split(",").map(s => `#main-content ${s.trim()}`).join(", ");
    const decls = body.split(";").map(d => d.trim()).filter(Boolean).map(d => `${d} !important;`).join(" ");
    out.push(`${sel} { ${decls} }`);
  }
  return out.join("\n");
}

/**
 * Narrow screens (a phone, the admin console beside its sidebar): the A4
 * sheet is scaled to the width it has, never squeezed into a different
 * layout. Screen only — the printout is always 1:1.
 */
const SCREEN_FIT_CSS = `
@media screen {
  @container (max-width: 793px) { #nzr-receipt .nzr-sheet { zoom: 0.9; } }
  @container (max-width: 720px) { #nzr-receipt .nzr-sheet { zoom: 0.8; } }
  @container (max-width: 640px) { #nzr-receipt .nzr-sheet { zoom: 0.7; } }
  @container (max-width: 560px) { #nzr-receipt .nzr-sheet { zoom: 0.6; } }
  @container (max-width: 480px) { #nzr-receipt .nzr-sheet { zoom: 0.5; } }
  @container (max-width: 400px) { #nzr-receipt .nzr-sheet { zoom: 0.4; } }
  @container (max-width: 320px) { #nzr-receipt .nzr-sheet { zoom: 0.35; } }
}
`;

const PRINT_CSS = `
@page { size: A4 portrait; margin: 0; }
@media print {
  html, html body { background: #FFFFFF !important; margin: 0 !important; padding: 0 !important; }
  body > :not(#main-content) { display: none !important; }
  .nzr-print-hidden { display: none !important; }
  /* every box between the page and the sheet: no padding, margin or min-height to push it onto a second page */
  #main-content:has(#nzr-receipt), #main-content :has(#nzr-receipt) {
    margin: 0 !important; padding: 0 !important; border: 0 !important;
    min-height: 0 !important; height: auto !important; max-width: none !important; overflow: visible !important;
  }
  #main-content #nzr-receipt { overflow: visible !important; margin: 0 !important; padding: 0 !important; container-type: normal !important; }
  #main-content #nzr-receipt .nzr-sheet {
    width: 210mm !important; height: 297mm !important; min-height: 297mm !important; max-height: 297mm !important;
    margin: 0 !important; border-radius: 0 !important; zoom: 1 !important; overflow: hidden !important;
    break-inside: avoid; page-break-inside: avoid; page-break-after: avoid;
  }
${printColours(COLOUR_CSS)}
  #main-content #nzr-receipt .nzr-sheet { box-shadow: none !important; }
}
`;

/** The shell's whole stylesheet, as the <style> of every receipt page renders it. */
export const RECEIPT_SHELL_CSS = `${LAYOUT_CSS}\n${COLOUR_CSS}\n${SCREEN_FIT_CSS}\n${PRINT_CSS}`;
