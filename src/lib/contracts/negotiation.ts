/**
 * negotiation.ts — the rules of «مفاوض العقود» (owner v10, contracts.html tab «neg»): the sheet a negotiation is
 * kept in, what one round asks the model, and what of its answer may be shown.
 *
 *   - An issue is agreed only by his own press: a round never writes to the sheet.
 *   - What a mandatory rule, compliance or data protection governs is barred: never traded, never conceded.
 *   - The sheet's id is the conversation its rounds run in, so the server knows which were asked, whatever the tab does.
 *   - The model's word is not taken for what can be counted here: which issues it answered, what its packages
 *     trade, whether the client's mandate was written, which figures nobody gave it.
 *
 * Pure: the page, the route and tools.ts all read it.
 */
import type { PriorRun } from "../ai/sayeghStaged.ts";

type Fields = Record<string, unknown>;
type InputCheck = { ok: true; input: Fields } | { ok: false; error: string };

export const NEGOTIATION_PATH = "rounds";
export const NEGOTIATION_PAGE = "/ai/contracts/negotiate";
/** The super admin's alone until the owner opens it. */
export const NEGOTIATION_OPEN = false;
export const ISSUES_MAX = 20;
export const ROUND_ISSUES_MAX = 10;
export const ROUNDS_MAX = 8;
export const PACKAGES_MAX = 3;
const CONCESSIONS_MAX = 100;
/** Of the sheet's JSON. The table's own limit is 500,000: jsonb prints it with spaces. */
export const SHEET_BYTES_MAX = 400_000;
const SEARCH_MAX = 3000;

export const PRIORITY_AR = { critical: "حرج", important: "مهم", minor: "ثانوي" } as const;
export const STATUS_AR = { open: "مفتوح", agreed: "متفق", hold: "معلّق" } as const;
export const LIMIT_AR = { opening: "الافتتاحي", target: "المستهدف", fallback: "المقبول", walk_away: "خط الكسر" } as const;
export type Priority = keyof typeof PRIORITY_AR;
export type IssueStatus = keyof typeof STATUS_AR;
export type LimitName = keyof typeof LIMIT_AR;
const PRIORITIES = Object.keys(PRIORITY_AR) as Priority[];
const LIMITS = Object.keys(LIMIT_AR) as LimitName[];

export interface Issue {
  id: string;
  title: string;
  /** The clause as the contract has it now; empty for one the contract lacks. */
  text: string;
  ours: string;
  theirs: string;
  priority: Priority;
  status: IssueStatus;
  /** Who decides it on our side. */
  owner: string;
  agreed_text: string;
  /** A mandatory rule, compliance or data protection. */
  barred: boolean;
}
export interface Concession { round: number; issue: string; gave: string; got: string }
export interface Sheet { party: string; other: string; contract_type: string; mandate: string; issues: Issue[]; concessions: Concession[] }
export const BLANK_SHEET: Sheet = { party: "", other: "", contract_type: "", mandate: "", issues: [], concessions: [] };

const LENGTHS = { party: 150, other: 150, contract_type: 150, mandate: 2000, title: 200, text: 4000, ours: 1500, theirs: 1500, owner: 60, agreed_text: 4000, gave: 600, got: 600 } as const;
export const NEGOTIATION_LENGTHS = LENGTHS;
export const NEGOTIATION_COPY = {
  invalid: "المدخلات غير صالحة",
  party: "حدّد الطرف الذي تمثّله",
  title: "اكتب عنوان كل مسألة",
  issueText: "اكتب نص البند أو موقفك منه في كل مسألة",
  issues: `المسائل ${ISSUES_MAX.toLocaleString("ar-SA")} على الأكثر`,
  long: "في الورقة نص أطول من المسموح — اختصره",
  large: "تجاوزت الورقة الحجم المسموح — اختصر نصوص البنود أو احذف مسألة انتهت",
  gave: "اكتب ما تنازلت عنه",
  barred: "المسألة تحكمها قاعدة آمرة أو امتثال أو حماية بيانات: لا يُتنازل عنها ولا تدخل في مقايضة",
  noOpen: "لا مسألة مفتوحة لهذه الجولة",
  again: "جُهّزت هذه الجولة من قبل — حدّث الصفحة",
  other: "هذه الجولة من مفاوضة أخرى",
  rounds: `بلغت المفاوضة ${ROUNDS_MAX.toLocaleString("ar-SA")} جولات، وهي أقصى ما يُجهّز لها`,
  wait: "جولة سابقة قيد التجهيز — انتظر اكتمالها",
} as const;

