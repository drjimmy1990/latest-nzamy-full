/**
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/contracts/negotiation/negotiationView.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerFor, dropIssue, negotiationShown, negotiationText, nothingNew, packagesFor, reviewEdits, roundOffer } from "./negotiationView.ts";
import { BLANK_SHEET, checkSheet, ROUND_ISSUES_MAX, ROUNDS_MAX, type Issue, type RoundIssue, type Sheet } from "../../../lib/contracts/negotiation.ts";
import type { NegotiationRound } from "../../../lib/ai/negotiationStore.ts";
import type { ContractReview } from "../contractReviewRun.ts";

const issue = (id: string, more: Partial<Issue> = {}): Issue => ({
  id, title: `مسألة ${id}`, text: `نص ${id}`, ours: `نريد ${id}`, theirs: "", priority: "important", status: "open", owner: "", agreed_text: "", barred: false, ...more,
});
const sheetOf = (issues: Issue[], more: Partial<Sheet> = {}): Sheet => ({ ...BLANK_SHEET, party: "المورّد", issues, ...more });
const limit = (wording: string) => ({ wording, effect: `أثر ${wording}` });
const answered = (id: string, tag: string, more: Partial<RoundIssue> = {}): RoundIssue => ({
  id, limits: { opening: limit(`افتتاحي ${tag}`), target: limit(`مستهدف ${tag}`), fallback: limit(`مقبول ${tag}`), walk_away: limit(`كسر ${tag}`) },
  objections: [{ says: `اعتراض ${tag}`, answer: `رد ${tag}` }], moved: "", basis: [], figures: [], ...more,
});
const roundOf = (round: number, ids: string[], more: Record<string, unknown> = {}): NegotiationRound => ({
  runId: `run-${round}`, round, asked: ids.map((id) => ({ id, title: `مسألة ${id}`, theirs: "" })), citations: [],
  output: { path: "rounds", round, summary: `خطة ${round}`, issues: ids.map((id) => answered(id, `${id}${round}`)), packages: [], packages_barred: 0, ...more },
});
const trade = (give: string, get: string) => ({ give: { id: give, text: `نعطي ${give}` }, get: { id: get, text: `نأخذ ${get}` }, link: "معًا", beyond_mandate: true, figures: [] });

test("the page is the super admin's in his own view, until the owner opens it", () => {
  const admin = { userType: "admin", staffRole: "super_admin", adminShowAll: true };
  assert.equal(negotiationShown(admin), true);
  for (const v of [{ ...admin, adminShowAll: false }, { ...admin, staffRole: "library" }, { ...admin, userType: "lawyer" }]) assert.equal(negotiationShown(v), false);
});

test("an issue shows the limits of the latest round that asked about it, up to the one he looks at", () => {
  const rounds = [roundOf(1, ["a", "b"]), roundOf(2, ["b"])];
  assert.deepEqual([answerFor(rounds, "a", 2)?.round, answerFor(rounds, "b", 2)?.round, answerFor(rounds, "b", 1)?.round], [1, 2, 1]);
  assert.equal(answerFor(rounds, "a", 2)?.issue.limits.target.wording, "مستهدف a1");
  assert.equal(answerFor(rounds, "z", 2), null);
});

test("a round is offered with its issues, the ones it leaves out and its price", () => {
  const many = sheetOf([...Array.from({ length: ROUND_ISSUES_MAX }, (_, n) => issue(`i${n}`)), issue("last", { priority: "minor" }), issue("done", { status: "agreed" })]);
  const first = roundOffer({ sheet: many, nextRound: 1, formOpen: false, stale: false });
  assert.equal(first.issues.length, ROUND_ISSUES_MAX);
  assert.deepEqual(first.leftOut.map((i) => i.id), ["last"]);
  assert.deepEqual([first.price > 0, first.blocked], [true, null]);
  assert.equal(roundOffer({ sheet: many, nextRound: 2, formOpen: false, stale: false }).price, 0);
});

test("a round after the first is offered with a word when their position was not written since the one before", () => {
  const sheet = sheetOf([issue("a"), issue("b", { theirs: "يرفضون" })]);
  assert.equal(nothingNew(sheet, null), false, "the first round needs no position of theirs");
  assert.equal(nothingNew(sheet, { ...roundOf(1, ["a", "b"]), asked: [{ id: "a", title: "", theirs: "" }, { id: "b", title: "", theirs: "يرفضون" }] }), true);
  assert.equal(nothingNew(sheet, roundOf(1, ["a", "b"])), false, "b's was written since");
  assert.equal(nothingNew(sheet, roundOf(1, ["b"])), false, "a was not asked about before");
});

test("a round is not offered on words he is still writing, on an old sheet, with nothing open, or past the last", () => {
  const open = { sheet: sheetOf([issue("a")]), nextRound: 2, formOpen: false, stale: false };
  assert.equal(roundOffer(open).blocked, null);
  const why = [{ ...open, formOpen: true }, { ...open, stale: true }, { ...open, sheet: sheetOf([issue("a", { status: "hold" })]) }, { ...open, nextRound: ROUNDS_MAX + 1 }].map((v) => roundOffer(v).blocked);
  assert.ok(why.every(Boolean));
  assert.equal(new Set(why).size, 4);
});

test("a package is shown by the names of its two issues, and not once either may no longer be traded", () => {
  const sheet = sheetOf([issue("a", { title: "المدة الآن" }), issue("b", { status: "agreed" }), issue("c", { barred: true })]);
  const round = roundOf(1, ["a", "b", "c", "gone"], { packages: [trade("a", "b"), trade("a", "c"), trade("gone", "a")], packages_barred: 1 });
  const { packages, barred } = packagesFor(round, sheet);
  assert.deepEqual(packages.map((p) => [p.giveTitle, p.getTitle, p.settled]), [["المدة الآن", "مسألة b", true], ["مسألة gone", "المدة الآن", true]]);
  assert.equal(barred, 2, "the one the round dropped, and the one he has barred since");
});

test("a package already written down is not offered to be written down again", () => {
  const trade = { give: { id: "a", text: "مهلة أطول" }, get: { id: "b", text: "سقف أعلى" }, link: "", beyond_mandate: false, figures: [] };
  const round = roundOf(1, ["a", "b"], { packages: [trade, { ...trade, give: { id: "a", text: "سداد أسرع" } }] });
  const sheet = sheetOf([issue("a"), issue("b")], { concessions: [{ round: 1, issue: "a", gave: "مهلة أطول", got: "سقف أعلى" }] });
  assert.deepEqual(packagesFor(round, sheet).packages.map((p) => p.taken), [true, false]);
  assert.deepEqual(packagesFor(round, { ...sheet, concessions: [] }).packages.map((p) => p.taken), [false, false], "taken off the list, it is offered again");
  assert.equal(packagesFor(round, { ...sheet, concessions: [{ round: 1, issue: "b", gave: "مهلة أطول", got: "" }] }).packages[0].taken, false, "said of another issue");
});

test("an issue goes with nothing said of it left behind", () => {
  const sheet = sheetOf([issue("a"), issue("b")], { concessions: [{ round: 1, issue: "a", gave: "مهلة", got: "" }] });
  const kept = dropIssue(sheet, "a");
  assert.equal(kept.ok, false);
  const gone = dropIssue(sheet, "b");
  assert.ok(gone.ok && checkSheet(gone.sheet).ok);
  assert.deepEqual(gone.ok && gone.sheet.issues.map((i) => i.id), ["a"]);
});

test("what he decided on the review goes with it: approved, written, set aside, or left", () => {
  const clause = { ref: "", quote: "", issue: "", risk: "high", category: "other", defensive_edit: "دفاعي", negotiating_edit: "تفاوضي" };
  const review = { clauses: [clause, clause, clause, clause] } as unknown as ContractReview;
  assert.deepEqual(reviewEdits(review, { 0: "defensive", 1: "manual", 2: "ignored" }, { 1: " صياغتي " }), ["دفاعي", "صياغتي", null, undefined]);
});

test("the text he copies says what is agreed, the limits, what may not be traded and what is not verified", () => {
  const sheet = sheetOf(
    [issue("a", { theirs: "يرفضون" }), issue("b", { barred: true }), issue("c", { status: "agreed", agreed_text: "سنتان" })],
    { other: "العميل", concessions: [{ round: 1, issue: "a", gave: "مهلة أطول", got: "إشعار" }] },
  );
  const round = roundOf(1, ["a", "b"], { packages: [trade("a", "c")] });
  (round.output.issues as RoundIssue[])[1].limits.fallback = null;
  (round.output.issues as RoundIssue[])[0].figures = ["90"];
  const text = negotiationText(sheet, [round]);
  for (const part of ["المورّد", "العميل", "سنتان", "يرفضون", "افتتاحي a1", "كسر b1", "رد a1", "مهلة أطول", "نعطي a", "غير متحقق منه", "لا يُدّعى سند", "90", "موافقة العميل", "لا يُتنازل عنها"]) assert.ok(text.includes(part), part);
  assert.ok(!/undefined|null|\[object/.test(text));
  assert.ok(!/undefined|null/.test(negotiationText(sheetOf([issue("a")]), [])));
});
