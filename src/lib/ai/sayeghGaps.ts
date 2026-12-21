/**
 * sayeghGaps.ts — R9 «سدّ الفجوات», from the library only (owner 20 Dec 2026):
 * the drafter records what its memo needed and the texts it was sent did not
 * hold; the lawyer searches the library for one of those gaps at a time and
 * decides on each text himself. Behind POST /api/v1/ai/runs/<id>/gaps.
 *
 *   - The words searched are the run's own (stagesGetWith: the run's owner only,
 *     nothing for a held or hidden run); the browser sends only which gap.
 *   - The library's search, no model, no charge, nothing stored.
 *   - A search always finds a nearest text. It is shown only when the gap names
 *     its article, or it holds enough of the gap's words, the fullest first.
 *     None is «the search found none», never «the library has none»: on the live
 *     library «ميعاد الاعتراض بالاستئناف» did not meet the law's own «مدة
 *     الاعتراض بطلب الاستئناف» word for word. A failed search is an error.
 *
 * The memo is not changed here. One written stage by stage takes a text he approves (sealedTexts.ts); a memo of the
 * one-run path does not.
 */
import type { createServiceClient } from "../supabase/server.ts";
import type { CitedStatus } from "./citationStatus.ts";
import { coreTitle } from "./citationCheck.ts";
import { deriveLabQueries } from "./graphExplorerCore.ts";
import { articleRefs, bareArticleNumbers, isGenericLawName, lawNames } from "./questionRefs.ts";
import { concepts, coverage, enough, enoughElsewhere, foldWord } from "./questionSearch.ts";
import { RETRIEVAL_BUDGET_MS, type RetrievalLimits, type Retrieved, type SourceKind } from "./retrieval.ts";
import { stagesGetWith } from "./sayeghV2StagesCore.ts";
import type { SealedText } from "./sealedTexts.ts";

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export const GAPS_COPY = {
  notFound: "لم نجد هذه النقطة في مراحل الصياغة",
  searchFailed: "تعذّر البحث في المكتبة الآن — حاول بعد قليل",
} as const;

export const GAP_LIMITS: RetrievalLimits = { laws: 12, principles: 4, decrees: 2, regulations: 2 };
const GAP_QUERIES_MAX = 4;
/** Texts shown for one gap. */
const GAP_TEXTS_MAX = 5;

export interface GapText {
  kind: SourceKind;
  title: string;
  text: string;
  url: string;
  status?: CitedStatus;
  /** «named»: the article the gap itself names; «near»: a text on the same point. */
  match: "named" | "near";
  /** The drafter had this text while it wrote. */
  seen?: true;
  /** The text signed (sealedTexts.ts): what the page hands back to add it to a memo written stage by stage. */
  token?: string;
}

export interface GapReply {
  status: number;
  body: { gap: string; results: GapText[]; missing: string[] } | { error: string };
}

export type GapSearch = (gap: string) => Promise<Retrieved>;

/** Words a recorded gap is framed with; none says what it is about. */
const FRAMING = new Set(
  "لم لا يعثر يوجد نجد وجد يرد ترد ورد المذكره مذكره تحتاج يحتاج المصادر مصادر المصدر المكتبه مكتبه المرسله المرسل مرسل مرسله نص نصه نصها النص نصوص النصوص بشان حول المتعلق المتعلقه الخاص الخاصه المتاح المتاحه استندت استند اليها اليه المحكمه عليها عليه يحدد يبين ينص يثبت المشار المذكوره المذكور ترسل ترفق مرفق مرفقه المرفقه"
    .split(" "),
);
const fold = (t: string) => foldWord(t).replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();

const isFraming = (w: string) => FRAMING.has(fold(w)) || FRAMING.has(fold(w).replace(/^[وف]/, ""));

/** The gap's words, null for each framing one («غير مرفقة» is two). */
function wordsOf(gap: string): Array<string | null> {
  const ws = gap.split(/[\s()،.]+/).filter(Boolean);
  return ws.map((w, i) => (isFraming(w) || (fold(w) === "غير" && ws[i + 1] && isFraming(ws[i + 1])) ? null : w));
}