const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const KEY = /^[a-z0-9-]{1,40}$/iu;
class Refused extends Error {}
const refuse = (why: string): never => { throw new Refused(why); };
/** The trimmed words; not a string, or longer than the field holds, refuses the whole. */
function words(v: unknown, field: keyof typeof LENGTHS): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return refuse(NEGOTIATION_COPY.invalid);
  const text = v.trim();
  return text.length > LENGTHS[field] ? refuse(NEGOTIATION_COPY.long) : text;
}
const oneOf = <K extends string>(v: unknown, names: Readonly<Record<K, string>>): K =>
  typeof v === "string" && Object.hasOwn(names, v) ? (v as K) : refuse(NEGOTIATION_COPY.invalid);
const roundOf = (v: unknown): number => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ROUNDS_MAX ? (v as number) : refuse(NEGOTIATION_COPY.invalid));
const listOf = (v: unknown, max: number, tooMany: string = NEGOTIATION_COPY.invalid): Fields[] => {
  if (!Array.isArray(v) || !v.every(isObject)) return refuse(NEGOTIATION_COPY.invalid);
  return v.length > max ? refuse(tooMany) : v;
};
function judged<T>(judge: () => T): { ok: true; value: T } | { ok: false; error: string } {
  try {
    return { ok: true, value: judge() };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.message };
    throw err;
  }
}

// ── the sheet ───────────────────────────────────────────────────────────────

function issueOf(raw: Fields): Issue {
  const id = typeof raw.id === "string" && KEY.test(raw.id) ? raw.id : refuse(NEGOTIATION_COPY.invalid);
  const issue: Issue = {
    id, title: words(raw.title, "title"), text: words(raw.text, "text"), ours: words(raw.ours, "ours"), theirs: words(raw.theirs, "theirs"),
    priority: oneOf(raw.priority, PRIORITY_AR), status: oneOf(raw.status, STATUS_AR), owner: words(raw.owner, "owner"), agreed_text: words(raw.agreed_text, "agreed_text"), barred: raw.barred === true,
  };
  if (!issue.title) refuse(NEGOTIATION_COPY.title);
  if (!issue.text && !issue.ours) refuse(NEGOTIATION_COPY.issueText);
  return issue;
}

/** The sheet as it may be stored; the route judges every write by it. */
export function checkSheet(raw: unknown): { ok: true; sheet: Sheet } | { ok: false; error: string } {
  const checked = judged((): Sheet => {
    if (!isObject(raw)) return refuse(NEGOTIATION_COPY.invalid);
    const party = words(raw.party, "party") || refuse(NEGOTIATION_COPY.party);
    const issues = listOf(raw.issues, ISSUES_MAX, NEGOTIATION_COPY.issues).map(issueOf);
    const byId = new Map(issues.map((i) => [i.id, i]));
    if (byId.size !== issues.length) refuse(NEGOTIATION_COPY.invalid);
    const concessions = listOf(raw.concessions, CONCESSIONS_MAX).map((c): Concession => {
      const issue = byId.get(String(c.issue)) ?? refuse(NEGOTIATION_COPY.invalid);
      if (issue.barred) refuse(NEGOTIATION_COPY.barred);
      return { round: roundOf(c.round), issue: issue.id, gave: words(c.gave, "gave") || refuse(NEGOTIATION_COPY.gave), got: words(c.got, "got") };
    });
    const sheet = { party, other: words(raw.other, "other"), contract_type: words(raw.contract_type, "contract_type"), mandate: words(raw.mandate, "mandate"), issues, concessions };
    return new TextEncoder().encode(JSON.stringify(sheet)).length > SHEET_BYTES_MAX ? refuse(NEGOTIATION_COPY.large) : sheet;
  });
  return checked.ok ? { ok: true, sheet: checked.value } : checked;
}

