/**
 * clientPublicHonesty.w2.test.ts — no invented names, promises or features on
 * client, micro and public pages (profile audit 2026-12-10, G-04, D-14, D-16,
 * C-04, C-05).
 *
 *   - G-04: the group invite page names no inviter or group and joins
 *     nothing; group invitations open with «ربعي», which stays «قريباً»
 *     (owner question ح١٤, default (ب)), so «مجموعتي» no longer builds an
 *     invite link. Owner package v3 (ح١٤) then closed the code too: the page
 *     creates, joins and invites nothing (src/lib/groups/groupsClosed.test.ts).
 *   - D-14: micro «احجز استشارة» opens the consultation form (shared client
 *     intake, open to micro), and the chat icon that led nowhere is gone.
 *   - D-16: no «guaranteed, pay after satisfaction» promise on micro requests.
 *   - C-04: client messages offer no voice / video call (no call feature
 *     exists).
 *   - C-05: the services pricing note says only what is true.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/clientPublicHonesty.w2.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRouteAllowedFor } from "../../lib/auth/routeAccess.ts";

const SRC = join(import.meta.dirname, "..", "..");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (rel: string) => strip(readFileSync(join(SRC, rel), "utf8"));

test("G-04: the invite page names no one, promises nothing and joins nothing", () => {
  const page = read("app/group/join/[code]/page.tsx");
  for (const gone of [/عائلة المحمد/, /أحمد الصالح/, /RHB-2026/, /باقة الربع/, /استفسار قانوني شهرياً/, /التكلفة/, /قبول الدعوة/, /نظام التناوب/]) {
    assert.doesNotMatch(page, gone, String(gone));
  }
  assert.doesNotMatch(page, /\/dashboard\/client\/my-group/);
  assert.doesNotMatch(page, /fetch\(|joinGroup|useParams/, "the page reads and sends nothing");
  assert.match(page, /قريباً/);
});

test("G-04: «مجموعتي» builds no invite link while «ربعي» is «قريباً»", () => {
  const myGroup = read("app/dashboard/client/my-group/page.tsx");
  assert.doesNotMatch(myGroup, /\/group\/join\//);
  assert.doesNotMatch(myGroup, /inviteLink/);
  // Owner package v3 (ح١٤): no code to share and no «انضم بكود دعوة» either —
  // the page creates, joins and invites nothing (groupsClosed.test.ts).
  assert.doesNotMatch(myGroup, /inviteCode|joinGroup|inviteToGroup|createGroup/);
});

test("D-14: micro «احجز استشارة» opens the consultation form; no dead chat icon", () => {
  assert.equal(isRouteAllowedFor("/dashboard/client/consultation/new", "micro"), true);
  const finder = read("app/dashboard/micro/find-lawyer/page.tsx");
  assert.doesNotMatch(finder, /\/dashboard\/micro\/requests\?lawyer=/);
  assert.doesNotMatch(finder, /type=message|type=consult|ChatCircle/);
  const links = finder.match(/href=\{`\/dashboard\/client\/consultation\/new\?lawyer=\$\{encodeURIComponent\([a-zA-Z.]+\.id\)\}`\}/g) ?? [];
  assert.equal(links.length, 2, "the card and the detail panel both open the form");
  // a bare ?lawyer= stays an office booking (no via=profile from the finder)
  assert.doesNotMatch(finder, /via=profile/);
});

test("D-16: no guarantee or pay-after-satisfaction promise on micro requests", () => {
  const micro = read("app/dashboard/micro/requests/page.tsx");
  assert.doesNotMatch(micro, /مضمونة|دفع بعد الرضا/);
});

test("C-04: client messages offer no call that does not exist", () => {
  const messages = read("app/dashboard/client/messages/page.tsx");
  assert.doesNotMatch(messages, /CallModal|setCallModal|callModal/);
  assert.doesNotMatch(messages, /مكالمة صوتية|مكالمة مرئية|المكالمات المباشرة|نافذة متابعة/);
  assert.doesNotMatch(messages, /<Phone\b|<VideoCamera\b/);
  assert.doesNotMatch(messages, /followUpWindow|supportsCalls/);
});

test("C-05: the services pricing note says only what is true", () => {
  const services = read("app/dashboard/client/services/page.tsx");
  assert.doesNotMatch(services, /كل محامٍ يحدد سعره/);
  assert.doesNotMatch(services, /مشمولة في باقتك/);
  assert.match(services, /الأسعار المعروضة تقديرية وتُؤكَّد لك قبل بدء العمل\./);
});
