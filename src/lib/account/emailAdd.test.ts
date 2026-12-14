/**
 * emailAdd.test.ts — release 18, the «مؤجل» half of the optional lawyer
 * e-mail (Task 6): an e-mail-less account adds an address later, confirmed by
 * a six-digit code. Drives startEmailAdd / verifyEmailAdd with fake deps, so
 * the order of the writes is pinned by behaviour, not by text:
 *   - only an e-mail-less session (the no-email placeholder) is served;
 *   - nothing is stored when e-mail or the pepper is not set up;
 *   - a taken address is 409 «هذا البريد مسجّل لحساب آخر.» and the login
 *     e-mail is never touched;
 *   - ANY error from the login e-mail update → 409 when the address is taken
 *     now, else 500 — and profiles.email is never written;
 *   - success writes profiles.email after the login e-mail, never before;
 *   - fix round 1: an update that errored but LANDED on the user's own GoTrue
 *     row is a success (never «taken by another account»); a session whose
 *     GoTrue e-mail is already real while profiles.email is NULL is repaired
 *     (start and verify both), so nobody is stuck behind a 403.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ADD_EMAIL_BODY_AR,
  ADD_EMAIL_TITLE_AR,
  EMAIL_ADD_MAIL_LINE_AR,
  EMAIL_ADD_MAIL_SUBJECT_AR,
  EMAIL_ADD_MAIL_TAG,
  EMAIL_SEND_UNAVAILABLE_AR,
  EMAIL_TAKEN_AR,
  cleanNewEmail,
  emailAddMailText,
  startEmailAdd,
  verifyEmailAdd,
  type EmailAddDeps,
} from "./emailAdd.ts";
import { hashOtpCode, otpMessageAr } from "../lawyerSignup/otpCode.ts";
import { noEmailAddress } from "../auth/noEmail.ts";
import { THROWAWAY_EMAIL_AR } from "../lawyerSignup/throwawayEmail.ts";

const PEPPER = "p".repeat(40);
const USER = "00000000-0000-4000-8000-0000000036a1";
const PLACEHOLDER = noEmailAddress("3f2b1c4d-1111-4222-8333-4444555566a1");
const EMAILLESS = { id: USER, email: PLACEHOLDER };
const CODE = "042917";

type Call = { kind: string; args: unknown };

/** Fake deps that record every call; each behaviour can be overridden. */
function fakeDeps(over: Partial<EmailAddDeps> = {}): { deps: EmailAddDeps; calls: Call[]; logs: string[] } {
  const calls: Call[] = [];
  const logs: string[] = [];
  const deps: EmailAddDeps = {
    pepperRaw: PEPPER,
    emailReady: () => true,
    generateCode: () => CODE,
    issue: async (args) => {
      calls.push({ kind: "issue", args });
      return { ok: true };
    },
    send: async (args) => {
      calls.push({ kind: "send", args });
      return "sent";
    },
    verify: async (args) => {
      calls.push({ kind: "verify", args });
      return { ok: true, email: "new.a@example.com" };
    },
    taken: async (email) => {
      calls.push({ kind: "taken", args: email });
      return false;
    },
    updateLoginEmail: async (userId, email) => {
      calls.push({ kind: "updateLoginEmail", args: [userId, email] });
      return { ok: true };
    },
    writeProfileEmail: async (userId, email) => {
      calls.push({ kind: "writeProfileEmail", args: [userId, email] });
      return true;
    },
    // GoTrue's own row of the user: still the placeholder unless a test says otherwise.
    loginEmailOf: async (userId) => {
      calls.push({ kind: "loginEmailOf", args: userId });
      return PLACEHOLDER;
    },
    // profiles.email of the user: NULL (the e-mail-less state) unless a test says otherwise.
    profileEmailOf: async (userId) => {
      calls.push({ kind: "profileEmailOf", args: userId });
      return null;
    },
    log: (m) => logs.push(m),
    ...over,
  };
  return { deps, calls, logs };
}
const kinds = (calls: Call[]) => calls.map((c) => c.kind);