/**
 * The issues of a finished review: its critical and high clauses, without another upload or another charge
 * (CHAT-18). `edits`, by clause: the wording he approved or wrote, null for a clause he set aside.
 */
export function sheetFromReview(input: Fields, output: Fields, edits: ReadonlyArray<string | null | undefined> = []): Sheet {
  const cut = (v: unknown, field: keyof typeof LENGTHS) => (typeof v === "string" ? v.trim().slice(0, LENGTHS[field]) : "");
  const issues = (Array.isArray(output.clauses) ? output.clauses : [])
    .map((c, n) => ({ c: isObject(c) ? c : {}, edit: edits[n] }))
    .filter(({ c, edit }) => edit !== null && (c.level === undefined ? c.risk === "high" : c.level === "critical" || c.level === "high"))
    .slice(0, ISSUES_MAX)
    .map(({ c, edit }, n): Issue => ({
      id: `r${n + 1}`,
      title: cut(c.ref, "title") || `البند ${(n + 1).toLocaleString("ar-SA")}`,
      text: cut(c.quote, "text"),
      ours: cut(edit, "ours") || cut(c.negotiating_edit, "ours") || cut(c.defensive_edit, "ours") || cut(c.issue, "ours"),
      theirs: "",
      priority: c.level === "critical" ? "critical" : "important",
      status: "open",
      owner: "",
      agreed_text: "",
      barred: isObject(c.mandatory) || c.category === "compliance",
    }));
  return { ...BLANK_SHEET, party: cut(input.represented_party, "party"), other: cut(input.other_party, "other"), contract_type: cut(input.contract_type, "contract_type"), issues };
}

// ── one round ───────────────────────────────────────────────────────────────

const openIssues = (sheet: Pick<Sheet, "issues">): Issue[] =>
  sheet.issues.filter((i) => i.status === "open").sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));
/** The issues the next round asks about: the open ones, the weightier first. */
export const roundIssues = (sheet: Pick<Sheet, "issues">): Issue[] => openIssues(sheet).slice(0, ROUND_ISSUES_MAX);
/** The open issues it has no room for. */
export const leftOut = (sheet: Pick<Sheet, "issues">): Issue[] => openIssues(sheet).slice(ROUND_ISSUES_MAX);

/** What the page sends for a round; `last`: what the round before it was asked, for what they said then. */
export function roundInput(sheet: Sheet, round: number, last: { issues?: unknown } | null): Fields {
  const before = new Map((Array.isArray(last?.issues) ? last.issues.filter(isObject) : []).map((i) => [i.id, i.theirs]));
  const titleOf = (id: string) => sheet.issues.find((i) => i.id === id)?.title ?? "";
  return {
    path: NEGOTIATION_PATH, round, our_party: sheet.party, other_party: sheet.other, contract_type: sheet.contract_type, mandate: sheet.mandate,
    issues: roundIssues(sheet).map(({ id, title, text, ours, theirs, priority, barred }) => ({ id, title, text, ours, theirs, priority, barred, was: before.get(id) ?? null })),
    agreed: sheet.issues.filter((i) => i.status === "agreed").map((i) => ({ title: i.title, text: i.agreed_text })),
    concessions: sheet.concessions.map((c) => ({ ...c, issue: titleOf(c.issue) })),
  };
}

export const isNegotiationInput = (input: unknown): input is Fields => isObject(input) && input.path === NEGOTIATION_PATH;

