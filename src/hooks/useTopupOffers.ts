"use client";

import { useEffect, useState } from "react";
import { parseTopupOffers, type TopupOffers } from "@/lib/payments/topupOffers";

/**
 * useTopupOffers — the point packs' bonus and the yearly subscriber's discount
 * as the SERVER holds them now (GET /api/v1/pricing/topup-offers; owner v9,
 * 16 Dec 2026). null until the answer arrives, and after a failed or malformed
 * one: a server render (which nginx may cache) never carries an offer, and the
 * card then shows the pack's own points only. One request per page load, shared
 * by every caller (as useVatRegistered).
 */
let shared: Promise<TopupOffers | null> | null = null;

function fetchTopupOffers(): Promise<TopupOffers | null> {
  if (!shared) {
    shared = fetch("/api/v1/pricing/topup-offers", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(parseTopupOffers)
      .catch(() => null);
  }
  return shared;
}

export function useTopupOffers(): TopupOffers | null {
  const [offers, setOffers] = useState<TopupOffers | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchTopupOffers().then((v) => {
      if (!cancelled) setOffers(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return offers;
}
