/**
 * profileBookingLawyerNotice.test.ts — owner q٦٩ (batch l27, 6 Dec 2026): an
 * instant notice to the lawyer when a consultation booked from his own
 * profile link (/lawyers/[slug] → via=profile) is assigned to him — the
 * platform bell and the e-mail he has on file.
 *
 * Only the assigned lawyer; no private client details (no name, no subject,
 * no contact) — the service and the order reference, and a link to his
 * consultations page. After the reply (next/server `after`): it never fails
 * or slows the client's request.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/profileBookingLawyerNotice.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EmailMessage } from "../email/sendEmail.ts";
import type { RecipientLookup } from "../email/reminderDelivery.ts";
import {
  PROFILE_BOOKING_LAWYER_EMAIL_CATEGORIES,
  PROFILE_BOOKING_LAWYER_HREF,
  notifyLawyerOfProfileBooking,
  profileBookingLawyerEmail,
  profileBookingLawyerNotice,
  type LawyerNoticeDeps,
} from "./profileBookingLawyerNotice.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

const REQUEST = "3f2a9c41-0000-4000-8000-000000000001";
const LAWYER = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const ENV = { NEXT_PUBLIC_SITE_URL: "https://example.test" };

function lookup(addresses: [string, string][] = [], error: string | null = null): RecipientLookup {
  return { addresses: new Map(addresses), userTypes: new Map(), muted: 0, noAddress: 0, error };
}

function deps(over: Partial<LawyerNoticeDeps> = {}) {
  const bells: { userId: string; title: string; body?: string | null; href?: string | null }[] = [];
  const mails: EmailMessage[] = [];
  const asked: { ids: readonly string[]; cats: readonly string[] }[] = [];
  const d: LawyerNoticeDeps = {
    notify: async (n) => { bells.push(n); },
    recipients: async (ids, cats) => { asked.push({ ids, cats }); return lookup([[LAWYER, "lawyer@example.test"]]); },
    send: async (m) => { mails.push(m); return "sent"; },
    env: ENV,
    emailReady: true,
    ...over,
  };
  return { d, bells, mails, asked };
}

const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const e = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = e; }
};

test("the bell: to the lawyer, the service and the order reference, a link to his consultations", () => {
  const n = profileBookingLawyerNotice(REQUEST);
  assert.equal(n.href, PROFILE_BOOKING_LAWYER_HREF);
  assert.equal(PROFILE_BOOKING_LAWYER_HREF, "/dashboard/lawyer/consultations");
  assert.match(n.title, /استشارة/);
  assert.match(n.title, /رابط ملفك/);
  assert.match(n.body, /طلب استشارة/);
  assert.ok(!n.body.includes(REQUEST), "the short reference, not the raw id");
  assert.match(n.body, /فريق نظامي/, "the team still confirms the appointment and sends the payment link");
});

test("the e-mail: the same facts, an https link to the consultations page; none without a site origin", () => {
  const m = profileBookingLawyerEmail(REQUEST, ENV);
  assert.ok(m);
  assert.match(m.subject, /طلب استشارة/);
  assert.ok(m.text.includes("https://example.test/dashboard/lawyer/consultations"));
  assert.ok(m.html.includes("https://example.test/dashboard/lawyer/consultations"));
  assert.equal(profileBookingLawyerEmail(REQUEST, {}), null, "a mail without its link is not sent");
});

test("notify: the bell and one e-mail, to the assigned lawyer only, keyed by the request", async () => {
  const { d, bells, mails, asked } = deps();
  const out = await notifyLawyerOfProfileBooking(d, { requestId: REQUEST, lawyerId: LAWYER, requesterId: CLIENT });
  assert.deepEqual(bells.map((b) => b.userId), [LAWYER]);
  assert.equal(bells[0].href, PROFILE_BOOKING_LAWYER_HREF);
  assert.deepEqual(asked, [{ ids: [LAWYER], cats: PROFILE_BOOKING_LAWYER_EMAIL_CATEGORIES }]);
  assert.deepEqual([...PROFILE_BOOKING_LAWYER_EMAIL_CATEGORIES], ["new_case"], "his «قضية جديدة» setting mutes it");
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "lawyer@example.test");
  assert.equal(mails[0].idempotencyKey, `profile-booking-lawyer-${REQUEST}`);
  assert.deepEqual(mails[0].userIds, [LAWYER, CLIENT], "a test account on either side → the test mail sink");
  assert.equal(mails[0].tag, "profile_booking");
  assert.deepEqual(out, { bell: true, email: "sent" });
});

test("no private client details anywhere in what the lawyer receives", async () => {
  const { d, bells, mails } = deps();
  await notifyLawyerOfProfileBooking(d, { requestId: REQUEST, lawyerId: LAWYER, requesterId: CLIENT });
  const all = JSON.stringify([bells, mails.map(({ subject, text, html }) => ({ subject, text, html }))]);
  assert.ok(!all.includes(CLIENT), "not the client's id");
  for (const word of ["الهاتف", "جوال", "اسم العميل", "موضوع"]) assert.ok(!all.includes(word), word);
});

test("e-mail off, muted, without an address, or a failed lookup: the bell still goes; nothing throws", async () => {
  const off = deps({ emailReady: false });
  assert.deepEqual(await notifyLawyerOfProfileBooking(off.d, { requestId: REQUEST, lawyerId: LAWYER, requesterId: CLIENT }), { bell: true, email: "unavailable" });
  assert.equal(off.mails.length, 0);
  assert.equal(off.bells.length, 1);

  const muted = deps({ recipients: async () => lookup([]) });
  assert.deepEqual(await notifyLawyerOfProfileBooking(muted.d, { requestId: REQUEST, lawyerId: LAWYER, requesterId: CLIENT }), { bell: true, email: "no_recipient" });
  assert.equal(muted.mails.length, 0);

  const failed = deps({ recipients: async () => lookup([], "profiles: 57014") });
  assert.deepEqual(await quiet(() => notifyLawyerOfProfileBooking(failed.d, { requestId: REQUEST, lawyerId: LAWYER, requesterId: CLIENT })), { bell: true, email: "error" });

  const noOrigin = deps({ env: {} });
  assert.deepEqual(await notifyLawyerOfProfileBooking(noOrigin.d, { requestId: REQUEST, lawyerId: LAWYER, requesterId: CLIENT }), { bell: true, email: "no_link" });

  const threw = deps({
    notify: async () => { throw new Error("bell down"); },
    send: async () => { throw new Error("smtp down"); },
  });
  assert.deepEqual(await quiet(() => notifyLawyerOfProfileBooking(threw.d, { requestId: REQUEST, lawyerId: LAWYER, requesterId: CLIENT })), { bell: false, email: "error" });
});

test("POST /api/v1/service-requests: only an assigned booking notifies its lawyer, after the reply", () => {
  const src = read("src/app/api/v1/service-requests/route.ts");
  const at = src.indexOf("if (profileLawyer.requested && bookingAdmin) {");
  assert.ok(at > -1);
  const block = src.slice(at, src.indexOf("await notifyAdminsOfProfileBooking(", at));
  assert.match(block, /if \(assigned\) \{/);
  const inner = block.slice(block.indexOf("if (assigned) {"));
  assert.match(inner, /after\(\(\) =>\s*notifyLawyerOfProfileBooking\(/, "after the reply: never slows or fails the request");
  assert.match(inner, /lawyerId: profileLawyer\.lawyer as string/);
  assert.match(inner, /requesterId: user\.id/);
  assert.match(inner, /recipients: \(ids, cats\) => loadEmailRecipients\(admin, ids, cats\)/);
  assert.match(inner, /notify: recordNotification/);
  assert.match(inner, /emailReady: emailConfigured\(\)/);

  // the module stays loadable by node --test and out of client bundles' way
  const mod = read("src/lib/services/profileBookingLawyerNotice.ts");
  assert.ok(!/from "@\//.test(mod), "relative imports only");
  const booking = read("src/lib/services/profileBooking.ts");
  assert.ok(!booking.includes("sendEmail"), "profileBooking.ts (imported by client pages) does not pull the mailer in");
});
