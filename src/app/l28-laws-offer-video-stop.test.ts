/**
 * l28 N1 — the paid-stage video never RESTS on its «مجاناً بالكامل — ٠ ر.س»
 * closing card (from 91.5 s). Covering the card was not enough: a cover is a
 * sibling of the <video>, so it is not drawn over native fullscreen or
 * Firefox's picture-in-picture (Firefox ignores disablePictureInPicture), and a
 * player paused or ended on the card showed it the moment the user pressed
 * fullscreen. Now the video itself stops a little before the card:
 *
 *   - from LAWS_OFFER_VIDEO_STOP_AT_S (and at the end) it is paused, taken out
 *     of fullscreen, and put back on the stop frame if it went past it;
 *   - a scrub past the stop lands back on it (seeking), and so does the end;
 *   - play pressed at the stop starts again from the beginning, as a native
 *     ended video does;
 *   - while it plays, every frame is checked (timeupdate alone comes only every
 *     ~250 ms), and the stop sits more than 250 ms before the card anyway, for a
 *     background tab where frames are not drawn.
 *
 * Free and legacy keep the plain <video> on the page; only PaidOfferPage mounts
 * LawsOfferVideo.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l28-laws-offer-video-stop.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  LAWS_OFFER_VIDEO_CARD_AT_S,
  LAWS_OFFER_VIDEO_STOP_AT_S,
  LAWS_OFFER_VIDEO_STOP_SLACK_S,
  holdPaidVideoAtStop,
  paidVideoReplayFrom,
} from "../lib/campaigns/lawsOfferStageCopy.ts";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const code = (rel: string) =>
  readFileSync(join(SRC, rel), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/** A <video> stand-in that records what was done to it. */
function fakeVideo(over: { currentTime?: number; ended?: boolean; paused?: boolean; fullscreen?: boolean; throwOnSeek?: boolean } = {}) {
  const calls: string[] = [];
  let time = over.currentTime ?? 0;
  const video = {
    paused: over.paused ?? false,
    ended: over.ended ?? false,
    webkitDisplayingFullscreen: over.fullscreen ?? false,
    webkitExitFullscreen: () => calls.push("webkitExitFullscreen"),
    pause() {
      calls.push("pause");
      video.paused = true;
    },
    get currentTime() {
      return time;
    },
    set currentTime(t: number) {
      calls.push(`seek:${t}`);
      if (over.throwOnSeek) throw new Error("InvalidStateError");
      time = t;
      video.ended = false;
    },
  };
  return { video, calls };
}

const noFullscreen = {};

test("the stop sits before the card, with more than a timeupdate's 250 ms to spare", () => {
  assert.equal(LAWS_OFFER_VIDEO_CARD_AT_S, 91.5);
  assert.ok(LAWS_OFFER_VIDEO_STOP_AT_S < LAWS_OFFER_VIDEO_CARD_AT_S);
  assert.ok(LAWS_OFFER_VIDEO_CARD_AT_S - LAWS_OFFER_VIDEO_STOP_AT_S > 0.25, "a timeupdate always lands between the stop and the card");
  assert.ok(LAWS_OFFER_VIDEO_STOP_AT_S + LAWS_OFFER_VIDEO_STOP_SLACK_S < LAWS_OFFER_VIDEO_CARD_AT_S, "a frame kept within the slack is not the card");
  assert.ok(LAWS_OFFER_VIDEO_STOP_AT_S > 90, "the video is not cut short by more than a moment");
});

test("before the stop: nothing is touched", () => {
  for (const t of [0, 45, LAWS_OFFER_VIDEO_STOP_AT_S - 0.01, Number.NaN]) {
    const { video, calls } = fakeVideo({ currentTime: t });
    assert.equal(holdPaidVideoAtStop(video, noFullscreen), false, String(t));
    assert.equal(calls.length, 0, String(t));
  }
});

