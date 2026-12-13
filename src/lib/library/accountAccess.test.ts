import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LIBRARY_ACCESS_DEFAULTS,
  LIBRARY_ACCOUNT_LOCKED_AR,
  LIBRARY_ACCOUNT_LOCKED_CODE,
  isLibraryAccountLockedBody,
  isLibraryHref,
  libraryAccessDecision,
  libraryAccountKey,
  libraryAccountLockedBody,
  parseLibraryAccessMap,
  parseLibraryAccessPatch,
  parseOverrideInput,
  withoutLibraryItems,
} from "./accountAccess.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("owner item 9: the account keys — consultant by practice_kind, business types grouped, admin apart", () => {
  assert.equal(libraryAccountKey("lawyer", "advocate"), "lawyer");
  assert.equal(libraryAccountKey("lawyer", null), "lawyer"); // no lawyer_profiles row = advocate
  assert.equal(libraryAccountKey("lawyer", "consultant"), "consultant");
  assert.equal(libraryAccountKey("firm", "consultant"), "firm");
  assert.equal(libraryAccountKey("individual", null), "individual");
  for (const t of ["corporate", "micro", "government", "ngo"]) assert.equal(libraryAccountKey(t, null), "business");
  assert.equal(libraryAccountKey("provider", null), "provider");
  assert.equal(libraryAccountKey("admin", null), "admin");
  assert.equal(libraryAccountKey("martian", null), null);
  assert.equal(libraryAccountKey(undefined, null), null);
});

test("owner ق٢٦-٢: the defaults — lawyer, consultant and firm open, every other type closed", () => {
  assert.deepEqual({ ...LIBRARY_ACCESS_DEFAULTS }, {
    lawyer: true, consultant: true, firm: true, individual: false, business: false, provider: false,
  });
  assert.deepEqual(parseLibraryAccessMap(null), { ...LIBRARY_ACCESS_DEFAULTS });
  assert.deepEqual(parseLibraryAccessMap({ firm: "yes", business: true, extra: true }), {
    ...LIBRARY_ACCESS_DEFAULTS, business: true,
  });
});

test("the decision: admin always, an exception wins both ways, else the switch; no profile closed", () => {
  const map = { individual: true };
  assert.deepEqual(libraryAccessDecision({ userType: "admin", practiceKind: null, map: { lawyer: false }, override: false }),
    { allowed: true, accountKey: "admin", via: "admin" });
  assert.deepEqual(libraryAccessDecision({ userType: "firm", practiceKind: null, map, override: true }),
    { allowed: true, accountKey: "firm", via: "override" });
  assert.deepEqual(libraryAccessDecision({ userType: "lawyer", practiceKind: null, map, override: false }),
    { allowed: false, accountKey: "lawyer", via: "override" });
  // v3 (13 Dec 2026): the individual stays closed even with the switch on (the test below).
  assert.equal(libraryAccessDecision({ userType: "individual", practiceKind: null, map, override: null }).allowed, false);
  // ق٢٦-٢: an unsaved firm / consultant key reads as the new default (open); a saved false stays closed.
  assert.equal(libraryAccessDecision({ userType: "firm", practiceKind: null, map, override: null }).allowed, true);
  assert.equal(libraryAccessDecision({ userType: "firm", practiceKind: null, map: { firm: false }, override: null }).allowed, false);
  assert.equal(libraryAccessDecision({ userType: "lawyer", practiceKind: "consultant", map: null, override: null }).allowed, true);
  assert.equal(libraryAccessDecision({ userType: "lawyer", practiceKind: "consultant", map: { consultant: false }, override: null }).allowed, false);
  assert.equal(libraryAccessDecision({ userType: "corporate", practiceKind: null, map: null, override: null }).allowed, false);
  assert.equal(libraryAccessDecision({ userType: "lawyer", practiceKind: "advocate", map: null, override: null }).allowed, true);
  assert.deepEqual(libraryAccessDecision({ userType: null, practiceKind: null, map, override: true }),
    { allowed: false, accountKey: null, via: "no_profile" });
  assert.equal(libraryAccessDecision({ userType: "martian", practiceKind: null, map: { lawyer: true }, override: null }).allowed, false);
});

