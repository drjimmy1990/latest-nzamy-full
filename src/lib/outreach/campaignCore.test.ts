/**
 * campaignCore.test.ts — the pure rules of the campaign routes: the create
 * body, our-own header links only, per-status counts, what
 * outreach_claim_next's answer means for send-next, and the refresh pick.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/campaignCore.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ALREADY_SENT_STATUSES,
  CAMPAIGN_MAX_CONTACTS,
  CONTACT_IDS_CHUNK,
  OUTREACH_DEFAULT_DAILY_LIMIT,
  chunkIds,
  conversationPullPlan,
  claimMeaning,
  countByStatus,
  isOwnMediaUrl,
  isUuid,
  outreachMediaPrefix,
  parseCampaignInput,
  partitionForCampaign,
  mayHaveGoneOut,
  pickConversations,
  readByReplyPlan,
} from "./campaignCore.ts";

const ID = "0b7c1d1e-1111-4222-8333-444455556666";
const ID2 = "1b7c1d1e-1111-4222-8333-444455556666";
const PREFIX = outreachMediaPrefix("https://auth.nezamy.sa/");
const IMG = `${PREFIX}headers/${ID}.jpg`;

test("the media prefix and our-own-upload check", () => {
  assert.equal(PREFIX, "https://auth.nezamy.sa/storage/v1/object/public/outreach-media/");
  assert.equal(outreachMediaPrefix(undefined), null);
  assert.equal(outreachMediaPrefix("auth.nezamy.sa"), null);
  assert.equal(isOwnMediaUrl(IMG, PREFIX), true);
  assert.equal(isOwnMediaUrl(`${PREFIX}headers/${ID}.png`, PREFIX), true);
  assert.equal(isOwnMediaUrl(`${PREFIX}headers/${ID}.gif`, PREFIX), false);
  assert.equal(isOwnMediaUrl(`${PREFIX}headers/../x.jpg`, PREFIX), false);
  assert.equal(isOwnMediaUrl("https://evil.example/headers/x.jpg", PREFIX), false);
  assert.equal(isOwnMediaUrl(IMG.replace("https://", "http://"), "http://auth.nezamy.sa/storage/v1/object/public/outreach-media/"), false, "https only");
  assert.equal(isOwnMediaUrl(IMG, null), false);
});

test("parseCampaignInput: a valid body, trimmed and de-duplicated", () => {
  const r = parseCampaignInput(
    {
      name: "  حملة   المؤسسين  ",
      templateName: "lawyer_founder",
      templateLanguage: "ar",
      mapping: [{ kind: "field", field: "first_last", fallback: "الزميل" }],
      headerMediaUrl: IMG,
      contactIds: [ID, ID.toUpperCase(), ID2],
      filters: { regions: ["riyadh"] },
    },
    PREFIX,
  );
  assert.ok(r.ok);
  assert.equal(r.ok && r.value.name, "حملة المؤسسين");
  assert.deepEqual(r.ok && r.value.contactIds, [ID, ID2]);
  assert.equal(r.ok && r.value.headerMediaUrl, IMG);
  const noImg = parseCampaignInput({ name: "x", templateName: "t", templateLanguage: "ar", mapping: [], headerMediaUrl: null, contactIds: [ID] }, PREFIX);
  assert.equal(noImg.ok && noImg.value.headerMediaUrl, null);
});

test("parseCampaignInput refuses what it must", () => {
  const base = { name: "x", templateName: "t", templateLanguage: "ar", mapping: [], headerMediaUrl: null, contactIds: [ID] };
  const bad = (over: Record<string, unknown>) => parseCampaignInput({ ...base, ...over }, PREFIX);
  assert.equal(parseCampaignInput(null, PREFIX).ok, false);
  assert.equal(bad({ name: "  " }).ok, false);
  assert.equal(bad({ templateName: "" }).ok, false);
  assert.equal(bad({ mapping: [{ kind: "field", field: "phone_e164", fallback: "" }] }).ok, false);
  assert.equal(bad({ mapping: "x" }).ok, false);
  assert.equal(bad({ headerMediaUrl: "https://evil.example/a.jpg" }).ok, false);
  assert.equal(bad({ contactIds: [] }).ok, false);
  assert.equal(bad({ contactIds: [ID, "not-a-uuid"] }).ok, false);
  const many = Array.from({ length: CAMPAIGN_MAX_CONTACTS + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const r = bad({ contactIds: many });
  assert.ok(!r.ok && r.error.includes(String(CAMPAIGN_MAX_CONTACTS)));
});

test("countByStatus fills every status", () => {
  assert.deepEqual(countByStatus([{ status: "sent" }, { status: "sent" }, { status: "failed" }, { status: "weird" }]), {
    queued: 0,
    sending: 0,
    sent: 2,
    delivered: 0,
    read: 0,
    failed: 1,
    skipped: 0,
  });
  assert.equal(isUuid(ID), true);
  assert.equal(isUuid("x"), false);
});

test("claimMeaning: each answer of outreach_claim_next", () => {
  assert.deepEqual(claimMeaning({ wait_ms: 1234.2 }), { kind: "reply", body: { waitMs: 1235 } });
  assert.deepEqual(claimMeaning({ daily_limit: true, sent_24h: 250, limit: 250 }), { kind: "reply", body: { dailyLimit: true, sent24h: 250, limit: 250 } });
  assert.deepEqual(claimMeaning({ done: true }), { kind: "reply", body: { done: true } });
  assert.deepEqual(claimMeaning({ stopped: "paused" }), { kind: "reply", body: { stopped: "paused" } });
  const send = claimMeaning({
    message: { id: ID, contact_id: ID2, phone_e164: "+966512345678", template_name: "lawyer_founder", params: ["محمد العتيبي"] },
    campaign: { template_language: "ar", header_media_url: IMG },
  });
  assert.deepEqual(send, {
    kind: "send",
    message: { id: ID, contact_id: ID2, phone_e164: "+966512345678", template_name: "lawyer_founder", params: ["محمد العتيبي"] },
    templateLanguage: "ar",
    headerMediaUrl: IMG,
  });
  // The exact object outreach_claim_next builds (20261230_10: message carries attempts, campaign its id).
  const fromSql = claimMeaning({
    message: { id: ID, contact_id: ID2, phone_e164: "+966512345678", template_name: "lawyer_founder", params: ["محمد العتيبي"], attempts: 1 },
    campaign: { id: ID2, template_language: "ar", header_media_url: null },
  });
  assert.equal(fromSql.kind, "send");
  assert.deepEqual(fromSql.kind === "send" && fromSql.message.params, ["محمد العتيبي"]);
  assert.equal(fromSql.kind === "send" && fromSql.headerMediaUrl, null);
  const noImg = claimMeaning({ message: { id: ID, phone_e164: "+966512345678", template_name: "t", params: [] }, campaign: { template_language: "en", header_media_url: null } });
  assert.equal(noImg.kind === "send" && noImg.headerMediaUrl, null);
  assert.deepEqual(claimMeaning(null), { kind: "bad" });
  assert.deepEqual(claimMeaning({ message: { id: "x" }, campaign: {} }), { kind: "bad" });
  assert.deepEqual(claimMeaning({}), { kind: "bad" });
});

test("pickConversations: distinct, at most five, shuffled by the injected random", () => {
  const rows = ["a", "b", "a", "c", "d", "e", "f", "g", null, ""].map((zernio_conversation_id) => ({ zernio_conversation_id }));
  const first = pickConversations(rows, 5, () => 0.999);
  assert.equal(first.length, 5);
  assert.equal(new Set(first).size, 5);
  assert.deepEqual(pickConversations(rows, 5, () => 0.999), ["a", "b", "c", "d", "e"], "random → 1 keeps the order");
  assert.notDeepEqual(pickConversations(rows, 5, () => 0), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(pickConversations([], 5), []);
});


// ─── review M1 / C3 / I2 / builder C's gap ──────────────────────────────────

function campaignsRoute(): string {
  const src = readFileSync(new URL("../../app/api/v1/admin/outreach/campaigns/route.ts", import.meta.url), "utf8");
  return src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
}
function routeHandler(method: string): string {
  const code = campaignsRoute();
  const start = code.indexOf(`export async function ${method}(`);
  assert.ok(start > -1, method);
  const next = code.indexOf("\nexport ", start + 1);
  return code.slice(start, next === -1 ? code.length : next);
}

test("chunkIds (review M1): 150 ids per .in() — 500 uuids in one URL can pass a proxy's limit", () => {
  assert.equal(CONTACT_IDS_CHUNK, 150);
  const ids = Array.from({ length: 500 }, (_, i) => `id${i}`);
  const parts = chunkIds(ids);
  assert.deepEqual(parts.map((p) => p.length), [150, 150, 150, 50]);
  assert.deepEqual(parts.flat(), ids, "every id once, in order");
  assert.deepEqual(chunkIds([]), []);
  assert.deepEqual(chunkIds(["a", "b", "c"], 2), [["a", "b"], ["c"]]);
});

test("partitionForCampaign (review C3): opted-out and already-sent contacts are dropped and counted apart", () => {
  const rows = [
    { id: "a", opted_out_at: null, templates_sent: [] },
    { id: "b", opted_out_at: "2026-12-01T00:00:00Z", templates_sent: ["promo"] },
    { id: "c", opted_out_at: null, templates_sent: ["promo", "other"] },
    { id: "d", opted_out_at: null, templates_sent: ["other"] },
    { id: "e", opted_out_at: null, templates_sent: null },
  ];
  const r = partitionForCampaign(rows, "promo", new Set(["d"]));
  assert.deepEqual(r.eligible.map((c) => c.id), ["a", "e"]);
  assert.equal(r.optedOut, 1, "an opted-out contact counts as opted out, whatever it was sent");
  assert.equal(r.alreadySent, 2, "c (templates_sent) and d (a sending/sent/delivered/read message)");
  assert.deepEqual(partitionForCampaign(rows, "other", new Set()).eligible.map((c) => c.id), ["a", "e"]);
  assert.deepEqual([...ALREADY_SENT_STATUSES], ["sending", "sent", "delivered", "read"], "the claim function's rule");
});

test("campaigns POST (review M1 / C3): contacts and their past messages read 150 ids at a time; already-sent dropped and reported", () => {
  const body = routeHandler("POST");
  assert.ok(/for \(const part of chunkIds\(input\.contactIds\)\)[\s\S]{0,400}\.from\("outreach_contacts"\)[\s\S]{0,200}\.in\("id", part\)/.test(body), "contacts read by chunk");
  assert.equal(body.includes('.in("id", input.contactIds)'), false, "no single 500-id .in()");
  assert.ok(body.includes("templates_sent"), "the contact read carries templates_sent");
  assert.ok(
    /\.from\("outreach_messages"\)[\s\S]{0,300}\.in\("contact_id", part\)[\s\S]{0,200}\.eq\("template_name", template\.name\)/.test(body),
    "past messages of this template, by chunk",
  );
  assert.ok(
    body.includes("if (mayHaveGoneOut(m.status, m.error)) messaged.add(m.contact_id);"),
    "review M3: the claim's rule, unknown-outcome failures included",
  );
  assert.ok(body.includes("partitionForCampaign(contacts, template.name, messaged)"));
  assert.ok(/skipped = \{ optedOut\b[^}]*\balreadySent\b[^}]*\bmissing: /.test(body), "skipped.alreadySent beside skipped.optedOut");
  assert.ok(body.includes("skipped_already_sent: skipped.alreadySent"), "the audit row counts it too");
});

test("campaigns GET (builder C's gap): sent24h by the claim function's rule, and the daily limit", () => {
  const body = routeHandler("GET");
  assert.ok(body.includes('.rpc("outreach_sent_24h")'), "the same SQL rule as outreach_claim_next");
  assert.ok(body.includes('.from("outreach_settings")') && body.includes('.select("daily_limit")'));
  assert.ok(/\{ campaigns: [^\n]*, sent24h, dailyLimit \}/.test(body), "both in the answer");
  assert.ok(body.includes("OUTREACH_DEFAULT_DAILY_LIMIT"), "the migration's default when the row is missing");
  assert.equal(OUTREACH_DEFAULT_DAILY_LIMIT, 200, "review I2: the seed's 200");
});

test("mayHaveGoneOut (review M3): an unknown-outcome failure counts as possibly delivered; a definite failure does not", () => {
  for (const st of ["sending", "sent", "delivered", "read"]) assert.equal(mayHaveGoneOut(st, null), true, st);
  assert.equal(mayHaveGoneOut("failed", "timeout_unknown"), true);
  assert.equal(mayHaveGoneOut("failed", "interrupted"), true);
  assert.equal(mayHaveGoneOut("failed", "network_unknown"), true);
  assert.equal(mayHaveGoneOut("failed", "network_unknown: ECONNRESET"), true);
  assert.equal(mayHaveGoneOut("failed", null), false);
  assert.equal(mayHaveGoneOut("failed", "Zernio 400: template paused"), false);
  assert.equal(mayHaveGoneOut("queued", null), false);
  assert.equal(mayHaveGoneOut("skipped", "already_sent"), false);
});

test("conversationPullPlan: this conversation's wanted ids and the earliest send, a minute early", () => {
  const rows = [
    { zernio_message_id: "w1", zernio_conversation_id: "c1", sent_at: "2026-12-07T13:20:00Z" },
    { zernio_message_id: "w2", zernio_conversation_id: "c1", sent_at: "2026-12-07T13:10:00Z" },
    { zernio_message_id: "w3", zernio_conversation_id: "c2", sent_at: "2026-12-07T09:00:00Z" },
    { zernio_message_id: "w4", zernio_conversation_id: "c1", sent_at: null },
  ];
  assert.deepEqual(conversationPullPlan(rows, "c1"), { wantIds: ["w1", "w2", "w4"], since: "2026-12-07T13:09:00.000Z" });
  assert.deepEqual(conversationPullPlan(rows, "none"), { wantIds: [], since: null });
  assert.deepEqual(conversationPullPlan([{ zernio_message_id: "w", zernio_conversation_id: "c", sent_at: "junk" }], "c"), { wantIds: ["w"], since: null });
});

// ─── note 2 (owner 2026-12-08): «قُرئت» from the replies, after the fact ───────

test("readByReplyPlan: a reply at or after a message's send marks it read at the FIRST such reply", () => {
  const messages = [
    // contact a: two campaigns; replies at 15:13 and 08:48 next day
    { zernio_message_id: "w1", contact_id: "a", status: "sent", sent_at: "2026-12-07T15:07:44Z" },
    { zernio_message_id: "w2", contact_id: "a", status: "delivered", sent_at: "2026-12-07T18:58:32Z" },
    // a reply exactly at the send time counts (>=)
    { zernio_message_id: "w3", contact_id: "b", status: "sent", sent_at: "2026-12-07T10:00:00Z" },
    // contact c replied only BEFORE the send: not read
    { zernio_message_id: "w4", contact_id: "c", status: "sent", sent_at: "2026-12-07T12:00:00Z" },
    // already read / failed / queued / no wamid / no send time: never touched (never un-read)
    { zernio_message_id: "w5", contact_id: "a", status: "read", sent_at: "2026-12-07T09:00:00Z" },
    { zernio_message_id: "w6", contact_id: "a", status: "failed", sent_at: "2026-12-07T09:00:00Z" },
    { zernio_message_id: "w7", contact_id: "a", status: "queued", sent_at: null },
    { zernio_message_id: null, contact_id: "a", status: "sent", sent_at: "2026-12-07T09:00:00Z" },
    { zernio_message_id: "w8", contact_id: "a", status: "sent", sent_at: null },
    // contact d: no reply at all
    { zernio_message_id: "w9", contact_id: "d", status: "delivered", sent_at: "2026-12-07T09:00:00Z" },
  ];
  const replies = [
    { contact_id: "a", received_at: "2026-12-08T08:48:47.067Z" },
    { contact_id: "a", received_at: "2026-12-07T15:13:56.594Z" },
    { contact_id: "a", received_at: "2026-12-07T19:49:09Z" },
    { contact_id: "b", received_at: "2026-12-07T10:00:00Z" },
    { contact_id: "c", received_at: "2026-12-07T11:59:59Z" },
    { contact_id: null, received_at: "2026-12-07T23:00:00Z" },
    { contact_id: "a", received_at: "junk" },
  ];
  assert.deepEqual(readByReplyPlan(messages, replies), [
    { wamid: "w1", at: "2026-12-07T15:13:56.594Z" },
    { wamid: "w2", at: "2026-12-07T19:49:09.000Z" },
    { wamid: "w3", at: "2026-12-07T10:00:00.000Z" },
  ]);
  assert.deepEqual(readByReplyPlan([], replies), []);
  assert.deepEqual(readByReplyPlan(messages, []), []);
});

function refreshRoute(): string {
  const src = readFileSync(new URL("../../app/api/v1/admin/outreach/campaigns/[id]/refresh-status/route.ts", import.meta.url), "utf8");
  return src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
}

test("refresh-status (note 2): read-by-reply first — before the Zernio check, without a conversation id, replies read 150 contacts at a time, monotonic apply", () => {
  const code = refreshRoute();
  const rbr = code.indexOf("readByReplyPlan(");
  assert.ok(rbr > -1, "the pure rule is used");
  assert.ok(rbr < code.indexOf("readZernioConfig(process.env).ready"), "runs even when Zernio is down or unset");
  assert.ok(/for \(const part of chunkIds\(contactIds\)\)[\s\S]{0,300}\.from\("outreach_replies"\)[\s\S]{0,200}\.in\("contact_id", part\)/.test(code), "replies by chunk (review M1)");
  assert.ok(/p_status: "read"/.test(code), "applied through outreach_apply_status (never backwards, read_at kept once set)");
  assert.ok(/readByReply/.test(code.slice(code.lastIndexOf("NextResponse.json({ checked"))), "the answer carries readByReply");
});