export function negotiationInput(raw: Fields): InputCheck {
  const checked = judged((): Fields => {
    if (raw.path !== NEGOTIATION_PATH) return refuse(NEGOTIATION_COPY.invalid);
    const round = roundOf(raw.round);
    const contractType = words(raw.contract_type, "contract_type");
    const issues = listOf(raw.issues, ROUND_ISSUES_MAX).map((i) => {
      const { id, title, text, ours, theirs, priority, barred } = issueOf({ ...i, status: "open" });
      return { id, title, text, ours, theirs, priority, barred, was: words(i.was, "theirs") || null };
    });
    if (issues.length === 0) refuse(NEGOTIATION_COPY.noOpen);
    if (new Set(issues.map((i) => i.id)).size !== issues.length) refuse(NEGOTIATION_COPY.invalid);
    return {
      path: NEGOTIATION_PATH, round,
      our_party: words(raw.our_party, "party") || refuse(NEGOTIATION_COPY.party), other_party: words(raw.other_party, "other") || null, contract_type: contractType || null, mandate: words(raw.mandate, "mandate") || null,
      issues,
      agreed: listOf(raw.agreed, ISSUES_MAX).map((a) => ({ title: words(a.title, "title"), text: words(a.text, "agreed_text") })),
      concessions: listOf(raw.concessions, CONCESSIONS_MAX).map((c) => ({ round: roundOf(c.round), issue: words(c.issue, "title"), gave: words(c.gave, "gave"), got: words(c.got, "got") })),
      search_text: [contractType, ...issues.map((i) => [i.title, i.text.slice(0, 350), i.ours.slice(0, 150)].filter(Boolean).join(": "))].filter(Boolean).join("\n").slice(0, SEARCH_MAX),
    };
  });
  return checked.ok ? { ok: true, input: checked.value } : checked;
}

/** The refusal of a round out of its turn, or null (AiToolSpec.checkTurn); a failed run is not among `prior`. */
export function negotiationTurn(input: Fields, _turn: number, prior: readonly PriorRun[]): string | null {
  if (prior.some((r) => r.status !== "succeeded")) return NEGOTIATION_COPY.wait;
  if (!prior.every((r) => isNegotiationInput(r.input))) return NEGOTIATION_COPY.other;
  if (prior.length >= ROUNDS_MAX) return NEGOTIATION_COPY.rounds;
  return input.round === prior.length + 1 ? null : NEGOTIATION_COPY.again;
}

/** The limits the round before drew for the issues of this one: a line is not moved by forgetting it (AiToolSpec.priorForPackage). */
export function negotiationPrior(input: Fields, prior: readonly PriorRun[]): Fields | null {
  const last = prior.findLast((r) => r.status === "succeeded" && isNegotiationInput(r.input))?.output as { issues?: RoundIssue[] } | null | undefined;
  const before = new Map((last?.issues ?? []).map((i) => [i.id, i.limits]));
  const limits = (input.issues as Issue[]).flatMap(({ id }, n) => {
    const l = before.get(id);
    return l ? [{ n: n + 1, target: l.target.wording, fallback: l.fallback?.wording ?? null, walk_away: l.walk_away.wording }] : [];
  });
  return limits.length ? { limits } : null;
}

// ── what the model answers ──────────────────────────────────────────────────

export interface Limit { wording: string; effect: string }
export interface RoundIssue {
  id: string;
  /** `fallback` is null for a barred issue: there is nothing to give up in it. */
  limits: Record<Exclude<LimitName, "fallback">, Limit> & { fallback: Limit | null };
  objections: Array<{ says: string; answer: string }>;
  /** What changed in their position since the round before. */
  moved: string;
  basis: string[];
  /** Figures in it that are in none of his texts. */
  figures: string[];
  doubtful?: string[];
}
export interface TradePackage { give: { id: string; text: string }; get: { id: string; text: string }; link: string; beyond_mandate: boolean; figures: string[]; doubtful?: string[] }

/** Every text he gave with a round: what an answer may take a figure or a rate from. */
export function negotiationTexts(input: Fields): string[] {
  const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : isObject(v) ? Object.entries(v).flatMap(([k, x]) => (k === "id" || k === "path" ? [] : strings(x))) : []);
  return strings(input);
}