// ── the copy ────────────────────────────────────────────────────────────────
test("the exact Arabic copy of the brief", () => {
  assert.equal(ADD_EMAIL_TITLE_AR, "أضف بريدك الإلكتروني");
  assert.equal(ADD_EMAIL_BODY_AR, "تصلك عليه الإيصالات والتذكيرات، ويمكنك الدخول به أيضاً.");
  assert.equal(EMAIL_TAKEN_AR, "هذا البريد مسجّل لحساب آخر.");
  assert.equal(EMAIL_SEND_UNAVAILABLE_AR, "تعذّر إرسال الرمز الآن، حاول لاحقاً.");
  assert.equal(EMAIL_ADD_MAIL_SUBJECT_AR, "رمز تأكيد بريدك في منصة نظامي");
  assert.equal(EMAIL_ADD_MAIL_LINE_AR, "أدخل هذا الرمز في الإعدادات لإضافة بريدك الإلكتروني.");
  assert.equal(EMAIL_ADD_MAIL_TAG, "account_email_add");
});

test("the mail text is the shared code line plus the settings line — never the licence page", () => {
  const text = emailAddMailText(CODE);
  assert.equal(text, `${otpMessageAr(CODE)}\n${EMAIL_ADD_MAIL_LINE_AR}`);
  assert.ok(!text.includes("الترخيص"));
});

// ── the address ─────────────────────────────────────────────────────────────
test("cleanNewEmail: trimmed and lower-cased; the placeholder, the phone sink, a list or junk refused", () => {
  assert.deepEqual(cleanNewEmail("  New.A@Example.COM "), { ok: true, email: "new.a@example.com" });
  for (const bad of [PLACEHOLDER, "x@NO-EMAIL.invalid", "x@phone-sign-in.invalid", "a@b.com, c@d.com", "no-at", "", "   ", null, 42, undefined]) {
    assert.deepEqual(cleanNewEmail(bad), { ok: false, reason: "invalid" }, String(bad));
  }
  assert.deepEqual(cleanNewEmail("someone@mailinator.com"), { ok: false, reason: "throwaway" });
  assert.deepEqual(cleanNewEmail("someone@sub.yopmail.com"), { ok: false, reason: "throwaway" });
});

// ── start ───────────────────────────────────────────────────────────────────
test("start: an account that has an e-mail (profiles too) is 403; only its profile e-mail is read", async () => {
  const { deps, calls } = fakeDeps({
    profileEmailOf: async (userId) => {
      calls.push({ kind: "profileEmailOf", args: userId });
      return "lawyer@example.com";
    },
  });
  const r = await startEmailAdd(deps, { id: USER, email: "lawyer@example.com" }, "new.a@example.com");
  assert.equal(r.status, 403);
  assert.equal(r.body.ok, false);
  assert.match(String(r.body.error), /[؀-ۿ]/);
  assert.deepEqual(kinds(calls), ["profileEmailOf"]);
});

test("start: a session without a usable e-mail (and not the placeholder) is 403 and nothing is called", async () => {
  for (const email of [null, undefined, "", "x@phone-sign-in.invalid"]) {
    const { deps, calls } = fakeDeps();
    const r = await startEmailAdd(deps, { id: USER, email }, "new.a@example.com");
    assert.equal(r.status, 403, String(email));
    assert.deepEqual(calls, []);
  }
});

test("start: an invalid or throwaway address is 400 and nothing is stored", async () => {
  {
    const { deps, calls } = fakeDeps();
    const r = await startEmailAdd(deps, EMAILLESS, "not an address");
    assert.equal(r.status, 400);
    assert.equal(r.body.reason, "invalid");
    assert.match(String(r.body.error), /[؀-ۿ]/);
    assert.deepEqual(calls, []);
  }
  {
    const { deps, calls } = fakeDeps();
    const r = await startEmailAdd(deps, EMAILLESS, "x@mailinator.com");
    assert.equal(r.status, 400);
    assert.equal(r.body.reason, "throwaway");
    assert.equal(r.body.error, THROWAWAY_EMAIL_AR);
    assert.deepEqual(calls, []);
  }
});

