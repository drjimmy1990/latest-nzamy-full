"use client";

/**
 * /laws-offer's 16:9 video in the PAID stages (batch l28, Track O; the owner's
 * 3-stage spec): the owner's cut ends on a closing card «مجاناً بالكامل — ٠
 * ر.س» from 91.5 s (l24), which is false once the offer costs 150 / 300 SAR.
 * Until he sends a new cut, the stage's own price and headline cover the end.
 * The cover leaves the player's control bar free. Legacy and free keep the
 * plain <video> on the page.
 *
 * Fix round 1 (review I1): a cover is not drawn over native fullscreen or
 * picture-in-picture, so the video is paused and taken out of fullscreen
 * before it is covered; picture-in-picture is disabled where honoured.
 *
 * N1 (l28): the video itself stops before the card (holdPaidVideoAtStop,
 * LAWS_OFFER_VIDEO_STOP_AT_S) and is put back on the stop frame when it went
 * past it, so no fullscreen, paused or ended player, and no Firefox
 * picture-in-picture, ever rests on the card. Every way there goes through the
 * stop: play, each frame while playing, timeupdate, a scrub (seeking), the end.
 * Play pressed at the stop starts again from the beginning.
 *
 * m-3 (final review): the speed is capped (capPaidVideoRate), so where no
 * frames are drawn one timeupdate cannot jump from before the stop onto the card.
 */
import { useEffect, useRef, useState } from "react";
import { capPaidVideoRate, holdPaidVideoAtStop, paidVideoReplayFrom } from "@/lib/campaigns/lawsOfferStageCopy";

export function LawsOfferVideo({
  src,
  poster,
  overlay,
}: {
  src: string;
  poster: string;
  overlay: { priceAr: string; totalLineAr: string; headlineAr: string };
}) {
  const [cover, setCover] = useState(false);
  const frame = useRef(0);
  const unwatch = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  };
  useEffect(() => {
    const pending = frame;
    return () => cancelAnimationFrame(pending.current);
  }, []);
  /** True when the video is at its stop: then paused, out of fullscreen, on the stop frame, and covered. */
  const hold = (video: HTMLVideoElement) => {
    if (!holdPaidVideoAtStop(video, document)) return false;
    unwatch();
    setCover(true);
    return true;
  };
  // timeupdate comes only every ~250 ms: while it plays, each frame is checked.
  const watch = (v: HTMLVideoElement) => {
    unwatch();
    const tick = () => {
      frame.current = 0;
      if (!v.paused && !hold(v)) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };
  return (
    <div className="relative w-full max-w-[880px]">
      <video
        controls
        preload="none"
        playsInline
        disablePictureInPicture
        poster={poster}
        width={1280}
        height={720}
        aria-label="فيديو المكتبة القانونية والباحث الذكي"
        className="block aspect-video h-auto w-full rounded-[22px] border border-white/15 bg-black"
        onPlay={(e) => {
          const v = e.currentTarget;
          capPaidVideoRate(v);
          const from = paidVideoReplayFrom(v.currentTime);
          if (from !== null) {
            v.currentTime = from;
            setCover(false);
          }
          watch(v);
        }}
        onPause={unwatch}
        onRateChange={(e) => { capPaidVideoRate(e.currentTarget); }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (!hold(v)) setCover(false);
        }}
        onSeeking={(e) => { hold(e.currentTarget); }}
        onEnded={(e) => { hold(e.currentTarget); }}
      >
        <source src={src} type="video/mp4" />
        متصفحك لا يدعم تشغيل الفيديو.
      </video>
      {cover && (
        <div
          data-video-cover="paid"
          className="pointer-events-none absolute inset-x-0 top-0 bottom-14 flex flex-col items-center justify-center rounded-t-[22px] bg-[#06201A] px-6 text-center"
        >
          <p className="font-brand text-4xl font-black text-[#E6CD8E] md:text-6xl">{overlay.priceAr}</p>
          <p className="mt-2 text-sm text-[#CFE0D7] md:text-base">{overlay.totalLineAr}</p>
          <p className="mt-4 max-w-[30em] font-brand text-lg font-extrabold text-white md:text-2xl">{overlay.headlineAr}</p>
        </div>
      )}
    </div>
  );
}