test("the locked answer carries the owner's sentence (ق٢٦-٢ wording) and a code", () => {
  assert.equal(LIBRARY_ACCOUNT_LOCKED_AR, "المكتبة القانونية متاحة حالياً للمحامين والمستشارين القانونيين ومكاتب المحاماة، وستُفتح لحسابات أخرى قريباً");
  const body = libraryAccountLockedBody();
  assert.equal(body.error, LIBRARY_ACCOUNT_LOCKED_AR);
  assert.equal(body.code, LIBRARY_ACCOUNT_LOCKED_CODE);
  assert.ok(isLibraryAccountLockedBody(body));
  assert.ok(!isLibraryAccountLockedBody({ error: "x", libraryClosed: true }));
  assert.ok(!isLibraryAccountLockedBody(null));
});

test("the admin's patch: known keys, booleans only, at least one", () => {
  assert.deepEqual(parseLibraryAccessPatch({ map: { firm: true, individual: false } }), { ok: true, patch: { firm: true, individual: false } });
  assert.equal(parseLibraryAccessPatch({ map: { firms: true } }).ok, false);
  assert.equal(parseLibraryAccessPatch({ map: { firm: "true" } }).ok, false);
  assert.equal(parseLibraryAccessPatch({ map: {} }).ok, false);
  assert.equal(parseLibraryAccessPatch({}).ok, false);
  assert.equal(parseLibraryAccessPatch({ map: [true] }).ok, false);
});

test("an exception needs an account, a decision and a reason", () => {
  const ok = parseOverrideInput({ email: " A@B.SA ", allowed: true, reason: "فريق العمل" });
  // Q94a (l12): an old body (no end) is a permanent exception.
  assert.deepEqual(ok, { ok: true, userId: null, email: "a@b.sa", allowed: true, reason: "فريق العمل", expiresAt: null, endsWithSubscription: false });
  const byId = parseOverrideInput({ userId: "00000000-0000-0000-0000-0000000000AA", allowed: false, reason: "تجربة" });
  assert.equal(byId.ok && byId.userId, "00000000-0000-0000-0000-0000000000aa");
  assert.equal(parseOverrideInput({ email: "nope", allowed: true, reason: "تجربة" }).ok, false);
  assert.equal(parseOverrideInput({ email: "a@b.sa", reason: "تجربة" }).ok, false);
  assert.equal(parseOverrideInput({ email: "a@b.sa", allowed: true, reason: " " }).ok, false);
  assert.equal(parseOverrideInput({ email: "a@b.sa", allowed: true, reason: "x".repeat(501) }).ok, false);
});

test("the sidebar loses the library rows (children too) and empty groups", () => {
  assert.ok(isLibraryHref("/laws"));
  assert.ok(isLibraryHref("/laws/my"));
  assert.ok(isLibraryHref("/precedents/x"));
  assert.ok(!isLibraryHref("/lawsuit"));
  assert.ok(!isLibraryHref("/dashboard/admin/content/laws"));
  const groups = [
    { title: "a", items: [{ href: "/laws" }, { href: "/ai/draft", children: [{ href: "/laws/my" }, { href: "/x" }] }] },
    { title: "b", items: [{ href: "/laws" }] },
  ];
  assert.deepEqual(withoutLibraryItems(groups), [{ title: "a", items: [{ href: "/ai/draft", children: [{ href: "/x" }] }] }]);
});

