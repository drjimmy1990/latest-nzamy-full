/**
 * L-31 phase 2: the client form's steps. An individual gets the plans step
 * between «بياناتك» and «كلمة المرور»; the other client types keep their three
 * steps. «كلمة المرور» stays step 3 and «مكتمل» step 4 for everyone, so every
 * `step === 3` (terms, Turnstile, signUp) stays as it was.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { clientStepLabels, clientStepOrder, nextClientStep, prevClientStep, stepPosition } from "./clientSteps.ts";

test("order: the individual has a plans step; the others do not", () => {
  assert.deepEqual(clientStepOrder(true), [1, 2, "plans", 3, 4]);
  assert.deepEqual(clientStepOrder(false), [1, 2, 3, 4]);
});

test("next and back walk the order", () => {
  const ind = clientStepOrder(true);
  const other = clientStepOrder(false);
  assert.equal(nextClientStep(1, ind), 2);
  assert.equal(nextClientStep(2, ind), "plans");
  assert.equal(nextClientStep("plans", ind), 3);
  assert.equal(nextClientStep(2, other), 3);
  assert.equal(prevClientStep(3, ind), "plans");
  assert.equal(prevClientStep("plans", ind), 2);
  assert.equal(prevClientStep(3, other), 2);
  assert.equal(prevClientStep(1, ind), 1, "never before the first step");
  assert.equal(nextClientStep(4, ind), 4, "never past «مكتمل»");
  // A type changed back on step 1 never strands the page on a step its order lacks.
  assert.equal(nextClientStep("plans", other), 3);
  assert.equal(prevClientStep("plans", other), 2);
});

test("position and labels: «خطوة ٣ من ٤» on the individual's plans step", () => {
  const ind = clientStepOrder(true);
  assert.equal(stepPosition("plans", ind), 3);
  assert.equal(stepPosition(3, ind), 4);
  assert.equal(stepPosition(3, clientStepOrder(false)), 3);
  assert.deepEqual(clientStepLabels(true, true), ["نوع الحساب", "بياناتك", "الباقة", "كلمة المرور", "مكتمل"]);
  assert.deepEqual(clientStepLabels(false, true), ["نوع الحساب", "بياناتك", "كلمة المرور", "مكتمل"]);
  assert.deepEqual(clientStepLabels(true, false), ["Account Type", "Your Info", "Plan", "Password", "Done"]);
});

// ── the page's wiring (source) ───────────────────────────────────────────────

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "page.tsx"), "utf8")).replace(/\r\n/g, "\n");
const steps = strip(readFileSync(join(import.meta.dirname, "components", "Steps.tsx"), "utf8")).replace(/\r\n/g, "\n");
const plansStep = strip(readFileSync(join(import.meta.dirname, "..", "..", "..", "components", "pricing", "PlansStep.tsx"), "utf8")).replace(/\r\n/g, "\n");

test("page: the individual's plans step, its choice and one hand-off", () => {
  assert.match(page, /const plansCategory = clientPlansCategoryFor\(clientType\);/);
  assert.match(page, /const stepOrder = clientStepOrder\(plansCategory !== null\);/);
  assert.match(page, /choiceFromEntry\(plansCategory, \{ next: nextParam, plan: planParam, billing: billingParam \}\)/);
  assert.match(page, /const handoffNext = plansCategory && plansChoice \? plansHandoffNext\(nextParam, plansChoice, plansEntryChoice, plansCategory\) : nextParam;/);
  assert.match(page, /\{step === "plans" && plansCategory && plansChoice && \(\s*<StepPlans /);
  assert.match(page, /if \(step === "plans"\) return !!plansChoice && plansChoiceReady\(plansChoice\);/);
  assert.match(page, /setStep\(\(s\) => nextClientStep\(s, stepOrder\)\)/);
  assert.match(page, /setStep\(\(s\) => prevClientStep\(s, stepOrder\)\)/);
  assert.doesNotMatch(page, /\(s [+-] 1\) as Step/, "no step arithmetic left: the plans step is not a number");
  assert.doesNotMatch(page, /step [<>] [0-9]/, "no numeric step comparisons left");
});

test("page: every exit carries the hand-off (verify page, signed-in landing, done step, sign-in links, Google)", () => {
  assert.match(page, /window\.location\.assign\(verifyPhoneHrefForNext\(handoffNext\)\)/);
  assert.match(page, /if \(signUpData\.session && handoffNext\) \{\s*window\.location\.assign\(handoffNext\);\s*forgetKeptChoiceAt\(localStorageOrNull\(\), handoffNext\);/);
  assert.match(page, /next=\{handoffNext\}/);
  assert.match(page, /stashablePostLoginPath\(handoffNext\)/);
  assert.match(page, /signInHrefForNext\(plansCategory \? handoffNext : nextParam \?\? nextForPlan\(planParam, billingParam\)\)/);
  assert.doesNotMatch(page, /verifyPhoneHrefForNext\(nextParam\)/);
});

test("page: the old /pricing plan path is bypassed for an individual (one mechanism holds the choice)", () => {
  assert.match(page, /requestedPlan=\{BACKEND_MODE === "supabase" && !plansCategory \? requestedPlan : null/);
  assert.match(page, /if \(!plansCategory\) savePendingPlanChoice\(sessionStorageOrNull\(\), requestedPlan\?\.id \?\? planParam, billingParam\);/);
});

test("page: the kept choice follows the plans step (KC-1, merge review I-2)", () => {
  assert.match(page, /if \(!keepChoice\(localStorageOrNull\(\), handoffNext\) && dropsKeptChoice\(handoffNext, nextParam, plansTouched\)\) forgetKeptChoice\(localStorageOrNull\(\)\);/);
});

test("page: the progress reads the order («خطوة ٣ من ٤» for the individual)", () => {
  assert.match(page, /const stepPos = stepPosition\(step, stepOrder\);/);
  assert.match(page, /isAr \? `خطوة \$\{toArabicDigits\(stepPos\)\} من \$\{toArabicDigits\(stepTotal\)\}`/);
  assert.match(page, /<StepIndicator step=\{stepPos\} total=\{stepTotal\} \/>/);
  assert.match(page, /const stepLabels = clientStepLabels\(plansCategory !== null, isAr\);/);
});

test("Steps.tsx: StepPlans mounts PlansStep with the provider step's heading", () => {
  assert.match(steps, /export function StepPlans\(/);
  assert.match(steps, /<PlansStep category=\{category\} isAr=\{isAr\} choice=\{choice\} entryChoice=\{entryChoice\} onChoice=\{onChoice\} \/>/);
  assert.match(steps, /اختر باقتك/);
  assert.match(steps, /export function StepIndicator\(\{ step, total \}: \{ step: number; total: number \}\)/);
});

test("PlansStep.tsx: the free card, the «قريباً» card, the add-on row and the service choice", () => {
  assert.match(plansStep, /const freeCard = PLANS_CONFIG\[category\]\.freeCard;/);
  assert.match(plansStep, /const mainCards = cards\.filter\(\(c\) => !c\.addon && !c\.href\);/);
  assert.match(plansStep, /const extraCards = cards\.filter\(\(c\) => c\.addon \|\| c\.href\);/);
  assert.match(plansStep, /if \(c\.soon\) \{\s*return \(\s*<div key=\{c\.key\} aria-disabled="true"/);
  assert.match(plansStep, /\{isAr \? "قريباً" : "Coming soon"\}/);
  assert.match(plansStep, /if \(c\.soon \|\| c\.key === choice\.card\) return;/, "ربعي is never picked");
  assert.match(plansStep, /onChoice\(pickedCardChoice\(c, choice\.coupon\)\);/, "a sole option comes picked");
  // Picking points or the service replaces the plan: both rows read «أو …», never «إضافة» (one item goes to checkout).
  assert.doesNotMatch(plansStep, /إضافة/);
  assert.match(plansStep, /\{isAr \? "أو " : "Or "\}\s*\{isAr \? c\.titleAr : c\.titleEn\}/);
  assert.match(plansStep, /category === "individual" \? "individuals"/, "«ماذا يشمل؟» reads the individuals' /pricing cards");
  assert.match(plansStep, /\{active && !active\.href && \(/, "no level 2 for the service choice");
  // With the free card on the step, «ابدأ مجاناً» is that card: the line under the cards is for a code only.
  assert.match(plansStep, /const showLeave = !freeCard \|\| !!applied;/);
  assert.match(plansStep, /\{showLeave && \(choice\.card \? \(/);
  assert.doesNotMatch(plansStep, /choice\.card && \(!freeCard \|\| applied\) \?/);
  // One price (the smart plan, yearly only): no «من».
  assert.match(plansStep, /const fromLabel = \(c: PlansCard, from: string\) =>\s*c\.options\.length > 1 \? \(isAr \? `من \$\{from\} \$\{sar\}` : `From \$\{sar\} \$\{from\}`\) : isAr \? `\$\{from\} \$\{sar\}` : `\$\{sar\} \$\{from\}`;/);
  assert.equal((plansStep.match(/fromLabel\(c, from\)/g) ?? []).length, 2, "the main cards and the extra row");
});