test("past the stop (the card's frames): paused, then put back on the stop frame", () => {
  for (const t of [LAWS_OFFER_VIDEO_CARD_AT_S, 91.7, 99.9]) {
    const { video, calls } = fakeVideo({ currentTime: t });
    assert.equal(holdPaidVideoAtStop(video, noFullscreen), true);
    assert.deepEqual(calls, ["pause", `seek:${LAWS_OFFER_VIDEO_STOP_AT_S}`], String(t));
    assert.equal(video.currentTime, LAWS_OFFER_VIDEO_STOP_AT_S);
    assert.ok(video.currentTime < LAWS_OFFER_VIDEO_CARD_AT_S);
  }
});

test("ended: back on the stop frame, so a player left at the end never shows the card", () => {
  const { video, calls } = fakeVideo({ currentTime: 101.3, ended: true, paused: true });
  assert.equal(holdPaidVideoAtStop(video, noFullscreen), true);
  assert.deepEqual(calls, [`seek:${LAWS_OFFER_VIDEO_STOP_AT_S}`], "already paused: no pause call, one seek");
  assert.equal(video.ended, false);
});

test("at the stop (within the slack): paused, and NO seek — a seek there would fire timeupdate again and loop", () => {
  for (const t of [LAWS_OFFER_VIDEO_STOP_AT_S, LAWS_OFFER_VIDEO_STOP_AT_S + LAWS_OFFER_VIDEO_STOP_SLACK_S / 2]) {
    const { video, calls } = fakeVideo({ currentTime: t });
    assert.equal(holdPaidVideoAtStop(video, noFullscreen), true);
    assert.deepEqual(calls, ["pause"], String(t));
  }
  const { video, calls } = fakeVideo({ currentTime: LAWS_OFFER_VIDEO_STOP_AT_S, paused: true });
  assert.equal(holdPaidVideoAtStop(video, noFullscreen), true);
  assert.equal(calls.length, 0, "the seek's own timeupdate lands here: nothing more is done");
});

test("fullscreen is left too (the standard API and iOS's own), and a refused seek never throws", async () => {
  const exits: string[] = [];
  const doc = { fullscreenElement: {}, exitFullscreen: () => { exits.push("exitFullscreen"); return Promise.resolve(); } };
  const ios = fakeVideo({ currentTime: 95, fullscreen: true });
  assert.equal(holdPaidVideoAtStop(ios.video, doc), true);
  assert.deepEqual(exits, ["exitFullscreen"]);
  assert.deepEqual(ios.calls, ["pause", "webkitExitFullscreen", `seek:${LAWS_OFFER_VIDEO_STOP_AT_S}`]);

  const refused = fakeVideo({ currentTime: 95, throwOnSeek: true });
  assert.doesNotThrow(() => holdPaidVideoAtStop(refused.video, noFullscreen));
  assert.deepEqual(refused.calls, ["pause", `seek:${LAWS_OFFER_VIDEO_STOP_AT_S}`]);
});

test("play pressed at the stop starts again from the beginning; anywhere before it plays on", () => {
  assert.equal(paidVideoReplayFrom(LAWS_OFFER_VIDEO_STOP_AT_S), 0);
  assert.equal(paidVideoReplayFrom(LAWS_OFFER_VIDEO_STOP_AT_S - LAWS_OFFER_VIDEO_STOP_SLACK_S / 2), 0, "a seek reported a hair early");
  assert.equal(paidVideoReplayFrom(LAWS_OFFER_VIDEO_CARD_AT_S), 0);
  assert.equal(paidVideoReplayFrom(0), null);
  assert.equal(paidVideoReplayFrom(60), null);
  assert.equal(paidVideoReplayFrom(Number.NaN), null);
});

