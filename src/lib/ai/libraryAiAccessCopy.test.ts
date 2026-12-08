/**
 * libraryAiAccessCopy.test.ts — owner reply of 8 Dec 2026, note 1:
 *   1. /laws no longer turns every tool-status refusal (the licence included)
 *      into «قريباً — الذكاء الاصطناعي قيد التفعيل»: each reason has its own
 *      Arabic words and, where there is one, the link that clears it; «قريباً»
 *      is kept for the one case it is true (the tool switched off).
 *   2. AI eligibility reads one source for a lawyer's verification —
 *      lawyer_profiles.verification_status — and an approval also stamps
 *      profiles.verified_at, so the two no longer disagree for new approvals
 *      (20270102_20 fills the ones already approved).
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/libraryAiAccessCopy.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIBRARY_AI_SOON_TEXT, libraryAiAccessCopy } from "./libraryAiAccessCopy.ts";
import { LICENCE_VERIFY_HREF } from "../auth/verifiedProvider.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const arabic = (s: string) => /[؀-ۿ]/.test(s);

test("tool_off is the only «قريباً», with the page's existing sentence", () => {
  const c = libraryAiAccessCopy({ reason: "tool_off", verifyHref: null });
  assert.equal(c.title, "قريباً");
  assert.equal(c.body, LIBRARY_AI_SOON_TEXT);
  assert.equal(c.action, null);
  // the same words the article page's chat uses for a switched-off run (_library-assistant.ts)
  const lib = read("src/app/laws/[slug]/_library-assistant.ts");
  assert.ok(lib.includes(JSON.stringify(LIBRARY_AI_SOON_TEXT).slice(1, -1)), "LIBRARY_AI_SOON and LIBRARY_AI_SOON_TEXT are one sentence");
  for (const reason of ["role", "consultant_blocked", "licence", "unavailable", "signed_out"] as const) {
    const other = libraryAiAccessCopy({ reason, verifyHref: reason === "licence" ? LICENCE_VERIFY_HREF : null });
    assert.notEqual(other.title, "قريباً", reason);
    assert.ok(!other.body.includes("قيد التفعيل"), `${reason} never says «قيد التفعيل»`);
    assert.ok(arabic(other.title) && arabic(other.body), reason);
  }
});

test("licence: verify the licence, with the lawyer's own link; a firm is told the team verifies it", () => {
  const lawyer = libraryAiAccessCopy({ reason: "licence", verifyHref: LICENCE_VERIFY_HREF });
  assert.match(lawyer.title, /وثّق رخصتك/);
  assert.deepEqual(lawyer.action, { label: "إكمال توثيق الرخصة", href: LICENCE_VERIFY_HREF });
  const firm = libraryAiAccessCopy({ reason: "licence", verifyHref: null });
  assert.match(firm.title, /توثيق مكتبك/);
  assert.equal(firm.action, null);
});

test("role / consultant / unavailable / signed out: each says what is true", () => {
  const role = libraryAiAccessCopy({ reason: "role", verifyHref: null });
  assert.match(role.title, /نوع حسابك/);
  const consultant = libraryAiAccessCopy({ reason: "consultant_blocked", verifyHref: null });
  assert.match(consultant.title, /مستشار المستقل/);
  const down = libraryAiAccessCopy({ reason: "unavailable", verifyHref: null });
  assert.equal(down.retry, true);
  assert.match(down.body, /أعد المحاولة/);
  const out = libraryAiAccessCopy({ reason: "signed_out", verifyHref: null }, "/laws/research");
  assert.deepEqual(out.action, { label: "تسجيل الدخول", href: "/login?next=%2Flaws%2Fresearch" });
  // only the unavailable answer offers a retry
  for (const reason of ["role", "consultant_blocked", "licence", "tool_off", "signed_out"] as const) {
    assert.equal(libraryAiAccessCopy({ reason, verifyHref: null }).retry, false, reason);
  }
});

// ── the three /laws screens read the reason ──────────────────────────────────

test("the /laws AI tab, the research studio and «اشرح لي» read the reason, not the bare boolean", () => {
  for (const file of [
    "src/app/laws/components/AiTabContent.tsx",
    "src/app/laws/research/_components/ResearchStudio.tsx",
    "src/app/laws/[slug]/_ai-components.tsx",
  ]) {
    const src = codeOnly(read(file));
    assert.match(src, /useToolAccess\(/, `${file} asks useToolAccess`);
    assert.doesNotMatch(src, /useToolUsable\(/, `${file} no longer collapses a refusal into one boolean`);
    assert.doesNotMatch(src, /\{LIBRARY_AI_SOON\}/, `${file} no longer prints «قيد التفعيل» for every refusal`);
  }
  for (const file of ["src/app/laws/components/AiTabContent.tsx", "src/app/laws/research/_components/ResearchStudio.tsx"]) {
    assert.match(codeOnly(read(file)), /<LibraryAiRefusal /, file);
  }
  assert.match(codeOnly(read("src/app/laws/[slug]/_ai-components.tsx")), /libraryAiAccessCopy\(/);
  const card = codeOnly(read("src/app/laws/components/LibraryAiRefusal.tsx"));
  assert.match(card, /libraryAiAccessCopy\(/);
});

test("the hook: the same visitor and admin rules as useToolUsable, the answer from readToolAccess", () => {
  const hook = codeOnly(read("src/hooks/useToolAccess.ts"));
  assert.match(hook, /readToolAccess\(/);
  assert.match(hook, /useAdminToolsView\(\)\.showAll/);
  assert.match(hook, /hasSupabaseSessionCookie\(document\.cookie\)/);
  // useToolUsable is unchanged for the other screens
  assert.match(codeOnly(read("src/hooks/useToolUsable.ts")), /readToolUsable\(tool\)/);
});

// ── one source for a lawyer's verification ───────────────────────────────────

test("AI eligibility reads lawyer_profiles.verification_status, never profiles.verified_at", () => {
  const facts = codeOnly(read("src/lib/auth/verifiedProviderRead.ts"));
  assert.match(facts, /from\("lawyer_profiles"\)\.select\("verification_status"\)/);
  assert.doesNotMatch(facts, /verified_at/);
  assert.doesNotMatch(facts, /from\("profiles"\)/);
  const rule = codeOnly(read("src/lib/auth/verifiedProvider.ts"));
  assert.doesNotMatch(rule, /verified_at/);
  const status = codeOnly(read("src/lib/ai/toolStatus.ts"));
  assert.doesNotMatch(status, /verified_at/);
});

test("approving a lawyer also stamps profiles.verified_at (only when empty), after the lawyer row is verified", () => {
  const route = codeOnly(read("src/app/api/v1/admin/verifications/[id]/route.ts"));
  const lawyerAt = route.indexOf('.from("lawyer_profiles")\n    .update(');
  const stampAt = route.indexOf("stampProfileVerifiedAt(");
  assert.ok(lawyerAt > -1 && stampAt > lawyerAt, "the stamp follows the lawyer row's update");
  assert.match(route, /newStatus === "verified"[\s\S]{0,200}stampProfileVerifiedAt\(/);
  const helper = codeOnly(read("src/lib/auth/profileVerifiedStamp.ts"));
  assert.match(helper, /\.update\(\{ verified_at: /);
  assert.match(helper, /\.is\("verified_at", null\)/);
});
