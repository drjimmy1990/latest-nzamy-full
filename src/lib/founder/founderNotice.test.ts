import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { founderNoticeView, type FounderNoticeInput, type FounderNoticeView } from "./founderNotice.ts";
import type { PhaseView } from "./founderWindow.ts";
import { withFounderCounterSeats } from "../offers/offerRules.ts";
import { founderCardSeatsLine } from "../pricing/founderCard.ts";
import { toArabicDigits } from "../services/arabicCount.ts";

const view = (phase: PhaseView["phase"], over: Partial<PhaseView> = {}): PhaseView => ({
  phase,
  targetMs: null,
  remainingMs: phase === "pre" ? 26 * 3_600_000 : null,
  seatsLeft: phase === "live" ? 842 : null,
  seatsTotal: 1096,
  ...over,
});

/** The card's fields, or null for "none" (keeps the assertions free of narrowing). */
const card = (v: FounderNoticeView) => (v.kind === "none" ? null : v);

const input = (over: Partial<FounderNoticeInput> = {}): FounderNoticeInput => ({
  userLoading: false,
  userType: "lawyer",
  practiceKind: "advocate",
  membership: { member: false },
  view: view("pre"),
  inviteShown: false,
  dismissed: new Set(),
  ...over,
});

test("before the opening: a countdown card linking to /founder, no purchase", () => {
  const v = founderNoticeView(input());
  assert.equal(v.kind, "countdown");
  assert.equal(card(v)?.href, "/founder");
  assert.match(card(v)?.text ?? "", /يفتح التسجيل .* بعد يوم وساعتين/);
});

test("during the campaign: a join card with the founder counter's seats (v3 §8.3, owner س٣٥)", () => {
  // the owner's live case: real seats 1096 of 1096, the counter at 53 → «١٠٤٣» everywhere
  const live = view("live", { seatsLeft: 1096, seatsTotal: 1096 });
  const v = founderNoticeView(input({ view: live, counter: { count: 53, cap: 1096 } }));
  assert.equal(v.kind, "join");
  assert.equal(card(v)?.text, "التسجيل مفتوح الآن — بقي ١٠٤٣ مقعدًا.");
  // never more than the real seats left (a live reservation holds one the counter does not count)
  const few = founderNoticeView(input({ view: view("live", { seatsLeft: 10 }), counter: { count: 53, cap: 1096 } }));
  assert.equal(card(few)?.text, "التسجيل مفتوح الآن — بقي ١٠ مقاعد.");
  const noSeats = founderNoticeView(input({ view: view("live", { seatsLeft: null }), counter: null }));
  assert.equal(card(noSeats)?.text, "التسجيل مفتوح الآن، والمقاعد محدودة.");
});

test("v3 §8.3 (owner س٢٥): no counter number → no seat number, never the real seats", () => {
  // the counter not read (null) or not passed — the real 842 is not printed
  for (const counter of [null, undefined]) {
    const v = founderNoticeView(input({ view: view("live"), counter }));
    assert.equal(v.kind, "join", String(counter));
    assert.equal(card(v)?.text, "التسجيل مفتوح الآن، والمقاعد محدودة.", String(counter));
  }
});

test("v3 §8.3: the dashboard notice, the offers card and the /pricing card show ONE number for the same counter and seats", () => {
  const counter = { count: 53, cap: 1096 };
  for (const real of [{ seatsLeft: 1096, seatsTotal: 1096 }, { seatsLeft: 900, seatsTotal: 1096 }, { seatsLeft: 3, seatsTotal: 1096 }]) {
    const notice = card(founderNoticeView(input({ view: view("live", real), counter })))?.text ?? "";
    const offer = withFounderCounterSeats({ open: true, seatsLeft: real.seatsLeft, seatsTotal: real.seatsTotal, endsAt: null }, counter);
    const pricing = founderCardSeatsLine(counter, { seatsLeft: real.seatsLeft, capacity: real.seatsTotal }) ?? "";
    const digits = (s: string) => (s.match(/[٠-٩٬]+/g) ?? []).map((d) => d.replace(/٬/g, ""));
    const left = toArabicDigits(String(offer.seatsLeft));
    assert.equal(digits(notice)[0], left, `notice for ${JSON.stringify(real)}`);
    assert.equal(digits(pricing)[0], left, `pricing for ${JSON.stringify(real)}`);
  }
});

test("v3 §8.3 wiring: the notice reads the founder counter beside the profile during the campaign and passes it on", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "app", "dashboard", "lawyer", "_components", "FounderCampaignNotice.tsx"), "utf8")
    .replace(/\r\n/g, "\n");
  assert.match(src, /import \{ LIBRARY_COUNTER_ENDPOINT, parseLibraryCounter, type LibraryCounterReply \} from "@\/lib\/marketing\/libraryCounter";/);
  const at = src.indexOf('if (w.kind === "window" && w.state === "live") {');
  assert.ok(at > -1);
  const live = src.slice(at, src.indexOf("} catch {", at));
  assert.match(live, /fetch\(LIBRARY_COUNTER_ENDPOINT,/);
  assert.match(live, /parseLibraryCounter\(await res\.json\(\)\.catch\(\(\) => null\)\)\.founder/);
  // set together, before the verification that lets the card render
  assert.match(live, /setCounter\(nextCounter\);\s*setVerification\(founderVerificationFromProfile\(pBody\)\);/);
  assert.match(src, /founderNoticeView\(\{[\s\S]*?counter,[\s\S]*?\}\);/);
});

test("nothing after the campaign, or while it is paused/full/unknown", () => {
  for (const p of ["ended", "sold_out", "paused", "opening", "loading", "error", "unconfigured"] as const) {
    assert.equal(founderNoticeView(input({ view: view(p) })).kind, "none", p);
  }
});

test("nothing for non-lawyers, consultants, members, unknown membership, or while loading", () => {
  assert.equal(founderNoticeView(input({ userType: "client" })).kind, "none");
  assert.equal(founderNoticeView(input({ practiceKind: "consultant" })).kind, "none");
  assert.equal(founderNoticeView(input({ membership: { member: true } })).kind, "none");
  assert.equal(founderNoticeView(input({ membership: null })).kind, "none");
  assert.equal(founderNoticeView(input({ membership: undefined })).kind, "none");
  assert.equal(founderNoticeView(input({ userLoading: true })).kind, "none");
});

test("dismissal is per phase; the join card steps aside for the existing invite", () => {
  assert.equal(founderNoticeView(input({ dismissed: new Set(["pre"]) })).kind, "none");
  assert.equal(founderNoticeView(input({ dismissed: new Set(["pre"]), view: view("live") })).kind, "join");
  assert.equal(founderNoticeView(input({ view: view("live"), inviteShown: true })).kind, "none");
});
