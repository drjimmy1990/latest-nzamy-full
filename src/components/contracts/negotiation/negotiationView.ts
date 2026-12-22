/**
 * negotiationView.ts — what the screens of «مفاوض العقود» show and offer. Pure; the sheet's rules are
 * lib/contracts/negotiation.ts's, and its saving sheetSaver.ts's.
 */
import type { NegotiationRound } from "../../../lib/ai/negotiationStore.ts";
import { CONTRACT_NEGOTIATOR_PRICE } from "../../../lib/ai/tools.ts";
import {
  leftOut, LIMIT_AR, NEGOTIATION_COPY, NEGOTIATION_OPEN, PRIORITY_AR, roundIssues, ROUNDS_MAX, STATUS_AR, type Issue, type LimitName, type RoundIssue, type Sheet, type TradePackage,
} from "../../../lib/contracts/negotiation.ts";
import { basisText } from "../../ai/memoReview/memoReviewView.ts";
import type { Decisions } from "../../../lib/contracts/reviewVerdict.ts";
import { approvedEdit, type ContractReview } from "../contractReviewRun.ts";

/** Whom the page and the ways to it are for; the run path and the routes refuse anyone else by their own rule. */
export const negotiationShown = (v: { userType: string | null | undefined; staffRole: string | null | undefined; adminShowAll: boolean }): boolean =>
  v.userType === "admin" ? v.adminShowAll && v.staffRole === "super_admin" : NEGOTIATION_OPEN;

export const BARRED_AR = "تحكمها قاعدة آمرة أو امتثال أو حماية بيانات: لا يُتنازل عنها ولا تدخل في مقايضة.";
export const NO_BASIS_AR = "لا نص في المكتبة يسند موقفنا في هذه المسألة، ولا يُدّعى سند.";
export const CONSENT_AR = "[يحتاج تحقق: موافقة العميل]";
export const LIMIT_NAMES = Object.keys(LIMIT_AR) as LimitName[];

// ── a round ─────────────────────────────────────────────────────────────────

const issuesOf = (round: NegotiationRound): RoundIssue[] => (Array.isArray(round.output.issues) ? (round.output.issues as RoundIssue[]) : []);

/** What the latest round up to `upTo` drew for an issue; one agreed or put on hold is not asked about again. */
export function answerFor(rounds: readonly NegotiationRound[], id: string, upTo: number): { round: number; issue: RoundIssue; theirs: string; citations: unknown[] } | null {
  const last = rounds.findLast((r) => r.round <= upTo && issuesOf(r).some((i) => i.id === id));
  const issue = last && issuesOf(last).find((i) => i.id === id);
  return issue ? { round: last.round, issue, theirs: last.asked.find((a) => a.id === id)?.theirs ?? "", citations: last.citations } : null;
}

export interface RoundOffer { issues: Issue[]; leftOut: Issue[]; price: number; blocked: string | null }
/** The next round as it may be started now. */
export function roundOffer({ sheet, nextRound, formOpen, stale }: { sheet: Sheet; nextRound: number; formOpen: boolean; stale: boolean }): RoundOffer {
  const issues = roundIssues(sheet);
  return {
    issues,
    leftOut: leftOut(sheet),
    price: nextRound === 1 ? CONTRACT_NEGOTIATOR_PRICE : 0,
    blocked: nextRound > ROUNDS_MAX ? NEGOTIATION_COPY.rounds
      : stale ? "حدّث الصفحة أولًا: عُدّلت هذه المفاوضة في نافذة أخرى"
        : formOpen ? "احفظ ما تكتبه أو ألغِه أولًا"
          : issues.length === 0 ? NEGOTIATION_COPY.noOpen : null,
  };
}

/** The next round would be asked just what the last one was: their position was not written since. */
export const nothingNew = (sheet: Sheet, last: NegotiationRound | null): boolean =>
  last !== null && roundIssues(sheet).every((i) => last.asked.some((a) => a.id === i.id && a.theirs === i.theirs));

export interface ShownPackage extends TradePackage { giveTitle: string; getTitle: string; /** One of its issues is no longer open. */ settled: boolean; /** It is among the concessions written down. */ taken: boolean }
/** A round's packages by the names of their issues, without those he has barred since; `barred` counts them with the ones the round itself dropped. */
export function packagesFor(round: NegotiationRound, sheet: Sheet): { packages: ShownPackage[]; barred: number } {
  const all = Array.isArray(round.output.packages) ? (round.output.packages as TradePackage[]) : [];
  const now = (id: string) => sheet.issues.find((i) => i.id === id);
  const titleOf = (id: string) => now(id)?.title ?? round.asked.find((a) => a.id === id)?.title ?? "مسألة حُذفت";
  const packages = all.filter((p) => !now(p.give.id)?.barred && !now(p.get.id)?.barred);
  return {
    packages: packages.map((p) => ({ ...p, giveTitle: titleOf(p.give.id), getTitle: titleOf(p.get.id), settled: [p.give, p.get].some((s) => now(s.id)?.status !== "open"), taken: sheet.concessions.some((c) => c.issue === p.give.id && c.gave === p.give.text) })),
    barred: Number(round.output.packages_barred ?? 0) + all.length - packages.length,
  };
}

