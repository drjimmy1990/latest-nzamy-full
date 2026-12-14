/**
 * noEmail.ts — the no-email identity (release 18, optional lawyer e-mail),
 * the pure core.
 *
 * GoTrue still needs an e-mail for every account, so a lawyer who signs up
 * without one gets a random placeholder on the reserved «.invalid» domain
 * (RFC 2606: it never resolves or registers) — `<uuid>@no-email.invalid`, the
 * same idea as the phone sign-in sink (phoneSignIn.ts). The placeholder is
 * made from crypto.randomUUID() and nothing else: never derived from the
 * phone, never shown to anyone.
 *
 * No sender may ever address it: isPlainEmail (../email/emailAddress.ts), the
 * check every sender runs, refuses this exact domain. emailAddress.ts keeps
 * its own copy of the domain so it stays a leaf (client modules import it and
 * this file imports it); noEmail.test.ts pins the two together.
 *
 * Pure, relative ".ts" imports only, so `node --test` loads it.
 */
import { isPlainEmail } from "../email/emailAddress.ts";
import { PHONE_SIGN_IN_SINK_DOMAIN } from "./phoneSignIn.ts";

/** The reserved domain of the no-email placeholder. */
export const NO_EMAIL_DOMAIN = "no-email.invalid";

/**
 * What a display shows in place of an e-mail when realEmailOrNull is null —
 * the settings profile tab and the admin users list / detail (Task 5). A
 * copied value (a prefill, payment metadata, an audit row) gets nothing, never
 * this label.
 */
export const NO_EMAIL_LABEL_AR = "بلا بريد — يدخل برقم الجوال";

/** The placeholder for an account with no e-mail: pass crypto.randomUUID(). */
export function noEmailAddress(randomId: string): string {
  const id = String(randomId).toLowerCase().replace(/[^0-9a-f-]/g, "");
  if (id.replace(/-/g, "").length < 32) throw new Error("noEmailAddress: a random id is required");
  return `${id}@${NO_EMAIL_DOMAIN}`;
}

/** The domain of an address (after the last «@»), trimmed and lower-cased; "" when there is none. */
function domainOf(addr: string): string {
  const a = addr.trim().toLowerCase();
  const at = a.lastIndexOf("@");
  return at < 0 ? "" : a.slice(at + 1);
}

/** Whether an address is the no-email placeholder: trimmed, any case, the exact domain only. */
export function isNoEmailAddress(addr: unknown): boolean {
  return typeof addr === "string" && domainOf(addr) === NO_EMAIL_DOMAIN;
}

/**
 * The account's real e-mail, trimmed — or null when there is none: empty, the
 * no-email placeholder, the phone sign-in sink, or not one plain address.
 */
export function realEmailOrNull(addr: unknown): string | null {
  if (typeof addr !== "string") return null;
  const a = addr.trim();
  if (!a || isNoEmailAddress(a) || domainOf(a) === PHONE_SIGN_IN_SINK_DOMAIN) return null;
  return isPlainEmail(a) ? a : null;
}
