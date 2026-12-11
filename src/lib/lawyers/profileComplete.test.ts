/**
 * profileComplete.test.ts — L-36 (owner package 12-11; the user's decision 2):
 * a lawyer appears in the public lawyers' directory only once his profile is
 * complete — a city, at least one specialty and years of experience > 0. One
 * rule (profileComplete.ts), read by the directory's filters, the city pages'
 * re-check and the dashboard notice.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyers/profileComplete.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COMPLETE_PROFILE_PATH,
  DIRECTORY_COMPLETE_FILTERS,
  PROFILE_GAP_LABEL_AR,
  directoryRowComplete,
  lawyerProfileComplete,
  lawyerProfileGaps,
  onlyCompleteProfiles,
  profileCompletionNotice,
  profileGapsFromReply,
  type ProfileGap,
} from "./profileComplete.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

const FULL = { city: "الرياض", specialties: ["عمالي"], yearsExperience: 5 };

test("complete = a city, at least one specialty and years of experience > 0", () => {
  assert.deepEqual(lawyerProfileGaps(FULL), []);
  assert.equal(lawyerProfileComplete(FULL), true);
  // the order is the notice's: المدينة، التخصصات، سنوات الخبرة
  assert.deepEqual(lawyerProfileGaps({ city: null, specialties: null, yearsExperience: null }), ["city", "specialties", "experience"]);
  assert.equal(lawyerProfileComplete({ city: null, specialties: null, yearsExperience: null }), false);
});

test("each gap alone is named alone; blank and zero are not stated", () => {
  for (const city of [null, undefined, "", "   ", 7]) {
    assert.deepEqual(lawyerProfileGaps({ ...FULL, city }), ["city"], String(city));
  }
  for (const specialties of [null, undefined, [], [""], ["  ", null], "عمالي"]) {
    assert.deepEqual(lawyerProfileGaps({ ...FULL, specialties }), ["specialties"], JSON.stringify(specialties));
  }
  // 0 is «not stated» (20270106_10: the sign-up no longer sends a band, so the row keeps 0)
  for (const yearsExperience of [0, -1, null, undefined, Number.NaN, "5"]) {
    assert.deepEqual(lawyerProfileGaps({ ...FULL, yearsExperience }), ["experience"], String(yearsExperience));
  }
  // «أخرى» is a city the lawyer chose; one specialty is enough; one year is enough
  assert.deepEqual(lawyerProfileGaps({ city: "أخرى", specialties: ["", "تجاري"], yearsExperience: 1 }), []);
});

test("the directory row (profiles + the lawyer_profiles embed, object or one-element array) is read the same way", () => {
  const lp = { specialties: ["تجاري"], years_experience: 10 };
  assert.equal(directoryRowComplete({ city: "جدة", lawyer_profiles: lp }), true);
  assert.equal(directoryRowComplete({ city: "جدة", lawyer_profiles: [lp] }), true);
  assert.equal(directoryRowComplete({ city: "جدة", lawyer_profiles: { ...lp, years_experience: 0 } }), false);
  assert.equal(directoryRowComplete({ city: "", lawyer_profiles: lp }), false);
  assert.equal(directoryRowComplete({ city: "جدة", lawyer_profiles: { ...lp, specialties: [] } }), false);
  assert.equal(directoryRowComplete({ city: "جدة", lawyer_profiles: null }), false);
  assert.equal(directoryRowComplete(null), false);
});

test("the query filters: one per gap, in PostgREST terms, applied in order", () => {
  assert.deepEqual(
    DIRECTORY_COMPLETE_FILTERS.map((f) => f.gap).sort(),
    (["city", "experience", "specialties"] as ProfileGap[]).sort(),
  );
  const calls: unknown[][] = [];
  const fake = {
    filter(column: string, operator: string, value: unknown) {
      calls.push([column, operator, value]);
      return fake;
    },
  };
  assert.equal(onlyCompleteProfiles(fake), fake);
  assert.deepEqual(calls, [
    // profiles.city — the column the directory shows (not lawyer_profiles.city); NULL <> '' drops NULL too
    ["city", "neq", ""],
    // an empty array is no specialty; NULL drops out the same way
    ["lawyer_profiles.specialties", "neq", "{}"],
    ["lawyer_profiles.years_experience", "gt", 0],
  ]);
});

test("the notice: nothing when complete; otherwise what is missing, the directory sentence and the way to fill it", () => {
  assert.equal(profileCompletionNotice([]), null);
  const all = profileCompletionNotice(["city", "specialties", "experience"])!;
  assert.equal(all.title, "ملفك المهني غير مكتمل");
  assert.equal(all.body, "لن يظهر ملفك في دليل المحامين حتى تُكمل: المدينة، التخصصات، سنوات الخبرة.");
  assert.equal(all.href, COMPLETE_PROFILE_PATH);
  assert.equal(all.hrefLabel, "أكمل ملفك");
  assert.equal(profileCompletionNotice(["experience"])!.body, "لن يظهر ملفك في دليل المحامين حتى تُكمل: سنوات الخبرة.");
  assert.deepEqual(PROFILE_GAP_LABEL_AR, { city: "المدينة", specialties: "التخصصات", experience: "سنوات الخبرة" });
});

test("the link opens the editor that holds all three fields", () => {
  assert.equal(COMPLETE_PROFILE_PATH, "/dashboard/lawyer/profile/edit");
  const edit = read("src/app/dashboard/lawyer/profile/edit/page.tsx");
  assert.match(edit, /set\("city", e\.target\.value\)/);
  assert.match(edit, /set\("specialties", e\.target\.value\)/);
  assert.match(edit, /set\("years_experience", e\.target\.value\)/);
});

test("wiring: the directory route and the city read filter in the query and re-check every row", () => {
  const route = read("src/app/api/v1/lawyers/route.ts");
  assert.match(route, /import \{ directoryRowComplete, onlyCompleteProfiles \} from "@\/lib\/lawyers\/profileComplete";/);
  // in the query, before the count is taken — `total` counts the same rows (find-lawyer reads it)
  assert.match(route, /query = onlyCompleteProfiles\(query\);/);
  assert.ok(route.indexOf("onlyCompleteProfiles(query)") < route.indexOf("await query;"));
  assert.match(route, /\.filter\(directoryRowComplete\);/);
  const city = read("src/app/lawyers/in/_cityData.ts");
  assert.match(city, /import \{ onlyCompleteProfiles \} from "@\/lib\/lawyers\/profileComplete";/);
  assert.match(city, /onlyCompleteProfiles\(/);
  const pure = read("src/lib/lawyers/cityPages.ts");
  assert.match(pure, /import \{ directoryRowComplete \} from "\.\/profileComplete\.ts";/);
  assert.match(pure, /if \(!directoryRowComplete\(r\)\) return null;/);
});

test("the dashboard reads its own profile reply: the gaps, or nothing when the record could not be read", () => {
  const full = { profile: { city: "الرياض" }, roleProfile: { specialties: ["تجاري"], years_experience: 5 } };
  assert.deepEqual(profileGapsFromReply(full), []);
  // a new lawyer after L-36: nothing filled yet
  assert.deepEqual(
    profileGapsFromReply({ profile: { city: null }, roleProfile: { specialties: [], years_experience: 0 } }),
    ["city", "specialties", "experience"],
  );
  // the directory's city is profiles.city — lawyer_profiles.city alone does not count
  assert.deepEqual(
    profileGapsFromReply({ profile: { city: "" }, roleProfile: { city: "جدة", specialties: ["تجاري"], years_experience: 3 } }),
    ["city"],
  );
  // a failed or missing read claims nothing (no notice rather than a wrong one)
  assert.equal(profileGapsFromReply({ ...full, roleProfileReadFailed: true }), null);
  assert.equal(profileGapsFromReply({ profile: { city: "الرياض" }, roleProfile: null }), null);
  assert.equal(profileGapsFromReply({ roleProfile: full.roleProfile }), null, "no profiles row read");
  for (const bad of [null, undefined, "x", 3, []]) assert.equal(profileGapsFromReply(bad), null, String(bad));
});

test("wiring: the lawyer dashboard shows the notice from its one profile read, never to a consultant", () => {
  const page = read("src/app/dashboard/lawyer/page.tsx");
  assert.match(page, /import ProfileCompletionNotice from "\.\/_components\/ProfileCompletionNotice";/);
  assert.match(page, /setProfileGaps\(profileGapsFromReply\(res\)\);/);
  assert.match(page, /\{!isConsultant && <ProfileCompletionNotice gaps=\{profileGaps\} \/>\}/);
  // after the onboarding welcome, before the header
  assert.ok(page.indexOf("<OnboardingBanner") < page.indexOf("<ProfileCompletionNotice"));
  const notice = read("src/app/dashboard/lawyer/_components/ProfileCompletionNotice.tsx");
  assert.match(notice, /profileCompletionNotice\(gaps \?\? \[\]\)/);
  assert.match(notice, /<Link href=\{notice\.href\}/);
  // the dark-mode trap: gray-50/100/200 are dark surfaces in this app
  assert.doesNotMatch(notice, /\bgray-(50|100|200)\b/);
});