// ── the sheet ───────────────────────────────────────────────────────────────

export function dropIssue(sheet: Sheet, id: string): { ok: true; sheet: Sheet } | { ok: false; error: string } {
  if (sheet.concessions.some((c) => c.issue === id)) return { ok: false, error: "سُجّل في هذه المسألة تنازل: احذفه من السجل أولًا" };
  return { ok: true, sheet: { ...sheet, issues: sheet.issues.filter((i) => i.id !== id) } };
}

/** His decisions on a review, by clause, as sheetFromReview takes them. */
export const reviewEdits = (review: ContractReview, decisions: Decisions, manual: Record<number, string>): Array<string | null | undefined> =>
  review.clauses.map((c, n) => (decisions[n] === "ignored" ? null : approvedEdit(c, decisions[n], manual[n]) ?? undefined));

// ── what he copies ──────────────────────────────────────────────────────────

const ar = (n: number) => n.toLocaleString("ar-SA");
const line = (label: string, value: string) => (value ? `${label}: ${value}` : "");
const listed = (title: string, lines: string[]) => (lines.length ? [title, ...lines].join("\n") : "");
const doubts = (v: Pick<RoundIssue, "figures" | "doubtful">) => [
  line("رقم لم يرد في بياناتك", v.figures.join("، ")),
  line("مادة لم ترد في النصوص التي بُحث فيها، تحقق منها", (v.doubtful ?? []).join("، ")),
];

function issueText(i: Issue, n: number, rounds: readonly NegotiationRound[]): string {
  const answer = i.status === "agreed" ? null : answerFor(rounds, i.id, ROUNDS_MAX);
  const cites = (answer?.citations ?? []) as Parameters<typeof basisText>[1];
  return [
    `${ar(n + 1)}. ${i.title} (${PRIORITY_AR[i.priority]}، ${STATUS_AR[i.status]})`,
    i.barred ? BARRED_AR : "",
    line("النص الحالي", i.text), line("موقفنا", i.ours), line("موقفهم", i.theirs), line("صاحب القرار", i.owner), i.status === "agreed" ? line("ما اتُّفق عليه", i.agreed_text) : "",
    ...(answer ? [
      `حدود الجولة ${ar(answer.round)}:`,
      ...LIMIT_NAMES.flatMap((name) => {
        const l = answer.issue.limits[name];
        return l ? [`- ${LIMIT_AR[name]}: ${l.wording}${l.effect ? ` (${l.effect})` : ""}`] : [];
      }),
      ...answer.issue.objections.flatMap((o) => [`- الاعتراض المتوقع: ${o.says}`, `  الرد: ${o.answer}`]),
      line("السند", basisText(answer.issue, cites, NO_BASIS_AR)),
      ...doubts(answer.issue),
    ] : []),
  ].filter(Boolean).join("\n");
}

/** The whole negotiation as one text, for him and his team: it holds the client's limits. */
export function negotiationText(sheet: Sheet, rounds: readonly NegotiationRound[]): string {
  const last = rounds.at(-1);
  const titleOf = (id: string) => sheet.issues.find((i) => i.id === id)?.title ?? "";
  return [
    ["ورقة تفاوض — للاستعمال الداخلي، لا تُرسل إلى الطرف الآخر", line("نمثّل", sheet.party), line("الطرف الآخر", sheet.other), line("العقد", sheet.contract_type), line("تفويض الموكّل", sheet.mandate)].filter(Boolean).join("\n"),
    last ? `خطة الجولة ${ar(last.round)}\n${String(last.output.summary ?? "")}` : "",
    ...sheet.issues.map((i, n) => issueText(i, n, rounds)),
    listed("حزم المقايضة", last ? packagesFor(last, sheet).packages.map((p) =>
      [`- نعطي في «${p.giveTitle}»: ${p.give.text}`, `  نأخذ في «${p.getTitle}»: ${p.get.text}`, line("  الترابط", p.link), p.beyond_mandate ? `  ${CONSENT_AR}` : "", ...doubts(p)].filter(Boolean).join("\n")) : []),
    listed("سجل التنازلات", sheet.concessions.map((c) => `- الجولة ${ar(c.round)}، ${titleOf(c.issue)}: أعطينا ${c.gave}${c.got ? ` مقابل ${c.got}` : " بلا مقابل مسجّل"}`)),
  ].filter(Boolean).join("\n\n");
}
