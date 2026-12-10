/**
 * clientHome.w3.test.ts — the individual's home and the summary route behind
 * it (profile audit 2026-12-10, wave 3: C-03, C-10, C-17).
 *
 *   - C-03: /api/v1/dashboard/summary reads `error` on every query and names
 *     each section it could not read in `unavailable`; the home says
 *     «تعذّرت القراءة» on that card instead of «nothing».
 *   - C-10: the next appointment is the soonest OPEN consultation — a
 *     cancelled, completed or no-show row is not one; zero rows is not an error.
 *   - C-17: while the admin keeps the quick question closed, neither the home
 *     card nor the booking wizard's AI card opens it.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/client/clientHome.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { unavailableSections } from "./_summarySections.ts";

const SRC = join(import.meta.dirname, "..", "..", "..");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (rel: string) => strip(readFileSync(join(SRC, rel), "utf8"));

test("C-03: unavailableSections reads only the route's string list", () => {
  assert.deepEqual([...unavailableSections({ unavailable: ["activeCases", "nextAppointment"] })], ["activeCases", "nextAppointment"]);
  assert.equal(unavailableSections({ unavailable: [] }).size, 0);
  // an older response without the key, or a malformed one, names nothing
  assert.equal(unavailableSections({}).size, 0);
  assert.equal(unavailableSections(null).size, 0);
  assert.equal(unavailableSections({ unavailable: "activeCases" }).size, 0);
  assert.deepEqual([...unavailableSections({ unavailable: ["subscription", 3, null] })], ["subscription"]);
});

test("C-03: every summary query reads its error and the reply names the unread sections", () => {
  const route = read("app/api/v1/dashboard/summary/route.ts");
  // seven sections, each reported by name when its read fails
  for (const section of ["activeCases", "nextAppointment", "recentMessages", "subscription", "communityPreview", "walletBalance", "unreadNotifications"]) {
    assert.match(route, new RegExp(`markUnavailable\\("${section}"`), section);
  }
  assert.match(route, /unavailable,/, "the reply carries the list");
  // no arm drops the error any more
  assert.doesNotMatch(route, /\.then\(\(\{ data, count \}\)/);
  assert.doesNotMatch(route, /\.then\(\(\{ data \}\)/);
  assert.doesNotMatch(route, /\.then\(\(\{ count \}\)/);
  // the plan arm keeps the rule getUserTier uses (effectiveTier.test.ts)
  assert.match(route, /currentPlanRow\(\(data as ActivePlanRow\[\] \| null\) \?\? \[\], Date\.now\(\), TIER_RANK\)/);
});

test("C-10: the next appointment is the soonest open consultation; none is not a failure", () => {
  const route = read("app/api/v1/dashboard/summary/route.ts");
  assert.match(route, /\.not\("status", "in", "\(cancelled,completed,no_show\)"\)/);
  assert.match(route, /\.maybeSingle\(\)/);
  assert.doesNotMatch(route, /\.single\(\)/, "zero rows answers an error with .single()");
  const home = read("app/dashboard/client/page.tsx");
  assert.match(home, /"no_show"/, "the page's own guard knows the fifth status too");
});

test("C-03: the home says a card could not be read instead of drawing it empty", () => {
  const home = read("app/dashboard/client/page.tsx");
  assert.match(home, /unavailableSections\(summary\)/);
  assert.match(home, /unread\.has\("activeCases"\)/);
  assert.match(home, /unread\.has\("nextAppointment"\)/);
  assert.match(home, /unread\.has\("subscription"\)/);
  assert.match(home, /تعذّرت قراءة قضاياك/);
  assert.match(home, /تعذّرت قراءة موعدك القادم/);
  assert.match(home, /تعذّرت قراءة باقتك/);
  // «لا يوجد موعد قادم» only when the appointment was really read
  const empty = home.indexOf("لا يوجد موعد قادم");
  const guard = home.lastIndexOf("{!NEXT_APPOINTMENT", empty);
  assert.ok(guard > 0);
  assert.match(home.slice(guard, empty), /!appointmentUnavailable/);
});

test("C-17: a closed quick question is opened neither from the home card nor from the wizard", () => {
  const home = read("app/dashboard/client/page.tsx");
  assert.match(home, /const quickAnswerOpen = useToolUsable\("quick-answer"\);/);
  assert.match(home, /\.\.\.\(quickAnswerOpen === false \? \[\] : \[\{\s*label: "سؤال قانوني سريع",\s*href: "\/ai\/assistant\?mode=quick"/);
  // the box at the foot keeps its own gate
  assert.match(home, /\{quickAnswerOpen !== false && \(/);
  const wizard = read("app/dashboard/client/consultation/new/page.tsx");
  assert.match(wizard, /const quickAnswerOpen = useToolUsable\("quick-answer"\);/);
  assert.match(wizard, /const aiCardShown = !\(aiConsultSoon && quickAnswerOpen === false\);/);
  // the AI card (the only push to the quick question) sits inside the gate
  const gate = wizard.indexOf("{aiCardShown && (");
  const push = wizard.indexOf("router.push(AI_QUICK_ANSWER_HREF)");
  assert.ok(gate > 0 && push > gate, "the AI card is drawn only under aiCardShown");
  assert.equal((wizard.match(/router\.push\(AI_QUICK_ANSWER_HREF\)/g) ?? []).length, 1);
});