test("start: e-mail not set up, or no pepper → «تعذّر إرسال الرمز الآن، حاول لاحقاً.» and nothing stored", async () => {
  for (const over of [{ emailReady: () => false }, { pepperRaw: undefined }, { pepperRaw: "short" }] as Partial<EmailAddDeps>[]) {
    const { deps, calls } = fakeDeps(over);
    const r = await startEmailAdd(deps, EMAILLESS, "new.a@example.com");
    assert.equal(r.status, 503);
    assert.equal(r.body.error, EMAIL_SEND_UNAVAILABLE_AR);
    assert.deepEqual(calls, []);
  }
});

test("start: the code is hashed with the email_add purpose, stored, then mailed to the new address", async () => {
  const { deps, calls } = fakeDeps();
  const r = await startEmailAdd(deps, EMAILLESS, "  New.A@Example.com ");
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.expiresInSec, 600);
  assert.deepEqual(kinds(calls), ["issue", "send"]);
  const hash = hashOtpCode(PEPPER, USER, "email_add", CODE);
  assert.deepEqual(calls[0].args, { userId: USER, email: "new.a@example.com", codeHash: hash });
  // never the sign-up purposes
  for (const p of ["email", "phone", "identity", "password_reset"] as const) {
    assert.notEqual(hash, hashOtpCode(PEPPER, USER, p, CODE));
  }
  assert.deepEqual(calls[1].args, {
    to: "new.a@example.com",
    subject: EMAIL_ADD_MAIL_SUBJECT_AR,
    text: emailAddMailText(CODE),
    tag: EMAIL_ADD_MAIL_TAG,
    userId: USER,
  });
  // the reply never carries the code
  assert.ok(!JSON.stringify(r.body).includes(CODE));
});

test("start: a test-sink delivery ('sunk') counts as sent", async () => {
  const { deps } = fakeDeps({ send: async () => "sunk" });
  assert.equal((await startEmailAdd(deps, EMAILLESS, "new.a@example.com")).status, 200);
});

test("start: the database's refusals map to 429 / 403 / 400, and nothing is mailed", async () => {
  const cases: [Awaited<ReturnType<EmailAddDeps["issue"]>>, number][] = [
    [{ ok: false, reason: "rate_limited", retryAfterSec: 1200 }, 429],
    [{ ok: false, reason: "not_email_less" }, 403],
    [{ ok: false, reason: "bad_email" }, 400],
    [{ ok: false, reason: "something_else" }, 503],
  ];
  for (const [answer, status] of cases) {
    const { deps, calls } = fakeDeps({
      issue: async (args) => {
        calls.push({ kind: "issue", args });
        return answer;
      },
    });
    const r = await startEmailAdd(deps, EMAILLESS, "new.a@example.com");
    assert.equal(r.status, status, String(answer.ok ? "" : answer.reason));
    assert.match(String(r.body.error), /[؀-ۿ]/);
    assert.deepEqual(kinds(calls), ["issue"]);
    if (status === 429) assert.equal(r.body.retryAfterSec, 1200);
  }
});

test("start: a database error (the function missing before 20270113_20) → 503, nothing mailed", async () => {
  const { deps, calls, logs } = fakeDeps({
    issue: async () => {
      throw new Error("email_add_issue failed: PGRST202");
    },
  });
  const r = await startEmailAdd(deps, EMAILLESS, "new.a@example.com");
  assert.equal(r.status, 503);
  assert.equal(r.body.error, EMAIL_SEND_UNAVAILABLE_AR);
  assert.deepEqual(calls, []);
  assert.equal(logs.length, 1);
});

test("start: a failed send → 503 «تعذّر إرسال الرمز…»; the log never holds the address or the code", async () => {
  for (const result of ["failed", "unavailable"] as const) {
    const { deps, logs } = fakeDeps({ send: async () => result });
    const r = await startEmailAdd(deps, EMAILLESS, "new.a@example.com");
    assert.equal(r.status, 503);
    assert.equal(r.body.error, EMAIL_SEND_UNAVAILABLE_AR);
    assert.ok(logs.length >= 1);
    for (const line of logs) {
      assert.ok(!line.includes("new.a@example.com") && !line.includes(CODE), line);
    }
  }
});

