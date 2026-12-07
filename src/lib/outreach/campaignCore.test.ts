/**
 * campaignCore.test.ts — the pure rules of the campaign routes: the create
 * body, our-own header links only, per-status counts, what
 * outreach_claim_next's answer means for send-next, and the refresh pick.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/campaignCore.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CAMPAIGN_MAX_CONTACTS,
  claimMeaning,
  countByStatus,
  isOwnMediaUrl,
  isUuid,
  outreachMediaPrefix,
  parseCampaignInput,
  pickConversations,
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
