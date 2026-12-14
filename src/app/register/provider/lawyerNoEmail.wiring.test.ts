/**
 * lawyerNoEmail.wiring.test.ts — L-36 / QA13-01 (release 18): the lawyer's
 * e-mail is optional on /register/provider while the WhatsApp sign-up is on.
 * Source-wiring checks (the .tsx files cannot be imported under node --test):
 *   - GET /api/v1/auth/signup-options answers { lawyerEmailOptional }, public,
 *     no-store, from the sign-up switch;
 *   - the page reads it once, and ONE constant (lawyer card AND option on)
 *     drives the step-3 rule, the label + hint, and the placeholder at signUp;
 *   - signUp sends `typed.trim() || noEmailAddress(crypto.randomUUID())`
 *     through signupEmailFor, still wrapped in withSignupCaptcha;
 *   - a database refusal of an e-mail-less attempt shows the one fixed line;
 *   - step 5 and the no-session note never promise an e-mail to it.
 * The behaviour of the helpers is in signupEmail.test.ts and
 * src/lib/auth/signupOptions.test.ts.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/register/provider/lawyerNoEmail.wiring.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const raw = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (rel: string) => raw(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

test("route: GET /api/v1/auth/signup-options — public, no-store, the switch only, a failure is false", () => {
  const r = code("../../api/v1/auth/signup-options/route.ts");
  assert.match(r, /export const dynamic = "force-dynamic";/);
  assert.match(r, /export async function GET\(\)/);
  assert.doesNotMatch(r, /export async function (POST|PUT|PATCH|DELETE)/);
  assert.match(r, /readSignupOptions\(loadSignupPhoneOtpSetting\)/);
  assert.match(r, /"Cache-Control": "no-store"/);
  assert.doesNotMatch(r, /getUser|createServiceClient|cookies\(/, "nothing about any account");
  const lib = code("../../../lib/auth/signupOptions.ts");
  assert.match(lib, /catch \{\s*return \{ lawyerEmailOptional: false \};/);
});

test("page: the option is read once, and one constant (lawyer card AND option on) drives step 3", () => {
  const page = code("./page.tsx");
  assert.match(page, /const \[lawyerEmailOptional, setLawyerEmailOptional\] = useState\(false\);/);
  assert.match(page, /fetch\(SIGNUP_OPTIONS_API, \{ cache: "no-store" \}\)/);
  assert.match(page, /setLawyerEmailOptional\(lawyerEmailOptionalFrom\(body\)\)/);
  assert.match(page, /const emailOptional = emailOptionalFor\(providerType, lawyerEmailOptional\);/);
  assert.equal((page.match(/emailOptionalFor\(/g) ?? []).length, 1, "one source of truth");
  assert.match(page, /const step3Gaps = step3Missing\(formData, \{ emailOptional \}\);/);
  assert.match(page, /<Step3 key="s3" isAr=\{isAr\} data=\{formData\} onChange=\{handleChange\} providerType=\{providerType\} emailOptional=\{emailOptional\} \/>/);
});

test("Steps.tsx: the optional label and the hint render only when emailOptional (lawyer card + option on)", () => {
  const steps = code("./components/Steps.tsx");
  const step3 = steps.slice(steps.indexOf("export function Step3("), steps.indexOf("export function Step4("));
  assert.match(step3, /export function Step3\(\{ isAr, data, onChange, providerType = null, emailOptional = false \}: \{[^}]*emailOptional\?: boolean \}\)/);
  assert.match(step3, /\{emailOptional \? \(isAr \? EMAIL_OPTIONAL_LABEL_AR : EMAIL_OPTIONAL_LABEL_EN\) : \(isAr \? "البريد الإلكتروني المهني" : "Professional Email"\)\}/);
  assert.match(step3, /\{emailOptional && !throwaway && \(\s*<p [^>]*>\{isAr \? EMAIL_OPTIONAL_HINT_AR : EMAIL_OPTIONAL_HINT_EN\}<\/p>\s*\)\}/);
  // no other place renders them
  assert.equal((steps.match(/EMAIL_OPTIONAL_LABEL_AR/g) ?? []).length, 2, "import + the one label");
  assert.equal((steps.match(/EMAIL_OPTIONAL_HINT_AR/g) ?? []).length, 2, "import + the one hint");
  assert.match(steps, /from "\.\.\/signupEmail";/);
});

test("signUp: the placeholder (typed.trim() || noEmailAddress(crypto.randomUUID())) made at submit, after the mobile and Turnstile checks, still behind withSignupCaptcha", () => {
  const helper = code("./signupEmail.ts");
  assert.match(helper, /const email = typed\.trim\(\) \|\| noEmailAddress\(randomId\(\)\);/);
  const page = code("./page.tsx");
  const call = page.indexOf("signupEmailFor(");
  assert.match(page, /const \{ email: signupEmail, noEmail: signupWithoutEmail \} = signupEmailFor\(\s*\{ typed: formData\.email, emailOptional, mobileOk: phoneResult\.ok \},\s*\(\) => crypto\.randomUUID\(\),\s*\);/);
  assert.equal((page.match(/crypto\.randomUUID\(\)/g) ?? []).length, 1);
  assert.ok(call > page.indexOf("if (!phoneResult.ok) {"), "after the mobile check");
  assert.ok(call > page.indexOf("if (!canSubmitWithCaptcha(captcha.state)) {"), "after the Turnstile check: no id is made for an attempt that never leaves");
  const signUp = page.indexOf("await supabase.auth.signUp({");
  assert.ok(signUp > call);
  assert.match(page, /await supabase\.auth\.signUp\(\{\s*email: signupEmail,\s*password: formData\.password,\s*options: withSignupCaptcha\(\{/);
  assert.doesNotMatch(page, /email: formData\.email,/, "the typed value goes through signupEmailFor");
});

test("a database refusal of an e-mail-less attempt shows the one fixed line, before the phone recheck", () => {
  const page = code("./page.tsx");
  const fixed = page.indexOf("if (error && signupWithoutEmail && isDatabaseSignupError(error)) {");
  const recheck = page.indexOf('if (error && signupFailureNext(error, phoneCheck.enabled, normalizedPhone) === "recheck_phone") {');
  const translate = page.indexOf('setAuthError(translateAuthError(error, { context: "signup", isAr }));');
  assert.ok(fixed > 0 && recheck > fixed && translate > recheck, "fixed line → recheck → translated error");
  assert.match(page, /if \(error && signupWithoutEmail && isDatabaseSignupError\(error\)\) \{\s*setAuthError\(isAr \? NO_EMAIL_SIGNUP_REFUSED_AR : NO_EMAIL_SIGNUP_REFUSED_EN\);\s*setAuthLoading\(false\);\s*return;\s*\}/);
  // a captcha / weak-password / rate-limit error is still translated as before
  assert.match(page, /if \(error\) \{\s*setAuthError\(translateAuthError\(error, \{ context: "signup", isAr \}\)\);/);
});

test("step 5 and the no-session note never promise an e-mail to an e-mail-less sign-up", () => {
  const page = code("./page.tsx");
  assert.match(page, /const \[signupNoEmail, setSignupNoEmail\] = useState\(false\);/);
  // set only once GoTrue accepted the account
  const set = page.indexOf("setSignupNoEmail(signupWithoutEmail);");
  assert.ok(set > page.indexOf('setAuthError(translateAuthError(error, { context: "signup", isAr }));'), "after every error branch");
  assert.ok(set < page.indexOf("setStep(5);"));
  assert.match(page, /<Step5 key="s5" [^>]*noEmail=\{signupNoEmail\} \/>/);
  // the no-session note: sign in with the mobile, the fixed notice; the e-mail line only for the others
  assert.match(page, /\{signupNoEmail\s*\? \(isAr\s*\? `سجّل الدخول برقم جوالك وكلمة المرور، ثم ارفع صورة الترخيص لإكمال التوثيق\. \$\{NO_EMAIL_NOTICE_AR\}`/);
  assert.ok(page.includes("أكّد بريدك الإلكتروني من الرسالة التي وصلتك، ثم سجّل الدخول وارفع صورة الترخيص لإكمال التوثيق."), "kept for an e-mail sign-up");
  assert.ok(page.includes("href={verifyHrefWithNext(signupNext)}"));

  const steps = code("./components/Steps.tsx");
  const step5 = steps.slice(steps.indexOf("export function Step5("));
  assert.match(step5, /export function Step5\(\{ isAr, providerType, selectedPlan, verificationOwnsStatus = false, noEmail = false \}/);
  assert.match(step5, /const reviewNoticeAr = noEmail \? `سيتم مراجعة وثائقك خلال ٢٤ ساعة\. \$\{NO_EMAIL_NOTICE_AR\}` : "سيتم مراجعة وثائقك خلال ٢٤ ساعة وإشعارك على بريدك\.";/);
  assert.match(step5, /`تم استلام طلبك كـ\$\{typeLabel\}\$\{planSentenceAr\}\. \$\{reviewNoticeAr\}`/);
  assert.equal((step5.match(/وإشعارك على بريدك/g) ?? []).length, 1, "the e-mail promise only in the e-mail branch");
});
