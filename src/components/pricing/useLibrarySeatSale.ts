"use client";

import { useEffect, useState } from "react";
import { bundleFirmFromReply, seatSaleFromReply } from "./pricingSections";
import type { SeatSaleState } from "./memberPlans";

let failureLogged = false;
const UNKNOWN: { sale: SeatSaleState; bundleFirm: boolean } = { sale: "unknown", bundleFirm: false };

/**
 * Whether the named library seats can be bought now, for the signed-in viewer
 * of a seat tab (release 30, track F, review L3): the seats' own API
 * (GET /api/v1/library-seats, track B) — its 503 is the same «not available
 * yet» checkout answers before 20270119_60 runs, and its `canBuy` says
 * whether this manager's account is the one that buys. "unknown" for a guest
 * or while it loads (the cards keep their links; checkout decides); any
 * failure → "unavailable" (logged): no buy button rather than a refused one.
 * `bundleFirm` (owner v10, 19 Dec 2026): the server's word that this firm is
 * on a running bundle, so its seats are 1,990 each; false until it says so.
 */
export function useLibrarySeats(enabled: boolean): { sale: SeatSaleState; bundleFirm: boolean } {
  const [state, setState] = useState<{ sale: SeatSaleState; bundleFirm: boolean }>(UNKNOWN);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch("/api/v1/library-seats", { cache: "no-store" })
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => null);
        if (live) setState({ sale: seatSaleFromReply(res.status, body), bundleFirm: bundleFirmFromReply(res.status, body) });
      })
      .catch(() => {
        if (!failureLogged) {
          failureLogged = true;
          console.warn("[pricing] library seats read failed; the seat cards offer no purchase");
        }
        if (live) setState({ sale: seatSaleFromReply(null, null), bundleFirm: false });
      });
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled ? state : UNKNOWN;
}

/** The sale state alone (/plans). */
export function useLibrarySeatSale(enabled: boolean): SeatSaleState {
  return useLibrarySeats(enabled).sale;
}
