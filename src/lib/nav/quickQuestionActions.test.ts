/**
 * quickQuestionActions.test.ts — profile review 2026-12-10, item E-04: the
 * welcome banner offers the quick legal question only while tool-status has
 * not switched it off, for EVERY role's entry (OnboardingBanner.tsx).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/quickQuestionActions.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isQuickQuestionHref, withoutQuickQuestionActions } from "./quickQuestionActions.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

interface BannerAction { label: string; href: string; primary: boolean }

/** Every role entry of ROLE_CONTENT and its actions, read from the source as written. */
function bannerEntries(): Map<string, BannerAction[]> {
  const banner = read("../../components/OnboardingBanner.tsx");
  const content = /const ROLE_CONTENT[\s\S]*?\n\};/.exec(banner)?.[0] ?? "";
  const entries = new Map<string, BannerAction[]>();
  for (const [, role, body] of content.matchAll(/\n {2}(\w+): \{([\s\S]*?)\n {2}\},?/g)) {
    const actions = [...body.matchAll(/\{ label: "([^"]+)", href: "([^"]+)"(, primary: true)? \}/g)]
      .map(([, label, href, primary]) => ({ label, href, primary: !!primary }));
    entries.set(role, actions);
  }
  return entries;
}

/** Wording that names the quick question («سؤال قانوني سريع», «استشارة سريعة», «المجيب السريع»). */
const QUICK_WORDING = /سريع/;

test("isQuickQuestionHref: /ai/assistant with mode=quick only", () => {
  for (const href of ["/ai/assistant?mode=quick", "/ai/assistant/?mode=quick", "/ai/assistant?x=1&mode=quick", "/ai/assistant?mode=quick#top"]) {
    assert.equal(isQuickQuestionHref(href), true, href);
  }
  for (const href of ["/ai/assistant", "/ai/assistant?mode=full", "/ai/draft?mode=quick", "/ai/assistant-x?mode=quick", "", null, undefined]) {
    assert.equal(isQuickQuestionHref(href), false, String(href));
  }
});

test("withoutQuickQuestionActions: only a «no» from tool-status drops them; null and yes keep the list as written", () => {
  const actions = [
    { label: "صياغة تقرير", href: "/ai/draft?mode=report" },
    { label: "سؤال قانوني سريع", href: "/ai/assistant?mode=quick" },
  ];
  assert.equal(withoutQuickQuestionActions(actions, null), actions, "not answered yet");
  assert.equal(withoutQuickQuestionActions(actions, true), actions);
  assert.deepEqual(withoutQuickQuestionActions(actions, false), [actions[0]]);
  const none = [{ label: "أضف أول قضية", href: "/dashboard/lawyer/cases" }];
  assert.equal(withoutQuickQuestionActions(none, false), none, "nothing goes: the same array");
});

test("E-04: every role's entry is read, and each quick-question action sits behind the tool switch", () => {
  const entries = bannerEntries();
  assert.deepEqual(
    [...entries.keys()].sort(),
    ["business", "client", "firm", "government", "lawyer", "micro", "ngo", "provider"],
  );
  const withQuick: string[] = [];
  for (const [role, actions] of entries) {
    assert.ok(actions.length > 0, `${role}: its actions were read`);
    const quick = actions.filter((a) => isQuickQuestionHref(a.href) || QUICK_WORDING.test(a.label));
    if (quick.length > 0) withQuick.push(role);
    // Every action that names or opens the quick question is recognised by its address…
    for (const a of quick) assert.ok(isQuickQuestionHref(a.href), `${role}: «${a.label}» (${a.href}) escapes the check`);
    // …so with the tool switched off none is left, and every other action stays in order.
    const off = withoutQuickQuestionActions(actions, false);
    assert.deepEqual(off, actions.filter((a) => !quick.includes(a)), role);
    assert.equal(off.some((a) => isQuickQuestionHref(a.href)), false, role);
    // Not answered yet, or open: the entry as written.
    assert.equal(withoutQuickQuestionActions(actions, null), actions, role);
    assert.equal(withoutQuickQuestionActions(actions, true), actions, role);
  }
  // Pinned so the check cannot pass on an empty reading.
  assert.deepEqual(withQuick.sort(), ["client", "government", "micro", "ngo", "provider"]);
  // The government and NGO entries are left with no action: their text shows without buttons.
  assert.deepEqual(withoutQuickQuestionActions(entries.get("government") ?? [], false), []);
  assert.deepEqual(withoutQuickQuestionActions(entries.get("ngo") ?? [], false), []);
});

test("E-04: the banner draws the filtered actions, asks tool-status for the quick question, and draws no empty button row", () => {
  const banner = read("../../components/OnboardingBanner.tsx");
  assert.match(banner, /import \{ useToolUsable \} from "@\/hooks\/useToolUsable";/);
  assert.match(banner, /import \{ withoutQuickQuestionActions \} from "@\/lib\/nav\/quickQuestionActions";/);
  assert.match(banner, /const quickAnswerUsable = useToolUsable\("quick-answer"\);/);
  // The hook runs before the early return (hooks run on every render).
  assert.ok(banner.indexOf('useToolUsable("quick-answer")') < banner.indexOf("if (!content) return null;"));
  assert.match(banner, /const actions = withoutQuickQuestionActions\(content\?\.actions \?\? \[\], quickAnswerUsable\)\.filter\(a => \{/);
  assert.match(banner, /\{actions\.length > 0 && \(\s*<div className="flex flex-wrap gap-2 mt-3">\s*\{actions\.map\(\(a\) => \(/);
  assert.doesNotMatch(banner, /content\.actions\.map\(/, "the unfiltered list is never drawn");
  // Props unchanged.
  assert.match(banner, /interface OnboardingBannerProps \{\n {2}firmActions\?: \{ invite: boolean; create: boolean; settings: boolean \};\n {2}hearingLock\?: React\.ReactNode;\n {2}role: RoleKey;\n {2}name\?: string;\n {2}isDark: boolean;\n\}/);
});
