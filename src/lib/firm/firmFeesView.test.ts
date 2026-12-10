/**
 * B-03 — «الأتعاب» for a firm member whose own account is not a lawyer's
 * (an individual-type finance manager or office admin): the firm members'
 * statements only, a short note, and a role message instead of a server fault.
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/firm/firmFeesView.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OWN_FEE_STATEMENT_TYPES,
  firmFeesShowsOwnStatements,
  FIRM_FEES_MEMBER_NOTE_AR,
  FIRM_STATEMENTS_ROLE_AR,
} from "./firmFeesView.ts";
import { FIRM_FEE_STATEMENT_ROLES } from "../finance/firmFeeStatements.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the issuer's own statements page is for the account types its API admits", () => {
  // /api/v1/lawyer/finance: assertRole(["lawyer", "firm"]); assertRole always admits platform staff
  const api = read("../../app/api/v1/lawyer/finance/route.ts");
  assert.match(api, /assertRole\(\["lawyer", "firm"\]\)/);
  assert.deepEqual([...OWN_FEE_STATEMENT_TYPES].sort(), ["admin", "firm", "lawyer"]);
  for (const t of ["lawyer", "firm", "admin"]) assert.equal(firmFeesShowsOwnStatements(t), true, t);
  for (const t of ["individual", "corporate", "provider", null, undefined]) assert.equal(firmFeesShowsOwnStatements(t), false, String(t));
});

test("the role message names the readers canReadFirmStatements admits", () => {
  assert.deepEqual([...FIRM_FEE_STATEMENT_ROLES].sort(), ["finance_manager", "managing_partner"]);
  assert.match(FIRM_STATEMENTS_ROLE_AR, /صاحب المكتب والشريك المدير والمدير المالي/);
});

test("the note and the role message are short Arabic sentences", () => {
  for (const s of [FIRM_FEES_MEMBER_NOTE_AR, FIRM_STATEMENTS_ROLE_AR]) {
    assert.match(s, /^[؀-ۿ]/);
    assert.ok(s.length < 160, s);
  }
});

test("/dashboard/firm/fees renders the lawyer page only for those account types", () => {
  const page = read("../../app/dashboard/firm/fees/page.tsx");
  assert.match(page, /import \{ firmFeesShowsOwnStatements, FIRM_FEES_MEMBER_NOTE_AR \} from "@\/lib\/firm\/firmFeesView";/);
  assert.match(page, /if \(!firmFeesShowsOwnStatements\(user\.userType\)\) \{/);
  const memberBranch = page.slice(page.indexOf("if (!firmFeesShowsOwnStatements(user.userType)) {"), page.indexOf("<FirmMemberStatements />"));
  assert.doesNotMatch(memberBranch, /<LawyerFinancePage/, "no lawyer-only API call for a non-lawyer member");
  assert.match(memberBranch, /<FirmMemberStatements showRefusal \/>/);
  assert.match(memberBranch, /\{FIRM_FEES_MEMBER_NOTE_AR\}/);
  // the lawyer / firm view keeps its order: the members' panel above the issuer's own page
  assert.ok(page.indexOf("<FirmMemberStatements />") < page.indexOf("<LawyerFinancePage />"));
});

test("the members' panel turns a 403 into the role message when asked to", () => {
  const panel = read("../../app/dashboard/firm/fees/_components/FirmMemberStatements.tsx");
  assert.match(panel, /export default function FirmMemberStatements\(\{ showRefusal = false \}: \{ showRefusal\?: boolean \} = \{\}\)/);
  assert.match(panel, /if \(res\.status === 403\) return \{ kind: showRefusal \? "forbidden" as const : "hidden" as const \};/);
  assert.match(panel, /state\.kind === "forbidden"/);
  assert.match(panel, /\{FIRM_STATEMENTS_ROLE_AR\}/);
  // 401 / 404 stay hidden
  assert.match(panel, /if \(res\.status === 404 \|\| res\.status === 401\) return \{ kind: "hidden" as const \};/);
});