// ── verify ──────────────────────────────────────────────────────────────────
test("verify: an account that has an e-mail (profiles too) is 403; only its profile e-mail is read", async () => {
  const { deps, calls } = fakeDeps({
    profileEmailOf: async (userId) => {
      calls.push({ kind: "profileEmailOf", args: userId });
      return "lawyer@example.com";
    },
  });
  const r = await verifyEmailAdd(deps, { id: USER, email: "lawyer@example.com" }, CODE);
  assert.equal(r.status, 403);
  assert.deepEqual(kinds(calls), ["profileEmailOf"]);
});

test("verify: not six digits → 400 «الرمز ستة أرقام», nothing called; Arabic digits accepted", async () => {
  {
    const { deps, calls } = fakeDeps();
    const r = await verifyEmailAdd(deps, EMAILLESS, "12ab");
    assert.equal(r.status, 400);
    assert.equal(r.body.error, "الرمز ستة أرقام");
    assert.deepEqual(calls, []);
  }
  {
    const { deps, calls } = fakeDeps();
    await verifyEmailAdd(deps, EMAILLESS, "٠٤٢٩١٧");
    assert.deepEqual(calls[0], { kind: "verify", args: { userId: USER, codeHash: hashOtpCode(PEPPER, USER, "email_add", CODE) } });
  }
});

test("verify: a wrong / expired / used / dead code → 400, nothing else called", async () => {
  const cases: [Awaited<ReturnType<EmailAddDeps["verify"]>>, number][] = [
    [{ ok: false, reason: "wrong", attemptsLeft: 3 }, 400],
    [{ ok: false, reason: "expired" }, 400],
    [{ ok: false, reason: "no_code" }, 400],
    [{ ok: false, reason: "too_many" }, 400],
    [{ ok: false, reason: "not_email_less" }, 403],
  ];
  for (const [answer, status] of cases) {
    const { deps, calls } = fakeDeps({
      verify: async (args) => {
        calls.push({ kind: "verify", args });
        return answer;
      },
    });
    const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
    assert.equal(r.status, status);
    assert.match(String(r.body.error), /[؀-ۿ]/);
    assert.deepEqual(kinds(calls), ["verify"]);
    if (!answer.ok && answer.reason === "wrong") assert.equal(r.body.attemptsLeft, 3);
  }
});

test("verify: an address taken before the update → 409 «هذا البريد مسجّل لحساب آخر.», nothing written", async () => {
  const { deps, calls } = fakeDeps({
    taken: async (email) => {
      calls.push({ kind: "taken", args: email });
      return true;
    },
  });
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 409);
  assert.equal(r.body.error, EMAIL_TAKEN_AR);
  assert.deepEqual(kinds(calls), ["verify", "taken"]);
});

test("verify: ANY update error, own row still the placeholder → 409 when taken now (another account), else 500; profiles.email never written", async () => {
  for (const takenNow of [true, false]) {
    for (const failure of ["returns", "throws"] as const) {
      let takenAsked = 0;
      const { deps, calls } = fakeDeps({
        taken: async (email) => {
          calls.push({ kind: "taken", args: email });
          takenAsked += 1;
          return takenAsked === 1 ? false : takenNow; // free before the update, maybe taken after (a race)
        },
        updateLoginEmail: async (userId, email) => {
          calls.push({ kind: "updateLoginEmail", args: [userId, email] });
          if (failure === "throws") throw new Error("boom");
          return { ok: false, code: "unexpected_failure" }; // GoTrue's 500 / 23505
        },
      });
      const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
      assert.equal(r.status, takenNow ? 409 : 500, `${takenNow} ${failure}`);
      assert.equal(r.body.ok, false);
      if (takenNow) assert.equal(r.body.error, EMAIL_TAKEN_AR);
      else assert.match(String(r.body.error), /[؀-ۿ]/);
      assert.deepEqual(kinds(calls), ["verify", "taken", "updateLoginEmail", "loginEmailOf", "taken"]);
    }
  }
});

