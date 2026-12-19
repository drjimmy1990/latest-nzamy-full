"use client";

import { useEffect, useState } from "react";
import { usePaymentsStatus } from "@/hooks/usePaymentsStatus";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useTopupOffers } from "@/hooks/useTopupOffers";
import { useFounderPlanStatus } from "@/hooks/useFounderPlanStatus";
import { useUser } from "@/hooks/useUser";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseMode } from "@/lib/services/api";
import {
  indAiActiveFrom,
  indAiYearlyFrom,
  individualTopupButtons,
  individualTopupCardState,
  individualTopupFor,
  type IndividualTopupCardState,
  type TopupButton,
} from "@/lib/payments/individualTopup";
import { saleGatewayPaused } from "@/lib/payments/checkoutView";

export interface IndividualTopupView {
  state: IndividualTopupCardState;
  buttons: TopupButton[];
  /** «البيع متوقف مؤقتاً» under the buttons. */
  paused: boolean;
}

/**
 * useIndividualTopup — the wallet's top-up card, decided once (l26). The
 * wallet page reads it for its line («…أدناه» only while the card is drawn,
 * else no pointer to points at all) and hands it to IndividualTopupCard,
 * so the session, the ind-ai read, tool-status and the gateway status are
 * each fetched once. The rule is individualTopupCardState; the reads are
 * IndividualTopupCard's own from l19/l20 (his `subscriptions` rows through
 * RLS — indAiActiveFrom — and the quick answer's tool-status), moved here.
 * Without Supabase (demo mode) there is no ind-ai read and no card, as before.
 */
export function useIndividualTopup(): IndividualTopupView {
  const user = useUser();
  const payments = usePaymentsStatus();
  const quickAnswerUsable = useToolUsable("quick-answer");
  // owner v9 (16 Dec 2026): the packs' live bonus, and the yearly subscriber's discount
  const offers = useTopupOffers();
  // release 30: a client founder's 15 % when it is the bigger one
  const { discountBps } = useFounderPlanStatus();
  const individual = !user.loading && user.isLoggedIn && individualTopupFor(user.userType);
  const userId = user.userId ?? null;
  const [indAi, setIndAi] = useState<{ userId: string; active: boolean; yearly: boolean } | null>(null);
  useEffect(() => {
    if (!individual || !userId || !isSupabaseMode) return;
    let live = true;
    createClient()
      .from("subscriptions")
      .select("plan_id, status, current_period_start, current_period_end, billing_cycle")
      .eq("user_id", userId)
      .eq("status", "active")
      .eq("plan_id", "ind-ai")
      .then(
        ({ data, error }) => {
          if (live) setIndAi({ userId, active: !error && indAiActiveFrom(data, Date.now()), yearly: !error && indAiYearlyFrom(data, Date.now()) });
        },
        () => {
          if (live) setIndAi({ userId, active: false, yearly: false });
        },
      );
    return () => {
      live = false;
    };
  }, [individual, userId]);

  const buttons = individualTopupButtons(payments, true, offers, indAi?.userId === userId && indAi?.yearly === true, discountBps);
  const state: IndividualTopupCardState = !isSupabaseMode
    ? "hidden"
    : individualTopupCardState({
        userLoading: user.loading,
        signedIn: user.isLoggedIn,
        userType: user.userType,
        userId,
        indAi,
        quickAnswerUsable,
        buttons: buttons.length,
      });
  return { state, buttons, paused: !payments.loading && saleGatewayPaused(payments) };
}
