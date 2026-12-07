"use client";

/**
 * <CampaignCountdown /> — the LAWYER30 campaign's live countdown (batch l20,
 * spec v3.4 §2 item ٦, T-LIB30-06): days : hours : minutes : seconds until
 * the campaign's `endsAt`, counted on the SERVER's clock (`offsetMs` from
 * useLibraryTrial), Riyadh time named. Nothing renders on the server — the
 * numbers appear after mount, so a cached page never shows a stale count (the
 * SSR cached-date trap). At zero it calls `onEnd` once and shows the closed
 * line; the activation itself is refused by the redeem function then too.
 *
 * l28 (Track O): `label` replaces the default line («ينتهي العرض بتوقيت
 * الرياض (…) خلال:») — the stages' own words, e.g. «المرحلة ٢ (سعر ١٥٠ ر.س…)»
 * — and `endedText` the closed line. The default line names the LAST day
 * before an exclusive end (ends_at − 1 ms): the l28 setter stores the free
 * end as 20 Dec 00:00 Riyadh, whose last day is 19 Dec; a «23:59:59» end
 * keeps its own day.
 *
 * Fix round 1 (review M7): `labelAt` works the line out on EVERY tick, on the
 * server's clock (Date.now() + offsetMs) — a label that changes at an instant
 * (the stage-1 start) flips then, not at the next page load. null from it
 * falls back to `label`, then to the default line.
 */
import { useEffect, useRef, useState } from "react";
import { libraryEndsAtAr } from "@/lib/libraryAccess";
import { CAMPAIGN_ENDED_AR, countdownParts, twoDigitsAr, type CountdownParts } from "@/lib/campaigns/libraryTrialOffer";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { lastInstantMs } from "@/lib/campaigns/lawsOfferStage";

const UNITS: Array<[keyof Omit<CountdownParts, "done">, string]> = [
  ["days", "يوم"],
  ["hours", "ساعة"],
  ["minutes", "دقيقة"],
  ["seconds", "ثانية"],
];

export function CampaignCountdown({
  endsAt,
  offsetMs,
  onEnd,
  compact = false,
  tone = "dark",
  label,
  labelAt,
  endedText,
}: {
  endsAt: string;
  offsetMs: number;
  onEnd?: () => void;
  compact?: boolean;
  /** "dark": on a dark band (light text); "light": on a light card. */
  tone?: "dark" | "light";
  /** l28: the line above the numbers, instead of «ينتهي العرض بتوقيت الرياض (…) خلال:». */
  label?: string;
  /** Fix round 1 (review M7): the line worked out on each tick from the server's now; null → `label`. */
  labelAt?: (serverNowMs: number) => string | null;
  /** l28: the line at zero, instead of CAMPAIGN_ENDED_AR. */
  endedText?: string;
}) {
  const [parts, setParts] = useState<CountdownParts | null>(null);
  const [liveLabel, setLiveLabel] = useState<string | null>(null);
  const ended = useRef(false);
  const onEndRef = useRef(onEnd);
  const labelAtRef = useRef(labelAt);
  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);
  // declared before the tick's effect, so the first tick already sees it; a new labelAt shows from the next tick
  useEffect(() => {
    labelAtRef.current = labelAt;
  }, [labelAt]);

  useEffect(() => {
    const tick = () => {
      const p = countdownParts(endsAt, Date.now(), offsetMs);
      setParts(p);
      setLiveLabel(labelAtRef.current ? labelAtRef.current(Date.now() + offsetMs) : null);
      if (p.done && !ended.current) {
        ended.current = true;
        onEndRef.current?.();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [endsAt, offsetMs]);

  if (!parts) return null;
  const text = tone === "dark" ? "text-white" : "text-[#0B3D2E] dark:text-[#E6CD8E]";
  const muted = tone === "dark" ? "text-white/75" : "text-[#4B6158] dark:text-zinc-400";
  if (parts.done) {
    return <p className={`font-bold ${text}`} role="status">{endedText ?? CAMPAIGN_ENDED_AR}</p>;
  }
  const shownLabel = liveLabel ?? label;
  const last = lastInstantMs(endsAt);
  const until = Number.isFinite(last) ? libraryEndsAtAr(new Date(last).toISOString()) : null;
  return (
    <div dir="rtl" className={compact ? "space-y-1" : "space-y-2"}>
      <p className={`text-sm ${muted}`}>
        {shownLabel ? `⏳ ${shownLabel}` : <>⏳ ينتهي العرض بتوقيت الرياض{until ? ` (${until})` : ""} خلال:</>}
      </p>
      <div className="flex flex-wrap gap-2" aria-live="off" role="timer">
        {UNITS.map(([key, label]) => (
          <div
            key={key}
            className={`flex min-w-[58px] flex-col items-center rounded-xl border px-2 py-1.5 ${
              tone === "dark" ? "border-white/20 bg-white/10" : "border-[#D9E1DB] bg-[#F2F5F1] dark:border-white/10 dark:bg-white/5"
            }`}
          >
            <b className={`font-brand ${compact ? "text-lg" : "text-2xl"} tabular-nums ${text}`}>
              {key === "days" ? toArabicDigits(parts.days) : twoDigitsAr(parts[key])}
            </b>
            <small className={`text-[11px] ${muted}`}>{label}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
