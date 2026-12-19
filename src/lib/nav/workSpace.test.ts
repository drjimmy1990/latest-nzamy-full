/**
 * workSpace.test.ts — owner v10 (19 Dec 2026), R30 Q17: the firm's dashboard is
 * the firm's space, the lawyer's dashboard is the member's own.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/workSpace.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardInSpace, entityScopeFor, isOwnPrivateRow, spaceNote, workSpaceOfPath, worksInTwoSpaces } from "./workSpace.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("workSpaceOfPath: the firm's dashboard and nothing else is the firm's space", () => {
  for (const p of ["/dashboard/firm", "/dashboard/firm/cases", "/dashboard/firm/clients/x"]) assert.equal(workSpaceOfPath(p), "firm", p);
  for (const p of ["/dashboard/lawyer/cases", "/dashboard/lawyer", "/dashboard/firmware", "/ai/orders", "", null, undefined]) {
    assert.equal(workSpaceOfPath(p), "personal", String(p));
  }
});

test("entityScopeFor: a member says which space; the firm's own account keeps the server's rule", () => {
  assert.equal(entityScopeFor("personal", "lawyer"), "personal");
  assert.equal(entityScopeFor("firm", "lawyer"), "firm");
  assert.equal(entityScopeFor("firm", "individual"), "firm");
  assert.equal(entityScopeFor("firm", "firm"), undefined);
  assert.equal(entityScopeFor("personal", "firm"), undefined);
  assert.equal(entityScopeFor("firm", "admin"), undefined, "staff on the firm's pages belong to no firm");
  assert.equal(entityScopeFor("personal", "admin"), "personal");
});

test("worksInTwoSpaces: an active firm member with an account of his own", () => {
  const m = { entityId: "f" };
  assert.equal(worksInTwoSpaces({ userType: "lawyer", firmMembership: m }), true);
  assert.equal(worksInTwoSpaces({ userType: "individual", firmMembership: m }), true);
  assert.equal(worksInTwoSpaces({ userType: "lawyer" }), false);
  assert.equal(worksInTwoSpaces({ userType: "firm", firmMembership: m }), false, "the firm's own account has one space");
  assert.equal(worksInTwoSpaces({ userType: "admin", firmMembership: m }), false);
});

test("cardInSpace: a member's private case never offers an office card, nor the reverse", () => {
  const own = { firmId: null };
  const office = { firmId: "f" };
  assert.equal(cardInSpace(own, "personal", true), true);
  assert.equal(cardInSpace(office, "personal", true), false);
  assert.equal(cardInSpace(office, "firm", true), true);
  assert.equal(cardInSpace(own, "firm", true), false);
  assert.equal(cardInSpace({ firmId: null, source: "profile" }, "firm", true), true, "an account with no card yet is in neither");
  for (const c of [own, office]) for (const s of ["personal", "firm"] as const) assert.equal(cardInSpace(c, s, false), true, "no second space: nothing is hidden");
});

test("spaceNote: the line says who sees the case, and where the other space is", () => {
  const mine = spaceNote("personal", { userType: "lawyer", role: "lawyer" });
  assert.match(mine.text, /مساحتك الشخصية/);
  assert.match(mine.text, /لا يراها مكتبك/);
  assert.deepEqual(mine.link, { href: "/dashboard/firm/cases", label: "فتح قضية في لوحة المكتب" });
  const office = spaceNote("firm", { userType: "lawyer", role: "lawyer" });
  assert.match(office.text, /قضايا المكتب/);
  assert.deepEqual(office.link, { href: "/dashboard/lawyer/cases", label: "فتح قضية في مساحتي الشخصية" });
  // the lawyer root sends a member back to the firm's dashboard: never link to it
  assert.notEqual(office.link?.href, "/dashboard/lawyer");
  // no link to a page this member cannot use
  assert.equal(spaceNote("personal", { userType: "lawyer", role: "trainee" }).link, null, "the trainee opens no office case");
  assert.equal(spaceNote("personal", { userType: "lawyer", role: "hr_manager" }).link, null);
  assert.equal(spaceNote("firm", { userType: "individual", role: "legal_secretary" }).link, null, "no lawyer dashboard of his own");
});

test("spaceNote for a consultation", () => {
  const mine = spaceNote("personal", { userType: "lawyer", role: "lawyer" }, "consultation");
  assert.match(mine.text, /الاستشارة في مساحتك الشخصية، ولا يراها مكتبك/);
  assert.equal(mine.link?.href, "/dashboard/firm/consultations");
  assert.equal(spaceNote("personal", { userType: "lawyer", role: "trainee" }, "consultation").link, null);
  assert.equal(spaceNote("firm", { userType: "lawyer", role: "lawyer" }, "consultation").link?.href, "/dashboard/lawyer/consultations");
});

test("isOwnPrivateRow: only what a two-space member filed himself in no firm leaves the firm's lists", () => {
  assert.equal(isOwnPrivateRow({ firmId: null, requesterUserId: "me" }, "me", true), true);
  assert.equal(isOwnPrivateRow({ firmId: "f", requesterUserId: "me" }, "me", true), false);
  assert.equal(isOwnPrivateRow({ firmId: null, requesterUserId: "client" }, "me", true), false, "a market case stays where it was");
  assert.equal(isOwnPrivateRow({ firmId: null, requesterUserId: "me" }, "me", false), false);
  assert.equal(isOwnPrivateRow(undefined, "me", true), false);
  for (const f of ["app/dashboard/firm/cases/page.tsx", "app/dashboard/firm/consultations/page.tsx"]) assert.match(read(f), /!isOwnPrivateRow\(/);
});

test("the booking form: the lawyer's page books his own, the firm's page the office's", () => {
  const modal = read("app/dashboard/lawyer/_components/consultations/BookingModal.tsx");
  assert.match(modal, /\n {2}space: WorkSpace;\n/, "required");
  assert.match(modal, /sourcePath: "",\n {8}\.\.\.spaceScope,\n/);
  assert.match(read("app/dashboard/lawyer/consultations/page.tsx"), /<BookingModal space="personal"/);
  assert.match(read("app/dashboard/firm/consultations/page.tsx"), /\{showBooking && bookingControl === "open" && \(\n\s*<BookingModal space="firm"/);
});

test("every screen that opens a case says which space it is", () => {
  const use = (src: string) => src.match(/<AddCaseModal[\s\S]*?\/>/g) ?? [];
  for (const [file, space] of [
    ["app/dashboard/lawyer/cases/page.tsx", 'space="personal"'],
    ["app/dashboard/lawyer/page.tsx", 'space="personal"'],
    ["app/dashboard/firm/cases/page.tsx", 'space="firm"'],
    ["components/dashboard/quickAdd/QuickAdd.tsx", "space={space}"],
  ] as const) {
    const tags = use(read(file));
    assert.equal(tags.length, 1, file);
    assert.ok(tags[0].includes(space), `${file}: ${tags[0]}`);
  }
  assert.match(read("components/dashboard/quickAdd/QuickAdd.tsx"), /const space: WorkSpace = scope === "firm" \? "firm" : "personal";/);
  const modal = read("app/dashboard/lawyer/_components/AddCaseModal.tsx");
  assert.match(modal, /\n {2}space: WorkSpace;\n/, "required: a caller that forgets it does not compile");
  assert.match(modal, /const \{ twoSpaces, spaceScope \} = useWorkSpace\(space\);/);
  assert.match(modal, /<SpaceNoteLine space=\{space\}/);
  // the case AND the card it creates carry the same scope
  assert.match(modal, /createLawyerClient\(\{ name: clientNameTrimmed, clientType, \.\.\.spaceScope \}\)/);
  assert.match(modal, /sourcePath: "",\n {8}\.\.\.spaceScope,\n/);
});

test("the hearing and task forms file in the space of the page they are on, and offer its colleagues only", () => {
  const hearing = read("app/dashboard/lawyer/_components/AddHearingModal.tsx");
  assert.match(hearing, /const \{ space, spaceScope \} = useWorkSpace\(givenSpace\);/);
  assert.match(hearing, /createLawyerHearing\(\{\n\s*\.\.\.spaceScope,/);
  assert.match(hearing, /createLawyerTask\(\{\n\s*\.\.\.spaceScope,/, "the prep task goes where its hearing went");
  assert.match(hearing, /getHearingAssigneeOptions\(caseRequestId \?\? linkedCaseId, space\)/);
  const task = read("app/dashboard/lawyer/_components/AddTaskModal.tsx");
  assert.match(task, /const \{ space, spaceScope \} = useWorkSpace\(givenSpace\);/);
  assert.match(task, /createLawyerTask\(\{\n\s*\.\.\.spaceScope,/);
  assert.match(task, /getTaskAssigneeOptions\(caseId \? undefined : space\)/);
  const quickAdd = read("components/dashboard/quickAdd/QuickAdd.tsx");
  for (const m of ["AddCaseModal", "AddHearingModal", "AddClientModal", "AddTaskModal"]) assert.match(quickAdd, new RegExp(`<${m} key="[a-z-]+" space=\\{space\\}`), m);
  // an existing hearing offers the colleagues of the space it is in
  assert.match(read("app/dashboard/lawyer/hearings/_HearingActionDialog.tsx"), /getHearingAssigneeOptions\(caseId, hearing\.inFirm === false \? "personal" : undefined\)/);
});

test("the client card and contract forms file in the space of the page they are on", () => {
  for (const file of [
    "components/dashboard/lawyer/ClientDrawer.tsx",
    "app/dashboard/lawyer/clients/[id]/page.tsx",
    "app/dashboard/lawyer/finance/page.tsx",
    "app/dashboard/lawyer/_components/contracts/ContractChildForms.tsx",
    "app/dashboard/lawyer/_components/contracts/ContractFormModal.tsx",
  ]) {
    const src = read(file);
    const calls = (src.match(/createLawyerClient\((?:\{|input)/g) ?? []).length;
    assert.ok(calls > 0, file);
    assert.equal((src.match(/\.\.\.spaceScope/g) ?? []).length >= calls, true, `${file}: every card it creates names its space`);
  }
  const modal = read("components/dashboard/lawyer/AddClientModal.tsx");
  assert.match(modal, /createLawyerClient\(\{ \.\.\.input, \.\.\.spaceScope \}\)/);
});
