/**
 * replyClassify.test.ts — what a lawyer's reply to the campaign means: the
 * three quick-reply buttons of `lawyer_founder` (by title or by
 * interactiveId), free text, and stop keywords as the WHOLE message only.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/replyClassify.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALWAYS_STOP_KEYWORDS, classifyReply, DEFAULT_TRIGGER_KEYWORDS, foldArabic, STOP_BUTTON_TITLE, triggerStopClash } from "./replyClassify.ts";

// The migration's default stop_keywords.
const KEYWORDS = ["إيقاف", "ايقاف", "إيقاف العرض", "ايقاف العرض", "stop", "الغاء", "إلغاء"];

test("the three buttons by title (text) and by interactiveId", () => {
  assert.equal(classifyReply({ text: "الفيديو والبروشور" }, KEYWORDS), "video_brochure");
  assert.equal(classifyReply({ text: "تحديد موعد مكالمة" }, KEYWORDS), "call_request");
  assert.equal(classifyReply({ text: "إيقاف العرض" }, KEYWORDS), "stop");
  assert.equal(classifyReply({ interactiveId: "الفيديو والبروشور" }, KEYWORDS), "video_brochure");
  assert.equal(classifyReply({ interactiveId: "تحديد موعد مكالمة" }, KEYWORDS), "call_request");
  assert.equal(classifyReply({ interactiveId: "إيقاف العرض" }, KEYWORDS), "stop");
  assert.equal(classifyReply({ interactiveId: "إيقاف العرض", text: null }, KEYWORDS), "stop");
});

test("an opaque interactiveId falls through to the text", () => {
  assert.equal(classifyReply({ interactiveId: "btn_3", text: "إيقاف العرض" }, KEYWORDS), "stop");
  assert.equal(classifyReply({ interactiveId: "btn_1", text: "الفيديو والبروشور" }, KEYWORDS), "video_brochure");
  assert.equal(classifyReply({ interactiveId: "btn_2", text: "شكراً" }, KEYWORDS), "text");
});

test("a stop keyword counts only as the whole message (after trim and folding)", () => {
  for (const t of ["إيقاف", "ايقاف", "  ايقاف.  ", "إِيقَاف", "إيقـــاف", "STOP", "Stop!", "stop 🙏", "إلغاء", "الغاء", "ايقاف العرض", "إيقاف  العرض"]) {
    assert.equal(classifyReply({ text: t }, KEYWORDS), "stop", t);
  }
  for (const t of ["أريد إيقاف الرسائل", "لا تريد ايقاف", "stop please", "إيقاف؟ لماذا", "لا أريد الإلغاء الآن"]) {
    assert.equal(classifyReply({ text: t }, KEYWORDS), "text", t);
  }
});

test("«إيقاف العرض» stops even with an empty or custom keyword list; other words follow the list", () => {
  assert.equal(classifyReply({ text: STOP_BUTTON_TITLE }, []), "stop");
  assert.equal(classifyReply({ text: "ايقاف العرض" }, []), "stop");
  assert.equal(classifyReply({ text: "كفى" }, ["كفى"]), "stop");
  assert.equal(classifyReply({ text: "stop" }, ["كفى"]), "text", "a custom list replaces the other defaults");
  assert.equal(classifyReply({ text: "ايقاف" }, null as unknown as string[]), "stop", "a missing list is not a crash, and «ايقاف» still stops");
});

test("review M5: a typed «إيقاف» / «ايقاف» always stops, whatever the saved list says", () => {
  assert.deepEqual([...ALWAYS_STOP_KEYWORDS], ["إيقاف", "ايقاف"]);
  for (const list of [[], ["stop"], ["كفى"], ["إلغاء"]]) {
    for (const t of ["إيقاف", "ايقاف", " إيقاف. ", "إِيقَاف"]) {
      assert.equal(classifyReply({ text: t }, list), "stop", `${t} with ${JSON.stringify(list)}`);
    }
  }
});

test("review M5: the stop BUTTON «إيقاف العرض» always stops — by its title, by its payload, with any list", () => {
  for (const list of [[], ["stop"], ["كفى"]]) {
    assert.equal(classifyReply({ interactiveId: "إيقاف العرض" }, list), "stop");
    assert.equal(classifyReply({ interactiveId: "btn_3", text: "إيقاف العرض" }, list), "stop", "an opaque payload with the title as text");
    assert.equal(classifyReply({ interactiveId: "إيقاف العرض", text: "شكراً" }, list), "stop", "the payload wins over other text");
  }
});

test("free text that asks for the video and brochure, or a call", () => {
  assert.equal(classifyReply({ text: "ممكن ترسل لي الفيديو والبروشور؟" }, KEYWORDS), "video_brochure");
  assert.equal(classifyReply({ text: "ابي فيديو و بروشور" }, KEYWORDS), "video_brochure");
  assert.equal(classifyReply({ text: "أرغب بتحديد موعد مكالمه غداً" }, KEYWORDS), "call_request");
  assert.equal(classifyReply({ text: "الفيديو فقط" }, KEYWORDS), "text");
  assert.equal(classifyReply({ text: "شكراً لكم" }, KEYWORDS), "text");
  assert.equal(classifyReply({ text: "" }, KEYWORDS), "text");
  assert.equal(classifyReply({}, KEYWORDS), "text");
});

test("foldArabic unifies the spellings a phone keyboard produces", () => {
  assert.equal(foldArabic("إلغاء"), foldArabic("الغاء"));
  assert.equal(foldArabic("مكالمة"), "مكالمه");
  assert.equal(foldArabic("مستشفى"), "مستشفي");
  assert.equal(foldArabic("‏إيقاف‏"), "ايقاف");
  assert.equal(foldArabic("رقم ١٢٣"), "رقم 123");
  assert.equal(foldArabic("ﻻ"), "لا", "presentation forms → letters (NFKC)");
  assert.equal(foldArabic(null), "");
});

// Owner's live test (package 2026-12-07, reply 42acf6e2): the lib30 templates'
// buttons came in as plain text and fell to "text" — no auto-reply was sent.
test("the lib30 templates' buttons: video / brochure / offer details trigger the auto-reply, «إيقاف العروض» stops", () => {
  for (const title of ["الفيديو ورابط التفعيل", "بروشور الترقية", "تفاصيل وشروط العرض"]) {
    assert.equal(classifyReply({ text: title, interactiveId: null }, KEYWORDS), "video_brochure", title);
    assert.equal(classifyReply({ interactiveId: title }, KEYWORDS), "video_brochure", `${title} (interactiveId)`);
  }
  assert.equal(classifyReply({ text: "إيقاف العروض" }, KEYWORDS), "stop");
  assert.equal(classifyReply({ text: "ايقاف العروض" }, []), "stop", "whatever the saved keywords say");
  // still the WHOLE message only
  assert.equal(classifyReply({ text: "هل يمكن إيقاف العروض لاحقاً؟" }, KEYWORDS), "text");
  assert.equal(classifyReply({ text: "أريد تفاصيل وشروط العرض والسعر" }, KEYWORDS), "text");
});

// Owner's package 2026-12-07 §3 (P0) + reply of 8 Dec: «كلمات/أزرار تشغيل
// الرد الآلي» in the settings — the list decides, the stop words still win.
test("the saved trigger keywords decide what is a material request; none saved → the four button titles", () => {
  const triggers = ["أرسل العرض", "الفيديو والبروشور"];
  assert.equal(classifyReply({ text: "ارسل العرض" }, KEYWORDS, triggers), "video_brochure", "folded: أ/ا");
  assert.equal(classifyReply({ interactiveId: "أرسل العرض" }, KEYWORDS, triggers), "video_brochure");
  assert.equal(classifyReply({ text: "تفاصيل وشروط العرض" }, KEYWORDS, triggers), "text", "removed from the list: no longer a trigger");
  assert.equal(classifyReply({ text: "أرسل العرض من فضلك" }, KEYWORDS, triggers), "text", "the whole message only");
  assert.equal(classifyReply({ text: "أريد الفيديو والبروشور لو سمحت" }, KEYWORDS, triggers), "video_brochure", "the «فيديو» + «بروشور» rule stays");
  for (const none of [null, undefined, []]) {
    assert.equal(classifyReply({ text: "الفيديو ورابط التفعيل" }, KEYWORDS, none), "video_brochure");
    assert.equal(classifyReply({ text: "تفاصيل وشروط العرض" }, KEYWORDS, none), "video_brochure");
  }
  assert.deepEqual([...DEFAULT_TRIGGER_KEYWORDS], ["الفيديو والبروشور", "الفيديو ورابط التفعيل", "بروشور الترقية", "تفاصيل وشروط العرض"]);
});

test("a stop always wins over a trigger, even one saved by mistake", () => {
  assert.equal(classifyReply({ text: "إيقاف" }, KEYWORDS, ["إيقاف", "أرسل العرض"]), "stop");
  assert.equal(classifyReply({ text: "إيقاف العروض" }, [], ["إيقاف العروض"]), "stop");
});

test("triggerStopClash: the settings refuse a trigger that is also a stop word (built-in ones included)", () => {
  assert.equal(triggerStopClash(["أرسل العرض", "الفيديو والبروشور"], KEYWORDS), null);
  assert.equal(triggerStopClash(["أرسل العرض", "STOP"], KEYWORDS), "STOP");
  assert.equal(triggerStopClash(["ايقاف العروض"], []), "ايقاف العروض", "the plural stop button");
  assert.equal(triggerStopClash(["إيقاف"], []), "إيقاف", "always a stop");
  assert.equal(triggerStopClash(["أوقف"], ["اوقف"]), "أوقف", "folded");
});
