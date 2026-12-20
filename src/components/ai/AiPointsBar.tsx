"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { parsePointsBarAnswer, pointsBarView, type PointsBarAnswer } from "@/lib/ai/pointsBar";
import type { PointsAvailableTool } from "@/lib/ai/pointsStanding";
import { PLAN_ALLOWANCE_TOPUP_HREF } from "@/lib/ai/planAllowance";

/**
 * AiPointsBar — one bar at the head of the AI screens (owner OWN18-04, owner
 * v10, 19 Dec 2026): what is left of the quota, the points this tool may spend,
 * the cost of this press, and «شحن النقاط». The numbers are the server's
 * (GET /api/v1/ai/points-standing?bar=1, src/lib/ai/pointsBar.ts); nothing is
 * computed here. A failed read says «تعذّر عرض الرصيد» with a retry, never 0;
 * a visitor (401) sees nothing.
 *
 * `recheck` asks again when it changes: the page passes something that moves
 * after every answer and after a refused run. `query` adds what the price
 * depends on ("kind=claim" for the drafter). `paidByCredit`: the page chose a
 * founder credit, so no price is shown. `alreadyPaid`: this work was charged at
 * its first step, so the next press costs nothing. `free`: the free questions the page
 * already read from /api/v1/ai/free-question.
 */
export default function AiPointsBar({
  tool,
  query = "",
  recheck = null,
  paidByCredit = false,
  alreadyPaid = false,
  free = null,
  showCost = true,
  individual = false,
  className = "",
}: {
  tool: PointsAvailableTool;
  query?: string;
  recheck?: unknown;
  paidByCredit?: boolean;
  alreadyPaid?: boolean;
  free?: { left: number; total: number } | null;
  /** "later": the head of a wizard; the exact cost is shown beside its run button. */
  showCost?: boolean | "later";
  /** An individual tops up from his wallet (the 100 / 250 packs), others from /pricing; the server's quota says so too. */
  individual?: boolean;
  className?: string;
}) {
  const [answer, setAnswer] = useState<PointsBarAnswer | null | "guest" | "loading">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const params = new URLSearchParams(query);
    params.set("tool", tool);
    params.set("bar", "1");
    fetch(`/api/v1/ai/points-standing?${params.toString()}`, { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) return "guest" as const;
        return r.ok ? parsePointsBarAnswer(await r.json()) : null;
      })
      .then((got) => {
        if (live) setAnswer(got);
      })
      .catch(() => {
        if (live) setAnswer(null);
      });
    return () => {
      live = false;
    };
  }, [tool, query, recheck, attempt]);

  if (answer === "guest") return null;
  const box = `flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[#C8A762]/30 bg-[#C8A762]/[0.06] px-3 py-2 text-[12px] leading-relaxed text-zinc-700 dark:text-zinc-300 ${className}`;
  // The first read only: a re-read keeps the last answer on screen.
  if (answer === "loading") {
    return (
      <p className={box} role="status" data-testid="ai-points-bar">
        جارٍ قراءة رصيدك…
      </p>
    );
  }
  const view = pointsBarView(answer, { paidByCredit, alreadyPaid, free, showCost });

  if (view.state === "failed") {
    return (
      <div className={box} role="status" data-testid="ai-points-bar">
        <span className="font-semibold text-amber-700 dark:text-amber-400">{view.text}</span>
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="font-bold text-[#0B3D2E] underline dark:text-[#C8A762]"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  // Nothing true to say (an admin on the hub): no empty frame.
  if (!view.quota && !view.balance && !view.cost && !view.topup) return null;
  return (
    <div className={box} role="status" aria-label="رصيدك وتكلفة العملية" data-testid="ai-points-bar">
      {view.quota && <span className="font-semibold text-emerald-700 dark:text-emerald-400">{view.quota}</span>}
      {view.balance && <span className="font-semibold">{view.balance}</span>}
      {view.cost && (
        <span className={view.short ? "font-bold text-amber-700 dark:text-amber-400" : ""}>
          {view.cost}
          {view.short ? " — الرصيد لا يكفي" : ""}
        </span>
      )}
      {view.topup && (
        <Link
          href={individual || answer?.planAllowance ? PLAN_ALLOWANCE_TOPUP_HREF : "/pricing"}
          className="ms-auto rounded-lg bg-[#0B3D2E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0B3D2E]/90"
        >
          شحن النقاط
        </Link>
      )}
    </div>
  );
}
