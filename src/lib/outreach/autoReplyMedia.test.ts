/**
 * autoReplyMedia.test.ts — the per-campaign auto-reply (owner's emergency
 * package 2026-12-07, Section 3 item 2): which campaign a reply belongs to,
 * the stored settings read defensively, the follow-up text, and the two
 * brochures served from public/.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/autoReplyMedia.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import {
  AUTO_REPLY_TRACKS,
  DEFAULT_AUTO_REPLIES,
  hasTrackContent,
  readAutoReplies,
  renderTrackText,
  resolveTrack,
  trackOfTemplate,
} from "./autoReplyMedia.ts";

test("trackOfTemplate: the template's name tells the campaign kind", () => {
  assert.equal(trackOfTemplate("lawyer_founder"), "founder");
  assert.equal(trackOfTemplate("nezamy_founder_img_v3"), "founder");
  assert.equal(trackOfTemplate("nezamy_lib30_p2_bullets_v2"), "library");
  assert.equal(trackOfTemplate("nezamy_lib30_p2_warm_v2"), "library");
  assert.equal(trackOfTemplate("LAWYER30_followup"), "library");
  assert.equal(trackOfTemplate("nezamy_library_offer"), "library");
  // never a bare «lawyer»: lawyer_founder is the founder's
  assert.equal(trackOfTemplate("lawyer_intro"), null);
  assert.equal(trackOfTemplate(""), null);
  assert.equal(trackOfTemplate(null), null);
});

test("resolveTrack: the campaign's own choice first, else the template's name", () => {
  assert.equal(resolveTrack("library", "lawyer_founder"), "library");
  assert.equal(resolveTrack(null, "lawyer_founder"), "founder");
  assert.equal(resolveTrack("other", "nezamy_lib30_x"), "library", "an unknown stored value is ignored");
  assert.equal(resolveTrack(undefined, null), null);
});

test("DEFAULT_AUTO_REPLIES: the owner's links, a real PDF per campaign with its Arabic name, the campaign page", () => {
  assert.deepEqual([...AUTO_REPLY_TRACKS], ["founder", "library"]);
  const f = DEFAULT_AUTO_REPLIES.founder;
  assert.equal(f.video_url, "https://nezamy.sa/media/founder/founder-promo-v6-16x9-720p.mp4");
  assert.equal(f.document_url, "https://nezamy.sa/media/founder/founder-brochure.pdf");
  assert.equal(f.document_name, "بروشور باقة المحامي المؤسس - نظامي.pdf");
  assert.equal(f.link_url, "https://nezamy.sa/founder");
  const l = DEFAULT_AUTO_REPLIES.library;
  assert.equal(l.video_url, "https://nezamy.sa/media/laws-offer/library-researcher-v2-16x9-720p.mp4");
  assert.equal(l.document_url, "https://nezamy.sa/media/laws-offer/library-offer-brochure.pdf");
  assert.equal(l.document_name, "بروشور عرض المكتبة والمذكرة المجانية - نظامي.pdf");
  assert.equal(l.link_url, "https://nezamy.sa/laws-offer?via=wa");
  for (const t of AUTO_REPLY_TRACKS) {
    assert.ok(DEFAULT_AUTO_REPLIES[t].text.includes("{link}"), `${t}: the text carries the campaign link`);
  }
});

test("the migration seeds exactly the code's defaults", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20270101_20_outreach_auto_reply_media.sql", import.meta.url), "utf8");
  for (const t of AUTO_REPLY_TRACKS) {
    const r = DEFAULT_AUTO_REPLIES[t];
    for (const v of [r.video_url, r.document_url, r.document_name, r.link_url]) assert.ok(sql.includes(String(v)), `${t}: ${v}`);
    for (const line of r.text.split("\n")) assert.ok(sql.includes(line), `${t}: text line «${line}»`);
  }
});

test("the two brochures are real PDFs at the owner's fixed addresses", () => {
  for (const [path, min] of [
    ["../../../public/media/laws-offer/library-offer-brochure.pdf", 3_000_000],
    ["../../../public/media/founder/founder-brochure.pdf", 5_000_000],
  ] as const) {
    const url = new URL(path, import.meta.url);
    const head = readFileSync(url).subarray(0, 5).toString("latin1");
    assert.equal(head, "%PDF-", path);
    const size = statSync(url).size;
    assert.ok(size > min && size < 100 * 1024 * 1024, `${path}: ${size} bytes (WhatsApp documents ≤ 100 MB)`);
  }
});

test("readAutoReplies: the stored jsonb read defensively — only https links, only known tracks", () => {
  assert.deepEqual(readAutoReplies(null), {});
  assert.deepEqual(readAutoReplies("x"), {});
  assert.deepEqual(readAutoReplies([]), {});
  const r = readAutoReplies({
    founder: {
      video_url: " https://nezamy.sa/v.mp4 ",
      document_url: "http://insecure/b.pdf",
      document_name: "  ملف.pdf ",
      link_url: "javascript:alert(1)",
      text: "مرحباً {name}",
    },
    other: { video_url: "https://x/y.mp4" },
    library: "not an object",
  });
  assert.deepEqual(Object.keys(r), ["founder"]);
  assert.deepEqual(r.founder, {
    video_url: "https://nezamy.sa/v.mp4",
    document_url: null,
    document_name: "ملف.pdf",
    link_url: null,
    text: "مرحباً {name}",
  });
});

test("hasTrackContent: a track with nothing to send falls back to the old text reply", () => {
  assert.equal(hasTrackContent(undefined), false);
  assert.equal(hasTrackContent({ video_url: null, document_url: null, document_name: null, link_url: null, text: "" }), false);
  assert.equal(hasTrackContent({ video_url: null, document_url: null, document_name: null, link_url: "https://nezamy.sa/founder", text: "" }), true);
  assert.equal(hasTrackContent(DEFAULT_AUTO_REPLIES.library), true);
});

test("renderTrackText: {name} and {link}; a {link} line dropped with no link; a failed file's link added", () => {
  const text = "شكراً أ. {name}.\nالرابط: {link}\nمع التحية.";
  assert.equal(renderTrackText(text, { name: "محمد", link: "https://nezamy.sa/founder" }), "شكراً أ. محمد.\nالرابط: https://nezamy.sa/founder\nمع التحية.");
  assert.equal(renderTrackText(text, { name: "محمد", link: null }), "شكراً أ. محمد.\nمع التحية.");
  const withFallback = renderTrackText(text, {
    name: "محمد",
    link: "https://nezamy.sa/founder",
    failedVideo: "https://nezamy.sa/v.mp4",
    failedDocument: "https://nezamy.sa/b.pdf",
  });
  assert.equal(
    withFallback,
    "شكراً أ. محمد.\nالرابط: https://nezamy.sa/founder\nمع التحية.\nالفيديو: https://nezamy.sa/v.mp4\nالبروشور: https://nezamy.sa/b.pdf",
  );
  assert.equal(renderTrackText("", { name: "x", link: null }), null, "nothing to say → no text message");
  assert.equal(renderTrackText("", { name: "x", link: null, failedVideo: "https://nezamy.sa/v.mp4" }), "الفيديو: https://nezamy.sa/v.mp4");
});
