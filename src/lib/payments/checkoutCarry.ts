/**
 * checkoutCarry.ts — release 30 (owner v9, 16 Dec 2026, file 10 §4): the
 * campaign's name and the page the buyer came from, kept in /checkout's own
 * address through the sign-in redirect (`next` carries the whole address
 * through sign-in and sign-up, signupNext.ts).
 *
 * `campaign` is a label only: the item decides the price and the seat.
 * `returnTo` is a path on this site (carriedNext), never a sign-in page or
 * another checkout; it is only a link back.
 *
 * Pure, relative imports only: `node --test` loads it (founderPlanCards.test.ts).
 */
import { carriedNext } from "../auth/signupNext.ts";

type Param = string | string[] | undefined;
const MAX_RETURN = 300;

export function checkoutCarry(sp: { campaign?: Param; returnTo?: Param }): { campaign: string | null; returnTo: string | null; query: string } {
  const campaign = typeof sp.campaign === "string" && /^[a-z0-9-]{1,64}$/i.test(sp.campaign) ? sp.campaign : null;
  const path = typeof sp.returnTo === "string" && sp.returnTo.length <= MAX_RETURN ? carriedNext(sp.returnTo) : null;
  const returnTo = path && !/^\/checkout(?:[/?#]|$)/i.test(path) ? path : null;
  const query = `${campaign ? `&campaign=${encodeURIComponent(campaign)}` : ""}${returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : ""}`;
  return { campaign, returnTo, query };
}
