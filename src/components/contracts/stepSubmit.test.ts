/**
 * stepSubmit.test.ts — l26 (owner package of 4 Dec 2026, P0): on /ai/contracts
 * «صياغة عقد ← عقد بسيط», step 3 «المراجعة والإرسال» read as having no generate
 * button at all — only «السابق» and «تغيير الوضع». The button was there, but
 * disabled at 40 % until the consent box was ticked. It is now always
 * pressable; pressed without consent it shows the consent error at the box and
 * sends nothing. StepSubmit is shared: the draft's «اكتب العقد الآن» and its
 * human order (StepGenerate), and the review's three (StepRAiReview).
 *
 * Source-read (.tsx cannot load under node --test).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/contracts/stepSubmit.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
// Drop JSX, block and line comments so a comment can explain without counting.
const code = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

test("l26: the submit button is always pressable; without consent it shows the consent error at the box and sends nothing", () => {
  const src = code(read("./steps/StepSubmit.tsx"));
  const button = src.slice(src.indexOf("<motion.button"), src.indexOf("</motion.button>"));
  assert.ok(button.length > 0, "the button");
  assert.match(button, /onClick=\{handleSubmit\}/);
  assert.match(button, /disabled=\{submitting\}/, "only a run in flight holds it (no double charge)");
  assert.doesNotMatch(src, /disabled=\{!confirmed/, "never greyed out for a missing tick");
  assert.match(
    src,
    /function handleSubmit\(\) \{\s*if \(submitting\) return;\s*if \(!confirmed\) \{\s*setConsentMissing\(true\);\s*return;\s*\}\s*onSubmit\(\);\s*\}/,
    "no consent → the error, and onSubmit is not called",
  );
  // The error sits right under the box, tied to it, and goes once the box is ticked.
  const consent = src.slice(src.indexOf('<input type="checkbox"'), src.indexOf("<motion.button"));
  assert.match(consent, /if \(e\.target\.checked\) setConsentMissing\(false\);/);
  assert.match(consent, /aria-invalid=\{consentMissing \|\| undefined\}/);
  assert.match(consent, /aria-describedby=\{consentMissing \? consentErrorId : undefined\}/);
  assert.match(consent, /\{consentMissing && \(\s*<p id=\{consentErrorId\} role="alert"[^>]*>[\s\S]*?\{CONSENT_REQUIRED_AR\}/);
  assert.match(src, /const CONSENT_REQUIRED_AR = "يلزم الإقرار بصحة البيانات قبل المتابعة: علّم المربع أعلاه\.";/);
});

test("l26: every StepSubmit consent is the «أقر بأن البيانات المدخلة صحيحة…» the error asks for", () => {
  let seen = 0;
  for (const f of ["./steps/draft/StepGenerate.tsx", "./steps/review/StepRAiReview.tsx"]) {
    for (const m of code(read(f)).matchAll(/consentText(?:=|: )"([^"]+)"/g)) {
      assert.match(m[1], /^أقر بأن البيانات المدخلة صحيحة/, `${f}: «${m[1]}»`);
      seen++;
    }
  }
  assert.ok(seen >= 4, `the callers' consent texts were found (${seen})`);
});
