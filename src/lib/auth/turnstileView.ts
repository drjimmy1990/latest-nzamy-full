/**
 * The line under the Turnstile box — owner package 12-10, L-22. Pure: no
 * React, no DOM, so `node --test` loads it as it is (turnstileView.test.ts).
 *
 * The state machine (captcha.ts) keeps "loading" until a token arrives, and
 * with a visible box that means until the visitor ticks it. So the loading
 * line now depends on a second fact the hook knows: has the box been drawn
 * (`rendered`)? Once it is on screen it shows its own progress; a line under
 * it saying «جارٍ تحميل التحقق الأمني…» only looked stuck.
 *
 * A failure keeps its reason and the retry button, and adds what to do when
 * retrying does not help: campaign links are opened from WhatsApp, whose
 * in-app browser is where Turnstile fails most.
 */

import { captchaBlockedMessage, captchaMessage } from "./captcha.ts";
import type { CaptchaState } from "./captcha.ts";

export const TURNSTILE_HELP_AR =
  "إن تكرر ذلك: أعد تحميل الصفحة وتحقّق من الاتصال، أو أوقف مانع الإعلانات، أو افتح الرابط في متصفح Chrome أو Safari بدل متصفح واتساب أو التطبيق.";
export const TURNSTILE_HELP_EN =
  "If it keeps failing: reload the page and check your connection, turn off any ad blocker, or open the link in Chrome or Safari instead of WhatsApp's or another app's browser.";

export type TurnstileLine =
  | { kind: "none" }
  | { kind: "loading"; text: string } // the box is not on screen yet
  | { kind: "hint"; text: string } // the token expired; Turnstile is refreshing it
  | { kind: "error"; text: string; help: string }; // shown with the retry button

/** What to show under the box, given the state and whether the box is drawn. */
export function turnstileLine(state: CaptchaState, rendered: boolean, isAr: boolean): TurnstileLine {
  switch (state.status) {
    case "off":
    case "ready":
      return { kind: "none" };
    case "loading":
      return rendered ? { kind: "none" } : { kind: "loading", text: captchaMessage("loading", isAr) };
    case "expired":
      return { kind: "hint", text: captchaBlockedMessage(state, isAr) ?? "" };
    case "error":
      return {
        kind: "error",
        text: captchaBlockedMessage(state, isAr) ?? "",
        help: isAr ? TURNSTILE_HELP_AR : TURNSTILE_HELP_EN,
      };
  }
}
