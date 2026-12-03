/**
 * adminForms.l24.test.ts — batch l24 (owner item ١٩.٣, 1 Dec): the active
 * tab of /dashboard/admin is readable in dark mode, and the admin forms named
 * in the l24 report no longer go grey without saying why.
 *
 * The active tab read as light text on a white pill. Its colours are now
 * explicit hex values: globals.css remaps gray-50/100/200 and slate-50/100/200
 * to dark SURFACES and rewrites text-white / bg-white/* under `.dark`, so a
 * tab built from those tokens can change colour under a theme rule; a hex
 * value cannot.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/adminForms.l24.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

/** Tokens a theme rule in globals.css can repaint (the dark-mode trap). */
const THEMED_TOKEN = /\b(?:bg-white|text-white|(?:bg|text|border)-(?:gray|slate)-(?:50|100|200))\b/;

function tabClass(src: string, name: "ACTIVE_TAB_CLS" | "IDLE_TAB_CLS"): string {
  const m = new RegExp(`const ${name} = "([^"]+)";`).exec(src);
  assert.ok(m, `${name} is defined`);
  return m[1];
}

test("negative control: the old active-tab classes are caught by the themed-token check", () => {
  const old = "bg-white/10 text-white shadow-[0_4px_20px_rgba(0,0,0,0.2)] border border-white/10";
  assert.match(old, THEMED_TOKEN);
  assert.match("text-gray-100", THEMED_TOKEN);
  assert.doesNotMatch("bg-[#C8A762]/15 text-[#f3e3bd]", THEMED_TOKEN);
});

test("the admin overview's tabs use explicit colours only, and the buttons use them", () => {
  const page = read("./page.tsx");
  const active = tabClass(page, "ACTIVE_TAB_CLS");
  const idle = tabClass(page, "IDLE_TAB_CLS");
  for (const cls of [active, idle]) assert.doesNotMatch(cls, THEMED_TOKEN, cls);
  assert.match(active, /text-\[#[0-9a-fA-F]{6}\]/, "an explicit text colour");
  assert.match(active, /bg-\[#[0-9a-fA-F]{6}\]/, "an explicit background");
  assert.match(page, /activeTab===t\.id \? ACTIVE_TAB_CLS : IDLE_TAB_CLS/);
  assert.match(page, /role="tab" aria-selected=\{activeTab===t\.id\}/);
  assert.doesNotMatch(page, /activeTab===t\.id\?"bg-white\/10 text-white/, "the old pill is gone");
});

test("the forms fixed in l24 say why their button is grey", () => {
  const library = read("./library-access/page.tsx");
  assert.match(library, /السبب \(إلزامي — ٣ أحرف على الأقل\)/);
  assert.match(library, /اكتب سبب الاستثناء \(٣ أحرف على الأقل\)/);

  const converter = read("./users/[id]/AccountTypeConverterCard.tsx");
  assert.match(converter, /اختر النوع الجديد أولاً\./);
  assert.match(converter, /السبب قصير — \$\{REASON_MIN\.toLocaleString\("ar-SA"\)\} أحرف على الأقل/);

  const receipt = read("./service-orders/_components/ReceiptPanel.tsx");
  assert.match(receipt, /amount\.trim\(\) && !preview && \(/);
  assert.match(receipt, /المبلغ غير صالح — لا يُصدر السند حتى يُكتب المبلغ بالحروف/);

  const links = read("./payment-links/page.tsx");
  assert.doesNotMatch(links, /disabled=\{!canSubmit/, "payment links: no silent grey button (owner item ١٢)");
});
