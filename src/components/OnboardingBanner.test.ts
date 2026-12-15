/**
 * OnboardingBanner.test.ts — profile review 2026-12-10, items E-01 and E-04.
 *
 * The legal library is closed by default to government and NGO accounts
 * (accountAccess.ts LIBRARY_ACCESS_DEFAULTS), so their first-visit banner
 * offers only what those accounts open today: the quick legal question. No
 * library link and no library wording, so the banner is drawn again on both
 * homes whatever the library lock says. The homes draw it only while the
 * quick question — its one action — has not been switched off.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/OnboardingBanner.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** Every role block of ROLE_CONTENT: role → its text (headline, body, actions). */
function roleBlocks(): Map<string, string> {
  const banner = read("./OnboardingBanner.tsx");
  const content = /const ROLE_CONTENT[\s\S]*?\n\};/.exec(banner)?.[0] ?? "";
  return new Map([...content.matchAll(/\n {2}(\w+): \{([\s\S]*?)\n {2}\},?/g)].map((m) => [m[1], m[2]]));
}

const LIBRARY_LINK = /href: "\/(?:laws|precedents|book)(?:[/?"])/;
const LIBRARY_WORDING = /المكتبة|الأنظمة واللوائح/;

test("E-01: every role's banner is read, and the government and NGO ones neither link nor mention the library", () => {
  const blocks = roleBlocks();
  assert.deepEqual(
    [...blocks.keys()].sort(),
    ["business", "client", "firm", "government", "lawyer", "micro", "ngo", "provider"],
  );
  for (const role of ["government", "ngo"]) {
    const block = blocks.get(role) ?? "";
    assert.ok(block.includes("headline:") && block.includes("body:") && block.includes("actions:"), `${role}: the block was read`);
    assert.doesNotMatch(block, LIBRARY_LINK, `${role}: no library link`);
    assert.doesNotMatch(block, LIBRARY_WORDING, `${role}: no library wording`);
    // What stays is the account's live tool, the quick question.
    assert.match(block, /\{ label: "سؤال قانوني سريع", href: "\/ai\/assistant\?mode=quick", primary: true \}/, role);
  }
});

test("E-01: the text change stops at the government and NGO entries (props and the other roles untouched)", () => {
  const banner = read("./OnboardingBanner.tsx");
  assert.match(banner, /interface OnboardingBannerProps \{\n {2}firmActions\?: \{ invite: boolean; create: boolean; settings: boolean \};\n {2}hearingLock\?: React\.ReactNode;\n {2}role: RoleKey;\n {2}name\?: string;\n {2}isDark: boolean;\n\}/);
  const blocks = roleBlocks();
  assert.match(blocks.get("provider") ?? "", /\{ label: "صياغة تقرير", href: "\/ai\/draft\?mode=report", primary: true \}/);
  assert.match(blocks.get("micro") ?? "", /\{ label: "استشارة سريعة", href: "\/ai\/assistant\?mode=quick" \}/);
});

test("E-01 + E-04: the government and NGO homes draw the banner again, while the quick question is not switched off", () => {
  for (const file of ["../app/dashboard/government/page.tsx", "../app/dashboard/ngo/page.tsx"]) {
    const src = read(file);
    assert.match(src, /import \{ useToolUsable \} from "@\/hooks\/useToolUsable";/, file);
    assert.match(src, /const quickAnswerOpen = useToolUsable\("quick-answer"\) !== false;/, file);
    assert.match(src, /\{quickAnswerOpen && <OnboardingBanner role="(?:government|ngo)" name=\{user\.name\} isDark=\{isDark\} \/>\}/, file);
    assert.doesNotMatch(src, /libraryOpen && <OnboardingBanner/, `${file}: the banner no longer waits on the library`);
    // E-04: the quick-question card follows the same switch.
    assert.match(src, /\(quickAnswerOpen \|\| \w+\.href !== QUICK_ANSWER_HREF\)/, file);
  }
});
