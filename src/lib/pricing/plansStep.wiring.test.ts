/**
 * plansStep.wiring.test.ts — L-31 phase 1b (owner package 12-11): the plans
 * step on /register/provider step 4 for a lawyer and a law firm, and its
 * hand-off. Source-pinning: the page and the components are client code with
 * `@/` imports, which `node --test` cannot load. The rules themselves are
 * tested on the pure module (plansStep.test.ts).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/pricing/plansStep.wiring.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\s*\}/g, "{}");

const PAGE = "src/app/register/provider/page.tsx";
const STEPS = "src/app/register/provider/components/Steps.tsx";
const STEP = "src/components/pricing/PlansStep.tsx";

test("page: the lawyer and the firm get the plans step; the other roles keep the old step 4", () => {
  const page = code(PAGE);
  assert.match(page, /const plansCategory = plansCategoryFor\(providerType\);/);
  assert.match(page, /\{step === 4 && !plansCategory && <Step4 key="s4" isAr=\{isAr\} providerType=\{providerType\} selectedPlan=\{selectedPlan\} onSelect=\{setSelectedPlan\} cycle=\{planCycle\} onCycle=\{setPlanCycle\} \/>\}/);
  assert.match(page, /\{step === 4 && plansCategory && plansChoice && <Step4Plans key=\{`s4-\$\{plansCategory\}`\} isAr=\{isAr\} category=\{plansCategory\} choice=\{plansChoice\} entryChoice=\{plansEntryChoice\} onChoice=\{choosePlans\} \/>\}/);
});

test("page: the link's choice is preselected, and its next passes on unchanged until the choice changes", () => {
  const page = code(PAGE);
  assert.match(page, /const \[entryNext\] = useState<string \| null>\(\(\) => \(typeof window === "undefined" \? null : signupNextFrom\(window\.location\.search\)\)\);/);
  assert.match(page, /const plansEntryChoice = plansCategory \? choiceFromEntry\(plansCategory, \{ next: entryNext, \.\.\.plansEntry \}\) : null;/);
  assert.match(page, /plansEntryFrom\(window\.location\.search\)/);
  assert.match(page, /const plansChoice = plansCategory \? \(plansPicked\?\.category === plansCategory \? plansPicked\.choice : plansEntryChoice \?\? NO_PLANS_CHOICE\) : null;/);
  assert.match(page, /const signupNext = plansCategory && plansChoice \? effectiveNext\(entryNext, plansChoice, plansEntryChoice, plansCategory\) : entryNext;/);
  // Every hop reads the effective next: the kept choice, the links, the code page, the licence page.
  assert.match(page, /keepChoice\(localStorageOrNull\(\), signupNext\)/);
  assert.match(page, /forgetKeptChoice\(localStorageOrNull\(\)\)/, "a choice changed to free drops the kept one");
  assert.match(page, /window\.location\.assign\(verifyPhoneHrefForNext\(signupNext\)\)/);
  assert.match(page, /href=\{verifyHrefWithNext\(signupNext\)\}/);
});

test("page: a paid choice that waits keeps the licence panel from redirecting, and step 5 continues it", () => {
  const page = code(PAGE);
  assert.match(page, /const plansWaiting = plansCategory && plansChoice \? waitingBilling\(entryNext, plansChoice, plansEntryChoice\) : null;/);
  assert.match(page, /const selectedBilling = plansChoice \? plansWaiting : selectedPlan === FREE_SIGNUP_PLAN \? null : planCycleFor\(selectedPlan, planCycle\);/);
  assert.ok(page.includes("autoRedirect={!selectedBilling}"));
  assert.match(page, /\{!plansCategory && step === 5 && signupHasSession && !phoneStepPending && selectedBilling && \(/, "the old card for the other roles only");
  // owner update (11 Dec): a code with no plan waits too (choiceWaits), with no billing — nothing saved as a pending plan
  assert.match(page, /const plansWaits = plansCategory && plansChoice \? choiceWaits\(entryNext, plansChoice, plansEntryChoice\) : false;/);
  assert.match(page, /\{plansCategory && plansChoice && step === 5 && signupHasSession && !phoneStepPending && plansWaits && plansContinueHref && \(/);
  assert.match(page, /const plansContinueHref = plansCategory && plansChoice \? nextForChoice\(plansCategory, plansChoice\) : null;/);
  assert.match(page, /<PlansChoiceContinue href=\{plansContinueHref\} name=\{choiceName\(plansCategory, plansChoice, isAr \? "ar" : "en"\) \?\? ""\} codeOnly=\{isCodeOnly\(plansChoice\)\} isAr=\{isAr\} \/>/);
});

test("page: «أرسل الطلب» waits for a picked card's level 2", () => {
  assert.match(code(PAGE), /if \(step === 4\) return !!selectedPlan && \(!plansChoice \|\| plansChoiceReady\(plansChoice\)\) && termsAccepted;/);
});

test("Steps: Step4Plans wraps the plans step; step 5 names a library pass by its book name", () => {
  const steps = code(STEPS);
  assert.match(steps, /export function Step4Plans\(/);
  assert.match(steps, /<PlansStep category=\{category\} isAr=\{isAr\} choice=\{choice\} entryChoice=\{entryChoice\} onChoice=\{onChoice\} \/>/);
  assert.match(steps, /\?\? \(isAr \? bookEntry\(planId\)\?\.labelAr : undefined\) \?\? planId/);
});

test("PlansStep: prices, VAT and the LAWYER30 state come from the book and the server", () => {
  const step = code(STEP);
  assert.match(step, /useLibraryTrial\(category === "lawyer"\)/, "the campaign is read for the lawyer only");
  assert.match(step, /const launch = useLaunchPrices\(\);/);
  assert.match(step, /useVatRegistered\(\)/);
  assert.match(step, /<VatNoticeText /);
  assert.match(step, /cardTotalWithVat\(\{ id: choice\.option\.itemId \}, optionCycle\(choice\.option\), launch, lang, vatRegistered\)/);
  assert.match(step, /optionPrice\(/);
  assert.match(step, /l30 === "live" && category === "lawyer" && o\.itemId === LIBRARY_TRIAL_PLAN/, "«مجاناً بالكود» only while live, only for the advocate");
  // A price-like figure: Arabic-Indic digits, or Latin ones outside a class token (slate-300 is a colour).
  assert.doesNotMatch(step, /[٠-٩]{3,}|(?<![\w\-./[])\d{3,}/, "no price typed in the component");
  assert.doesNotMatch(step, /checkoutHref\(|OffersList/);
});

test("PlansStep: the guest code box, the in-place go-to, the free path and the entry summary", () => {
  const step = code(STEP);
  assert.match(step, /guestCodeNote\(category, choice, l30\)/);
  assert.match(step, /normalizeCouponCode\(codeInput\)/);
  assert.match(step, /onChoice\(lawyer30Choice\(\)\)/);
  assert.match(step, /انتقل لعرض المكتبة/);
  assert.match(step, /أو ابدأ مجاناً الآن/);
  assert.match(step, /تغيير الباقة/);
  // owner update (11 Dec): «عندك كود؟» at the bottom, always — the entry summary too — not tied to a product
  assert.match(step, /عندك كود؟/);
  assert.equal((step.match(/\{category !== "provider" && codeBox\}/g) ?? []).length, 2, "under the entry summary and under the two levels");
  assert.match(step, /const codeBox = choice\.card === "founder" \? null : \(\s*<PlansCodeBox/);
  assert.doesNotMatch(step, /cardCodeBox\(/);
  assert.match(step, /تابع بالكود وحده/);
  assert.match(step, /onChoice\(\{ card: null, option: null, coupon: choice\.coupon \}\)/, "leaving the plan keeps the code");
  assert.match(step, /note === "code-not-for-option"/);
  assert.match(step, /const offerStrip = \(\s*<PlansOfferStrip/, "the offer strip fills its slot (L-33; plansOfferStrip.wiring.test.ts)");
  assert.match(step, /export function PlansChoiceContinue\(/);
  assert.match(step, /أكمل اختيارك/);
  assert.match(step, /saleGatewayPaused\(payments\)/);
});

test("merge review I-1: the licence panel on step 5 is handed the step-4 choice's next; the verify page still reads its own URL", () => {
  const page = code(PAGE);
  assert.match(page, /const licenceNext = plansCategory && plansChoice \? licencePanelNext\(entryNext, plansChoice, plansEntryChoice, plansCategory\) : entryNext;/);
  assert.match(page, /<LawyerVerificationPanel isAr=\{isAr\} initialFile=\{licenceFile\} [^>]*next=\{licenceNext\}[^>]*onPhoneUnverified=\{onPhoneUnverified\} \/>/);
  const panel = code("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  // undefined (the verify page passes none) → the URL's ?next=; null → no next (the dashboard)
  assert.match(panel, /next: nextProp,/);
  assert.match(panel, /next\?: string \| null;/);
  assert.match(panel, /const \[urlNext\] = useState<string \| null>\(\(\) => \(typeof window === "undefined" \? null : signupNextFrom\(window\.location\.search\)\)\);/);
  assert.match(panel, /const next = nextProp === undefined \? urlNext : nextProp;/);
  assert.match(code("src/app/register/provider/verify/page.tsx"), /<LawyerVerificationPanel isAr=\{isAr\} \/>/);
});

test("merge review I-2: the page forgets the kept choice when a picked plan or code is dropped", () => {
  const page = code(PAGE);
  assert.match(page, /const plansTouched = plansPicked !== null;/);
  assert.match(page, /if \(!keepChoice\(localStorageOrNull\(\), signupNext\) && dropsKeptChoice\(signupNext, entryNext, plansTouched\)\) forgetKeptChoice\(localStorageOrNull\(\)\);/);
  assert.match(page, /\}, \[signupNext, entryNext, plansTouched\]\);/);
});

test("merge review I-3: on step 5 the licence photo comes first; «أكمل اختيارك» waits until a photo is on file", () => {
  const page = code(PAGE);
  assert.match(page, /const \[licenceOnFile, setLicenceOnFile\] = useState\(false\);/);
  assert.match(page, /<LawyerVerificationPanel isAr=\{isAr\} initialFile=\{licenceFile\} [^>]*onLicenceOnFile=\{setLicenceOnFile\}[^>]*onPhoneUnverified=\{onPhoneUnverified\} \/>/);
  // the order on the page: the WhatsApp code, the licence panel, then the choice
  const phone = page.indexOf("<PhoneOtpPanel");
  const licence = page.indexOf("<LawyerVerificationPanel isAr={isAr}");
  const card = page.indexOf("<PlansChoiceContinue href={plansContinueHref}");
  assert.ok(phone > 0 && licence > phone && card > licence, "phone, then licence, then the choice");
  // a lawyer without a photo on file sees the choice kept, and no button out yet
  const block = page.slice(page.indexOf("plansWaits && plansContinueHref && ("), card);
  assert.match(block, /\{needsLicenceProofFor\(providerType\) && !licenceOnFile \? \(/);
  assert.match(block, /ارفع صورة الترخيص أعلاه أولاً/);
  assert.match(block, /<bdi>/, "the choice's name (a Latin code) is isolated");
  const panel = code("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.match(panel, /onLicenceOnFile\?: \(onFile: boolean\) => void;/);
  assert.match(panel, /const licenceOnFile = verifiedNow \|\| state\?\.licenceUploaded === true;/);
  assert.match(panel, /onLicenceOnFileRef\.current\?\.\(licenceOnFile\);/);
});

test("merge review minors: step 5's sentence, the LAWYER30 go-to, bidi, step 2's subtitle, a consultant's photo", () => {
  const steps = code(STEPS);
  // M-2: a point pack or the free month is not «a subscription that starts once paid»
  assert.doesNotMatch(steps, /ويبدأ اشتراكها بعد إتمام الدفع/);
  assert.match(steps, /واخترت «\$\{planLabel\}» ويُفعَّل بعد إتمام الطلب/);
  // M-11: the lawyer's step 2 (four-part name + licence number) is not shown to clients
  assert.match(steps, /asksProfile \? "هذه المعلومات ستظهر في ملفك الشخصي للعملاء" : "نتحقق بهذه البيانات من رخصتك، ولا تظهر للعملاء\."/);
  // M-11: a photo picked on the consultant card is not uploaded as the lawyer's
  assert.match(code(PAGE), /if \(t === "lawyer"\) setLicenceFile\(null\);/);
  // M-6: no non-null assertion that would crash the page if lib-m1 left the sale
  const pure = code("src/lib/pricing/plansStep.ts");
  assert.doesNotMatch(pure, /findOption\("lawyer", LIBRARY_TRIAL_PLAN, "once", true\)!/);
  // M-7: the Latin code inside «…» is isolated
  assert.match(code(STEP), /اختيارك: «<bdi>\{name\}<\/bdi>»/);
});