const latin = (t: string) => t.replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/(?<=\d)٫(?=\d)/gu, ".").replace(/(\d)[,٬](?=\d{3})/gu, "$1");
const figuresIn = (t: string) => latin(t).match(/\d+(?:\.\d+)?/gu) ?? [];
/** The figures of a text that none of the known texts has. An article's number is the library's to judge, not this one's. */
export function figuresOutside(text: string, known: readonly string[]): string[] {
  const given = new Set(known.flatMap(figuresIn));
  return [...new Set(figuresIn(text.replace(/(?:المادة|المادتين|المواد|مادة)\s*\(?\s*[\d٠-٩]+(?:\s*(?:و|،|\/)\s*[\d٠-٩]+)*/gu, "")))].filter((f) => !given.has(f));
}

const said = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
function limitOf(v: unknown): Limit | null {
  if (!isObject(v)) return null;
  const wording = said(v.wording, 1500);
  return wording ? { wording, effect: said(v.effect, 400) } : null;
}

/** What a round wrote for one issue, as one text: what the figures and the articles in it are read from. */
export const roundWording = (i: Pick<RoundIssue, "limits" | "objections" | "moved">): string =>
  [...Object.values(i.limits).flatMap((l) => (l ? [l.wording, l.effect] : [])), ...i.objections.map((o) => o.answer), i.moved].join("\n");

/** All or nothing for the issues: one answer for each he asked about, put in his order. A package that trades what may not be traded is left out and counted. */
export function negotiationOutput(raw: unknown, input: Fields): Fields | null {
  if (!isObject(raw) || !Array.isArray(raw.issues)) return null;
  const summary = said(raw.summary, 2000);
  const asked = input.issues as Array<Pick<Issue, "id" | "barred" | "theirs"> & { was: string | null }>;
  if (!summary || raw.issues.length !== asked.length) return null;
  const known = negotiationTexts(input);
  const issues: RoundIssue[] = [];
  for (let n = 0; n < asked.length; n += 1) {
    const answers = raw.issues.filter((i) => isObject(i) && i.n === n + 1) as Fields[];
    const a = answers[0];
    if (answers.length !== 1 || !isObject(a.limits)) return null;
    const [opening, target, fallback, walk_away] = LIMITS.map((name) => limitOf((a.limits as Fields)[name]));
    if (!opening || !target || !walk_away || (!fallback && !asked[n].barred)) return null;
    const objections = (Array.isArray(a.objections) ? a.objections.filter(isObject) : []).map((o) => ({ says: said(o.says, 500), answer: said(o.answer, 1000) })).filter((o) => o.says && o.answer).slice(0, 3);
    const limits = { opening, target, fallback: asked[n].barred ? null : fallback, walk_away };
    const issue: RoundIssue = {
      id: asked[n].id, limits, objections, moved: asked[n].was && asked[n].was !== asked[n].theirs ? said(a.moved, 500) : "",
      basis: [...new Set(Array.isArray(a.basis) ? a.basis.filter((s): s is string => typeof s === "string" && /^S\d{1,3}$/u.test(s)) : [])].slice(0, 6),
      figures: [],
    };
    issues.push({ ...issue, figures: figuresOutside(roundWording(issue), known) });
  }
  const offered = Array.isArray(raw.packages) ? raw.packages : [];
  const issueOfSide = (v: unknown) => (isObject(v) && Number.isInteger(v.issue) ? asked[(v.issue as number) - 1] : undefined);
  const side = (v: unknown) => {
    const issue = issueOfSide(v);
    const text = isObject(v) ? said(v.text, 600) : "";
    return issue && text ? { id: issue.id, text } : null;
  };
  let barred = 0;
  const packages = offered.flatMap((p): TradePackage[] => {
    if (!isObject(p)) return [];
    if (issueOfSide(p.give)?.barred || issueOfSide(p.get)?.barred) {
      barred += 1;
      return [];
    }
    const [give, get] = [side(p.give), side(p.get)];
    if (!give || !get || give.id === get.id) return [];
    const link = said(p.link, 400);
    return [{ give, get, link, beyond_mandate: !input.mandate || p.beyond_mandate === true, figures: figuresOutside([give.text, get.text, link].join("\n"), known) }];
  });
  return { path: NEGOTIATION_PATH, round: input.round, summary, issues, packages: packages.slice(0, PACKAGES_MAX), packages_barred: barred };
}
