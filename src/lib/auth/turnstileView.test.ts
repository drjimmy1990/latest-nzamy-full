import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { captchaBlockedMessage, captchaMessage, type CaptchaState } from "./captcha.ts";
import { TURNSTILE_HELP_AR, TURNSTILE_HELP_EN, turnstileLine } from "./turnstileView.ts";

/**
 * L-22 (owner package 12-10): the line under the Turnstile box.
 * «جارٍ تحميل التحقق الأمني…» stayed under the box after it appeared, because
 * the state stays "loading" until a token arrives (the visitor has not ticked
 * the box yet). The line is now for "not drawn yet" only; and a failure says
 * what to do, not only «إعادة المحاولة».
 */

const LOADING: CaptchaState = { status: "loading" };

test("L-22: the loading line shows only while the box is not drawn yet", () => {
  assert.deepEqual(turnstileLine(LOADING, false, true), { kind: "loading", text: captchaMessage("loading", true) });
  assert.deepEqual(turnstileLine(LOADING, false, false), { kind: "loading", text: captchaMessage("loading", false) });
});

test("L-22: once the box is drawn and waits for the visitor, no line at all (no stuck «جارٍ التحميل»)", () => {
  assert.deepEqual(turnstileLine(LOADING, true, true), { kind: "none" });
  assert.deepEqual(turnstileLine(LOADING, true, false), { kind: "none" });
});

test("L-22: a token, or captcha off, shows nothing", () => {
  assert.deepEqual(turnstileLine({ status: "ready", token: "tok" }, true, true), { kind: "none" });
  assert.deepEqual(turnstileLine({ status: "off" }, false, true), { kind: "none" });
});

test("L-22: expiry keeps its hint, drawn or not", () => {
  const expired: CaptchaState = { status: "expired" };
  for (const rendered of [true, false]) {
    assert.deepEqual(turnstileLine(expired, rendered, true), { kind: "hint", text: captchaBlockedMessage(expired, true) });
  }
});

test("L-22: every failure says why AND what to do (reload, connection, ad blocker, another browser)", () => {
  for (const reason of ["script", "challenge", "unsupported", "timeout"] as const) {
    const state: CaptchaState = { status: "error", reason };
    for (const rendered of [true, false]) {
      assert.deepEqual(turnstileLine(state, rendered, true), {
        kind: "error",
        text: captchaBlockedMessage(state, true),
        help: TURNSTILE_HELP_AR,
      }, reason);
      assert.deepEqual(turnstileLine(state, rendered, false), {
        kind: "error",
        text: captchaBlockedMessage(state, false),
        help: TURNSTILE_HELP_EN,
      }, reason);
    }
  }
  assert.match(TURNSTILE_HELP_AR, /أعد تحميل الصفحة/);
  assert.match(TURNSTILE_HELP_AR, /الاتصال/);
  assert.match(TURNSTILE_HELP_AR, /مانع الإعلانات/);
  assert.match(TURNSTILE_HELP_AR, /Chrome/);
  assert.match(TURNSTILE_HELP_AR, /Safari/);
  assert.match(TURNSTILE_HELP_AR, /واتساب/);
  assert.match(TURNSTILE_HELP_EN, /reload/i);
  assert.match(TURNSTILE_HELP_EN, /ad blocker/i);
});

// ── Wiring (source checks): the hook and the widget ─────────────────────────

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("L-22 wiring: the hook marks the box drawn only when render returns an id, else fails into the retry alert", () => {
  const hook = read("../../components/auth/useTurnstile.ts");
  assert.match(hook, /const \[rendered, setRendered\] = useState\(false\)/);
  assert.match(hook, /if \(id\) \{\s*widgetIdRef\.current = id;\s*setRendered\(true\);\s*\} else \{\s*fail\("challenge"\);\s*\}/);
  assert.match(hook, /return \{ state, rendered, token: captchaTokenFor\(state\), containerRef, spend, retry \}/);
});

test("L-22 wiring: a theme or language switch does not redraw the box (an unused token is kept)", () => {
  const hook = read("../../components/auth/useTurnstile.ts");
  // The draw effect depends on the container and the retry counter only; the
  // look is read from a ref at draw time.
  assert.match(hook, /\}, \[container, renderNonce\]\);/);
  assert.doesNotMatch(hook, /\[container, isAr, theme, action, renderNonce\]/);
  assert.match(hook, /const look = lookRef\.current;/);
  assert.match(hook, /theme: look\.theme,/);
  assert.match(hook, /language: look\.isAr \? "ar" : "en",/);
  assert.match(hook, /action: look\.action,/);
});

test("L-22 wiring: the widget draws its line from turnstileLine and keeps its props", () => {
  const widget = read("../../components/auth/TurnstileWidget.tsx");
  assert.match(widget, /export function TurnstileWidget\(\{ control, isAr \}: \{ control: TurnstileControl; isAr: boolean \}\)/);
  assert.match(widget, /turnstileLine\(state, rendered, isAr\)/);
  assert.doesNotMatch(widget, /state\.status === "loading" &&/);
  assert.match(widget, /\{line\.help\}/);
});
