/**
 * entityAnswerLevel.test.ts — OWN16-23 (owner v9, 16 Dec 2026; release 30): the words
 * and the wiring of an entity's verified professional level. The decision itself is
 * practicalPolicyV9.test.ts and supabase/tests/rls/r30_entity_full_answers.test.sql.
 * RUN: node --test src/lib/ai/entityAnswerLevel.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ENTITY_LEVEL_ANSWER, ENTITY_LEVEL_DONE_AR, ENTITY_LEVEL_OWNER_NOTICE_AR, VERIFIABLE_ENTITY_TYPES, entityLevelNotice, parseEntityLevelBody } from "./entityAnswerLevel.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

test("the entity's page says verified, or how to ask; nothing where the mark does not apply or is not in use", () => {
  for (const type of VERIFIABLE_ENTITY_TYPES) {
    const on = entityLevelNotice(type, true);
    assert.equal(on?.state, "verified");
    assert.equal(on && "href" in on && on.href !== undefined, false, "nothing left to ask for");
    const off = entityLevelNotice(type, false);
    assert.equal(off?.state, "practical");
    assert.equal(off?.href, "/contact");
    assert.equal(entityLevelNotice(type, "unreadable")?.state, "unreadable", "a failed read never says «not verified»");
    assert.equal(entityLevelNotice(type, null), null);
  }
  for (const type of ["individual", "lawyer", "firm", "micro", "provider", "admin", null, undefined]) {
    assert.equal(entityLevelNotice(type, false), null, String(type));
    assert.equal(entityLevelNotice(type, true), null, String(type));
  }
  assert.match(entityLevelNotice("corporate", true)!.body, /إدارة قانونية داخلية» يلغي هذا المستوى/);
  assert.ok(read("src/app/settings/components/tabs/_entitySettingsFields.ts").includes('label: "لدى الشركة إدارة قانونية داخلية"'), "the option the text names");
  assert.doesNotMatch(entityLevelNotice("ngo", true)!.body, /إيقاف خيار/);
});

test("the texts are Arabic, name no internal word and promise no insurance", () => {
  const texts = [
    ...VERIFIABLE_ENTITY_TYPES.flatMap((t) => [true, false, "unreadable" as const].map((e) => entityLevelNotice(t, e)!)).flatMap((n) => [n.title, n.body, n.hrefLabel ?? ""]),
    ...Object.values(ENTITY_LEVEL_ANSWER).map((a) => a.error), ...Object.values(ENTITY_LEVEL_DONE_AR),
    ...Object.values(ENTITY_LEVEL_OWNER_NOTICE_AR).flatMap((n) => [n.title, n.body]),
  ];
  for (const t of texts) assert.doesNotMatch(t, /[a-z]|تأمين|تغطية|تعويض/i, t);
});

test("the switch takes a clear on or off and a written reason", () => {
  const reason = "اطلعنا على قرار تشكيل الإدارة القانونية";
  assert.deepEqual(parseEntityLevelBody({ on: true, reason: `  ${reason} ` }), { on: true, reason });
  for (const bad of [null, [], {}, { on: true }, { reason }, { on: "true", reason }, { on: 1, reason }, { on: true, reason: "قصير" }, { on: true, reason: "   ق      " }, { on: false, reason: "ط".repeat(301) }]) {
    assert.equal(parseEntityLevelBody(bad), null, JSON.stringify(bad));
  }
});

test("every refusal of the database function has an Arabic answer", () => {
  const sql = read("supabase/migrations/20270119_55_entity_full_answers.sql");
  const body = sql.slice(sql.indexOf("create or replace function public.entity_full_answers_set"), sql.indexOf("revoke all on function public.entity_full_answers_of"));
  const answers = new Set([...body.matchAll(/return '([a-z_]+)'/g)].map((m) => m[1]));
  assert.ok(answers.size >= 5);
  for (const a of answers) if (a !== "ok" && a !== "unchanged") assert.ok(ENTITY_LEVEL_ANSWER[a], a);
});

test("the mark is the team's: one route writes it, behind the verification permission; the entity's routes never name it", () => {
  const route = read("src/app/api/v1/admin/users/[id]/full-answers/route.ts");
  assert.equal((route.match(/await requireStaff\("verifications\.decide"\)/g) ?? []).length, 2, "the read and the change");
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf("requireStaff(") < post.indexOf("createServiceClient()"));
  assert.ok(post.includes("p_actor: gate.userId"));
  // in the whole app, the switch is called from that route alone and no file writes the column
  // itself (the guard trigger stops sessions; a write with the server's key would pass it)
  const files = readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  assert.ok(files.length > 1000, `only ${files.length} files read`);
  const naming = (word: string) => files.map((f) => `src/${f.replaceAll("\\", "/")}`).filter((f) => read(f).includes(word)).sort();
  assert.deepEqual(naming('rpc("entity_full_answers_set"'), ["src/app/api/v1/admin/users/[id]/full-answers/route.ts"]);
  // release 32: the companies screens read it (companyStandingsServer.ts); the other file names it in a comment only
  const reader = "src/lib/admin/companyStandingsServer.ts";
  assert.deepEqual(naming("full_answers_verified_at"), [reader, "src/lib/ai/answerPresentation.ts"]);
  assert.doesNotMatch(read(reader), /\.(insert|update|upsert|delete|rpc)\(/, "a reader only");
  // a company's own save goes through named fields
  const fields = read("src/lib/services/profileEntityFields.ts");
  assert.doesNotMatch(fields.slice(fields.indexOf("export function validateBusinessProfilePatch")), /\.\.\.value|patch\[/);
});

test("the caller asks for his own level only, and the screens use it for words alone", () => {
  const me = read("src/app/api/v1/me/answer-level/route.ts");
  assert.ok(me.includes("readEntityFullAnswers(auth.user.id)"));
  assert.doesNotMatch(me, /searchParams|request/);
  const tab = read("src/app/settings/components/tabs/EntitySettingsTab.tsx");
  assert.ok(tab.includes("<EntityAnswerLevelNotice key={String(saved)} userType={userType} />"), "read again after a save: the save may have withdrawn the mark");
  const admin = read("src/app/dashboard/admin/users/[id]/page.tsx");
  assert.ok(admin.includes("{canVerify && <EntityFullAnswersCard key={`level-${U.id}`} id={U.id} />}"));
  const quick = read("src/app/ai/assistant/_QuickAnswerMode.tsx");
  assert.ok(quick.includes('answerPresentationFor(user.userType) === "full" || level?.level === "full"'));
});