test("wiring: the gate covers every entry point the brief names", () => {
  const gate = read("../library-gate.ts");
  assert.match(gate, /libraryGate\(opts: \{ accountLock\?: boolean \} = \{\}\)/);
  assert.match(gate, /opts\.accountLock === false \? null : libraryAccountGate\(\)/);
  // the lawyers' AI tools are not locked; the library assistant is
  assert.match(read("../../app/api/v1/ai/runs/route.ts"), /libraryGate\(\{ accountLock: isLibraryAiTool\(toolId\) \}\)/);
  assert.match(read("../../app/api/library/stats/route.ts"), /libraryGate\(\{ accountLock: false \}\)/);
  for (const rel of [
    "../../app/api/library/folders/route.ts",
    "../../app/api/library/folders/items/route.ts",
    "../../app/api/v1/library/notes/route.ts",
    "../../app/api/v1/library/notes/audio-url/route.ts",
    "../../app/api/v1/library/invitations/redeem/route.ts",
    "../../app/api/v1/ai/library-history/route.ts",
    "../../app/api/v1/drafts/cart/route.ts",
  ]) {
    const src = read(rel);
    const handlers = src.match(/export async function (GET|POST|PUT|PATCH|DELETE)\([^)]*\) \{\r?\n/g) ?? [];
    assert.ok(handlers.length > 0, rel);
    for (const h of handlers) {
      const at = src.indexOf(h) + h.length;
      assert.match(src.slice(at, at + 120), /^\s*const libraryLocked = await libraryAccountGate\(\);/, `${rel}: ${h.trim()}`);
    }
  }
  // every /api/library route that does not call libraryAccountGate itself calls libraryGate()
  const checkout = read("../payments/checkoutCore.ts");
  // l14: the ERP + library bundle (a plan carrying a library pass) is locked the same way
  assert.match(checkout, /\(known\.kind === "library" \|\| known\.libraryByBilling\) && deps\.libraryAccountAllowed/);
  assert.match(read("../../app/api/v1/payments/checkout/route.ts"), /libraryAccountAllowed: async \(userId\) => \(await readLibraryAccountAccess\(userId\)\)\.allowed/);
});

