"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { FOUNDER_MEMO_BRIDGE } from "@/lib/campaigns/lawsOfferV4";
import { LIBRARY_TRIAL_VIEWER_ENDPOINT, parseLibraryTrialViewer } from "@/lib/campaigns/libraryTrialOffer";

/**
 * The 6 + 1 = 7 bridge on /founder (l21, owner v4.5 «07_استقاء…» §3 item ٢):
 * «a clear line for the subscriber who comes back from the library offer».
 * Shown ONLY to a signed-in lawyer whose library offer is running or used
 * (GET /api/v1/library/trial → trial_active / redeemed), so the page keeps
 * no banner of that offer for anyone else (the owner's other rule on
 * /founder). Nothing renders on the server or while the answer is read.
 */
export function FounderMemoBridge() {
  const { loading, isLoggedIn } = useUser();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (loading || !isLoggedIn) return;
    let alive = true;
    fetch(LIBRARY_TRIAL_VIEWER_ENDPOINT, { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(async (res) => parseLibraryTrialViewer(res.ok, await res.json().catch(() => null)))
      .catch(() => "unknown" as const)
      .then((v) => {
        if (alive) setShow(v === "trial_active" || v === "redeemed");
      });
    return () => {
      alive = false;
    };
  }, [loading, isLoggedIn]);

  if (!show) return null;
  return (
    <div className="mt-6 rounded-[20px] border border-[#E8CF8A] bg-[#FFF3D6] p-5 text-[#5C4200]" data-light-surface>
      <p className="font-brand text-xl font-extrabold text-[#0B3D2E]">{FOUNDER_MEMO_BRIDGE.title}</p>
      <p className="mt-1.5 text-[15.5px] leading-relaxed">{FOUNDER_MEMO_BRIDGE.text}</p>
    </div>
  );
}