test("verify: a failing re-check after a failed update still never writes profiles.email (500)", async () => {
  let n = 0;
  const { deps, calls } = fakeDeps({
    taken: async () => {
      n += 1;
      if (n > 1) throw new Error("db down");
      return false;
    },
    updateLoginEmail: async () => ({ ok: false, code: "500" }),
  });
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 500);
  assert.ok(!kinds(calls).includes("writeProfileEmail"));
});

test("verify: the taken pre-check failing → 500, the login e-mail never touched", async () => {
  const { deps, calls } = fakeDeps({
    taken: async () => {
      throw new Error("db down");
    },
  });
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 500);
  assert.deepEqual(kinds(calls), ["verify"]);
});

test("verify: success — the login e-mail, THEN profiles.email, the same lower-case address; { ok: true }", async () => {
  const { deps, calls } = fakeDeps();
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.email, "new.a@example.com");
  assert.deepEqual(kinds(calls), ["verify", "taken", "updateLoginEmail", "writeProfileEmail"]);
  assert.deepEqual(calls[2].args, [USER, "new.a@example.com"]);
  assert.deepEqual(calls[3].args, [USER, "new.a@example.com"]);
});

test("verify: profiles.email failing after the login e-mail changed → retried once, then still ok (logged, no address)", async () => {
  let writes = 0;
  const { deps, logs } = fakeDeps({
    writeProfileEmail: async () => {
      writes += 1;
      return false;
    },
  });
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(writes, 2);
  assert.equal(logs.length, 1);
  assert.ok(!logs[0].includes("new.a@example.com"));
  assert.ok(logs[0].includes(USER), "the log names the user (never the address)");
});

test("verify: a stored address that is no longer usable is never handed to GoTrue (500)", async () => {
  const { deps, calls } = fakeDeps({ verify: async () => ({ ok: true, email: PLACEHOLDER }) });
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 500);
  assert.ok(!kinds(calls).includes("updateLoginEmail"));
});

// ── fix round 1, I1: the update errored but committed on the user's own row ──
test("I1 verify: update errored (returned or thrown) but landed on OUR row → 200, profiles.email written, never «taken»", async () => {
  for (const failure of ["returns", "throws"] as const) {
    let takenAsked = 0;
    const { deps, calls } = fakeDeps({
      // email_add_taken has no self-exclusion: once OUR row holds the address it says true
      taken: async (email) => {
        calls.push({ kind: "taken", args: email });
        takenAsked += 1;
        return takenAsked > 1;
      },
      updateLoginEmail: async (userId, email) => {
        calls.push({ kind: "updateLoginEmail", args: [userId, email] });
        if (failure === "throws") throw new Error("fetch failed");
        return { ok: false, code: "504" }; // a gateway timeout after GoTrue committed
      },
      loginEmailOf: async (userId) => {
        calls.push({ kind: "loginEmailOf", args: userId });
        return " New.A@Example.com "; // GoTrue's row holds the new address
      },
    });
    const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
    assert.equal(r.status, 200, failure);
    assert.deepEqual(r.body, { ok: true, email: "new.a@example.com" });
    assert.deepEqual(kinds(calls), ["verify", "taken", "updateLoginEmail", "loginEmailOf", "writeProfileEmail"]);
    assert.deepEqual(calls[4].args, [USER, "new.a@example.com"]);
  }
});

test("I1 verify: update errored and ANOTHER account holds the address → 409 «هذا البريد مسجّل لحساب آخر.», nothing written", async () => {
  let takenAsked = 0;
  const { deps, calls } = fakeDeps({
    taken: async (email) => {
      calls.push({ kind: "taken", args: email });
      takenAsked += 1;
      return takenAsked > 1;
    },
    updateLoginEmail: async () => ({ ok: false, code: "unexpected_failure" }),
    loginEmailOf: async (userId) => {
      calls.push({ kind: "loginEmailOf", args: userId });
      return PLACEHOLDER;
    },
  });
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 409);
  assert.equal(r.body.error, EMAIL_TAKEN_AR);
  assert.ok(!kinds(calls).includes("writeProfileEmail"));
});

