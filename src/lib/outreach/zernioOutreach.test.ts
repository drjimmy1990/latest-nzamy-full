/**
 * zernioOutreach.test.ts — the Zernio side of the lawyer WhatsApp campaigns:
 * template parsing (the real `lawyer_founder` template), param order, names,
 * the webhook signature, image sniffing, masking, and the fetch helpers'
 * outcome rules (ruling R3) with a fake fetch.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/zernioOutreach.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  buildParams,
  fetchConversationStatuses,
  READ_RETRY_WAITS_MS,
  STATUS_PAGE_GAP_MS,
  greetingName,
  isCampaignTemplate,
  listTemplates,
  maskPhone,
  maskPhonesInText,
  parseTemplate,
  pulledStatusOf,
  renderPreview,
  sanitizeVarSource,
  sendTemplate,
  sendMedia,
  sendText,
  sniffOutreachImage,
  verifyZernioSignature,
  WEBHOOK_REPLY_TIMEOUT_MS,
  ZERNIO_API_BASE,
} from "./zernioOutreach.ts";
import type { OutreachFetch, OutreachTemplate, VarSource } from "./zernioOutreach.ts";
import { ZERNIO_SEND_URL } from "../phoneOtp/zernioWhatsApp.ts";

// The owner's approved template, as Zernio lists it.
const LAWYER_FOUNDER = {
  id: "1234567890",
  name: "lawyer_founder",
  language: "ar",
  status: "APPROVED",
  category: "MARKETING",
  components: [
    { type: "HEADER", format: "IMAGE", example: { header_handle: ["https://scontent.whatsapp.net/v/t61.29466-34/sample.jpg"] } },
    {
      type: "BODY",
      text: "*حياك الله أ. {{1}}،*\n\nيسعدنا دعوتك إلى منصة نظامي، المنصة القانونية للمحامين المرخصين في المملكة.\nاضغط أحد الأزرار أدناه.",
      example: { body_text: [["محمد العتيبي"]] },
    },
    { type: "FOOTER", text: "إعلان • منصة نظامي nezamy.sa • للمحامين المرخصين" },
    {
      type: "BUTTONS",
      buttons: [
        { type: "QUICK_REPLY", text: "الفيديو والبروشور" },
        { type: "QUICK_REPLY", text: "تحديد موعد مكالمة" },
        { type: "QUICK_REPLY", text: "إيقاف العرض" },
      ],
    },
  ],
};

// Header text var, a repeated body var, a URL button var and a copy-code button.
const MIXED = {
  name: "offer_mixed",
  language: "ar",
  status: "APPROVED",
  category: "MARKETING",
  components: [
    { type: "HEADER", format: "TEXT", text: "عرض {{1}}", example: { header_text: ["خاص"] } },
    { type: "BODY", text: "أهلاً {{1}} من {{2}}. مرحباً مجدداً {{1}}.", example: { body_text: [["محمد", "الرياض"]] } },
    {
      type: "BUTTONS",
      buttons: [
        { type: "URL", text: "افتح العرض", url: "https://nezamy.sa/o/{{1}}", example: ["https://nezamy.sa/o/abc"] },
        { type: "QUICK_REPLY", text: "لا شكراً" },
        { type: "COPY_CODE", example: "SAVE10" },
        { type: "PHONE_NUMBER", text: "اتصل", phone_number: "+966500000000" },
      ],
    },
  ],
};

const fieldFirstLast: VarSource = { kind: "field", field: "first_last", fallback: "الزميل" };

// ─── parseTemplate ───────────────────────────────────────────────────────────

test("lawyer_founder: image header, one body variable, footer, three quick replies", () => {
  const t = parseTemplate(LAWYER_FOUNDER) as OutreachTemplate;
  assert.ok(t);
  assert.equal(t.name, "lawyer_founder");
  assert.equal(t.language, "ar");
  assert.equal(t.status, "APPROVED");
  assert.equal(t.category, "MARKETING");
  assert.deepEqual(t.header, { format: "IMAGE", varCount: 0, sampleUrl: "https://scontent.whatsapp.net/v/t61.29466-34/sample.jpg" });
  assert.equal(t.body.varCount, 1);
  assert.ok(t.body.text.startsWith("*حياك الله أ. {{1}}،*"));
  assert.equal(t.footer, "إعلان • منصة نظامي nezamy.sa • للمحامين المرخصين");
  assert.deepEqual(
    t.buttons.map((b) => [b.type, b.text, b.hasVar]),
    [
      ["QUICK_REPLY", "الفيديو والبروشور", false],
      ["QUICK_REPLY", "تحديد موعد مكالمة", false],
      ["QUICK_REPLY", "إيقاف العرض", false],
    ],
  );
  assert.equal(t.paramCount, 1);
  assert.deepEqual(t.paramSlots, [{ slot: 1, where: "body", label: "متغير النص {{1}}", example: "محمد العتيبي" }]);
  assert.equal(isCampaignTemplate(t), true);
});

test("lawyer_founder: params, preview and the «الزميل» fallback", () => {
  const t = parseTemplate(LAWYER_FOUNDER) as OutreachTemplate;
  const p = buildParams(t, [fieldFirstLast], { full_name: "المحامي محمد بن عبدالله سعد العتيبي", city: "الرياض", office_name: null });
  assert.deepEqual(p, ["محمد العتيبي"]);
  assert.ok(renderPreview(t, p as string[]).startsWith("*حياك الله أ. محمد العتيبي،*"));
  assert.deepEqual(buildParams(t, [fieldFirstLast], { full_name: null, city: null, office_name: null }), ["الزميل"]);
  assert.deepEqual(buildParams(t, [fieldFirstLast], { full_name: "  ", city: null, office_name: null }), ["الزميل"]);
});

test("URL-button and copy-code variables count; order is header → body → button", () => {
  const t = parseTemplate(MIXED) as OutreachTemplate;
  assert.ok(t);
  assert.deepEqual(t.header, { format: "TEXT", text: "عرض {{1}}", varCount: 1 });
  assert.equal(t.body.varCount, 2, "{{1}} twice is one variable");
  assert.deepEqual(
    t.buttons.map((b) => [b.type, b.hasVar]),
    [
      ["URL", true],
      ["QUICK_REPLY", false],
      ["COPY_CODE", true],
      ["PHONE_NUMBER", false],
    ],
  );
  assert.equal(t.buttons[0].url, "https://nezamy.sa/o/{{1}}");
  assert.equal(t.paramCount, 5);
  assert.deepEqual(
    t.paramSlots.map((s) => [s.slot, s.where, s.example]),
    [
      [1, "header", "خاص"],
      [2, "body", "محمد"],
      [3, "body", "الرياض"],
      [4, "button", "https://nezamy.sa/o/abc"],
      [5, "button", "SAVE10"],
    ],
  );
  const mapping: VarSource[] = [
    { kind: "text", value: "خاص" },
    { kind: "field", field: "first_name", fallback: "الزميل" },
    { kind: "field", field: "city", fallback: "مدينتك" },
    { kind: "text", value: "lawyer-2026" },
    { kind: "text", value: "SAVE10" },
  ];
  const p = buildParams(t, mapping, { full_name: "سارة خالد القحطاني", city: "جدة", office_name: null });
  assert.deepEqual(p, ["خاص", "سارة", "جدة", "lawyer-2026", "SAVE10"]);
  assert.equal(renderPreview(t, p as string[]), "أهلاً سارة من جدة. مرحباً مجدداً سارة.");
  // a URL button without a variable takes nothing
  const plain = parseTemplate({ ...MIXED, components: [MIXED.components[1], { type: "BUTTONS", buttons: [{ type: "URL", text: "الموقع", url: "https://nezamy.sa" }] }] });
  assert.equal(plain?.paramCount, 2);
  assert.equal(plain?.buttons[0].hasVar, false);
});

test("templates this page cannot send are null; lower-case component types are read", () => {
  assert.equal(parseTemplate(null), null);
  assert.equal(parseTemplate("lawyer_founder"), null);
  assert.equal(parseTemplate({ name: "x", components: [] }), null, "no body");
  assert.equal(parseTemplate({ components: LAWYER_FOUNDER.components }), null, "no name");
  const named = { name: "n", components: [{ type: "BODY", text: "أهلاً {{first_name}}" }] };
  assert.equal(parseTemplate(named), null, "NAMED parameters cannot be filled by a positional array");
  const location = { name: "l", components: [{ type: "HEADER", format: "LOCATION" }, { type: "BODY", text: "x" }] };
  assert.equal(parseTemplate(location), null);
  const lower = parseTemplate({ name: "lc", language: "ar", status: "approved", category: "marketing", components: [{ type: "body", text: "مرحبا {{1}}" }] });
  assert.equal(lower?.status, "APPROVED");
  assert.equal(lower?.paramCount, 1);
  assert.equal(lower?.header, null);
  assert.equal(lower?.footer, null);
});

test("isCampaignTemplate: approved only, and never an AUTHENTICATION (code) template", () => {
  const t = parseTemplate(LAWYER_FOUNDER) as OutreachTemplate;
  assert.equal(isCampaignTemplate({ ...t, status: "PENDING" }), false);
  assert.equal(isCampaignTemplate({ ...t, status: "REJECTED" }), false);
  assert.equal(isCampaignTemplate({ ...t, category: "AUTHENTICATION" }), false);
  assert.equal(isCampaignTemplate({ ...t, category: "UTILITY" }), true);
});

// ─── names ───────────────────────────────────────────────────────────────────

test("greetingName first_last: first word + last word; empty → '' (the caller's fallback)", () => {
  assert.equal(greetingName("محمد عبدالله سعد العتيبي", "first_last"), "محمد العتيبي");
  assert.equal(greetingName("محمد", "first_last"), "محمد");
  assert.equal(greetingName("", "first_last"), "");
  assert.equal(greetingName(null, "first_last"), "");
  assert.equal(greetingName("   ", "first_last"), "");
  assert.equal(greetingName("Mohammed Ali Alharbi", "first_last"), "Mohammed Alharbi");
});

test("greetingName keeps compound parts, drops titles, refuses organisations", () => {
  assert.equal(greetingName("عبد الرحمن خالد الشهري", "first_last"), "عبد الرحمن الشهري");
  assert.equal(greetingName("عبد الرحمن", "first_last"), "عبد الرحمن");
  assert.equal(greetingName("فهد بن سلمان آل سعود", "first_last"), "فهد آل سعود");
  assert.equal(greetingName("محمد عبد الله", "first_last"), "محمد عبد الله");
  assert.equal(greetingName("أ. نورة محمد الدوسري", "first_last"), "نورة الدوسري");
  assert.equal(greetingName("المحامية/ نورة الدوسري", "first_last"), "نورة الدوسري");
  assert.equal(greetingName("المحامي محمد (مكتب الرياض) العتيبي", "first_last"), "محمد العتيبي");
  assert.equal(greetingName("مُحَمَّد العُتَيْبِي", "first_last"), "محمد العتيبي");
  assert.equal(greetingName("شركة محمد العتيبي للمحاماة", "first_last"), "");
  assert.equal(greetingName("مكتب الدوسري للمحاماة والاستشارات", "first"), "");
  assert.equal(greetingName("عبد الرحمن خالد الشهري", "first"), "عبد الرحمن");
});

test("buildParams: cleans whitespace, caps a header value, refuses an empty variable or a wrong mapping length", () => {
  const t = parseTemplate(MIXED) as OutreachTemplate;
  const c = { full_name: "سارة", city: null, office_name: null };
  const longHeader = "أ".repeat(80);
  const ok = buildParams(
    t,
    [{ kind: "text", value: longHeader }, { kind: "text", value: " a\n\tb    c " }, { kind: "field", field: "city", fallback: "مدينتك" }, { kind: "text", value: "x" }, { kind: "text", value: "y" }],
    c,
  ) as string[];
  assert.equal(ok[0].length, 60);
  assert.equal(ok[1], "a b c");
  assert.equal(ok[2], "مدينتك");
  const empty = buildParams(t, [{ kind: "text", value: "x" }, { kind: "text", value: "   " }, { kind: "text", value: "x" }, { kind: "text", value: "x" }, { kind: "text", value: "x" }], c);
  assert.ok("error" in empty && empty.error.includes("متغير النص {{1}}"));
  const noFallback = buildParams(t, [{ kind: "text", value: "x" }, { kind: "field", field: "office_name", fallback: "" }, { kind: "text", value: "x" }, { kind: "text", value: "x" }, { kind: "text", value: "x" }], c);
  assert.ok("error" in noFallback);
  const short = buildParams(t, [{ kind: "text", value: "x" }], c);
  assert.ok("error" in short && short.error.includes("لا يطابق"));
});

test("sanitizeVarSource accepts the two kinds only", () => {
  assert.deepEqual(sanitizeVarSource({ kind: "field", field: "first_last", fallback: "الزميل" }), fieldFirstLast);
  assert.deepEqual(sanitizeVarSource({ kind: "field", field: "city" }), { kind: "field", field: "city", fallback: "" });
  assert.deepEqual(sanitizeVarSource({ kind: "text", value: "مرحبا" }), { kind: "text", value: "مرحبا" });
  assert.equal(sanitizeVarSource({ kind: "field", field: "phone_e164", fallback: "" }), null);
  assert.equal(sanitizeVarSource({ kind: "text", value: 5 }), null);
  assert.equal(sanitizeVarSource(null), null);
});

// ─── signature ───────────────────────────────────────────────────────────────

const SECRET = "whsec_test_only_0123456789";
const sign = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body, "utf8").digest("hex");

test("verifyZernioSignature: valid / tampered / wrong length / missing", () => {
  const body = '{"id":"evt_1","event":"message.received","message":{"text":"إيقاف"}}';
  const sig = sign(body);
  assert.equal(verifyZernioSignature(body, sig, SECRET), true, "valid");
  assert.equal(verifyZernioSignature(body, sig.toUpperCase(), SECRET), true, "upper-case hex");
  assert.equal(verifyZernioSignature(body, `sha256=${sig}`, SECRET), true, "sha256= prefix");
  assert.equal(verifyZernioSignature(body + " ", sig, SECRET), false, "tampered body");
  const flipped = (sig[0] === "a" ? "b" : "a") + sig.slice(1);
  assert.equal(verifyZernioSignature(body, flipped, SECRET), false, "tampered signature");
  assert.equal(verifyZernioSignature(body, sig.slice(0, 63), SECRET), false, "too short");
  assert.equal(verifyZernioSignature(body, sig + "00", SECRET), false, "too long");
  assert.equal(verifyZernioSignature(body, "z".repeat(64), SECRET), false, "not hex");
  assert.equal(verifyZernioSignature(body, null, SECRET), false, "missing header");
  assert.equal(verifyZernioSignature(body, "", SECRET), false, "empty header");
  assert.equal(verifyZernioSignature(body, sig, ""), false, "no secret");
  assert.equal(verifyZernioSignature(body, sign(body, "another"), SECRET), false, "other secret");
});

// ─── images and masking ──────────────────────────────────────────────────────

test("sniffOutreachImage: JPEG and PNG by their bytes only", () => {
  assert.deepEqual(sniffOutreachImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), { mime: "image/png", ext: "png" });
  assert.deepEqual(sniffOutreachImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])), { mime: "image/jpeg", ext: "jpg" });
  assert.equal(sniffOutreachImage(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null, "gif");
  assert.equal(sniffOutreachImage(new TextEncoder().encode("<svg xmlns=")), null, "svg");
  assert.equal(sniffOutreachImage(new Uint8Array([0xff, 0xd8])), null, "too short");
});

test("masking never leaves a whole number", () => {
  assert.equal(maskPhone("+966512345123"), "+9665•••••123");
  assert.equal(maskPhone("966512345123"), "9665•••••123");
  assert.equal(maskPhone(null), "•••");
  assert.equal(maskPhonesInText("Invalid recipient +966512345678 (code 131026)"), "Invalid recipient +9665•••••678 (code 131026)");
  assert.ok(!maskPhonesInText("رقم 0512345678 غير صالح").includes("0512345678"));
});

// ─── fetch helpers ───────────────────────────────────────────────────────────

const ENV = { ZERNIO_API_KEY: "zk_test_key", ZERNIO_WHATSAPP_ACCOUNT_ID: "acc_123" };
type Call = { url: string; init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal } };

function fakeFetch(reply: { status: number; body?: unknown } | Error | "hang"): { fetchImpl: OutreachFetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl: OutreachFetch = (url, init) => {
    calls.push({ url, init });
    if (reply === "hang") {
      return new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    }
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: async () => {
        if (reply.body === undefined) throw new SyntaxError("no body");
        return reply.body;
      },
    });
  };
  return { fetchImpl, calls };
}

function netError(code?: string): Error {
  const e = new TypeError("fetch failed");
  if (code) (e as { cause?: unknown }).cause = Object.assign(new Error(code), { code });
  return e;
}

const sendInput = (fetchImpl: OutreachFetch, extra: Partial<Parameters<typeof sendTemplate>[0]> = {}) => ({
  env: ENV,
  fetchImpl,
  idempotencyKey: "0b7c1d1e-1111-4222-8333-444455556666",
  e164: "+966512345678",
  templateName: "lawyer_founder",
  templateLanguage: "ar",
  params: ["محمد العتيبي"],
  headerMediaUrl: "https://auth.nezamy.sa/storage/v1/object/public/outreach-media/headers/a.jpg",
  ...extra,
});

test("sendTemplate: the request — URL, bearer, Idempotency-Key, participant without +, flat params, header link", async () => {
  const { fetchImpl, calls } = fakeFetch({ status: 201, body: { data: { messageId: "wamid.HBgM", conversationId: "conv_9", participantId: "966512345678" } } });
  const r = await sendTemplate(sendInput(fetchImpl));
  assert.deepEqual(r, { kind: "sent", messageId: "wamid.HBgM", conversationId: "conv_9" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ZERNIO_SEND_URL);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer zk_test_key");
  assert.equal(calls[0].init.headers["Idempotency-Key"], "0b7c1d1e-1111-4222-8333-444455556666");
  assert.deepEqual(JSON.parse(calls[0].init.body ?? "{}"), {
    accountId: "acc_123",
    participantId: "966512345678",
    templateName: "lawyer_founder",
    templateLanguage: "ar",
    templateParams: ["محمد العتيبي"],
    headerMedia: { link: "https://auth.nezamy.sa/storage/v1/object/public/outreach-media/headers/a.jpg" },
  });
  const noHeader = fakeFetch({ status: 201, body: { data: { messageId: "wamid.2" } } });
  await sendTemplate(sendInput(noHeader.fetchImpl, { headerMediaUrl: null }));
  assert.equal("headerMedia" in JSON.parse(noHeader.calls[0].init.body ?? "{}"), false, "no link → the template's own sample");
});

test("sendTemplate outcomes follow R3", async () => {
  const run = async (reply: Parameters<typeof fakeFetch>[0], timeoutMs?: number) =>
    sendTemplate(sendInput(fakeFetch(reply).fetchImpl, timeoutMs ? { timeoutMs } : {}));

  assert.equal((await run({ status: 200, body: { messageId: "wamid.top" } })).kind, "sent", "a top-level messageId is read too");
  assert.deepEqual(await run({ status: 200, body: { success: false, error: "x" } }), { kind: "failed", error: "http_200: x", httpStatus: 200 });
  assert.deepEqual(await run({ status: 201, body: { data: {} } }), { kind: "failed", error: "no_message_id", httpStatus: 201 });
  assert.deepEqual(await run({ status: 201 }), { kind: "failed", error: "no_message_id", httpStatus: 201 });

  const bad = await run({ status: 400, body: { error: "Recipient +966512345678 is not a valid WhatsApp user" } });
  assert.equal(bad.kind, "failed");
  assert.ok(bad.kind === "failed" && bad.error.startsWith("http_400: Recipient +9665•••••678"));
  assert.equal((await run({ status: 401, body: { message: "bad key" } })).kind, "failed");
  assert.equal((await run({ status: 404, body: { error: { message: "template not found" } } })).kind, "failed");

  assert.deepEqual(await run({ status: 429, body: { error: "rate limited" } }), { kind: "retry", error: "http_429: rate limited", httpStatus: 429, waitMs: 30000 });
  for (const s of [502, 503, 504]) {
    const r = await run({ status: s });
    assert.equal(r.kind, "retry", String(s));
    assert.equal(r.kind === "retry" && r.waitMs, 10000);
  }
  for (const s of [500, 501]) assert.equal((await run({ status: s })).kind, "failed", `${s}: Zernio may have accepted it`);

  for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]) {
    const r = await run(netError(code));
    assert.equal(r.kind, "retry", code);
    assert.equal(r.kind === "retry" && r.waitMs, 10000);
  }
  for (const code of ["ECONNRESET", "UND_ERR_SOCKET", undefined]) {
    const r = await run(netError(code));
    assert.equal(r.kind, "failed", String(code));
    assert.ok(r.kind === "failed" && r.error.startsWith("network_unknown"));
  }
  assert.deepEqual(await run("hang", 20), { kind: "failed", error: "timeout_unknown", httpStatus: null });
});

test("sendTemplate: nothing is called without config or with a bad number", async () => {
  const a = fakeFetch({ status: 201, body: { data: { messageId: "w" } } });
  assert.deepEqual(await sendTemplate({ ...sendInput(a.fetchImpl), env: {} }), { kind: "unavailable" });
  assert.deepEqual(await sendTemplate({ ...sendInput(a.fetchImpl), env: { ZERNIO_API_KEY: "k" } }), { kind: "unavailable" });
  assert.deepEqual(await sendTemplate(sendInput(a.fetchImpl, { e164: "+966112345678" })), { kind: "failed", error: "bad_phone", httpStatus: null });
  assert.equal(a.calls.length, 0);
});

test("sendText: the conversation's messages endpoint, the 3 s cap, errors", async () => {
  assert.equal(WEBHOOK_REPLY_TIMEOUT_MS, 3000);
  const ok = fakeFetch({ status: 200, body: { data: { messageId: "wamid.t", conversationId: "conv 1" } } });
  assert.deepEqual(await sendText({ env: ENV, fetchImpl: ok.fetchImpl, conversationId: "conv 1", text: "مرحبا" }), { ok: true, messageId: "wamid.t" });
  assert.equal(ok.calls[0].url, `${ZERNIO_API_BASE}/inbox/conversations/conv%201/messages`);
  assert.deepEqual(JSON.parse(ok.calls[0].init.body ?? "{}"), { accountId: "acc_123", message: "مرحبا" });
  assert.equal(ok.calls[0].init.headers["Idempotency-Key"], undefined);
  const hang = fakeFetch("hang");
  assert.deepEqual(await sendText({ env: ENV, fetchImpl: hang.fetchImpl, conversationId: "c", text: "x", timeoutMs: 20 }), { ok: false, error: "timeout_unknown" });
  const refused = fakeFetch({ status: 422, body: { error: "outside the 24h window" } });
  assert.deepEqual(await sendText({ env: ENV, fetchImpl: refused.fetchImpl, conversationId: "c", text: "x" }), { ok: false, error: "http_422: outside the 24h window" });
  assert.deepEqual(await sendText({ env: {}, fetchImpl: refused.fetchImpl, conversationId: "c", text: "x" }), { ok: false, error: "zernio_unconfigured" });
});

test("listTemplates: the account's list in any of the documented shapes", async () => {
  for (const body of [{ templates: [LAWYER_FOUNDER] }, { data: { templates: [LAWYER_FOUNDER] } }, { data: [LAWYER_FOUNDER] }, [LAWYER_FOUNDER]]) {
    const f = fakeFetch({ status: 200, body });
    const r = await listTemplates({ env: ENV, fetchImpl: f.fetchImpl });
    assert.ok(r.ok);
    assert.equal(r.ok && r.templates.length, 1);
    assert.equal(f.calls[0].url, `${ZERNIO_API_BASE}/whatsapp/templates?accountId=acc_123`);
    assert.equal(f.calls[0].init.method, "GET");
  }
  const denied = await listTemplates({ env: ENV, fetchImpl: fakeFetch({ status: 403, body: { error: "forbidden" } }).fetchImpl });
  assert.deepEqual(denied, { ok: false, error: "http_403: forbidden", httpStatus: 403 });
  const unconfigured = await listTemplates({ env: {}, fetchImpl: fakeFetch({ status: 200, body: [] }).fetchImpl });
  assert.equal(!unconfigured.ok && unconfigured.unavailable, true);
});

test("status pull: delivered / read / played / failed read; deleted and unknown ignored", async () => {
  assert.deepEqual(pulledStatusOf({ id: "wamid.1", deliveryStatus: "delivered", deliveredAt: "2026-12-07T10:00:00Z" }), {
    ids: ["wamid.1"],
    status: "delivered",
    at: "2026-12-07T10:00:00.000Z",
    error: null,
  });
  assert.equal(pulledStatusOf({ id: "w", deliveryStatus: "played", playedAt: "t" })?.status, "read");
  assert.equal(pulledStatusOf({ id: "w", deliveryStatus: "deleted" }), null);
  assert.equal(pulledStatusOf({ deliveryStatus: "read" }), null, "no id");
  const failed = pulledStatusOf({ id: "zid", platformMessageId: "wamid.f", deliveryStatus: "failed", deliveryError: { code: 131026, title: "Message undeliverable", message: "to +966512345678" } });
  assert.deepEqual(failed?.ids, ["wamid.f", "zid"]);
  assert.equal(failed?.error, "131026 Message undeliverable to +9665•••••678");

  const f = fakeFetch({ status: 200, body: { data: [{ id: "wamid.1", deliveryStatus: "read", readAt: 1765108800 }, { id: "x", deliveryStatus: "deleted" }] } });
  const r = await fetchConversationStatuses({ env: ENV, fetchImpl: f.fetchImpl, conversationId: "conv_9", sleep: noSleep });
  assert.deepEqual(r, { ok: true, statuses: [{ ids: ["wamid.1"], status: "read", at: new Date(1765108800 * 1000).toISOString(), error: null }], rateLimited: false });
  assert.equal(pulledStatusOf({ id: "w", deliveryStatus: "sent", sentAt: "not a time" })?.at, null, "an unreadable time is null, never passed to SQL");
  assert.equal(f.calls[0].url, `${ZERNIO_API_BASE}/inbox/conversations/conv_9/messages?accountId=acc_123&sortOrder=desc`);
  const limited = await fetchConversationStatuses({ env: ENV, fetchImpl: fakeFetch({ status: 429 }).fetchImpl, conversationId: "c" });
  assert.deepEqual(limited, { ok: false, error: "http_429", httpStatus: 429 });
});

// Owner's live test (2026-12-07): «تحديث الحالات» answered checked 0. Zernio
// lists a conversation OLDEST first, 100 a page; his conversation is long, so
// the campaign's messages were never on the one page read. Newest first now,
// following the cursor until every wanted id is found, the page is older than
// the campaign, there is no more, or the page cap.
function seqFetch(pages: unknown[]): { fetchImpl: OutreachFetch; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl: OutreachFetch = (url) => {
    const body = pages[calls.length];
    calls.push(url);
    if (body instanceof Error) return Promise.reject(body);
    const status = (body as { __status?: number } | undefined)?.__status ?? 200;
    return Promise.resolve({ ok: status < 300, status, json: async () => body });
  };
  return { fetchImpl, calls };
}
const noSleep = async () => {};
const msg = (id: string, sentAt: string, deliveryStatus = "delivered") => ({ id, deliveryStatus, sentAt, deliveredAt: sentAt });

test("status pull: newest first, follows the cursor to the wanted ids, then stops", async () => {
  const f = seqFetch([
    { messages: [msg("wamid.reply", "2026-12-07T15:00:00Z"), msg("wamid.other", "2026-12-07T14:00:00Z")], pagination: { hasMore: true, nextCursor: "c2" } },
    { messages: [msg("wamid.want", "2026-12-07T13:00:00Z", "read")], pagination: { hasMore: true, nextCursor: "c3" } },
    { messages: [msg("wamid.never", "2026-12-07T12:00:00Z")], pagination: { hasMore: false } },
  ]);
  const r = await fetchConversationStatuses({ env: ENV, fetchImpl: f.fetchImpl, conversationId: "conv_9", wantIds: ["wamid.want"], since: "2026-12-07T12:30:00Z", sleep: noSleep });
  assert.equal(f.calls.length, 2, "stops once every wanted id is found");
  assert.equal(f.calls[0], `${ZERNIO_API_BASE}/inbox/conversations/conv_9/messages?accountId=acc_123&sortOrder=desc`);
  assert.equal(f.calls[1], `${ZERNIO_API_BASE}/inbox/conversations/conv_9/messages?accountId=acc_123&sortOrder=desc&cursor=c2`);
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.statuses.map((s) => s.ids[0]), ["wamid.reply", "wamid.other", "wamid.want"]);
});

test("status pull: stops at a page older than the campaign, at the page cap, or with no cursor", async () => {
  const older = seqFetch([
    { messages: [msg("a", "2026-12-07T09:00:00Z")], pagination: { hasMore: true, nextCursor: "c2" } },
    { messages: [msg("b", "2026-12-07T08:00:00Z")], pagination: { hasMore: false } },
  ]);
  await fetchConversationStatuses({ env: ENV, fetchImpl: older.fetchImpl, conversationId: "c", wantIds: ["x"], since: "2026-12-07T10:00:00Z", sleep: noSleep });
  assert.equal(older.calls.length, 1, "the oldest message on page 1 predates the campaign");

  const endless = seqFetch(Array.from({ length: 10 }, (_, i) => ({ messages: [msg(`m${i}`, "2026-12-07T15:00:00Z")], pagination: { hasMore: true, nextCursor: `c${i + 2}` } })));
  await fetchConversationStatuses({ env: ENV, fetchImpl: endless.fetchImpl, conversationId: "c", wantIds: ["x"], since: "2026-12-01T00:00:00Z", sleep: noSleep });
  assert.equal(endless.calls.length, 3, "default cap: 3 pages (the 60/min budget is shared with sign-up codes)");

  const noCursor = seqFetch([{ messages: [msg("a", "2026-12-07T15:00:00Z")], pagination: { hasMore: true } }]);
  await fetchConversationStatuses({ env: ENV, fetchImpl: noCursor.fetchImpl, conversationId: "c", wantIds: ["x"], sleep: noSleep });
  assert.equal(noCursor.calls.length, 1);

  const noWant = seqFetch([{ messages: [msg("a", "2026-12-07T15:00:00Z")], pagination: { hasMore: true, nextCursor: "c2" } }]);
  await fetchConversationStatuses({ env: ENV, fetchImpl: noWant.fetchImpl, conversationId: "c", sleep: noSleep });
  assert.equal(noWant.calls.length, 1, "without wanted ids, one page only");
});

test("status pull: a later page failing keeps what the earlier pages found", async () => {
  const f = seqFetch([
    { messages: [msg("wamid.1", "2026-12-07T15:00:00Z")], pagination: { hasMore: true, nextCursor: "c2" } },
    Object.assign(new Error("reset"), { code: "ECONNRESET" }),
  ]);
  const r = await fetchConversationStatuses({ env: ENV, fetchImpl: f.fetchImpl, conversationId: "c", wantIds: ["wamid.x"], sleep: noSleep });
  assert.equal(f.calls.length, 2);
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.statuses.map((s) => s.ids[0]), ["wamid.1"]);
});

// Final review (2026-12-08): pages inside one conversation went back to back,
// and a 429 on a later page was swallowed — the route never stopped the round,
// eating the 60/min budget the sign-up codes share.
test("status pull: pages are spaced like conversations, and a later 429 stops the round", async () => {
  const slept: number[] = [];
  const sleep = async (ms: number) => {
    slept.push(ms);
  };
  const f = seqFetch([
    { messages: [msg("a", "2026-12-07T15:00:00Z")], pagination: { hasMore: true, nextCursor: "c2" } },
    { messages: [msg("b", "2026-12-07T14:00:00Z")], pagination: { hasMore: true, nextCursor: "c3" } },
    { __status: 429 },
  ]);
  const r = await fetchConversationStatuses({ env: ENV, fetchImpl: f.fetchImpl, conversationId: "c", wantIds: ["x"], sleep });
  assert.deepEqual(slept, [STATUS_PAGE_GAP_MS, STATUS_PAGE_GAP_MS], "a gap before each later page");
  assert.equal(STATUS_PAGE_GAP_MS >= 1000, true);
  assert.ok(r.ok);
  assert.equal(r.ok && r.rateLimited, true);
  assert.deepEqual(r.ok && r.statuses.map((s) => s.ids[0]), ["a", "b"], "what the earlier pages found is kept");

  const ok = seqFetch([{ messages: [msg("a", "2026-12-07T15:00:00Z")], pagination: { hasMore: false } }]);
  const r2 = await fetchConversationStatuses({ env: ENV, fetchImpl: ok.fetchImpl, conversationId: "c", wantIds: ["x"], sleep });
  assert.equal(r2.ok && r2.rateLimited, false);
});

// Owner's note 3 (2026-12-08): a transient 502 on the first «تحديث الحالات».
// An idempotent READ (the status pull, the template list) is asked again —
// at most twice more, short waits, inside the call's own time cap. A send is
// never repeated here (sendTemplate still answers "retry" to its queue).
test("note 3: a read that gets 502 / 503 / 504 or a connect-phase error is asked again, then succeeds", async () => {
  const slept: number[] = [];
  const sleep = async (ms: number) => {
    slept.push(ms);
  };
  const page = { messages: [msg("wamid.1", "2026-12-07T15:00:00Z", "read")], pagination: { hasMore: false } };
  const f = seqFetch([{ __status: 502 }, netErrorWithCode("ECONNREFUSED"), page]);
  const r = await fetchConversationStatuses({ env: ENV, fetchImpl: f.fetchImpl, conversationId: "c", sleep });
  assert.equal(f.calls.length, 3, "the same GET three times");
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.statuses.map((s) => s.ids[0]), ["wamid.1"]);
  assert.deepEqual(slept, READ_RETRY_WAITS_MS.slice(0, 2), "short waits between tries");
  assert.ok(READ_RETRY_WAITS_MS.every((w) => w <= 1000));

  for (const s of [503, 504]) {
    const g = seqFetch([{ __status: s }, page]);
    const r2 = await fetchConversationStatuses({ env: ENV, fetchImpl: g.fetchImpl, conversationId: "c", sleep: noSleep });
    assert.equal(g.calls.length, 2, String(s));
    assert.ok(r2.ok, String(s));
  }
});

test("note 3: bounded — three gateway errors in a row fail with the last one; 429, 4xx, 500 and a timeout are never retried", async () => {
  const f = seqFetch([{ __status: 502 }, { __status: 502 }, { __status: 502 }, { __status: 200 }]);
  const r = await fetchConversationStatuses({ env: ENV, fetchImpl: f.fetchImpl, conversationId: "c", sleep: noSleep });
  assert.equal(f.calls.length, 3, "one call and two retries at most");
  assert.deepEqual(r, { ok: false, error: "http_502", httpStatus: 502 });

  for (const s of [429, 400, 404, 500]) {
    const g = seqFetch([{ __status: s }, { messages: [] }]);
    await fetchConversationStatuses({ env: ENV, fetchImpl: g.fetchImpl, conversationId: "c", sleep: noSleep });
    assert.equal(g.calls.length, 1, `${s} is not a transient gateway error`);
  }
  const reset = seqFetch([netErrorWithCode("ECONNRESET"), { messages: [] }]);
  await fetchConversationStatuses({ env: ENV, fetchImpl: reset.fetchImpl, conversationId: "c", sleep: noSleep });
  assert.equal(reset.calls.length, 1, "only connect-phase network errors (nothing reached Zernio)");

  const hang = fakeFetch("hang");
  const t = await fetchConversationStatuses({ env: ENV, fetchImpl: hang.fetchImpl, conversationId: "c", timeoutMs: 30, sleep: noSleep });
  assert.deepEqual(t, { ok: false, error: "timeout", httpStatus: null });
  assert.equal(hang.calls.length, 1, "the time cap is spent: no retry");
});

test("note 3: the retries stay inside the call's time cap (no retry when the wait would pass it)", async () => {
  const slow: OutreachFetch = (url, init) =>
    new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve({ ok: false, status: 502, json: async () => null }), 40);
      init.signal?.addEventListener("abort", () => {
        clearTimeout(t);
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      });
    });
  let calls = 0;
  const counted: OutreachFetch = (url, init) => {
    calls++;
    return slow(url, init);
  };
  const started = Date.now();
  const r = await fetchConversationStatuses({ env: ENV, fetchImpl: counted, conversationId: "c", timeoutMs: 120, sleep: async (ms) => new Promise((res) => setTimeout(res, ms)) });
  assert.equal(r.ok, false);
  assert.ok(Date.now() - started < 400, "never runs past the cap by a whole retry wait");
  assert.equal(calls, 1, "a 300 ms wait would pass the 120 ms cap");
});

test("note 3: listTemplates (a read) is retried the same way; sendTemplate and sendText (sends) never are", async () => {
  const list = seqFetch([{ __status: 503 }, { templates: [LAWYER_FOUNDER] }]);
  const r = await listTemplates({ env: ENV, fetchImpl: list.fetchImpl, sleep: noSleep });
  assert.equal(list.calls.length, 2);
  assert.ok(r.ok && r.templates.length === 1);

  const send = seqFetch([{ __status: 502 }, { data: { messageId: "wamid.2" } }]);
  const s = await sendTemplate(sendInput(send.fetchImpl));
  assert.equal(send.calls.length, 1, "a send is never repeated in place");
  assert.equal(s.kind, "retry", "R3: back to the queue");
  const text = seqFetch([{ __status: 502 }, { data: { messageId: "wamid.3" } }]);
  const t = await sendText({ env: ENV, fetchImpl: text.fetchImpl, conversationId: "c", text: "x" });
  assert.equal(text.calls.length, 1);
  assert.equal(t.ok, false);
});

function netErrorWithCode(code: string): Error {
  return Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) });
}

// Owner's package 2026-12-07 §3 item 2 (Q80): the auto-reply sends real
// media — docs.zernio.com/messages/send-inbox-message: attachmentUrl +
// attachmentType ("video" | "file"), attachmentName for a WhatsApp document.
test("sendMedia: a video and a named PDF into the conversation, with an Idempotency-Key", async () => {
  const ok = fakeFetch({ status: 200, body: { success: true, data: { messageId: "wamid.v", conversationId: "conv_1" } } });
  const v = await sendMedia({
    env: ENV,
    fetchImpl: ok.fetchImpl,
    conversationId: "conv 1",
    kind: "video",
    url: "https://nezamy.sa/media/founder/founder-promo-v6-16x9-720p.mp4",
    idempotencyKey: "rep-1:video:abc",
  });
  assert.deepEqual(v, { ok: true, messageId: "wamid.v" });
  assert.equal(ok.calls[0].url, `${ZERNIO_API_BASE}/inbox/conversations/conv%201/messages`);
  assert.equal(ok.calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(ok.calls[0].init.body ?? "{}"), {
    accountId: "acc_123",
    attachmentUrl: "https://nezamy.sa/media/founder/founder-promo-v6-16x9-720p.mp4",
    attachmentType: "video",
  });
  assert.equal(ok.calls[0].init.headers["Idempotency-Key"], "rep-1:video:abc");

  const doc = fakeFetch({ status: 200, body: { data: { messageId: "wamid.d" } } });
  await sendMedia({
    env: ENV,
    fetchImpl: doc.fetchImpl,
    conversationId: "c",
    kind: "file",
    url: "https://nezamy.sa/media/founder/founder-brochure.pdf",
    name: "بروشور باقة المحامي المؤسس - نظامي.pdf",
  });
  assert.deepEqual(JSON.parse(doc.calls[0].init.body ?? "{}"), {
    accountId: "acc_123",
    attachmentUrl: "https://nezamy.sa/media/founder/founder-brochure.pdf",
    attachmentType: "file",
    attachmentName: "بروشور باقة المحامي المؤسس - نظامي.pdf",
  });
  assert.equal(doc.calls[0].init.headers["Idempotency-Key"], undefined, "no key given → none sent");

  // a name is for a document only
  const vname = fakeFetch({ status: 200, body: { data: { messageId: "x" } } });
  await sendMedia({ env: ENV, fetchImpl: vname.fetchImpl, conversationId: "c", kind: "video", url: "https://x.test/v.mp4", name: "ignored" });
  assert.equal(JSON.parse(vname.calls[0].init.body ?? "{}").attachmentName, undefined);
});

test("sendMedia: the 3 s cap, Zernio's refusals, an unset account — and never retried in place", async () => {
  const hang = fakeFetch("hang");
  assert.deepEqual(
    await sendMedia({ env: ENV, fetchImpl: hang.fetchImpl, conversationId: "c", kind: "video", url: "https://x.test/v.mp4", timeoutMs: 20 }),
    { ok: false, error: "timeout_unknown" },
  );
  const fetchFailed = fakeFetch({ status: 422, body: { error: "attachment_fetch_failed" } });
  assert.deepEqual(
    await sendMedia({ env: ENV, fetchImpl: fetchFailed.fetchImpl, conversationId: "c", kind: "file", url: "https://x.test/b.pdf", name: "b.pdf" }),
    { ok: false, error: "http_422: attachment_fetch_failed" },
  );
  const gateway = fakeFetch({ status: 502, body: { error: "bad gateway" } });
  assert.deepEqual(
    await sendMedia({ env: ENV, fetchImpl: gateway.fetchImpl, conversationId: "c", kind: "video", url: "https://x.test/v.mp4" }),
    { ok: false, error: "http_502: bad gateway" },
  );
  assert.equal(gateway.calls.length, 1, "a send is never repeated in place");
  const unset = await sendMedia({ env: {}, fetchImpl: gateway.fetchImpl, conversationId: "c", kind: "video", url: "https://x.test/v.mp4" });
  assert.deepEqual(unset, { ok: false, error: "zernio_unconfigured" });
});

test("sendText takes an Idempotency-Key when given", async () => {
  const ok = fakeFetch({ status: 200, body: { data: { messageId: "wamid.t" } } });
  await sendText({ env: ENV, fetchImpl: ok.fetchImpl, conversationId: "c", text: "x", idempotencyKey: "rep-1:text:abc" });
  assert.equal(ok.calls[0].init.headers["Idempotency-Key"], "rep-1:text:abc");
});