/** The gap without its framing words and without the laws it names. */
function subjectOf(gap: string, laws: readonly string[]): string {
  const named = new Set(laws.flatMap((l) => fold(l).split(" ")));
  return wordsOf(gap)
    .filter((w): w is string => w !== null && !named.has(fold(w)) && !/^(?:و|ب|ل)?(?:ال)?(?:ماده|مواد)$/.test(fold(w)))
    .join(" ");
}

/** The gap as a question: «بشأن» for its framing, the word that ends a law's name (questionRefs.ts) and searches for nothing. */
export function gapQuestion(gap: string): string {
  const ws = wordsOf(gap);
  return ws
    .map((w, i) => w ?? (i > 0 && ws[i - 1] !== null && i < ws.length - 1 ? "بشأن" : ""))
    .filter(Boolean)
    .join(" ")
    .replace(/ بشأن$/, "");
}

const refsOf = (gap: string) => articleRefs(gapQuestion(gap), 8);
const namesOf = (gap: string) => lawNames(gapQuestion(gap), 4).filter((n) => !isGenericLawName(n));

/** A text as the gap is held against it: the library's title and text, and its link when it has one. */
interface Source {
  title: string;
  text: string;
  url?: string;
}

/** A law's name without what is published with it: «نظام المحاكم التجارية ولوائحه التنفيذية». */
const lawOnly = (name: string) => coreTitle(name).replace(/ (?:ولائحته|ولوائحه|ومذكرته|وقواعده|وملحقاتها?|والتعاميم)(?: .*)?$/, "");

/**
 * A text's law is the one named: «نظام العمل» is neither «نظام العمل والعمال»
 * nor its own bylaw. A bylaw is also filed under the decision that issued it
 * («قرار وزاري … باعتماد اللائحة التنفيذية لنظام العمل»).
 */
function isTheLaw(title: string, law: string): boolean {
  const have = lawOnly(title.split(" — ")[0]);
  const want = lawOnly(law);
  return have === want || (want.startsWith("اللائحه") && have.includes(want));
}
const isOfLaw = (title: string, law: string) => fold(title).includes(fold(law).replace(/^ال/, ""));

/**
 * Whether a text is article `n` of its law. The link says it («#labor-law__art-77»,
 * 97 in 100 of the library's numbered rows); the title may read «السابعة
 * والسبعون» with no «المادة», and is asked only when the link does not.
 */
function isArticle(source: Source, n: number): boolean {
  const linked = /__art-(\d+)(?:_|$)/.exec(source.url ?? "");
  if (linked) return Number(linked[1]) === n;
  return bareArticleNumbers(source.title, 8).includes(n) || articleRefs(source.title, 8).some((r) => r.article === n);
}

/** The library searches for one gap, from its own words. */
export function gapQueries(gap: string): string[] {
  const subject = subjectOf(gap, []);
  return subject ? deriveLabQueries(subject, []).slice(0, GAP_QUERIES_MAX) : [];
}

interface Fit {
  match: GapText["match"];
  /** The gap's words the text holds, then its neighbouring pairs side by side. */
  score: number;
}

function fitOf(gap: string, source: Source): Fit | null {
  const refs = refsOf(gap);
  if (refs.some((r) => isTheLaw(source.title, r.law) && isArticle(source, r.article))) return { match: "named", score: 0 };
  const laws = namesOf(gap);
  const list = concepts(subjectOf(gap, laws));
  const ofLaw = laws.some((l) => isOfLaw(source.title, l));
  // A gap that only names a law («اللائحة التنفيذية لنظام كذا»): any text of that law is on its point.
  // One that only names an article is answered by that article alone.
  if (list.length === 0) return ofLaw && refs.length === 0 ? { match: "near", score: 0 } : null;
  const { words, near } = coverage(`${source.title} ${source.text}`, list);
  const fits = words >= enoughElsewhere(list) || (words >= enough(list) && (ofLaw || near > 0));
  return fits ? { match: "near", score: words * 10 + near } : null;
}

