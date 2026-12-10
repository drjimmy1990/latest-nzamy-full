/**
 * HelpTab.test.ts — profile review 2026-12-10, item G-06.
 *
 * The Help tab's top cards were <button>s with no handler. Each card now opens
 * a page that exists: «الأسئلة الشائعة» → /faq, «تواصل مع الدعم» → /contact.
 * «مركز المساعدة» had no page behind it and is gone.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/settings/components/tabs/HelpTab.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const src = readFileSync(new URL("./HelpTab.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const appPage = (route: string) => new URL(`../../..${route}/page.tsx`, import.meta.url);

test("G-06: every help card is a link to a page that exists", () => {
  const cards = /\{\[\n([\s\S]*?)\n\s*\]\.map\(\(card\) => \(/.exec(src)?.[1] ?? "";
  assert.ok(cards, "the cards list");
  const hrefs = [...cards.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs.sort(), ["/contact", "/faq"]);
  for (const href of hrefs) assert.ok(existsSync(appPage(href)), `${href} has a page`);
  assert.match(cards, /title: "الأسئلة الشائعة"[^\n]*href: "\/faq"|href: "\/faq"[^\n]*title: "الأسئلة الشائعة"/);
  assert.match(cards, /title: "تواصل مع الدعم"[^\n]*href: "\/contact"|href: "\/contact"[^\n]*title: "تواصل مع الدعم"/);
  assert.doesNotMatch(src, /مركز المساعدة/);
});

test("G-06: the cards render as <Link>, not as buttons without a handler", () => {
  assert.match(src, /import Link from "next\/link";/);
  assert.match(src, /\]\.map\(\(card\) => \(\n\s*<Link\n\s*key=\{card\.title\}\n\s*href=\{card\.href\}/);
  assert.doesNotMatch(src, /<button\n\s*key=\{card\.title\}/);
  assert.match(src, /grid grid-cols-1 sm:grid-cols-2 gap-4/);
});
