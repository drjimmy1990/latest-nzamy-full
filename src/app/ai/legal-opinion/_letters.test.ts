/**
 * l28 Track M item B (owner ٩): the letters join «الرأي الفصل».
 *
 * /ai/legal-opinion carries a section «الخطابات والمراسلات» with the owner's
 * three styles (إخطار رسمي / خطاب قانوني / رد مهني), which run the
 * library-grounded `legal-opinion-letter` flow, and a fourth small option
 * «رسالة قصيرة (بريد إلكتروني / واتساب)» that runs the `communicate` tool (5
 * points) so the short messages /ai/communicate wrote are not lost.
 * /ai/communicate is a 308 to /ai/legal-opinion?type=letter
 * (proxyRedirects.test.ts, "l28").
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/legal-opinion/_letters.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  LETTERS_SECTION_TITLE_AR, LETTER_STYLES, SHORT_MESSAGE_TYPES, lettersViewFor, lettersViewHref,
} from "./_letters.ts";
import { LETTER_TYPES } from "./_constants.ts";
import { AI_TOOLS, COMMUNICATE_TYPES } from "../../../lib/ai/tools.ts";
import { AI_TOOL_PAGES } from "../../../lib/ai/toolLabels.ts";

const HERE = join(process.cwd(), "src", "app", "ai", "legal-opinion");
const read = (rel: string) => readFileSync(join(HERE, rel), "utf8");

test("the section is «الخطابات والمراسلات» with the owner's three styles and the short message, in his order", () => {
  assert.equal(LETTERS_SECTION_TITLE_AR, "الخطابات والمراسلات");
  assert.deepEqual(
    LETTER_STYLES.map((s) => [s.id, s.label, s.tool]),
    [
      ["notice", "إخطار رسمي", "legal-opinion-letter"],
      ["legal", "خطاب قانوني", "legal-opinion-letter"],
      ["reply", "رد مهني", "legal-opinion-letter"],
      ["short", "رسالة قصيرة (بريد إلكتروني / واتساب)", "communicate"],
    ],
  );
});

test("each letter style opens a real letter type; «خطاب قانوني» opens the whole picker", () => {
  const ids = new Set(LETTER_TYPES.map((lt) => lt.id));
  const byId = Object.fromEntries(LETTER_STYLES.map((s) => [s.id, s.letterType]));
  assert.equal(byId.notice, "notice");
  assert.equal(LETTER_TYPES.find((lt) => lt.id === "notice")?.label, "إخطار رسمي", "the owner's word is the existing type's label");
  assert.equal(byId.reply, "reply");
  assert.equal(byId.legal, null, "the legal letter is chosen from the families (warning, demand, termination…)");
  assert.equal(byId.short, null, "the short message is not a letter type");
  for (const s of LETTER_STYLES) if (s.letterType) assert.ok(ids.has(s.letterType), `${s.id} → ${s.letterType}`);
});

test("the short message offers e-mail and WhatsApp only, both types the communicate tool accepts, at 5 points", () => {
  assert.deepEqual(SHORT_MESSAGE_TYPES.map((t) => t.id), ["email", "wa"]);
  for (const t of SHORT_MESSAGE_TYPES) assert.ok((COMMUNICATE_TYPES as readonly string[]).includes(t.id), t.id);
  assert.equal(AI_TOOLS.communicate.price({}, { pages: null } as never), 5);
});

test("?type=letter opens the letters; ?style= opens one of them; anything else is the normal page", () => {
  assert.equal(lettersViewFor(null, null), null);
  assert.equal(lettersViewFor("consult", "notice"), null);
  assert.equal(lettersViewFor("letter", null), "menu");
  assert.equal(lettersViewFor("letter", "junk"), "menu");
  for (const s of LETTER_STYLES) assert.equal(lettersViewFor("letter", s.id), s.id);
  assert.equal(lettersViewHref("menu"), "/ai/legal-opinion?type=letter");
  assert.equal(lettersViewHref("short"), "/ai/legal-opinion?type=letter&style=short");
  assert.equal(AI_TOOL_PAGES.communicate, lettersViewHref("short"), "a communicate run's «open tool» lands on the short message");
});

test("the page reads ?type/?style under Suspense, draws the section, and keeps «letter» out of the grid only", () => {
  const page = read("page.tsx");
  assert.ok(page.includes("useSearchParams()"));
  assert.ok(page.includes("<Suspense"));
  assert.ok(page.includes('lettersViewFor(params.get("type"), params.get("style"))'));
  assert.ok(page.includes("{LETTERS_SECTION_TITLE_AR}"));
  assert.ok(page.includes('OUTPUT_TYPES.filter((ot) => ot.id !== "letter").map('), "the letter card is the section now");
  assert.ok(page.includes("initialType="), "a style opens the wizard on its type");
  assert.ok(page.includes('useToolDraft("communicate"'), "back from a top-up, a short message reopens its panel");
});

test("the short message stays open where the server allows communicate: outside the opinion's reservation lock", () => {
  // communicate is consultantBlocked: false; the opinion and the letter are
  // reserved (owner ١٤٦). A firm-member consultant who wrote short messages on
  // /ai/communicate keeps them; the panel's own ToolUsableGate asks the server.
  assert.equal(AI_TOOLS.communicate.consultantBlocked, false);
  assert.equal(AI_TOOLS["legal-opinion-letter"].consultantBlocked, true);
  const page = read("page.tsx");
  assert.ok(page.includes('useConsultantReserved("legal-opinion-consult")'));
  const short = page.indexOf('if (view === "short")');
  const lock = page.indexOf("<ReservedLock />");
  assert.ok(short > 0 && lock > short, "the short view is decided before the reservation lock");
  assert.equal(page.includes("<ConsultantReservedGate"), false, "no whole-page lock over the short message");
});

test("the short-message panel runs communicate with its gate, draft, stage and history", () => {
  const panel = read("_components/ShortMessagePanel.tsx");
  assert.match(panel, /<ToolUsableGate\r?\n\s*tool="communicate"/);
  assert.ok(panel.includes('useToolDraft("communicate"'));
  assert.ok(panel.includes('run.start("communicate"'));
  assert.ok(panel.includes('toolLabel={aiToolLabelAr("communicate")}'));
  assert.ok(panel.includes('<AiHistoryList isDark={isDark} tool="communicate" recent />'));
  assert.ok(panel.includes("SHORT_MESSAGE_TYPES"));
  assert.ok(!panel.includes("repeat: Infinity"));
});

test("the letter wizard opens on a style's type at step 2, and the old page is gone", () => {
  const wizard = read("_components/LetterWorkflow.tsx");
  assert.ok(wizard.includes("initialType?: string;"));
  assert.ok(wizard.includes('useState(initialType ?? "")'));
  assert.ok(wizard.includes("useState(initialType ? 2 : 1)"));
  assert.ok(wizard.includes('letterType === "reply"'), "a reply does not open like a warning");
  assert.equal(existsSync(join(process.cwd(), "src", "app", "ai", "communicate")), false);
});
