/**
 * emailCodeChannel.ts — whether the lawyer sign-up may offer the e-mail code
 * (decision.ts `emailChannelAvailable`). Pure, relative ".ts" imports only.
 *
 * Off when the channel is switched off (LAWYER_OTP_EMAIL / e-mail / pepper,
 * providerConfig.ts), for a throwaway address (owner ٢١), and — L-36 /
 * QA13-01, release 18 — for an e-mail-less lawyer, whose account e-mail is the
 * no-email placeholder (src/lib/auth/noEmail.ts). He is never asked for the
 * e-mail code: his confirmed mobile (the WhatsApp sign-up code) is the path.
 */
import { isNoEmailAddress } from "../auth/noEmail.ts";
import { isThrowawayEmail } from "./throwawayEmail.ts";

export function emailCodeChannelAvailable(channelOn: boolean, accountEmail: string | null | undefined): boolean {
  return channelOn && !isThrowawayEmail(accountEmail) && !isNoEmailAddress(accountEmail);
}
