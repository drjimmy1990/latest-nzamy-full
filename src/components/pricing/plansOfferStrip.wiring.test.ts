/**
 * L-31 / L-33 wiring (source): the strip sits at the top of the plans step,
 * and a Google individual's last onboarding step mounts the plans step in its
 * signed-in form (the account already exists: no «بعد إنشاء حسابك»).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (...p: string[]) => strip(readFileSync(join(import.meta.dirname, ...p), "utf8")).replace(/\r\n/g, "\n");

const plansStep = read("PlansStep.tsx");
const offerStrip = read("PlansOfferStrip.tsx");
const onboarding = read("..", "..", "app", "onboarding", "page.tsx");

test("PlansStep: the strip above level 1, and above an entry's summary", () => {
  assert.match(plansStep, /import PlansOfferStrip from "@\/components\/pricing\/PlansOfferStrip"/);
  assert.match(plansStep, /const offerStrip = \(\s*<PlansOfferStrip\s+category=\{category\}[\s\S]{0,80}coupon=\{choice\.coupon\}\s+keepForm=\{!signedIn\}/);
  const uses = [...plansStep.matchAll(/\{offerStrip\}/g)].map((m) => m.index!);
  assert.equal(uses.length, 2, "both the entry summary and the full screen");
  assert.ok(uses[0] < plansStep.indexOf('"تغيير الباقة"'), "above the entry summary");
  assert.ok(uses[1] < plansStep.indexOf('"ماذا تريد؟"'), "above level 1");
});

test("PlansStep: signed in, no line says the account is still to be created", () => {
  assert.match(plansStep, /signedIn = false/);
  assert.match(plansStep, /signedIn\s*\?\s*"تختار الخدمة من قائمة الخدمات، ويظهر سعرها قبل الطلب\. ليست اشتراكاً\."/);
  assert.match(plansStep, /signedIn\s*\?\s*"لم تختر باقة: تكمل بالكود وحده، ويُوجَّه إلى ما يخصّه\."/);
  assert.match(plansStep, /signedIn && note === "checked-later"/);
});

test("PlansOfferStrip: server offers with their end date and «استخدم العرض»; proposed ones dashed «قريباً», no link", () => {
  assert.match(offerStrip, /useOffers\(cfg\.live\)/);
  assert.match(offerStrip, /offerEndsLineAr\(o\.endsAt\)/);
  assert.match(offerStrip, /offerChoiceFor\(category, o, coupon\)/);
  assert.match(offerStrip, /"استخدم العرض"/);
  assert.match(offerStrip, /reportOfferEvent\(o\.id, "click"\)/);
  const proposed = offerStrip.slice(offerStrip.indexOf("cfg.proposed.map"));
  assert.match(proposed, /border-dashed/);
  assert.match(proposed, /"قريباً"/);
  assert.doesNotMatch(proposed, /href=|<button|<a\b/, "a proposed offer is never a link or a button");
  assert.match(offerStrip, /target=\{keepForm \? "_blank" : undefined\}/, "on a sign-up form a link opens beside it, so the form is kept");
});

test("onboarding: an individual with nothing waiting gets the plans on the last step", () => {
  assert.match(onboarding, /import PlansStep from "@\/components\/pricing\/PlansStep"/);
  assert.match(onboarding, /onboardingPlansCategory\(finalUserType, keptNext !== null, requestedPlan !== null, confirmedProvider\)/);
  assert.match(onboarding, /claim\?\.ok && claimed === pickerId/);
  assert.match(onboarding, /claimed === "lawyer" && claim\.practiceKind === "advocate"/);
  assert.match(onboarding, /claimed === "firm" && claim\.firmKind/);
  assert.match(onboarding, /<PlansStep\s+category=\{plansFor\}[\s\S]{0,200}entryChoice=\{null\}[\s\S]{0,120}signedIn\s/);
  assert.match(onboarding, /plansFor && plansChoiceReady\(plansChoice\) \? nextForChoice\(plansFor, plansChoice\) : null/);
  assert.match(onboarding, /plansFor=\{plansFor\}/);
});
