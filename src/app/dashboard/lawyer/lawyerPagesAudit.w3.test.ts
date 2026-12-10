/**
 * Profile audit 2026-12-10, Wave 3 (3d) — the lawyer's home and the smaller
 * lawyer pages: a failed read or write is said, never shown as empty.
 *   A-28  the consultant's home shows his pending invitations (join-office
 *         promises «ستظهر الدعوة هنا وفي لوحتك»).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("A-31: «اسحب الطلب» says why it failed and reloads the list either way", () => {
  const src = read("components/marketplace/OpenRequestsList.tsx");
  const body = src.slice(src.indexOf("const withdraw = async"), src.indexOf("const card = isDark"));
  assert.match(body, /setWithdrawNotice\(\{ id: askId, text: res\.ok \? \(body\.message \|\| "سُحب طلبك\."\) : \(body\.error \|\| "تعذّر سحب الطلب\."\), ok: res\.ok \}\);/);
  assert.match(body, /void loadMine\(\);/);
  assert.doesNotMatch(body, /if \(res\.ok\) void loadMine\(\);/);
  assert.match(body, /catch \{\s*setWithdrawNotice\(\{ id: askId, text: "تعذّر الاتصال — حاول مجدداً\.", ok: false \}\);/);
  assert.match(src, /\{withdrawNotice\?\.id === a\.id && \(/);
});

test("A-59: a failed read of my platform review shows an error and retry, never an empty form", () => {
  const src = read("components/reviews/PlatformReviewForm.tsx");
  assert.match(src, /const \[readFailed, setReadFailed\] = useState\(false\);/);
  assert.match(src, /if \(!res\.ok\) throw new Error/);
  assert.match(src, /setReadFailed\(true\);/);
  assert.match(src, /if \(readFailed\) \{/);
  assert.match(src, /تعذّر قراءة رأيك الحالي/);
  assert.match(src, /onClick=\{\(\) => void loadMine\(\)\}/);
});

test("A-60: a failed read of the founder's invites is said, with a retry; a non-founder sees nothing", () => {
  const src = read("app/dashboard/lawyer/_components/FounderInvitesCard.tsx");
  assert.match(src, /const \[readFailed, setReadFailed\] = useState<string \| null>\(null\);/);
  assert.match(src, /if \(readFailed\) \{/);
  assert.match(src, /تعذّر تحميل دعواتك الشهرية/);
  assert.match(src, /if \(!reply \|\| reply\.founder === false\) return null;/);
});

test("A-61: the Pomodoro share text follows the current sessions and the copy is confirmed", () => {
  const src = read("app/dashboard/lawyer/tasks/_components/PomodoroExtras.tsx");
  assert.match(src, /const \[hiddenKeys, setHiddenKeys\] = useState<string\[\]>\(\[\]\);/);
  assert.match(src, /const fields: ShareField\[\] = \[/);
  assert.doesNotMatch(src, /const \[fields, setFields\] = useState<ShareField\[\]>/);
  assert.match(src, /await navigator\.clipboard\.writeText\(text\);/);
  assert.match(src, /window\.prompt\("انسخ نص المشاركة:", text\);/);
  assert.match(src, /copyState === "copied" \? "نُسخ النص"/);
});

test("A-41: activity «عرض المزيد» keeps a failed page retryable and honours a degraded page", () => {
  const src = read("app/dashboard/lawyer/activity/page.tsx");
  const body = src.slice(src.indexOf("const loadMore = "), src.indexOf("const loadMore = ") + 1600);
  assert.doesNotMatch(body, /\.catch\(\(\) => setCursor\(null\)\)/);
  assert.match(body, /setLoadMoreError\(/);
  assert.match(body, /res\.degraded/);
  assert.match(src, /\{loadMoreError && \(/);
});

test("A-43 activity: a row that opens a case file says «عرض القضية»", () => {
  const src = read("app/dashboard/lawyer/activity/page.tsx");
  assert.match(src, /entityLabel: d\.requestHref\?\.startsWith\("\/dashboard\/lawyer\/cases\/"\) \? "عرض القضية" : "عرض الطلب",/);
});

test("A-28: ConsultantHome renders the pending-invitations banner", () => {
  const src = read("app/dashboard/lawyer/_components/ConsultantHome.tsx");
  assert.match(src, /import PendingInvitationsBanner from "@\/components\/dashboard\/PendingInvitationsBanner";/);
  assert.match(src, /<PendingInvitationsBanner \/>/);
});
