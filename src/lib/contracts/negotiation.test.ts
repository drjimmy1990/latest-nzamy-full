/**
 * «مفاوض العقود» (owner v10, contracts.html tab «neg»): what a negotiation holds, what a round asks and what
 * of its answer may be shown.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/contracts/negotiation.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BLANK_SHEET, checkSheet, figuresOutside, leftOut, negotiationInput, negotiationOutput, negotiationPrior, negotiationTexts, negotiationTurn, ROUND_ISSUES_MAX, ROUNDS_MAX, roundInput, roundIssues, SHEET_BYTES_MAX, sheetFromReview,
  type Issue, type Sheet,
} from "./negotiation.ts";

const issue = (id: string, more: Partial<Issue> = {}): Issue => ({
  id, title: `البند ${id}`, text: "يتحمل المورّد المسؤولية في حدود أتعاب شهر واحد", ours: "رفع السقف", theirs: "", priority: "important", status: "open", owner: "الموكّل", agreed_text: "", barred: false, ...more,
});
const sheet = (issues: Issue[], more: Partial<Sheet> = {}): Sheet => ({ ...BLANK_SHEET, party: "العميل", issues, ...more });
const saved = (s: unknown) => { const c = checkSheet(s); assert.ok(c.ok, JSON.stringify(c)); return c.sheet; };
const refused = (s: unknown) => { const c = checkSheet(s); assert.ok(!c.ok); return c.error; };

test("a sheet is kept as he wrote it, and refused whole when a part does not fit", () => {
  assert.deepEqual(saved(sheet([issue("a", { title: " السقف " })])).issues[0].title, "السقف");
  assert.match(refused(sheet([issue("a", { title: "" })])), /عنوان/);
  assert.match(refused(sheet([issue("a"), issue("a")])), /غير صالحة/);
  assert.match(refused(sheet([issue("a", { status: "done" as never })])), /غير صالحة/);
  assert.match(refused(sheet(Array.from({ length: 21 }, (_, n) => issue(`i${n}`)))), /٢٠/);
  assert.match(refused(sheet([issue("a", { text: "", ours: "", theirs: "" })])), /نص البند/);
  assert.equal("extra" in saved({ ...sheet([issue("a")]), extra: 1 }), false);
});

test("a sheet too large to keep is refused by its size in bytes, with its own words", () => {
  const long = "م".repeat(4000);
  const many = (n: number) => sheet(Array.from({ length: n }, (_, i) => issue(`i${i}`, { text: long, agreed_text: long, ours: long.slice(0, 1500), theirs: long.slice(0, 1500) })));
  const bytes = (s: unknown) => Buffer.byteLength(JSON.stringify(s));
  assert.ok(bytes(saved(many(17))) <= SHEET_BYTES_MAX);
  assert.ok(bytes(many(20)) > SHEET_BYTES_MAX);
  assert.match(refused(many(20)), /حجم/);
});

test("a concession names an issue and its round, and none is made on a barred one", () => {
  const given = { round: 1, issue: "a", gave: "مدة تجديد أطول", got: "" };
  assert.deepEqual(saved(sheet([issue("a")], { concessions: [given] })).concessions, [given]);
  assert.match(refused(sheet([issue("a", { barred: true })], { concessions: [given] })), /لا يُتنازل/);
  assert.match(refused(sheet([issue("a")], { concessions: [{ ...given, issue: "z" }] })), /غير صالحة/);
  assert.match(refused(sheet([issue("a")], { concessions: [{ ...given, gave: " " }] })), /ما تنازلت عنه/);
});

test("a round asks about the open issues, the weightier first, and tells what was settled and conceded", () => {
  const s = sheet([
    issue("a", { priority: "minor" }), issue("b", { status: "agreed", agreed_text: "سنة قابلة للتجديد" }), issue("c", { status: "hold" }), issue("d", { priority: "critical", theirs: "نقبل ستة أشهر" }),
  ], { mandate: "لا يقل السقف عن أتعاب سنة", concessions: [{ round: 1, issue: "a", gave: "التجديد", got: "الإشعار" }] });
  const first = { issues: [{ id: "d", theirs: "نرفض" }] };
  const raw = roundInput(s, 2, first);
  const checked = negotiationInput(raw);
  assert.ok(checked.ok, JSON.stringify(checked));
  const input = checked.input as Record<string, any>;
  assert.deepEqual(input.issues.map((i: Issue) => i.id), ["d", "a"]);
  assert.equal(input.issues[0].was, "نرفض");
  assert.equal(input.issues[1].was, null);
  assert.deepEqual(input.agreed, [{ title: "البند b", text: "سنة قابلة للتجديد" }]);
  assert.deepEqual(input.concessions, [{ round: 1, issue: "البند a", gave: "التجديد", got: "الإشعار" }]);
  assert.match(input.search_text, /البند d/);
  const many = sheet(Array.from({ length: 12 }, (_, n) => issue(`i${n}`, { priority: n === 11 ? "critical" : "minor" })));
  assert.equal(roundIssues(many).length, ROUND_ISSUES_MAX);
  assert.equal(roundIssues(many)[0].id, "i11");
  assert.deepEqual(leftOut(many).map((i) => i.id), ["i9", "i10"], "and he is told which issues it leaves");
  assert.deepEqual(leftOut(s), []);
});

test("the server judges a round itself", () => {
  const good = roundInput(sheet([issue("a")]), 1, null);
  for (const bad of [{ path: "x" }, { issues: [] }, { our_party: " " }, { round: 0 }, { issues: [{ ...issue("a"), title: "" }] }]) assert.equal(negotiationInput({ ...good, ...bad }).ok, false, JSON.stringify(bad));
  const input = (round: number) => ({ path: "rounds", round });
  const prior = (...rounds: number[]) => rounds.map((round) => ({ status: "succeeded", input: input(round), output: {} })) as never;
  assert.equal(negotiationTurn(input(1), 0, prior()), null);
  assert.equal(negotiationTurn(input(2), 1, prior(1)), null);
  assert.ok(negotiationTurn(input(1), 1, prior(1)), "a round is not asked twice");
  assert.ok(negotiationTurn(input(3), 1, prior(1)));
  assert.ok(negotiationTurn(input(2), 1, [{ status: "running", input: input(1), output: null }] as never));
  assert.ok(negotiationTurn(input(2), 1, [{ status: "succeeded", input: { our_party: "x" }, output: {} }] as never), "nor in another work's conversation");
  assert.ok(negotiationTurn(input(ROUNDS_MAX + 1), ROUNDS_MAX, prior(...Array.from({ length: ROUNDS_MAX }, (_, n) => n + 1))));
});

const limits = (t = "سقف بأتعاب سنة") => ({ opening: { wording: t, effect: "حماية قصوى" }, target: { wording: t, effect: "توازن" }, fallback: { wording: t, effect: "مقايضة" }, walk_away: { wording: t, effect: "وقف التفاوض" } });
const answer = (n: number, more = {}) => ({ n, limits: limits(), objections: [{ says: "السقف مرتبط بالسعر", answer: "نستثني الغش وحده" }], moved: "", basis: ["S1", "x"], ...more });
const asked = (issues: Issue[], more: Partial<Sheet> = {}) => {
  const c = negotiationInput(roundInput(sheet(issues, more), 1, null));
  assert.ok(c.ok);
  return c.input;
};

test("an answer covers every issue it was asked about, in its order, or is refused", () => {
  const input = asked([issue("a"), issue("b")]);
  const out = negotiationOutput({ summary: "ابدأ بالسقف", issues: [answer(2), answer(1)], packages: [] }, input) as any;
  assert.deepEqual(out.issues.map((i: any) => i.id), ["a", "b"]);
  assert.deepEqual(out.issues[0].basis, ["S1"]);
  assert.equal(negotiationOutput({ summary: "x", issues: [answer(1)], packages: [] }, input), null);
  assert.equal(negotiationOutput({ summary: "x", issues: [answer(1), answer(1)], packages: [] }, input), null);
  assert.equal(negotiationOutput({ summary: "x", issues: [answer(1), answer(2, { limits: { ...limits(), target: null } })], packages: [] }, input), null);
});

test("what may not be traded is never offered: neither in a package nor as a fallback", () => {
  const input = asked([issue("a"), issue("b"), issue("c", { barred: true })], { mandate: "حتى سنة" });
  const pack = (give: number, get: number, more = {}) => ({ give: { issue: give, text: "تجديد أطول" }, get: { issue: get, text: "سقف أعلى" }, link: "ينفذان معاً", beyond_mandate: false, ...more });
  const out = negotiationOutput({ summary: "x", issues: [answer(1), answer(2), answer(3)], packages: [pack(1, 3), pack(3, 2), pack(1, 9), pack(1, 1), pack(1, 2), pack(2, 1, { beyond_mandate: true })] }, input) as any;
  assert.deepEqual(out.packages.map((p: any) => [p.give.id, p.get.id, p.beyond_mandate]), [["a", "b", false], ["b", "a", true]]);
  assert.equal(out.packages_barred, 2, "one that names no issue of his, or trades it for itself, was not barred");
  assert.equal(out.issues[2].limits.fallback, null);
  assert.ok(out.issues[0].limits.fallback);
});

test("with no mandate written, every package needs the client's approval", () => {
  const input = asked([issue("a"), issue("b")]);
  const out = negotiationOutput({ summary: "x", issues: [answer(1), answer(2)], packages: [{ give: { issue: 1, text: "أ" }, get: { issue: 2, text: "ب" }, link: "معاً", beyond_mandate: false }] }, input) as any;
  assert.equal(out.packages[0].beyond_mandate, true);
});

test("a figure that is in none of his texts is named beside the wording", () => {
  assert.deepEqual(figuresOutside("غرامة ٥٠٠٠ ريال خلال 30 يوماً وفق المادة 77 من نظام العمل", ["خلال ٣٠ يوماً"]), ["5000"]);
  assert.deepEqual(figuresOutside("مساحة ١٢٫٥ متراً", ["المساحة 12.5"]), []);
  const input = asked([issue("a", { theirs: "إشعار 60 يوماً" })]);
  const out = negotiationOutput({ summary: "x", issues: [answer(1, { limits: limits("إشعار 60 يوماً وغرامة 1,000 ريال") })], packages: [] }, input) as any;
  assert.deepEqual(out.issues[0].figures, ["1000"]);
  assert.ok(negotiationTexts(input).some((t) => t.includes("60")));
});

test("what changed in their position is told only where it was recorded before and has changed", () => {
  const c = negotiationInput(roundInput(sheet([issue("a", { theirs: "نقبل" }), issue("b", { theirs: "نرفض" }), issue("c")]), 2, { issues: [{ id: "a", theirs: "نرفض" }, { id: "b", theirs: "نرفض" }] }));
  assert.ok(c.ok);
  const out = negotiationOutput({ summary: "x", issues: [answer(1, { moved: "تراجعوا" }), answer(2, { moved: "تراجعوا" }), answer(3, { moved: "تراجعوا" })], packages: [] }, c.input) as any;
  assert.deepEqual(out.issues.map((i: any) => i.moved), ["تراجعوا", "", ""]);
});

test("a finished review brings its critical and high clauses with what he decided on them, and what is mandatory is barred", () => {
  const clause = (ref: string, more = {}) => ({ ref, quote: `نص ${ref}`, category: "liability", risk: "high", level: "critical", issue: "خطر", defensive_edit: "دفاعي", negotiating_edit: "تفاوضي", ...more });
  const clauses = [clause("١"), clause("٢", { level: "high", mandatory: { status: "check" }, negotiating_edit: "" }), clause("٣", { level: "medium", risk: "medium" }), clause("٤", { level: undefined, category: "compliance" }), clause("٥"), clause("٦")];
  const s = sheetFromReview({ represented_party: "العميل", other_party: "المورّد", contract_type: "خدمات" }, { clauses }, [undefined, undefined, undefined, undefined, null, "ما كتبته بيدي"]);
  assert.ok(checkSheet(s).ok);
  assert.deepEqual([s.party, s.other, s.contract_type], ["العميل", "المورّد", "خدمات"]);
  assert.deepEqual(s.issues.map((i) => [i.title, i.priority, i.ours, i.theirs, i.barred]), [
    ["١", "critical", "تفاوضي", "", false], ["٢", "important", "دفاعي", "", true], ["٤", "important", "تفاوضي", "", true], ["٦", "critical", "ما كتبته بيدي", "", false],
  ], "what he set aside stays out");
});

test("a round is told the limits of the round before, for the issues still open", () => {
  const first = asked([issue("a"), issue("b"), issue("c", { barred: true })]);
  const done = negotiationOutput({ summary: "x", issues: [answer(1), answer(2, { limits: limits("ستة أشهر") }), answer(3)], packages: [] }, first) as any;
  const next = negotiationInput(roundInput(sheet([issue("a", { status: "agreed", agreed_text: "سنة" }), issue("b"), issue("c", { barred: true }), issue("d")]), 2, first as any));
  assert.ok(next.ok);
  const runs = [{ status: "succeeded", input: first, output: done }] as never;
  assert.deepEqual(negotiationPrior(next.input, runs), { limits: [{ n: 1, target: "ستة أشهر", fallback: "ستة أشهر", walk_away: "ستة أشهر" }, { n: 2, target: "سقف بأتعاب سنة", fallback: null, walk_away: "سقف بأتعاب سنة" }] });
  assert.equal(negotiationPrior(first, [] as never), null);
});
