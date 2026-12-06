/**
 * thinkingSpace.test.ts — ENH-15 «مساحة التفكير الحر»: the shape every save is
 * checked against, what a firm colleague may see of a shared space, and who
 * may read shared spaces at all.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/thinkingSpace.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  FIRM_SPACE_READER_ROLES,
  THINKING_SPACE_LIMITS,
  canReadSharedSpaces,
  checkThinkingSpace,
  redactSpace,
  type ThinkingSpacePayload,
} from "./thinkingSpace.ts";

const free = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `بطاقة ${id}`, text: "نص", color: "gold", x: 0, y: 0, ...extra });
const kase = (id: string, caseId: string) => ({ id, kind: "case", case_id: caseId, x: 10, y: 20 });
const link = (id: string, from: string, to: string) => ({ id, from, to });

test("limits: 300 cards, 600 links, 1 MB, and the quick board's title/text limits", () => {
  assert.equal(THINKING_SPACE_LIMITS.cards, 300);
  assert.equal(THINKING_SPACE_LIMITS.links, 600);
  assert.equal(THINKING_SPACE_LIMITS.bytes, 1_048_576);
  assert.equal(THINKING_SPACE_LIMITS.title, 120);
  assert.equal(THINKING_SPACE_LIMITS.text, 2000);
  assert.equal(THINKING_SPACE_LIMITS.caseId, 128);
});

test("a case id is a printable service_requests id (CP2: it goes into a PostgREST filter)", () => {
  const caseCard = (case_id: string) => ({ cards: [{ id: "c1", kind: "case", case_id, x: 0, y: 0 }], links: [] });
  for (const ok of ["NZ-2026-0001", "REQ_12", "3f0c2a8e-9d1b-4c55-8a7e-1b2c3d4e5f60", "a.b:c"]) {
    assert.equal(checkThinkingSpace(caseCard(ok)).ok, true, ok);
  }
  // a quote / comma / bracket would break or widen the viewer's .in() lookup; spaces, long ids, Arabic: not ids
  for (const bad of ['a",x,"b', "a,b", "a(b)", "a b", "x".repeat(129), "قضية", 'NZ-1"']) {
    assert.equal(checkThinkingSpace(caseCard(bad)).ok, false, bad);
  }
});

test("a valid space with both kinds of card is accepted", () => {
  const r = checkThinkingSpace({ cards: [free("n1"), kase("c1", "REQ-1")], links: [link("l1", "n1", "c1")] });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.value.cards.length, 2);
  assert.deepEqual(r.value.links, [{ id: "l1", from: "n1", to: "c1" }]);
});

test("a case card keeps the case id ONLY: a title or notes sent with it are never stored", () => {
  const r = checkThinkingSpace({ cards: [{ ...kase("c1", "REQ-1"), title: "سر", text: "ملاحظة", color: "red" }], links: [] });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.value.cards[0], { id: "c1", kind: "case", case_id: "REQ-1", x: 10, y: 20 });
});

test("refused: an unknown colour, a case card without case_id, a link to a missing card, 301 cards", () => {
  assert.equal(checkThinkingSpace({ cards: [free("n1", { color: "amber" })], links: [] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: [{ id: "c1", kind: "case", x: 0, y: 0 }], links: [] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: [{ id: "c1", kind: "case", case_id: "", x: 0, y: 0 }], links: [] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: [free("n1")], links: [link("l1", "n1", "gone")] }).ok, false);
  const many = Array.from({ length: 301 }, (_, i) => free(`n${i}`));
  const r = checkThinkingSpace({ cards: many, links: [] });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /٣٠٠/);
});

test("refused: duplicates (card ids, link ids, the same pair twice either way), a self-link, an unknown kind, not two lists", () => {
  assert.equal(checkThinkingSpace({ cards: [free("n1"), free("n1")], links: [] }).ok, false);
  const two = [free("a"), free("b")];
  assert.equal(checkThinkingSpace({ cards: two, links: [link("l1", "a", "b"), link("l1", "b", "a")] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: two, links: [link("l1", "a", "b"), link("l2", "b", "a")] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: two, links: [link("l1", "a", "a")] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: [{ ...free("n1"), kind: "law" }], links: [] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: [] }).ok, false);
  assert.equal(checkThinkingSpace(null).ok, false);
  assert.equal(checkThinkingSpace({ cards: [free("n1", { title: "x".repeat(121) })], links: [] }).ok, false);
  assert.equal(checkThinkingSpace({ cards: [free("n1", { x: Number.NaN })], links: [] }).ok, false);
});

// A case visible, B case hidden, N free linked to B, M free linked to A, K free unlinked.
const space = (): ThinkingSpacePayload => {
  const r = checkThinkingSpace({
    cards: [kase("A", "case-visible"), kase("B", "case-hidden"), free("N"), free("M"), free("K")],
    links: [link("AB", "A", "B"), link("NB", "N", "B"), link("MA", "M", "A")],
  });
  assert.equal(r.ok, true);
  return (r as { ok: true; value: ThinkingSpacePayload }).value;
};
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();

test("member: the hidden case, every free card linked to it, and every link touching them are gone", () => {
  const out = redactSpace(space(), new Set(["case-visible"]), "member");
  assert.deepEqual(ids(out.cards), ["A", "K", "M"]);
  assert.deepEqual(ids(out.links), ["MA"]);
  assert.deepEqual(out.unavailableCaseCardIds, []);
});

test("member (final review I2): a free card reached from a hidden case through other free cards goes too; the walk stops at case cards", () => {
  // B hidden ← N2 ← N1 (a note on a note on B); hub H linked to B and to visible A; A – B; A – M – K stay.
  const r = checkThinkingSpace({
    cards: [kase("A", "case-visible"), kase("B", "case-hidden"), free("N1"), free("N2"), free("H"), free("M"), free("K")],
    links: [link("N2B", "N2", "B"), link("N1N2", "N1", "N2"), link("HB", "H", "B"), link("HA", "H", "A"), link("AB", "A", "B"), link("MA", "M", "A"), link("KM", "K", "M")],
  });
  assert.equal(r.ok, true);
  const out = redactSpace((r as { ok: true; value: ThinkingSpacePayload }).value, new Set(["case-visible"]), "member");
  assert.deepEqual(ids(out.cards), ["A", "K", "M"]);
  assert.deepEqual(ids(out.links), ["KM", "MA"]);
  assert.deepEqual(out.unavailableCaseCardIds, []);
});

test("owner: nothing removed; the cases he can no longer open are listed", () => {
  const out = redactSpace(space(), new Set(["case-visible"]), "owner");
  assert.deepEqual(ids(out.cards), ["A", "B", "K", "M", "N"]);
  assert.deepEqual(ids(out.links), ["AB", "MA", "NB"]);
  assert.deepEqual(out.unavailableCaseCardIds, ["B"]);
});

test("member who can open none of the cases: no case card, no free card linked to a case", () => {
  const out = redactSpace(space(), new Set(), "member");
  assert.deepEqual(ids(out.cards), ["K"]);
  assert.deepEqual(out.links, []);
  assert.ok(!out.cards.some((c) => c.kind === "case"));
});

test("shared spaces are read by the roles that open the firm's cases, and by the firm's owner", () => {
  // spec §5.3: the case-map roles "e.g. not finance/HR/external" — an outside of-counsel does not read colleagues' spaces (CP2)
  const readers = ["managing_partner", "partner", "senior_lawyer", "lawyer", "legal_consultant", "in_house_counsel", "legal_secretary", "compliance_manager"];
  assert.deepEqual([...FIRM_SPACE_READER_ROLES].sort(), [...readers].sort());
  for (const r of readers) assert.equal(canReadSharedSpaces(r, false), true, r);
  for (const r of ["finance_manager", "hr_manager", "office_admin", "trainee", "external_of_counsel"]) assert.equal(canReadSharedSpaces(r, false), false, r);
  assert.equal(canReadSharedSpaces(null, false), false);
  assert.equal(canReadSharedSpaces(null, true), true);
});
