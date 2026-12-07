"use client";

/**
 * /laws-offer's 16:9 video in the PAID stages (batch l28, Track O; the owner's
 * 3-stage spec): the owner's cut ends on a closing card «مجاناً بالكامل — ٠
 * ر.س» from 91.5 s (l24), which is false once the offer costs 150 / 300 SAR.
 * Until he sends a new cut, that card is covered — from 91.5 s and when the
 * video ends — by the stage's own price and headline. The cover leaves the
 * player's control bar free (seeking back uncovers it: timeupdate fires on
 * seek). Legacy and free keep the plain <video> on the page.
 *
 * Fix round 1 (review I1): a cover is not drawn over native fullscreen or
 * picture-in-picture, so at 91.5 s and at the end the video is first paused
 * and taken out of fullscreen (stopPaidVideoForCard), then covered; picture-
 * in-picture is disabled.
 */
import { useState } from "react";
import { LAWS_OFFER_VIDEO_CARD_AT_S, stopPaidVideoForCard } from "@/lib/campaigns/lawsOfferStageCopy";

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
  const closeCard = (video: HTMLVideoElement) => {
    stopPaidVideoForCard(video, document);
    setCover(true);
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
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.currentTime >= LAWS_OFFER_VIDEO_CARD_AT_S) closeCard(v);
          else setCover(false);
        }}
        onEnded={(e) => closeCard(e.currentTarget)}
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
