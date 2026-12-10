import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createRoomError, parseCreateRoomBody, requestTitleOf, roomRequestIds, titlesById, withRelatedId } from "./_createRoom.ts";

const A = "11111111-0000-0000-0000-00000000000a";
const C = "22222222-0000-0000-0000-00000000000c";

test("the client's own body (type + related_id) is accepted", () => {
  const r = parseCreateRoomBody({ participant_ids: [C, A], type: "direct", related_id: "req-1", name: "استشارة req-1" });
  assert.deepEqual(r, { ok: true, value: { requestId: "req-1", participantIds: [C, A], name: "استشارة req-1", roomType: "direct" } });
});

test("the older spelling (room_type + request_id) is accepted too, and type defaults to direct", () => {
  const r = parseCreateRoomBody({ participant_ids: [A], room_type: "group", request_id: " req-2 " });
  assert.ok(r.ok);
  assert.equal(r.value.roomType, "group");
  assert.equal(r.value.requestId, "req-2");
  const d = parseCreateRoomBody({ participant_ids: [A], related_id: "req-3" });
  assert.ok(d.ok && d.value.roomType === "direct");
});

test("a room needs a service request", () => {
  for (const body of [{ participant_ids: [A] }, { participant_ids: [A], related_id: "" }, { participant_ids: [A], related_id: 7 }]) {
    const r = parseCreateRoomBody(body);
    assert.equal(r.ok, false, JSON.stringify(body));
  }
});

test("platform room types, bad ids and oversized lists are refused", () => {
  assert.equal(parseCreateRoomBody({ participant_ids: [A], related_id: "r", type: "case" }).ok, false);
  assert.equal(parseCreateRoomBody({ participant_ids: [A], related_id: "r", room_type: "support" }).ok, false);
  assert.equal(parseCreateRoomBody({ participant_ids: ["not-a-uuid"], related_id: "r" }).ok, false);
  assert.equal(parseCreateRoomBody({ participant_ids: [], related_id: "r" }).ok, false);
  assert.equal(parseCreateRoomBody({ participant_ids: Array(21).fill(A), related_id: "r" }).ok, false);
  assert.equal(parseCreateRoomBody(null).ok, false);
  assert.equal(parseCreateRoomBody([A]).ok, false);
});

test("duplicate ids collapse; the name is trimmed and capped", () => {
  const r = parseCreateRoomBody({ participant_ids: [A, A.toUpperCase()], related_id: "r", name: `  ${"م".repeat(300)}  ` });
  assert.ok(r.ok);
  assert.deepEqual(r.value.participantIds, [A]);
  assert.equal(r.value.name.length, 200);
});

test("create_chat_room errors map to 403 / 400 / 500 in Arabic", () => {
  assert.equal(createRoomError("42501").status, 403);
  assert.equal(createRoomError("22023").status, 400);
  assert.equal(createRoomError("PGRST202").status, 500);
  assert.equal(createRoomError(undefined).status, 500);
  for (const c of ["42501", "22023", undefined]) assert.match(createRoomError(c).error, /[؀-ۿ]/);
});

test("related_id comes from request_id, then case_id", () => {
  assert.equal(withRelatedId({ id: "x", request_id: "req-1", case_id: "case-1" }).related_id, "req-1");
  assert.equal(withRelatedId({ id: "x", request_id: null, case_id: "case-1" }).related_id, "case-1");
  assert.equal(withRelatedId({ id: "x", request_id: null, case_id: null }).related_id, null);
});

test("the route creates rooms only through create_chat_room and returns related_id", () => {
  const src = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
  assert.match(src, /\.rpc\("create_chat_room", \{/);
  assert.doesNotMatch(src, /\.from\("chat_rooms"\)\s*\.insert\(/);
  assert.doesNotMatch(src, /\.from\("chat_participants"\)\s*\.insert\(/);
  assert.match(src, /roomsWithLastMessage = await Promise\.all\(/);
  // A-53 (profile audit 2026-12-10): pin updated on purpose — each listed room
  // now also carries its request's title (`request_title`, null when unknown).
  assert.match(src, /return \{ \.\.\.withRelatedId\(room\), request_title: requestTitleOf\(room, titles\), last_message: lastMessage \};/);
  assert.match(src, /NextResponse\.json\(\{ data: withRelatedId\(room\) \}, \{ status: 201 \}\)/);
});

// ── A-53: a room is named after its request ──

test("A-53: the request ids to read — each room's request_id once, case-only rooms left out", () => {
  assert.deepEqual(
    roomRequestIds([
      { request_id: "req-1", case_id: null },
      { request_id: "req-1", case_id: "case-9" },
      { request_id: null, case_id: "case-2" },
      { request_id: "  ", case_id: null },
      { request_id: "req-2" },
    ]),
    ["req-1", "req-2"],
  );
  assert.deepEqual(roomRequestIds([]), []);
});

test("A-53: titles by id — only non-empty titles, trimmed", () => {
  const titles = titlesById([
    { id: "req-1", title: "  دعوى عمالية " },
    { id: "req-2", title: "" },
    { id: "req-3", title: null },
    { id: 4, title: "x" },
  ]);
  assert.deepEqual([...titles.entries()], [["req-1", "دعوى عمالية"]]);
});

test("A-53: a room's title — its request's, else null (the page keeps «محادثة طلب»)", () => {
  const titles = new Map([["req-1", "دعوى عمالية"]]);
  assert.equal(requestTitleOf({ request_id: "req-1" }, titles), "دعوى عمالية");
  assert.equal(requestTitleOf({ request_id: "req-2" }, titles), null);
  assert.equal(requestTitleOf({ request_id: null, case_id: "case-1" }, titles), null);
  assert.equal(requestTitleOf({ request_id: "req-1" }, null), null);
});

test("A-53: the route reads every title in one .in() with the caller's own client; a failure is logged, not fatal", () => {
  const src = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
  const get = src.slice(src.indexOf("export async function GET"), src.indexOf("export async function POST"));
  assert.match(get, /const requestIds = roomRequestIds\(rooms \?\? \[\]\)\.slice\(0, ROOM_TITLE_READ_MAX\);/);
  assert.equal((get.match(/\.from\("service_requests"\)/g) ?? []).length, 1);
  assert.match(get, /\.from\("service_requests"\)\s*\.select\("id, title"\)\s*\.in\("id", requestIds\)/);
  assert.match(get, /if \(titleError\) \{\s*console\.error\(/);
  assert.doesNotMatch(get, /createServiceClient/);
});
