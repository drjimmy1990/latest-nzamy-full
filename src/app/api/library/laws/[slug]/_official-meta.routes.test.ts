/**
 * T28-22 / T28-27 source contract for the two other routes that shape official
 * law metadata with _official-meta.ts: GET /api/library/init (the catalogue)
 * and GET /api/library/enactments (the countdown widget). They import
 * next/server and "@/…" aliases, so this reads their source — same shape as
 * regulation-paywall.routes.test.ts. The masking itself is unit-tested in
 * _official-meta.test.ts, the window math in
 * src/lib/services/enactmentCountdown.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const initSource = readFileSync(new URL("../../init/route.ts", import.meta.url), "utf8");
const enactmentsSource = readFileSync(new URL("../../enactments/route.ts", import.meta.url), "utf8");

test("init: law rows are masked for non-subscribers and the envelope says so", () => {
  // Owner ٤٢٤: the same module masks the decrees (maskDecreeOfficialFields).
  assert.match(initSource, /import \{ maskDecreeOfficialFields, maskListOfficialFields, TIER_SHAPED_CACHE_CONTROL \} from "@\/app\/api\/library\/laws\/\[slug\]\/_official-meta";/);
  // ٣١٨: besides the mask, a row carries only the one public date (date alone)
  // and, for a repealed law, its successor's {slug, title} (§2.4-1, public
  // columns: successorsBySupersededSlug builds nothing else).
  // Batch l10 (§1.8): plus how many documents name the law in parent_law_id
  // (a count of public rows), absent at 0.
  // Owner v10 (R29 Q5): and the {name, slug} links of listed names that are files of their own.
  assert.match(
    initSource,
    /return \{\s*\.\.\.maskListOfficialFields\(shaped, hasFullAccess\),\s*\.\.\.\(event \? \{ latest_legislative_update: event\.dateHijri \} : \{\}\),\s*(?:\/\/[^\n]*\n\s*)*\.\.\.\(replacedBy \? \{ replaced_by: replacedBy \} : \{\}\),\s*(?:\/\/[^\n]*\n\s*)*\.\.\.\(childCount > 0 \? \{ sub_legislation_count: childCount \} : \{\}\),\s*(?:\/\/[^\n]*\n\s*)*\.\.\.\(\(childTitles\.get\(slug\)\?\.length \?\? 0\) > 0 \? \{ sub_legislation_titles: childTitles\.get\(slug\) \} : \{\}\),\s*\.\.\.\(separate\.length > 0 \? \{ separate_documents: separate \} : \{\}\),\s*free: isFree,\s*locked: !isFree,\s*\};/,
  );
  assert.match(initSource, /const replacedBy = isRepealedLawStatus\(row\.status\) \? successors\.get\(slug\) : undefined;/);
  assert.match(initSource, /\.select\("slug,title,supersedes_law_slug"\)\s*\.not\("supersedes_law_slug", "is", null\)/);
  assert.doesNotMatch(initSource, /\.in\("supersedes_law_slug"/);
  // hasFullAccess here is getLibraryAccessForUser's full library access (a
  // Pro+ tier, an active library grant, or an admin; owner ٢٠٥/٢٠٩) — no whitelist.
  // l12 (Q96): read alongside the reviewed-only switch, still getLibraryAccessForUser's answer.
  assert.match(initSource, /const \[\{ hasFullAccess, whitelistedSlugs, freeItemsByType \}, summariesReviewedOnly\] = await Promise\.all\(\[\s*getLibraryAccessForUser\(userId\),/);
  assert.match(initSource, /officialMetaLocked: !hasFullAccess,/);
  assert.match(initSource, /\{ headers: \{ "Cache-Control": TIER_SHAPED_CACHE_CONTROL \} \}/);
  // status stays in the card columns.
  assert.match(initSource, /const LAW_LIST_COLUMNS =\s*"[^"]*\bstatus\b[^"]*"/);
});

test("enactments: gated like every library route, tier-masked, private", () => {
  assert.match(enactmentsSource, /const gate = await libraryGate\(\);\s*if \(gate\) return gate;/);
  assert.match(enactmentsSource, /issuingInstrument: isSubscriber \? row\.issuing_instrument : null,/);
  assert.match(enactmentsSource, /gazetteIssueNumber: isSubscriber \? row\.gazette_issue_number : null,/);
  assert.match(enactmentsSource, /officialMetaLocked: !isSubscriber,/);
  assert.match(enactmentsSource, /\{ headers: \{ "Cache-Control": TIER_SHAPED_CACHE_CONTROL \} \}/);
  // The subscriber rule is full library access (owner ٢٠٥/٢٠٩), not the tier alone.
  assert.match(enactmentsSource, /const isSubscriber = await hasFullLibraryAccess\(userId\);/);
  assert.doesNotMatch(enactmentsSource, /TIER_RANK\.pro|getUserTier\(/);
});

test("enactments: upcoming stays > today; recent is [today-14, today], newest first — today belongs to recent", () => {
  // The window rules live in src/lib/library/enactmentFeed.ts (unit-tested
  // there). effective_date_gregorian is empty on every live law, so the route
  // must read the Hijri column through that helper, not filter on Gregorian.
  assert.ok(!enactmentsSource.includes('.gt("effective_date_gregorian"'));
  assert.ok(enactmentsSource.includes('likeYearClauses(["effective_date_hijri"], tokens)'));
  assert.ok(enactmentsSource.includes("const split = splitEnactments((data ?? []) as EnactmentRow[], now, LIST_LIMIT);"));
  // Backward compatible: `data` is still the upcoming list with daysRemaining.
  assert.ok(enactmentsSource.includes("daysRemaining: row.daysRemaining,"));
  assert.ok(enactmentsSource.includes("daysSinceEffective: row.daysSinceEffective,"));
  assert.match(enactmentsSource, /data: items,\s*recent: recentItems,/);
  // A failed read is an error, never a silently empty list.
  assert.match(enactmentsSource, /if \(error\) \{\s*console\.error\("\[library\/enactments\] query failed:"/);
});
