/**
 * Batch l20-sec — L20-01 (WhatsApp anti-pumping) and LIVE-29-01 part 1 (no
 * new account with a taken mobile). The SQL half is proven in Docker:
 * supabase/tests/rls/l20_whatsapp_otp_limits.test.sql and
 * l20_signup_phone_guard.test.sql.
 *
 * NEGATIVE CONTROLS (each noted where it bites):
 *   - restoring `if (!status.sentBefore || newPhone !== null)` in the
 *     phone-otp start route fails «S1 every send asks Turnstile»;
 *   - restoring `!status.sentBefore || typing` in PhoneOtpPanel fails «S2»;
 *   - dropping `p_ip_hash` from either rpc fails «S3»;
 *   - letting checkSignupPhone skip the captcha fails «C2»; asking the
 *     database before the captcha fails «C2 … never reaches the database».
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOtpLimitReason, OTP_LIMIT_REASONS, otpVisitorHash } from "./sendGuard.ts";
import { hashOtpTarget } from "../lawyerSignup/otpCode.ts";
import { checkSignupPhone, signupPhoneVerdict, type SignupPhoneCheckDeps } from "./signupPhoneCheck.ts";
import { PHONE_TAKEN_AR, PHONE_TAKEN_CODE } from "./confirmedPhone.ts";
import { startWhatsAppReset, type ResetDeps } from "../passwordReset/whatsappReset.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const PEPPER = "p".repeat(40);

test("V1 the visitor hash: 64 hex, keyed, never the address, never a number's hash; unknown is one bucket", () => {
  const a = otpVisitorHash(PEPPER, "203.0.113.7");
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.ok(!a.includes("203"), "the address is not in the hash");
  assert.notEqual(a, otpVisitorHash("q".repeat(40), "203.0.113.7"), "keyed by the pepper");
  assert.notEqual(a, otpVisitorHash(PEPPER, "203.0.113.8"));
  assert.notEqual(otpVisitorHash(PEPPER, "+966500000001"), hashOtpTarget(PEPPER, "+966500000001"), "a visitor never collides with a number");
  // fail closed: no address header at all is one shared bucket, not a free pass
  assert.equal(otpVisitorHash(PEPPER, null), otpVisitorHash(PEPPER, "unknown"));
  assert.equal(otpVisitorHash(PEPPER, ""), otpVisitorHash(PEPPER, undefined));
});

test("V2 the limit reasons include the new per-visitor one", () => {
  assert.deepEqual([...OTP_LIMIT_REASONS], ["cooldown", "user_limit", "daily_limit", "target_limit", "ip_limit"]);
  assert.ok(isOtpLimitReason("ip_limit"));
  assert.ok(!isOtpLimitReason("failed"));
  assert.ok(!isOtpLimitReason(undefined));
});

test("S1 every send asks Turnstile: the phone-otp start route has no first-code-only condition", () => {
  const route = read("../../app/api/v1/auth/phone-otp/start/route.ts");
  assert.doesNotMatch(route, /sentBefore/, "no «only before the first code» condition (negative control: restore it → fails)");
  assert.match(route, /turnstilePolicy\(secret, process\.env\.NODE_ENV\)/);
  assert.match(route, /if \(policy === "misconfigured"\)[\s\S]{0,200}phoneOtpFailure\("start"/, "production without the secret refuses");
  assert.match(route, /code: "captcha" \},\s*\{ status: 403/);
  // the check comes before the send
  assert.ok(route.indexOf("verifyTurnstileToken(") < route.indexOf("startPhoneOtp(gate.svc"), "Turnstile before the send");
  assert.match(route, /libraryReadClientKey\(\(name\) => request\.headers\.get\(name\), gate\.ip\)/, "the Cloudflare-aware visitor key");
  assert.match(route, /isOtpLimitReason\(out\.reason\) \? 429/);
});

test("S1 the reset route: Turnstile before anything; the visitor key reaches the core", () => {
  const route = read("../../app/api/v1/auth/password-reset/whatsapp/start/route.ts");
  assert.match(route, /if \(policy === "misconfigured"\) return "misconfigured";/);
  assert.match(route, /libraryReadClientKey\(\(name\) => request\.headers\.get\(name\), ip\)/);
  assert.match(route, /\{ email: body\.email, phone: body\.phone, visitor \}/);
});

test("S2 every client caller of a send route renders the widget and sends the token", () => {
  // /verify-phone and the lawyer's inline step on /register/provider go
  // through PhoneOtpPanel; the settings phone change sends no code at all
  // (PATCH /api/v1/profile only moves the number).
  const panel = read("../../components/auth/PhoneOtpPanel.tsx");
  assert.match(panel, /const needsCaptcha = !!status;/, "every send (negative control: restore sentBefore → fails)");
  assert.doesNotMatch(panel, /needsCaptcha = [^;]*sentBefore/);
  assert.match(panel, /\{needsCaptcha && <TurnstileWidget control=\{captcha\} isAr=\{isAr\} \/>\}/);
  assert.match(panel, /needsCaptcha && captcha\.token \? \{ turnstileToken: captcha\.token \}/);
  assert.match(panel, /if \(needsCaptcha\) captcha\.spend\(\);/, "a used token is never reused");
  assert.match(panel, /res\.status === 403 && body\?\.code === "captcha"/, "a refused check says so");
  const callers = ["../../app/verify-phone/page.tsx", "../../app/register/provider/page.tsx"];
  for (const c of callers) assert.match(read(c), /<PhoneOtpPanel /, `${c} uses the panel`);
  // /forgot-password: every start call sends the token, and the widget is on
  // the only stage that can call start (the code stage goes back to it).
  const forgot = read("../../app/forgot-password/page.tsx");
  assert.equal((forgot.match(/\$\{PASSWORD_RESET_WHATSAPP_API\}\/start/g) ?? []).length, 1, "one start call");
  assert.match(forgot, /body: JSON\.stringify\(\{ \.\.\.target, turnstileToken: captcha\.token \?\? null \}\)/);
  assert.match(forgot, /if \(!canSubmitWithCaptcha\(captcha\.state\)\) \{\s*setError\(captchaSubmitError/);
  // no other client file calls a WhatsApp send route
  const settings = read("../../app/settings/components/tabs/ProfileTab.tsx");
  assert.doesNotMatch(settings, /phone-otp\/start|password-reset\/whatsapp\/start/);
});

test("S3 both issue calls pass the visitor hash (the 5-argument functions of 20261215_40)", () => {
  const service = read("./service.ts");
  assert.match(service, /p_ip_hash: otpVisitorHash\(pepper, opts\.visitor\)/);
  const server = read("../passwordReset/whatsappResetServer.ts");
  assert.match(server, /p_ip_hash: ipHash,/);
});

function resetWorld() {
  const issued: Array<{ ipHash: string | null }> = [];
  const deps: ResetDeps = {
    pepperRaw: PEPPER,
    available: async () => true,
    allow: () => true,
    captcha: async () => "ok",
    lookup: async () => ({ userId: "u1", phone: "+966500000001" }),
    lookupByPhone: async () => null,
    issue: async (args) => {
      issued.push({ ipHash: args.ipHash });
      return { id: "c1" };
    },
    send: async () => "sent",
    markDelivery: async () => {},
    verify: async () => false,
    setPassword: async () => ({ ok: true }),
    revokeSessions: async () => 0,
    audit: async () => {},
    notify: async () => "sent",
    log: () => {},
    now: () => 0,
    sleep: async () => {},
  };
  return { deps, issued };
}

test("R1 the reset core hashes the visitor key into the issue; no key given → null", async () => {
  const w = resetWorld();
  const a = await startWhatsAppReset(w.deps, { email: "a@example.test", visitor: "198.51.100.4" });
  assert.equal(a.status, 200);
  await a.background?.();
  assert.equal(w.issued[0].ipHash, otpVisitorHash(PEPPER, "198.51.100.4"));
  const w2 = resetWorld();
  const b = await startWhatsAppReset(w2.deps, { email: "a@example.test" });
  await b.background?.();
  assert.equal(w2.issued[0].ipHash, null);
});

test("R2 the reset core: a failed security check sends nothing and issues nothing", async () => {
  const w = resetWorld();
  w.deps.captcha = async () => "failed";
  const a = await startWhatsAppReset(w.deps, { email: "a@example.test", visitor: "x" });
  assert.equal(a.status, 403);
  assert.equal(a.background, null);
  assert.equal(w.issued.length, 0);
});

function checkWorld(opts: { captcha?: "ok" | "failed" | "misconfigured"; taken?: boolean | null; allow?: (key: string) => boolean } = {}) {
  const asked: string[] = [];
  let captchaCalls = 0;
  const deps: SignupPhoneCheckDeps = {
    allow: (key) => (opts.allow ? opts.allow(key) : true),
    captcha: async () => {
      captchaCalls += 1;
      return opts.captcha ?? "ok";
    },
    unavailable: async (e164) => {
      asked.push(e164);
      return opts.taken === undefined ? false : opts.taken;
    },
  };
  return { deps, asked, captchaCalls: () => captchaCalls };
}

test("C1 a fresh number passes; a taken one gets the owner's ٢٣٥ sentence (nothing about the account)", async () => {
  const ok = checkWorld();
  const a = await checkSignupPhone(ok.deps, { phone: "0500000001", visitor: "v" });
  assert.deepEqual(a, { status: 200, body: { ok: true } });
  assert.deepEqual(ok.asked, ["+966500000001"], "normalised before the database");
  const taken = checkWorld({ taken: true });
  const b = await checkSignupPhone(taken.deps, { phone: "+966500000001", visitor: "v" });
  assert.equal(b.status, 409);
  assert.deepEqual(b.body, { ok: false, code: PHONE_TAKEN_CODE, error: PHONE_TAKEN_AR });
});

test("C2 Turnstile is required: failed → 403, production without the secret → 503, and neither reaches the database", async () => {
  const failed = checkWorld({ captcha: "failed", taken: true });
  const a = await checkSignupPhone(failed.deps, { phone: "0500000001", visitor: "v" });
  assert.equal(a.status, 403);
  assert.equal(a.body.code, "captcha");
  assert.deepEqual(failed.asked, [], "never reaches the database (negative control: skip the captcha → fails)");
  const mis = checkWorld({ captcha: "misconfigured", taken: true });
  const b = await checkSignupPhone(mis.deps, { phone: "0500000001", visitor: "v" });
  assert.equal(b.status, 503);
  assert.deepEqual(mis.asked, []);
});

test("C3 limits: per visitor before Turnstile (no Cloudflare call burnt), per number after it", async () => {
  const byVisitor = checkWorld({ allow: (k) => !k.startsWith("signup-phone-check:v:") });
  const a = await checkSignupPhone(byVisitor.deps, { phone: "0500000001", visitor: "v" });
  assert.equal(a.status, 429);
  assert.equal(byVisitor.captchaCalls(), 0);
  const byNumber = checkWorld({ allow: (k) => !k.startsWith("signup-phone-check:n:") });
  const b = await checkSignupPhone(byNumber.deps, { phone: "0500000001", visitor: "v" });
  assert.equal(b.status, 429);
  assert.equal(byNumber.captchaCalls(), 1);
  assert.deepEqual(byNumber.asked, []);
});

test("C4 a bad number → 400 before anything; a database fault → 503 (the form goes on, the database still refuses)", async () => {
  const w = checkWorld();
  const a = await checkSignupPhone(w.deps, { phone: "12345", visitor: "v" });
  assert.equal(a.status, 400);
  assert.equal(w.captchaCalls(), 0);
  const fault = checkWorld({ taken: null });
  const b = await checkSignupPhone(fault.deps, { phone: "0500000001", visitor: "v" });
  assert.equal(b.status, 503);
});

test("C5 the form's reading of the answers", () => {
  assert.equal(signupPhoneVerdict(200, { ok: true }), "ok");
  assert.equal(signupPhoneVerdict(409, { code: PHONE_TAKEN_CODE }), "taken");
  assert.equal(signupPhoneVerdict(403, { code: "captcha" }), "captcha");
  assert.equal(signupPhoneVerdict(429, {}), "too_many");
  assert.equal(signupPhoneVerdict(400, {}), "invalid");
  assert.equal(signupPhoneVerdict(503, { code: "unavailable" }), "skip");
  assert.equal(signupPhoneVerdict(500, null), "skip");
  assert.equal(signupPhoneVerdict(200, { ok: false }), "skip");
});

test("C6 both sign-up forms check the mobile on its own step, with their own widget, before signUp", () => {
  for (const [file, step] of [["../../app/register/client/page.tsx", 2], ["../../app/register/provider/page.tsx", 3]] as const) {
    const src = read(file);
    assert.match(src, /useSignupPhoneCheck\(\{ isAr, theme, enabled: BACKEND_MODE === "supabase" \}\)/, file);
    assert.match(src, new RegExp(`if \\(step === ${step} && !\\(await phoneCheck\\.check\\(formData\\.phone \\?\\? ""\\)\\)\\) return;`), file);
    // l20 fixer (review F3): the box also shows on the final step while a recheck after a database refusal runs
    assert.match(src, new RegExp(`\\{\\(step === ${step} \\|\\| \\(step === ${step + 1} && phoneCheck\\.recheckShown\\)\\) && <SignupPhoneCheckBox control=\\{phoneCheck\\}`), file);
    assert.match(src, /disabled=\{!canNext\(\) \|\| authLoading \|\| phoneCheck\.checking\}/, file);
  }
  const box = read("../../components/auth/SignupPhoneCheck.tsx");
  assert.match(box, /useTurnstile\(\{ isAr, theme, action: "signup_phone" \}\)/, "its own token, not GoTrue's");
  assert.match(box, /captcha\.spend\(\);/);
  assert.match(box, /<PhoneTakenNotice isAr=\{isAr\} signOutFirst=\{false\} \/>/);
  assert.match(box, /turnstileToken: captcha\.token \?\? null/);
});