test("the player: every way onto the card goes through the stop — play, every frame while playing, timeupdate, seeking, ended", () => {
  const s = code("app/laws-offer/_components/LawsOfferVideo.tsx");
  assert.match(s, /^\s*["']use client["']/m);
  assert.ok(s.includes("holdPaidVideoAtStop(video, document)"), "the element itself is stopped");
  assert.ok(s.includes("onSeeking={(e) => { hold(e.currentTarget); }}"), "a scrub past the stop lands back on it");
  assert.ok(s.includes("onEnded={(e) => { hold(e.currentTarget); }}"));
  assert.ok(s.includes("if (!hold(v)) setCover(false);"), "timeupdate: the cover leaves only before the stop");
  assert.match(s, /onPlay=\{\(e\) => \{[\s\S]{0,260}paidVideoReplayFrom\(v\.currentTime\)[\s\S]{0,200}watch\(v\);/, "play at the stop replays; then each frame is watched");
  assert.ok(s.includes("onPause={unwatch}"));
  assert.match(s, /requestAnimationFrame\(tick\)/, "every frame while it plays");
  assert.match(s, /if \(!v\.paused && !hold\(v\)\) frame\.current = requestAnimationFrame\(tick\);/);
  assert.match(s, /cancelAnimationFrame/);
  assert.match(s, /setCover\(true\);/, "the stage's own price still covers the stopped frame");
  assert.ok(s.includes("disablePictureInPicture"), "PiP stays off where the browser honours it");
  assert.doesNotMatch(s, /\.mp4|https?:\/\//, "the source comes from the page's one constant");
});

test("free and legacy are unchanged: only PaidOfferPage mounts the stopping player", () => {
  const page = code("app/laws-offer/page.tsx");
  assert.equal((page.match(/<LawsOfferVideo\b/g) ?? []).length, 1);
  const paidAt = page.indexOf("function PaidOfferPage(");
  const closedAt = page.indexOf("function OfferUnavailable()");
  const mount = page.indexOf("<LawsOfferVideo");
  assert.ok(paidAt > 0 && mount > paidAt && mount < closedAt, "inside PaidOfferPage");
  const live = page.slice(page.indexOf("export default async function LawsOfferPage()"), paidAt);
  assert.match(live, /<video\b/, "the free / legacy page keeps its own plain <video>");
  assert.doesNotMatch(live, /holdPaidVideoAtStop|LAWS_OFFER_VIDEO_STOP_AT_S/);
});

test("final review m-3: in the paid stages the speed is capped, so even with no frames drawn one timeupdate (≤ 250 ms) cannot carry the video from the stop onto the card", async () => {
  const { LAWS_OFFER_VIDEO_MAX_RATE, capPaidVideoRate } = await import("../lib/campaigns/lawsOfferStageCopy.ts");
  assert.ok(LAWS_OFFER_VIDEO_MAX_RATE >= 1, "normal speed is never slowed");
  assert.ok(LAWS_OFFER_VIDEO_MAX_RATE * 0.25 <= LAWS_OFFER_VIDEO_CARD_AT_S - LAWS_OFFER_VIDEO_STOP_AT_S + 1e-9, "one tick at the cap stays before the card");
  for (const [asked, kept] of [[2, LAWS_OFFER_VIDEO_MAX_RATE], [1.5, LAWS_OFFER_VIDEO_MAX_RATE], [1, 1], [0.5, 0.5]] as const) {
    const v = { playbackRate: asked };
    capPaidVideoRate(v);
    assert.equal(v.playbackRate, kept, `asked ${asked}`);
  }
  // A player that refuses the change never throws into its event.
  capPaidVideoRate({ get playbackRate() { return 2; }, set playbackRate(_r: number) { throw new Error("NotSupportedError"); } });
  const s = code("app/laws-offer/_components/LawsOfferVideo.tsx");
  assert.ok(s.includes("onRateChange={(e) => { capPaidVideoRate(e.currentTarget); }}"), "every speed change is capped");
  assert.match(s, /onPlay=\{\(e\) => \{[\s\S]{0,120}capPaidVideoRate\(v\);/, "and the speed it starts at");
});