test("wiring: a bearer token is a signed-in caller, never a guest (createClient honours it)", () => {
  const server = read("./accountAccessServer.ts");
  assert.ok(server.includes(String.raw`const bearer = /^\s*bearer\s+\S/i.test(auth);`));
  assert.match(server, /if \(!bearer && !hasSupabaseAuthCookie\(/);
  assert.match(read("../supabase/server.ts"), /Authorization: authHeader/);
});

test("wiring: the client shows the lock before any library page, /laws/subscribe included", () => {
  const guard = read("../../components/library/LibraryGuard.tsx");
  const lock = guard.indexOf("if (lib.accountLock)");
  const open = guard.indexOf("if (alwaysOpen) return <>{children}</>;");
  assert.ok(lock > 0 && open > lock, "the account lock is checked before the always-open paths");
  // v3 (13 Dec 2026): the message is now the one for the account's type (the test "v3 wiring" below).
  assert.match(read("../../app/api/v1/library/status/route.ts"), /viewerLibraryAccountLock\(\)\.catch\(\(\) => null\)/);
  // Profile review G-01: the library filter now runs on the session-filtered menu.
  assert.match(read("../../components/dashboard/SharedSidebar.tsx"), /libraryLock\.locked \? withoutLibraryItems\(sessionGroups\) : sessionGroups/);
  assert.match(read("../../components/LegalLibraryBanner.tsx"), /libraryLock\.loading \|\| libraryLock\.locked\) return null/);
});

// ── owner package v3 (file 09) + the user's decision of 13 Dec 2026: the individual never gets the library ──
// «الفرد لا يحصل على نصوص المواد أو المبادئ عبر أدواته أو واجهاته أو التصدير»; his guidance requests are
// «ليست… فتحاً للباحث المهني». No switch, no exception, no stored value opens it.

test("v3: the individual is never opened — not by the switch, not by an exception, not by a stored true", async () => {
  const m = await import("./accountAccess.ts");
  assert.deepEqual([...m.LIBRARY_KEYS_NEVER_OPEN], ["individual"]);
  assert.deepEqual(m.libraryAccessDecision({ userType: "individual", practiceKind: null, map: { individual: true }, override: null }),
    { allowed: false, accountKey: "individual", via: "type" });
  assert.deepEqual(m.libraryAccessDecision({ userType: "individual", practiceKind: null, map: { individual: true }, override: true }),
    { allowed: false, accountKey: "individual", via: "type" });
  // Every other type keeps the switch and the exception as before.
  assert.equal(m.libraryAccessDecision({ userType: "corporate", practiceKind: null, map: null, override: true }).allowed, true);
  assert.equal(m.libraryAccessDecision({ userType: "provider", practiceKind: null, map: { provider: true }, override: null }).allowed, true);
  assert.equal(m.parseLibraryAccessMap({ individual: true }).individual, false);
  assert.equal(m.parseLibraryAccessMap({ business: true }).business, true);
  // The database's own answer is clamped the same way.
  assert.deepEqual(m.clampLibraryAccessDecision({ allowed: true, accountKey: "individual", via: "override" }),
    { allowed: false, accountKey: "individual", via: "type" });
  const lawyer = { allowed: true, accountKey: "lawyer" as const, via: "type" as const };
  assert.equal(m.clampLibraryAccessDecision(lawyer), lawyer);
});

test("v3: the admin cannot open it — the switch save and an open exception for an individual are refused", async () => {
  const m = await import("./accountAccess.ts");
  const refused = m.parseLibraryAccessPatch({ map: { individual: true } });
  assert.deepEqual(refused, { ok: false, error: m.LIBRARY_INDIVIDUAL_NEVER_OPEN_AR });
  assert.match(m.LIBRARY_INDIVIDUAL_NEVER_OPEN_AR, /للأفراد/);
  assert.deepEqual(m.parseLibraryAccessPatch({ map: { individual: false, firm: true } }), { ok: true, patch: { individual: false, firm: true } });
  assert.equal(m.overrideRefusalFor("individual", true), m.LIBRARY_INDIVIDUAL_NEVER_OPEN_AR);
  assert.equal(m.overrideRefusalFor("individual", false), null);
  assert.equal(m.overrideRefusalFor("corporate", true), null);
  assert.equal(m.overrideRefusalFor("lawyer", true), null);
});

test("v3: the individual's lock message promises nothing; every other closed account keeps the owner's sentence", async () => {
  const m = await import("./accountAccess.ts");
  assert.equal(m.libraryAccountLockedMessage("individual"), m.LIBRARY_INDIVIDUAL_LOCKED_AR);
  assert.doesNotMatch(m.LIBRARY_INDIVIDUAL_LOCKED_AR, /قريباً|ستُفتح/);
  assert.match(m.LIBRARY_INDIVIDUAL_LOCKED_AR, /للمحامين والمستشارين القانونيين ومكاتب المحاماة/);
  for (const other of ["business", "provider", null, undefined, "corporate"]) assert.equal(m.libraryAccountLockedMessage(other), LIBRARY_ACCOUNT_LOCKED_AR);
  assert.equal(m.libraryAccountLockedBody("individual").error, m.LIBRARY_INDIVIDUAL_LOCKED_AR);
  assert.equal(m.libraryAccountLockedBody().error, LIBRARY_ACCOUNT_LOCKED_AR);
  assert.equal(m.libraryAccountLockedBody("individual").code, LIBRARY_ACCOUNT_LOCKED_CODE);
});

test("v3 wiring: the server clamps, the admin routes refuse, the extension door locks, the screens say it", () => {
  const server = read("./accountAccessServer.ts");
  assert.match(server, /return clampLibraryAccessDecision\(\{ allowed: row\.allowed, accountKey: key, via \}\);/);
  assert.match(server, /return decision\.allowed \? null : libraryAccountLockedResponse\(decision\.accountKey\);/);
  const admin = read("../../app/api/v1/admin/library-access/route.ts");
  assert.match(admin, /const refusal = overrideRefusalFor\(found\.user\.user_type, input\.allowed\);/);
  const ext = read("../../app/api/v1/ext/_extReadAccess.ts");
  assert.match(ext, /const account = await readLibraryAccountAccess\(userId\);/);
  assert.match(ext, /if \(!account\.allowed\) return extError\(403, LIBRARY_ACCOUNT_LOCKED_CODE, libraryAccountLockedMessage\(account\.accountKey\), rid\);/);
  const page = read("../../app/dashboard/admin/library-access/page.tsx");
  assert.match(page, /const neverOpen = LIBRARY_KEYS_NEVER_OPEN\.includes\(key\);/);
  assert.match(page, /disabled=\{saving !== null \|\| neverOpen\}/);
  // The screens take the message from the server (the page notice via /api/v1/library/status, the
  // inline note via /api/v1/library/access), so the individual never reads «ستُفتح… قريباً».
  assert.match(server, /export async function viewerLibraryAccountLock\(\): Promise<\{ message: string \} \| null>/);
  assert.match(server, /return decision\.allowed \? null : \{ message: libraryAccountLockedMessage\(decision\.accountKey\) \};/);
  const status = read("../../app/api/v1/library/status/route.ts");
  assert.match(status, /accountLock,\r?\n/);
  assert.match(status, /viewerLibraryAccountLock\(\)\.catch\(\(\) => null\)/);
  const access = read("../../app/api/v1/library/access/route.ts");
  assert.match(access, /accountLockMessage: accountLocked && account \? libraryAccountLockedMessage\(account\.accountKey\) : null,/);
  const hook = read("./useLibraryFullAccess.ts");
  assert.match(hook, /accountLockMessage: parseLibraryAccountLockMessage\(res\.ok, body\)/);
  const card = read("../../components/library/LibrarySubscribeCard.tsx");
  assert.match(card, /if \(locked\) return <AccountLockedLine message=\{lockMessage\} className=\{className\} \/>;/);
  assert.match(card, /if \(accountLocked\) return <AccountLockedLine message=\{accountLockMessage\} className=\{className\} \/>;/);
});

test("v3: the access body's lock message is read only when it is a non-empty string", async () => {
  const { parseLibraryAccountLockMessage } = await import("./libraryFullAccess.ts");
  const m = await import("./accountAccess.ts");
  assert.equal(parseLibraryAccountLockMessage(true, { accountLocked: true, accountLockMessage: m.LIBRARY_INDIVIDUAL_LOCKED_AR }), m.LIBRARY_INDIVIDUAL_LOCKED_AR);
  assert.equal(parseLibraryAccountLockMessage(true, { accountLocked: true }), null);
  assert.equal(parseLibraryAccountLockMessage(true, { accountLocked: false, accountLockMessage: "x" }), null);
  assert.equal(parseLibraryAccountLockMessage(false, { accountLocked: true, accountLockMessage: "x" }), null);
  assert.equal(parseLibraryAccountLockMessage(true, { accountLocked: true, accountLockMessage: "  " }), null);
  assert.equal(parseLibraryAccountLockMessage(true, null), null);
});

test("v3: every other refusal an individual can meet names his own message (checkout, coupons, insert-from-library)", async () => {
  const m = await import("./accountAccess.ts");
  assert.equal(m.libraryAccountLockedMessageForUserType("individual"), m.LIBRARY_INDIVIDUAL_LOCKED_AR);
  for (const other of ["business", "corporate", "provider", null, undefined, 7]) {
    assert.equal(m.libraryAccountLockedMessageForUserType(other), LIBRARY_ACCOUNT_LOCKED_AR);
  }
  const overrides = read("./accountAccess.ts");
  assert.match(overrides, /return allowed && libraryAccountKey\(userType, null\) === "individual" \? LIBRARY_INDIVIDUAL_NEVER_OPEN_AR : null;/);
  const checkout = read("../payments/checkoutCore.ts");
  assert.equal(checkout.match(/body: \{ error: libraryAccountLockedMessageForUserType\(userType\), code: LIBRARY_ACCOUNT_LOCKED_CODE \}/g)?.length, 2);
  assert.doesNotMatch(checkout, /error: LIBRARY_ACCOUNT_LOCKED_AR/);
  const coupons = read("../payments/couponRedeemCore.ts");
  assert.match(coupons, /if \(!open\) return fail\(403, libraryAccountLockedMessageForUserType\(input\.userType\)\);/);
  assert.match(coupons, /if \(!open\) return fail\(403, libraryAccountLockedMessageForUserType\(userType\)\);/);
  assert.match(coupons, /return redeemLibraryDays\(deps, input\.userId, userType, row, now, catalog\);/);
  assert.doesNotMatch(coupons, /LIBRARY_ACCOUNT_LOCKED_AR/);
  const insert = read("../../components/library/InsertFromLibraryButton.tsx");
  assert.match(insert, /message: lockedRefusalMessage\(refusal\)/);
});
