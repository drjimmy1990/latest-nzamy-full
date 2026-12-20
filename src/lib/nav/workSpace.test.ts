/**
 * workSpace.test.ts — owner v10 (19 Dec 2026), R30 Q17: the firm's dashboard is
 * the firm's space, the lawyer's dashboard is the member's own.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/workSpace.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardInSpace, entityScopeFor, isOwnPrivateRow, spaceLockNote, spaceNote, workSpaceOfPath, worksInTwoSpaces } from "./workSpace.ts";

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

// «تتبع باقته الشخصية»: said before the form is filled, with both ways out.
test("spaceLockNote: what closes the space, the office's page and his own plan", () => {
  const lawyer = { userType: "lawyer", role: "lawyer" };
  const mine = spaceLockNote("personal", lawyer, "case", true);
  assert.match(mine.text, /مساحتك الشخصية تتبع باقتك أنت لا باقة مكتبك، وباقتك الحالية لا تشمل إضافة القضايا فيها/);
  assert.deepEqual(mine.links, [
    { href: "/dashboard/firm/cases", label: "افتح القضية في لوحة المكتب" },
    { href: "/pricing", label: "اطّلع على الباقات" },
  ]);
  for (const [what, page] of [["consultation", "consultations"], ["client", "clients"], ["contract", "contracts"], ["hearing", "hearings"], ["task", "tasks"]] as const) {
    assert.equal(spaceLockNote("personal", lawyer, what, true).links[0].href, `/dashboard/firm/${page}`, what);
  }
  // no link to a space that is closed too, or to a page where his role adds nothing
  assert.deepEqual(spaceLockNote("personal", lawyer, "case", false).links.map((l) => l.href), ["/pricing"]);
  assert.deepEqual(spaceLockNote("personal", { userType: "lawyer", role: "finance_manager" }, "case", true).links.map((l) => l.href), ["/pricing"]);
  const trainee = spaceLockNote("personal", { userType: "individual", role: "trainee" }, "case", true);
  assert.deepEqual(trainee.links, [], "a trainee adds no case, and «إدارة المكتب» is a lawyer's plan");
  assert.match(trainee.text, /راجع إدارة مكتبك/);
  assert.deepEqual(spaceLockNote("personal", { userType: "individual", role: "trainee" }, "hearing", true).links.map((l) => l.href), ["/dashboard/firm/hearings"]);
  // the firm's plan ended and his own runs
  const office = spaceLockNote("firm", lawyer, "contract", true);
  assert.match(office.text, /باقة مكتبك الحالية لا تشمل إضافة العقود/);
  assert.deepEqual(office.links, [{ href: "/dashboard/lawyer/contracts", label: "أضف العقد في مساحتي الشخصية" }]);
  assert.deepEqual(spaceLockNote("firm", lawyer, "contract", false).links, []);
});

test("the forms stay closed in a space his plan does not reach, and the buttons say so", () => {
  const gate = read("components/limits/SpaceLockGate.tsx");
  assert.match(gate, /if \(lock\.state === "open"\) return <>\{children\}<\/>;/);
  for (const [f, what, form] of [
    ["app/dashboard/lawyer/_components/AddCaseModal.tsx", "case", "AddCaseForm"],
    ["app/dashboard/lawyer/_components/consultations/BookingModal.tsx", "consultation", "BookingForm"],
    ["components/dashboard/lawyer/AddClientModal.tsx", "client", "AddClientForm"],
    ["app/dashboard/lawyer/_components/contracts/ContractFormModal.tsx", "contract", "ContractForm"],
  ]) {
    assert.match(read(f), new RegExp(`<SpaceLockGate ${what === "contract" ? "" : "space=\\{props\\.space\\} "}what="${what}" isDark=\\{props\\.isDark\\} onClose=\\{props\\.onClose\\}>\\s*<${form} \\{\\.\\.\\.props\\} />`), f);
  }
  // an edit of a contract he has is not an addition
  assert.match(read("app/dashboard/lawyer/_components/contracts/ContractFormModal.tsx"), /if \(props\.initial\) return <ContractForm \{\.\.\.props\} \/>;/);
  for (const f of ["AddHearingModal", "AddTaskModal"]) assert.match(read(`app/dashboard/lawyer/_components/${f}.tsx`), /<SpaceLockLine lock=\{spaceLock\} /, f);
  for (const f of ["cases", "consultations", "clients", "contracts"]) assert.match(read(`app/dashboard/lawyer/${f}/page.tsx`), /<SpaceLockChip space="personal" \/>/, f);
  const hook = read("hooks/useSpaceLock.ts");
  assert.match(hook, /rpc\("my_office_scope_locked", \{ p_firm: firmId \}\)/);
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

test("the forms that name a client offer the cards of their own space, and no other list of them", () => {
  for (const [file, all, uses] of [
    ["app/dashboard/lawyer/_components/AddCaseModal.tsx", "allCards", 2],
    ["app/dashboard/lawyer/_components/consultations/BookingModal.tsx", "allCards", 2],
    ["app/dashboard/lawyer/_components/contracts/ContractFormModal.tsx", "allClients", 2],
    ["app/dashboard/lawyer/_components/contracts/ContractChildForms.tsx", "allClients", 2],
  ] as const) {
    const src = read(file);
    assert.ok(src.includes(`const clientCards = ${all}.filter((c) => cardInSpace(c, space, twoSpaces));`), file);
    // the unfiltered list is read by that line alone: what is drawn, picked and sent is the filtered one
    assert.equal(src.split(new RegExp(`\\b${all}\\b`)).length - 1, uses, file);
    assert.match(src, /\{clientCards\.map\(\(?c\)? => \(/, file);
  }
  assert.match(read("app/dashboard/lawyer/_components/contracts/ContractFormModal.tsx"), /\(caseRead\?\.items \?\? \[\]\)\.filter\(\(c\) => cardInSpace\(c, space, twoSpaces\)\)/);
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

// Track D, release 33 (owner v10, 19 Dec 2026): the deadline, time, expense and
// trust forms say it before they are filled, as the case and booking forms do.
test("spaceLockNote: deadlines, time, expenses and trust name the office's page", () => {
  const lawyer = { userType: "lawyer", role: "lawyer" };
  for (const [what, page] of [["deadline", "cases"], ["time", "cases"], ["expense", "cases"]] as const) {
    assert.equal(spaceLockNote("personal", lawyer, what, true).links[0].href, `/dashboard/firm/${page}`, what);
  }
  assert.match(spaceLockNote("personal", lawyer, "deadline", true).text, /وباقتك الحالية لا تشمل مهل القضايا فيها/);
  assert.match(spaceLockNote("firm", lawyer, "time", false).text, /باقة مكتبك الحالية لا تشمل تسجيل الوقت في لوحة المكتب/);
  // the office's money pages are not a lawyer's: his own plan is the way out
  assert.deepEqual(spaceLockNote("personal", lawyer, "trust", true).links.map((l) => l.href), ["/pricing"]);
  assert.deepEqual(spaceLockNote("personal", { userType: "lawyer", role: "partner" }, "trust", true).links[0].href, "/dashboard/firm/finance");
});

test("the deadline, time, expense and trust forms warn before they are filled", () => {
  const deadline = read("app/dashboard/lawyer/_components/AddDeadlineModal.tsx");
  assert.match(deadline, /if \(!props\.privateCase\) return <AddDeadlineForm \{\.\.\.props\} \/>;/);
  assert.match(deadline, /<SpaceLockGate space=\{props\.space\} what="deadline" isDark=\{props\.isDark\} onClose=\{props\.onClose\}>\s*<AddDeadlineForm \{\.\.\.props\} \/>/);
  assert.match(deadline, /const spaceLock = useSpaceLock\(space\);/);
  assert.match(deadline, /<SpaceLockLine lock=\{spaceLock\} what="deadline" isDark=\{isDark\}>/);
  for (const [f, what] of [["TimeEntriesPanel", "time"], ["ExpensesPanel", "expense"], ["TrustPanel", "trust"]]) {
    const src = read(`components/dashboard/financeLedger/${f}.tsx`);
    assert.match(src, /const \{ space \} = useWorkSpace\(\);\n\s*const spaceLock = useSpaceLock\(space\);/, f);
    assert.match(src, /\{!caseId && spaceLock\.state === "locked" && \(/, f);
    assert.match(src, new RegExp(`<SpaceLockLine lock=\\{spaceLock\\} what="${what}" isDark=\\{isDark\\}>`), f);
  }
  // on his private case's page the panels turn read-only and say why
  const section = read("components/dashboard/financeLedger/CaseTimeExpensesSection.tsx");
  assert.match(section, /const spaceClosed = privateCase && spaceLock\.state === "locked";/);
  assert.match(section, /readOnly=\{officeLocked \|\| spaceClosed\}/);
  const page = read("app/dashboard/lawyer/cases/[id]/page.tsx");
  assert.match(page, /const privateCase = isOwnPrivateRow\(/);
  assert.match(page, /<CaseTimeExpensesSection [^>]*privateCase=\{privateCase\}/);
  assert.match(page, /<AddDeadlineModal\s+onClose=\{\(\) => setShowAddDeadline\(false\)\}\s+isDark=\{isDark\}\s+caseRequestId=\{id\}\s+privateCase=\{privateCase\}/);
  assert.match(read("components/dashboard/quickAdd/QuickAdd.tsx"), /<AddDeadlineModal key="qa-deadline" space=\{space\}/);
  // the map and the quick board of that case refuse a save too: said above them
  assert.match(page, /\{privateCase && \(\n\s*<SpaceLockNotice what="map" isDark=\{isDark\}>[^<]*لا يُحفظ\.<\/SpaceLockNotice>\n\s*\)\}\n\s*<CaseMap /);
  assert.match(spaceLockNote("personal", { userType: "lawyer", role: "lawyer" }, "map", false).text, /لا تشمل تعديل خرائط القضايا فيها/);
});
