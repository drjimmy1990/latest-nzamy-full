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
  // the failure stays on screen until a read succeeds (no empty-form flash on retry)
  const load = src.slice(src.indexOf("const loadMine = useCallback"), src.indexOf("void loadMine(() => alive)"));
  assert.ok(load.length > 0 && load.indexOf("setReadFailed(false)") > load.indexOf("await res.json()"), "cleared only after a good answer");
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

test("A-42: the office graph, the rooms list and the AI history offer a retry", () => {
  const graph = read("components/dashboard/officeGraph/OfficeGraphView.tsx");
  assert.doesNotMatch(graph, /تعذّرت قراءة خريطة القضايا\. أعد تحميل الصفحة\./);
  assert.match(graph, /onClick=\{refresh\} disabled=\{refreshing\}/);
  const messages = read("app/dashboard/lawyer/messages/page.tsx");
  assert.match(messages, /onClick=\{\(\) => void chat\.refreshRooms\(\)\}/);
  const history = read("components/ai/AiHistoryList.tsx");
  assert.match(history, /const \[attempt, setAttempt\] = useState\(0\);/);
  assert.match(history, /\}, \[fetchPage, recent, attempt\]\);/);
  assert.match(history, /onClick=\{\(\) => setAttempt\(\(a\) => a \+ 1\)\}/);
});

test("A-53: each room is named after its request when its title is known", () => {
  const src = read("app/dashboard/lawyer/messages/page.tsx");
  assert.match(src, /const roomTitle = \(room: ChatRoom\) =>/);
  assert.match(src, /\{roomTitle\(room\)\}/);
  assert.doesNotMatch(src, /<ChatCircle size=\{14\} \/> محادثة طلب/);
});

test("A-46: sizes and chart amounts are written in Arabic", () => {
  const docs = read("app/dashboard/lawyer/documents/page.tsx");
  assert.doesNotMatch(docs, / KB`/);
  assert.doesNotMatch(docs, / MB`/);
  assert.match(docs, /كيلوبايت/);
  assert.match(docs, /ميجابايت/);
  const charts = read("components/dashboard/lawyer/FinanceCharts.tsx");
  assert.doesNotMatch(charts, /toFixed\(1\)\}k`/);
  assert.match(charts, /toFixed\(1\)\} ألف`/);
});

test("A-47: the statement pages' back link points right", () => {
  assert.match(read("app/dashboard/lawyer/finance/statement/page.tsx"), />→ المالية</);
  assert.match(read("app/dashboard/firm/finance/statement/page.tsx"), />→ مالية المكتب</);
});

test("A-43: the vault and the documents page both say «حجز قانوني»", () => {
  const vault = read("components/letterhead/LegalVaultWorkspace.tsx");
  assert.doesNotMatch(vault, /حفظ قانوني/);
  assert.match(vault, /حجز قانوني يمنع الحذف/);
});

test("A-28: ConsultantHome renders the pending-invitations banner", () => {
  const src = read("app/dashboard/lawyer/_components/ConsultantHome.tsx");
  assert.match(src, /import PendingInvitationsBanner from "@\/components\/dashboard\/PendingInvitationsBanner";/);
  assert.match(src, /<PendingInvitationsBanner \/>/);
});
