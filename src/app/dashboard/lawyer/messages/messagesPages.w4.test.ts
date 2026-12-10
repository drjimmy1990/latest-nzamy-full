/**
 * Profile audit 2026-12-10, Wave 4 — the lawyer's and the client's messages pages.
 *   A-53  a room is named after its request: the room list carries
 *         `request_title`; an unknown title keeps «محادثة طلب».
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("A-53: the lawyer's rooms are named from the room list's request_title, not his latest 100 requests", () => {
  const page = read("app/dashboard/lawyer/messages/page.tsx");
  assert.match(page, /const roomTitle = \(room: ChatRoom\) => room\.request_title\?\.trim\(\) \|\| "محادثة طلب";/);
  assert.doesNotMatch(page, /\/api\/v1\/service-requests/);
  assert.doesNotMatch(page, /setRoomTitles/);
});

test("A-53: the client's thread shows its request's title when known", () => {
  const page = read("app/dashboard/client/messages/page.tsx");
  assert.match(page, /caseTitle: room\.request_title\?\.trim\(\) \|\| room\.name \|\| "",/);
});

test("A-53: ChatRoom carries request_title; mapRoom still maps body to content", () => {
  const svc = read("lib/services/chatService.ts");
  assert.match(svc, /request_title\?: string \| null;/);
  assert.match(svc, /content: room\.last_message\.body,/);
});
