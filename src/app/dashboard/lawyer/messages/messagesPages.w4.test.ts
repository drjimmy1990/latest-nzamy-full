/**
 * Profile audit 2026-12-10, Wave 4 — the lawyer's and the client's messages pages.
 *   A-53  a room is named after its request: the room list carries
 *         `request_title`; an unknown title keeps «محادثة طلب».
 *   A-42  a thread whose messages failed to load offers a retry.
 * ChatRoom and UseChatReturn are HIGH in GitNexus and stay as they were: the
 * title is read through roomRequestTitle(), the retry rides on UseChatState.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("A-53: the lawyer's rooms are named from the room list's request_title, not his latest 100 requests", () => {
  const page = read("app/dashboard/lawyer/messages/page.tsx");
  assert.match(page, /const roomTitle = \(room: ChatRoom\) => roomRequestTitle\(room\) \?\? "محادثة طلب";/);
  assert.doesNotMatch(page, /\/api\/v1\/service-requests/);
  assert.doesNotMatch(page, /setRoomTitles/);
});

test("A-53: the client's thread shows its request's title when known", () => {
  const page = read("app/dashboard/client/messages/page.tsx");
  assert.match(page, /caseTitle: roomRequestTitle\(room\) \|\| room\.name \|\| "",/);
});

test("A-53: roomRequestTitle reads the route's request_title; ChatRoom and mapRoom unchanged", () => {
  const svc = read("lib/services/chatService.ts");
  const iface = svc.slice(svc.indexOf("export interface ChatRoom {"), svc.indexOf("}", svc.indexOf("export interface ChatRoom {")));
  assert.doesNotMatch(iface, /request_title/);
  assert.match(svc, /export function roomRequestTitle\(room: ChatRoom\): string \| null \{/);
  assert.match(svc, /return typeof title === "string" && title\.trim\(\) \? title\.trim\(\) : null;/);
  // mapRoom spreads the row, so request_title reaches the page; body → content kept.
  assert.match(svc, /return \{\s*\.\.\.room,/);
  assert.match(svc, /content: room\.last_message\.body,/);
});

test("A-42: useChat re-reads the open room's messages on retryMessages()", () => {
  const hook = read("hooks/useChat.ts");
  const iface = hook.slice(hook.indexOf("export interface UseChatReturn {"), hook.indexOf("export type UseChatState"));
  assert.doesNotMatch(iface, /retryMessages/);
  assert.match(hook, /export type UseChatState = UseChatReturn & \{/);
  assert.match(hook, /export function useChat\(\): UseChatState \{/);
  assert.match(hook, /retryMessages: \(\) => void;/);
  assert.match(hook, /const \[messagesAttempt, setMessagesAttempt\] = useState\(0\);/);
  assert.match(hook, /\}, \[activeRoomId, messagesAttempt\]\);/);
  assert.match(hook, /const retryMessages = useCallback\(\(\) => setMessagesAttempt\(\(a\) => a \+ 1\), \[\]\);/);
  assert.match(hook, /\n    retryMessages,\r?\n/);
});

test("A-42: the lawyer's thread says «تعذّر تحميل الرسائل» with «إعادة المحاولة»", () => {
  const page = read("app/dashboard/lawyer/messages/page.tsx");
  const branch = page.slice(page.indexOf('chat.messagesState === "unreadable"'), page.indexOf('thread.length === 0'));
  assert.match(branch, /تعذّر تحميل الرسائل/);
  assert.match(branch, /onClick=\{chat\.retryMessages\}/);
  assert.match(branch, /إعادة المحاولة/);
});

test("A-42: the client's thread says it too, only for the open room's own failed read", () => {
  const page = read("app/dashboard/client/messages/page.tsx");
  assert.match(page, /const threadUnreadable =\s*chat\.activeRoomId === activeThread\?\.id\s*&& chat\.messagesRoomId === chat\.activeRoomId\s*&& chat\.messagesState === "unreadable";/);
  const branch = page.slice(page.indexOf("{threadUnreadable ? ("), page.indexOf("activeThread.messages.map("));
  assert.match(branch, /تعذّر تحميل الرسائل/);
  assert.match(branch, /onClick=\{chat\.retryMessages\}/);
  assert.match(branch, /إعادة المحاولة/);
});
