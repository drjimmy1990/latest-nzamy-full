"use client";

import { useEffect, useState } from "react";
import { seatSaleFromReply } from "./pricingSections";
import type { SeatSaleState } from "./memberPlans";

let failureLogged = false;

/**
 * Whether the named library seats can be bought now, for the signed-in viewer
 * of a seat tab (release 30, track F, review L3): the seats' own API
 * (GET /api/v1/library-seats, track B) — its 503 is the same «not available
 * yet» checkout answers before 20270119_60 runs, and its `canBuy` says
 * whether this manager's account is the one that buys. "unknown" for a guest
 * or while it loads (the cards keep their links; checkout decides); any
 * failure → "unavailable" (logged): no buy button rather than a refused one.
 */
export function useLibrarySeatSale(enabled: boolean): SeatSaleState {
  const [state, setState] = useState<SeatSaleState>("unknown");
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch("/api/v1/library-seats", { cache: "no-store" })
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => null);
        if (live) setState(seatSaleFromReply(res.status, body));
      })
      .catch(() => {
        if (!failureLogged) {
          failureLogged = true;
          console.warn("[pricing] library seats read failed; the seat cards offer no purchase");
        }
        if (live) setState(seatSaleFromReply(null, null));
      });
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled ? state : "unknown";
}