test("I1 verify: update errored and our own row cannot be read → 500 (never a guessed «taken»), nothing written", async () => {
  const { deps, calls } = fakeDeps({
    taken: async (email) => {
      calls.push({ kind: "taken", args: email });
      return calls.filter((c) => c.kind === "taken").length > 1; // would say taken if asked again
    },
    updateLoginEmail: async (userId, email) => {
      calls.push({ kind: "updateLoginEmail", args: [userId, email] });
      return { ok: false, code: "500" };
    },
    loginEmailOf: async (userId) => {
      calls.push({ kind: "loginEmailOf", args: userId });
      throw new Error("getUserById failed: 500");
    },
  });
  const r = await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.equal(r.status, 500);
  assert.notEqual(r.body.error, EMAIL_TAKEN_AR);
  assert.deepEqual(kinds(calls), ["verify", "taken", "updateLoginEmail", "loginEmailOf"]);
});

test("Minor: a thrown login e-mail update is logged as «threw», never its message", async () => {
  const { deps, logs } = fakeDeps({
    updateLoginEmail: async () => {
      throw new Error("duplicate key new.a@example.com");
    },
  });
  await verifyEmailAdd(deps, EMAILLESS, CODE);
  assert.ok(logs.some((l) => l.includes("threw")), logs.join(" | "));
  for (const line of logs) assert.ok(!line.includes("new.a@example.com") && !line.includes("duplicate key"), line);
});

// ── fix round 1, I2: the login e-mail is real but profiles.email is NULL ─────
for (const [name, run] of [
  ["start", (deps: EmailAddDeps) => startEmailAdd(deps, { id: USER, email: "New.A@example.com" }, "other@example.com")],
  ["verify", (deps: EmailAddDeps) => verifyEmailAdd(deps, { id: USER, email: "New.A@example.com" }, CODE)],
] as const) {
  test(`I2 ${name}: a real login e-mail with profiles.email NULL is repaired → 200 { ok, email }, no code involved`, async () => {
    const { deps, calls } = fakeDeps();
    const r = await run(deps);
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.email, "New.A@example.com");
    assert.deepEqual(kinds(calls), ["profileEmailOf", "writeProfileEmail"]);
    assert.deepEqual(calls[1].args, [USER, "New.A@example.com"]);
  });

  test(`I2 ${name}: an empty profiles.email is repaired too; a stored one is not touched (403)`, async () => {
    {
      const { deps, calls } = fakeDeps({ profileEmailOf: async () => "   " });
      assert.equal((await run(deps)).status, 200);
      assert.ok(kinds(calls).includes("writeProfileEmail"));
    }
    {
      const { deps, calls } = fakeDeps({ profileEmailOf: async () => "older@example.com" });
      assert.equal((await run(deps)).status, 403);
      assert.ok(!kinds(calls).includes("writeProfileEmail"));
    }
  });

  test(`I2 ${name}: the repair write failing → 500 and a log with the user id, never the address`, async () => {
    const { deps, logs } = fakeDeps({ writeProfileEmail: async () => false });
    const r = await run(deps);
    assert.equal(r.status, 500);
    assert.match(String(r.body.error), /[؀-ۿ]/);
    assert.ok(logs.some((l) => l.includes(USER)), logs.join(" | "));
    for (const line of logs) assert.ok(!line.toLowerCase().includes("new.a@example.com"), line);
  });

  test(`I2 ${name}: the profile read failing → 500, nothing written`, async () => {
    const { deps, calls } = fakeDeps({
      profileEmailOf: async () => {
        throw new Error("profiles read failed: 57014");
      },
    });
    const r = await run(deps);
    assert.equal(r.status, 500);
    assert.ok(!kinds(calls).includes("writeProfileEmail"));
  });
}
