/**
 * founderNotes.test.ts — owner v10 (19 Dec 2026), A 2.16 + 2.27 / R30 Q7:
 * «قناة ملاحظات المؤسسين» for the client and the company founder. The founder
 * writes a note and reads his own with the team's replies; the team replies
 * from the admin console; the seat and the limits are decided on the server.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/membership/founderNotes.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FOUNDER_NOTE_MAX, FOUNDER_NOTE_MIN, FOUNDER_NOTE_REPLY_MAX, FOUNDER_NOTE_REPLY_MIN, FOUNDER_NOTES_ADMIN_PATH, FOUNDER_NOTES_LINE_AR, FOUNDER_NOTES_PATH,
  founderNoteAddAnswer, founderNoteDto, founderNoteReplyAnswer, parseFounderNote, parseFounderNoteReply,
} from "./founderNotes.ts";
import { FOUNDER_PLAN_CARDS } from "../pricing/founderPlanCards.ts";
import { FOUNDER_PLAN_CAMPAIGN_IDS } from "./founderCampaigns.ts";
import { isPrivatePath } from "../publicSeo/privatePages.ts";
import { ADMIN_PAGE_ACTION } from "../auth/adminNavAccess.ts";
import { isAnalyticsRoute, isClarityRoute } from "../analytics/analytics.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const sql = read("supabase/migrations/20270122_31_founder_notes.sql");

test("the text: plain, trimmed, between the two lengths, and nothing else in the body", () => {
  assert.deepEqual(parseFounderNote({ body: "  سطر أول\r\nسطر ثانٍ \u0000\u0007 " }), { ok: true, body: "سطر أول\nسطر ثانٍ" });
  for (const bad of [null, [], {}, { body: 5 }, { body: "   " }, { body: "قصر" }, { body: "أ".repeat(FOUNDER_NOTE_MAX + 1) }, { body: "ملاحظة سليمة", user_id: "x" }]) {
    assert.equal(parseFounderNote(bad).ok, false, JSON.stringify(bad)?.slice(0, 40));
  }
  assert.equal(parseFounderNote({ body: "أ".repeat(FOUNDER_NOTE_MAX) }).ok, true);
  assert.equal(parseFounderNoteReply({ body: "تم" }).ok, true);
  assert.equal(parseFounderNoteReply({ body: "أ".repeat(FOUNDER_NOTE_REPLY_MAX + 1) }).ok, false);
});

test("the lengths are the database's own", () => {
  assert.match(sql, new RegExp(`length\\(v_body\\) not between ${FOUNDER_NOTE_MIN} and ${FOUNDER_NOTE_MAX}\\b`));
  assert.match(sql, new RegExp(`length\\(v_body\\) not between ${FOUNDER_NOTE_REPLY_MIN} and ${FOUNDER_NOTE_REPLY_MAX}\\b`));
});

test("what the database answered → what the founder reads", () => {
  assert.equal(founderNoteAddAnswer({ result: "added" }).status, 201);
  assert.equal(founderNoteAddAnswer({ result: "not_founder" }).status, 403);
  const limit = founderNoteAddAnswer({ result: "daily_limit", limit: 10 });
  assert.equal(limit.status, 429);
  assert.match(limit.error ?? "", /١٠/);
  for (const odd of [null, "added", {}, { result: "whatever" }]) assert.equal(founderNoteAddAnswer(odd).status, 500);
  assert.equal(founderNoteReplyAnswer({ result: "added" }).status, 201);
  assert.equal(founderNoteReplyAnswer({ result: "not_found" }).status, 404);
  assert.equal(founderNoteReplyAnswer({ result: "reply_limit" }).status, 409);
  assert.equal(founderNoteReplyAnswer(undefined).status, 500);
});

test("a note for the screen: its replies oldest first, and nothing that says who in the team replied", () => {
  const dto = founderNoteDto({
    id: "n1", campaign_id: "client-founder-2026", body: "ملاحظة", created_at: "2026-12-20T08:00:00Z",
    founder_note_replies: [
      { id: "r2", body: "الثاني", created_at: "2026-12-20T10:00:00Z", ...{ staff_id: "secret" } },
      { id: "r1", body: "الأول", created_at: "2026-12-20T09:00:00Z" },
    ],
  });
  assert.deepEqual(dto.replies, [{ id: "r1", body: "الأول", at: "2026-12-20T09:00:00Z" }, { id: "r2", body: "الثاني", at: "2026-12-20T10:00:00Z" }]);
  assert.deepEqual(founderNoteDto({ id: "n", campaign_id: "x", body: "b", created_at: "c", founder_note_replies: null }).replies, []);
});

test("the founder's route: read under his own session, written by the function with the session's id only", () => {
  const route = read("src/app/api/v1/membership/founder/notes/route.ts");
  assert.match(route, /requireApiUser\(supabase/, "a frozen or suspended account is refused");
  assert.match(route, /supabase\s*\.from\("founder_notes"\)/, "read with the session client, under RLS");
  assert.doesNotMatch(route, /service\s*\.from\(/, "the server key reads no note here");
  assert.match(route, /rpc\("founder_note_add", \{ p_user: user\.id, p_body: input\.body \}\)/);
  assert.doesNotMatch(route, /\.insert\(/);
});

test("the team's route: tickets.manage, the function, the audit without the text, and the founder is told", () => {
  const list = read("src/app/api/v1/admin/founder-notes/route.ts");
  assert.match(list, /requireStaff\("read", \{ view: "tickets\.manage" \}\)/);
  const reply = read("src/app/api/v1/admin/founder-notes/[id]/reply/route.ts");
  assert.match(reply, /requireStaff\("tickets\.manage"\)/);
  assert.match(reply, /rpc\("founder_note_reply"/);
  assert.match(reply, /after: \{ reply_length: input\.body\.length \}/);
  assert.match(reply, /href: FOUNDER_NOTES_PATH/);
  assert.equal(ADMIN_PAGE_ACTION[FOUNDER_NOTES_ADMIN_PATH], "tickets.manage");
  assert.match(read("src/constants/adminNavItems.ts"), /href: "\/dashboard\/admin\/founder-notes", label: "ملاحظات المؤسسين"/);
});

test("the founder's page: signed in only, never indexed, reached from his badge and promised on both cards", () => {
  assert.equal(isPrivatePath(FOUNDER_NOTES_PATH), true);
  // a private page of notes: no analytics and no screen recording (both cover /founder and everything under it)
  assert.equal(isAnalyticsRoute(FOUNDER_NOTES_PATH), false);
  assert.equal(isClarityRoute(FOUNDER_NOTES_PATH), false);
  assert.match(read("src/proxy.ts"), /^ {2}"\/founder-notes",$/m);
  assert.match(read("src/components/membership/FounderStatusBadge.tsx"), /href=\{FOUNDER_NOTES_PATH\}/);
  for (const id of FOUNDER_PLAN_CAMPAIGN_IDS) assert.ok(FOUNDER_PLAN_CARDS[id].benefitsAr.includes(FOUNDER_NOTES_LINE_AR), id);
  const panel = read("src/app/founder-notes/FounderNotesPanel.tsx");
  for (const state of [/role="alert"/, /role="status"/, /لم تكتب ملاحظة بعد/, /maxLength=\{FOUNDER_NOTE_MAX\}/, /htmlFor="founder-note"/]) assert.match(panel, state);
  assert.doesNotMatch(panel, /dangerouslySetInnerHTML|type="file"/, "plain text, no files in this version");
});
