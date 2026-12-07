"use client";

/**
 * D1 (owner emergency package 2026-12-07): once a free activation succeeded
 * on /checkout, the page's own listed price and its payment consent line go
 * too — the server page wraps them in <HideWhenActivated>, and MoyasarCheckout
 * marks the activation. Outside a provider (the top-up modal) the hook is
 * null and nothing changes. router.refresh() keeps this client state.
 */

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

type CheckoutActivation = { activated: boolean; markActivated: () => void };

const Ctx = createContext<CheckoutActivation | null>(null);

export function CheckoutActivationProvider({ children }: { children: ReactNode }) {
  const [activated, setActivated] = useState(false);
  const value = useMemo(() => ({ activated, markActivated: () => setActivated(true) }), [activated]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The page's activation state, or null outside /checkout's provider. */
export function useCheckoutActivation(): CheckoutActivation | null {
  return useContext(Ctx);
}

/** Its children until a free activation succeeds on this page; `hidden` (review m1: a held-plan refusal) hides them too. */
export function HideWhenActivated({ children, hidden = false }: { children: ReactNode; hidden?: boolean }) {
  const state = useContext(Ctx);
  return hidden || state?.activated ? null : <>{children}</>;
}