/** Whether a library text answers the gap: the article it names, a text on its point, or neither. */
export function answersGap(gap: string, source: Source): GapText["match"] | null {
  return fitOf(gap, source)?.match ?? null;
}

/** The articles the gap names that are not among the texts, in his words. */
export function missingNamed(gap: string, sources: readonly Source[]): string[] {
  return refsOf(gap)
    .filter((r) => !sources.some((s) => isTheLaw(s.title, r.law) && isArticle(s, r.article)))
    .map((r) => `المادة ${r.article.toLocaleString("ar-SA", { useGrouping: false })} من ${r.law}`);
}

/** Whether the library answers at all: an empty search is a result only when it does. */
async function libraryAnswers(admin: ServiceClient): Promise<boolean> {
  const { data, error } = await admin.schema("library").from("laws").select("slug").limit(1);
  return !error && Array.isArray(data) && data.length > 0;
}

export async function gapsPostWith(
  admin: ServiceClient,
  userId: string,
  runId: string,
  index: unknown,
  search: GapSearch,
  now: () => number = Date.now,
  seal: (text: SealedText) => string | null = () => null,
): Promise<GapReply> {
  const stages = await stagesGetWith(admin, userId, runId);
  if (!("stages" in stages.body)) return { status: stages.status, body: stages.body };
  const extraction = stages.body.stages.find((s) => s.body?.kind === "extraction")?.body;
  const gaps = extraction?.kind === "extraction" ? extraction.gaps : [];
  const gap = Number.isInteger(index) ? gaps[index as number] : undefined;
  if (!gap) return { status: 404, body: { error: GAPS_COPY.notFound } };
  try {
    const started = now();
    const found = await search(gap);
    const late = now() - started >= RETRIEVAL_BUDGET_MS - 250;
    if (found.sources.length === 0 && (late || !(await libraryAnswers(admin)))) return { status: 503, body: { error: GAPS_COPY.searchFailed } };

    // What the drafter was sent; unreadable = the mark is left out, never the texts.
    const sent = await admin.from("ai_runs").select("source_ids").eq("id", runId).eq("user_id", userId).maybeSingle();
    const ids = (sent.data as { source_ids?: unknown } | null)?.source_ids;
    const seen = new Set(Object.values(ids && typeof ids === "object" ? ids : {}).map((s) => (s as { id?: unknown } | null)?.id));

    const texts: Array<{ order: number; text: GapText }> = [];
    for (const s of found.sources) {
      const ref = found.map[s.sid];
      const fit = ref ? fitOf(gap, { title: ref.title, text: s.text, url: ref.url }) : null;
      if (!ref || !fit) continue;
      const token = seal({
        kind: ref.kind, id: ref.id, title: ref.title, url: ref.url, text: s.text,
        ...(s.title !== ref.title ? { sent: s.title } : {}), ...(ref.status ? { status: ref.status } : {}),
      });
      texts.push({
        // Its named article, then the texts by how much of the gap they hold; a repealed one, or one not yet in force, after those in force.
        order: (fit.match === "named" ? 2000 : fit.score) - (ref.status === "repealed" ? 500 : ref.status === "pending" ? 250 : 0),
        text: { kind: ref.kind, title: ref.title, text: s.text, url: ref.url, ...(ref.status ? { status: ref.status } : {}), match: fit.match, ...(seen.has(ref.id) ? { seen: true as const } : {}), ...(token ? { token } : {}) },
      });
    }
    const results = texts.sort((a, b) => b.order - a.order).slice(0, GAP_TEXTS_MAX).map((t) => t.text);
    return { status: 200, body: { gap, results, missing: missingNamed(gap, results) } };
  } catch (err) {
    console.error("[ai/runs/:id/gaps] search threw:", (err as { name?: string } | null)?.name ?? "error");
    return { status: 503, body: { error: GAPS_COPY.searchFailed } };
  }
}
