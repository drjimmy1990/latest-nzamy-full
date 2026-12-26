import { citedSourceIds } from "./citationMarkers.ts";
import { checkCitations, cleanCited, documentRefs, numberOf, unnamedArticles, MAX_CITATIONS, MAX_LAWS, sameLawKey, type CitationResult, type CitedRef, type GivenSource } from "./citationCheck.ts";
import { backReference, namesNoLaw, namesPrinciple, namesSameLaw } from "./citationNames.ts";
import { draftQuestion } from "../contracts/dealStaging.ts";
import { clausesQuestion } from "../contracts/reviewStaging.ts";
import { ddSearchText } from "./dueDiligence.ts";
import { normalizeTitle } from "../../utils/normalizeArabic.ts";

export const DOCUMENT_TOOLS = new Set([
  "contract-drafter", "simple-contract", "contracts-pro", "contract-review", "contract-negotiator",
  "legal-opinion-letter", "legal-opinion-consult", "legal-research", "legal-study", "due-diligence", "legal-drafter", "sayegh-v2",
]);

const topics: Record<string, string> = {
  rent: "عقد الإيجار", employment: "عقد العمل", partnership: "عقد الشركة",
  service: "عقد تقديم الخدمات", sale: "عقد البيع", other: "شروط العقد",
};

// Do not turn party names, contacts and signatures into library queries.
export function documentQuestion(tool: string, input: Record<string, unknown>, fallback: string): string {
  const topic = topics[String(input.type)] || "";
  let parts: unknown[];
  switch (tool) {
    case "contract-drafter":
    case "simple-contract": {
      const fields = Array.isArray(input.fields) ? input.fields : [];
      parts = [topic, ...fields.filter(f => /subject|scope|purpose|conditions|موضوع|غرض|شروط/i.test(f.label)).map(f => f.value)];
      break;
    }
    // C2: the second stage searches with the clauses the first one found, not with the contract's opening pages again.
    case "contract-review": parts = input.stage === "clauses" ? clausesQuestion(input) : [input.contract_type, input.concerns, input.contract_text]; break;
    // C4: a round's issues, the weightier first (negotiation.ts).
    case "contract-negotiator": parts = input.search_text ? [input.search_text] : [input.contract_type, ...(Array.isArray(input.clauses) ? input.clauses.map(c => c?.text) : [])]; break;
    case "contracts-pro": parts = draftQuestion(input); break;
    case "legal-opinion-letter": parts = [input.subject, input.legal_ref]; break;
    // OP-2: the user's keywords first, so a long pasted text never pushes them out.
    case "legal-research": parts = [Array.isArray(input.keywords) ? input.keywords.join("، ") : "", input.question, input.position]; break;
    // OP-4: the questions this kind of deal opens, then what the lawyer wrote.
    case "due-diligence": parts = [ddSearchText(input)]; break;
    default: return fallback;
  }
  return parts.filter(v => typeof v === "string" && v.trim()).join("\n").slice(0, 2500) || "الالتزامات التعاقدية";
}

const NOT_DOCUMENT = ["cited", "citation_check", "followups", "notice_href"];

export function documentStrings(value: unknown, skip: readonly string[] = []): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((item) => documentStrings(item, skip));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) =>
    NOT_DOCUMENT.includes(key) || skip.includes(key) ? [] : documentStrings(item, skip));
}

/**
 * OP-2: what a tool's output holds that is not its own writing, so an article named there is not its
 * reference: the research's quotes (kept only when the workflow matched them to the library's text,
 * which may name an old article), the user's own question, and the searches the app ran.
 */
const LIBRARY_WORDS: Readonly<Record<string, readonly string[]>> = {
  "legal-research": ["quote", "asked", "searched", "searched_at"],
  "legal-study": ["quote", "classification"],
  "due-diligence": ["asked"],
};

/** Why a document is not delivered, one code and one message each (runErrors.ts RUN_ERROR_AR). */
export type CitationRefusal =
  | "citation_invented" // a reference in neither the library nor the client's text
  | "citation_unread_file" // the same, while a PDF or image of his could not be read to rule him out
  | "citation_malformed" // a listed reference without a law or an article number
  | "citation_unavailable" // the library did not answer, twice
  | "citation_limit"; // more references than one check takes

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const emptyRow = (c: unknown) => isObject(c) && !String(c.law ?? "").trim() && !Number(c.article) && !String(c.as_written ?? "").trim();
/** The contract's own clause, a judicial principle, or «النظام ذاته»: no law is named, and the text itself is read for its references. */
const lawlessRow = (c: unknown) => isObject(c) && typeof c.law === "string" && (namesNoLaw(c.law) || namesPrinciple(c.law) || backReference(c.law) !== null);
/** A judicial principle this run was given, listed by the name of its collection («أحكام ديوان المظالم - 1444هـ - المجلد الأول», 42). */
const givenPrinciple = (r: CitedRef, sources: Record<string, GivenSource>) => {
  const words = (text: string) => `${normalizeTitle(text)} `;
  return Object.values(sources).some((s) => {
    const [, collection, number] = /^(.+?) — المبدأ رقم (\d+)/u.exec(s.title ?? "") ?? [];
    return collection !== undefined && Number(number) === r.article && !r.item && words(collection).startsWith(words(r.law));
  });
};
/** The listed references that claim a law: the prompt's empty example row is none either. */
const listedRefs = (cited: unknown): unknown[] => (Array.isArray(cited) ? cited.filter((c) => !emptyRow(c) && !lawlessRow(c)) : []);

/** The markers a document uses that its run was never sent, and the listed references that cannot be read. */
export interface FormFaults { markers: string[]; rows: unknown[] }
export function formFaults(output: Record<string, unknown>, markers: unknown, sources: Record<string, unknown>): FormFaults {
  const ids = [...(Array.isArray(markers) ? markers : []), ...documentStrings(output).flatMap(citedSourceIds)];
  return {
    markers: [...new Set(ids.filter((id) => typeof id !== "string" || !Object.hasOwn(sources, id)).map(String))],
    rows: listedRefs(output.cited).filter((c) => !cleanCited([c]).length),
  };
}

/** A marker this run never sent, or a listed reference that cannot be read; null when there is none. */
export function unsupportedCitation(
  output: Record<string, unknown>, markers: unknown, sources: Record<string, unknown>,
): CitationRefusal | null {
  const faults = formFaults(output, markers, sources);
  if (faults.markers.length > 0) return "citation_invented";
  if (output.cited === undefined) return null;
  if (!Array.isArray(output.cited)) return "citation_malformed";
  if (listedRefs(output.cited).length > MAX_CITATIONS) return "citation_limit";
  return faults.rows.length > 0 ? "citation_malformed" : null;
}

const CONTRACT_TOOLS = new Set(["contract-drafter", "simple-contract", "contracts-pro", "contract-review", "contract-negotiator"]);
/** They judge the client's own text: its references are reported even when the tool says nothing of them. */
const REVIEW_TOOLS = new Set(["contract-review", "contract-negotiator"]);
/** A client's contract may cite as much as it likes; this only bounds the reading. */
const INPUT_REFS_MAX = 400;

/** Sayegh v2's stages that criticise the draft: they name a reference in order to strike it out, or (`sources`) to say the library was not found to hold it. */
const REVIEW_STAGES = ["sources", "extraction", "adversary", "refine"];

/** C2, C3: what a first stage wrote travels in the second one's input, but its words are the tool's, not the client's. */
const TOOL_WRITTEN: Readonly<Record<string, readonly string[]>> = {
  "contract-review": ["approved", "skipped"],
  "contracts-pro": ["deal", "quiet"],
  // «الصائغ المرحلي»: the reading of the files (below), and texts of the library.
  "sayegh-v2": ["read_brief", "library_texts"],
};
function clientInput(tool: string, input: Record<string, unknown>): Record<string, unknown> {
  const written = TOOL_WRITTEN[tool];
  return written ? Object.fromEntries(Object.entries(input).filter(([key]) => !written.includes(key))) : input;
}

/** The document the client files, and what the tool noted about its own draft. */
function splitReviewNotes(output: Record<string, unknown>): { document: Record<string, unknown>; notes: string[] } {
  if (!isObject(output.lawyer_notes)) return { document: output, notes: [] };
  const stages = Object.entries(output.lawyer_notes);
  return {
    document: { ...output, lawyer_notes: Object.fromEntries(stages.filter(([stage]) => !REVIEW_STAGES.includes(stage))) },
    notes: documentStrings(stages.filter(([stage]) => REVIEW_STAGES.includes(stage)).map(([, note]) => note)),
  };
}

/** The reference's keys: its name, and the longer one the text may go on with (the library is asked for both). */
const refKeys = (r: CitedRef) => [...new Set([r.long ?? r.law, r.law])].map((name) => `${sameLawKey(name)}:${numberOf(r)}`);
const named = (refs: readonly CitedRef[]) => new Set(refs.flatMap(refKeys));
/** The client's own words: his «المادة 1/8» is also his «المادة 1». */
const namedByHim = (refs: readonly CitedRef[]) => named(refs.flatMap((r) => (r.item ? [r, { ...r, item: undefined }] : [r])));
/** The same article of the same law, one of them named shorter or run on (citationNames.ts namesSameLaw). */
const sameArticle = (r: CitedRef, full: { names: readonly string[]; number: number | string }) =>
  numberOf(r) === full.number && [r.long ?? r.law, r.law].some((name) => full.names.some((f) => namesSameLaw(sameLawKey(name), sameLawKey(f))));
const asFull = (r: CitedRef) => ({ names: [r.long ?? r.law, r.law], number: numberOf(r) });

/** Where the tool copied the words of a file the app cannot read: the review's quotes, Sayegh v2's reading of the files, the study's facts, the findings of a due diligence. */
function copiedPassages(tool: string, output: Record<string, unknown>, raw: unknown, input: Record<string, unknown>): string[] {
  const passages = isObject(raw) && Array.isArray(raw.citation_passages)
    ? raw.citation_passages.slice(0, 40).filter((p): p is string => typeof p === "string").map((p) => p.slice(0, 600))
    : [];
  if (tool === "contract-review" && Array.isArray(output.clauses)) {
    return [...passages, ...output.clauses.flatMap((c) => (isObject(c) ? documentStrings([c.ref, c.quote]) : []))];
  }
  // Its own reading of the files, or the one an earlier stage of the memo made (sayeghStaged.ts).
  if (tool === "sayegh-v2") return documentStrings([isObject(output.lawyer_notes) ? output.lawyer_notes.intake : null, input.read_brief]);
  // OP-3: the study's facts and its list of the papers are what it read in them.
  if (tool === "legal-study") return [...passages, ...documentStrings([output.facts, output.documents])];
  // OP-4: so are the list of the papers and what was found in each.
  if (tool === "due-diligence") {
    const found = Array.isArray(output.findings) ? output.findings.map((f) => (isObject(f) ? [f.finding, f.document] : [])) : [];
    return [...passages, ...documentStrings([output.documents, found])];
  }
  return [];
}

/** Does the text itself name an article the library holds? One in the reply's list alone (`cited`) is not in the text. */
export function namesHeldArticle(texts: readonly string[], checks: readonly CitationResult[]): boolean {
  const named = new Set(documentRefs([...texts]).map(numberOf));
  return checks.some((c) => typeof c.library_id === "string" && named.has(numberOf(c)));
}

/** A reference as the text names it. */
export const refNameAr = (c: Pick<CitationResult, "law" | "article" | "item">): string => `المادة ${numberOf(c)} من ${c.law || "نظام لم يُسمَّ"}`;

/**
 * Every article of law the document names, with the library's verdict (release 29, C1).
 * - One that is neither in the library nor in the client's own text is the tool's invention: refused.
 * - One of the client's own (his typed text, his contract, a Word or text file the app reads) is never a
 *   reason to refuse: it is delivered with `origin`, and every screen says it is his and unconfirmed.
 * - In a PDF or image only the tool can say what the client wrote; what it quotes from there is
 *   delivered as unconfirmed («attachment»), what it writes itself is refused.
 * - One that is only in Sayegh v2's notes on its own draft is not in the document: reported
 *   («notes») when the library does not confirm it, and not listed when it does.
 * - The library did not answer (tried twice): refused as temporary, unless only his own are in doubt.
 */
export async function checkDocumentRefs(
  admin: Parameters<typeof checkCitations>[0],
  run: { tool: string; output: Record<string, unknown>; raw: unknown; input: Record<string, unknown>; files: readonly string[]; unreadFile: boolean; sources: Record<string, GivenSource> },
): Promise<{ ok: true; checks: CitationResult[] } | { ok: false; code: CitationRefusal; refs?: string; unconfirmed?: CitationResult[] }> {
  const contract = CONTRACT_TOOLS.has(run.tool);
  const { document, notes } = splitReviewNotes(run.output);
  const own: CitedRef[] = [];
  const rawCited = isObject(run.raw) && Array.isArray(run.raw.cited) ? run.raw.cited : run.output.cited;
  for (const r of [...cleanCited(listedRefs(rawCited)).filter((c) => !givenPrinciple(c, run.sources)), ...documentRefs(documentStrings(document, LIBRARY_WORDS[run.tool]), { contract })]) {
    const known = named(own);
    if (!refKeys(r).some((key) => known.has(key))) own.push(r);
  }
  if (own.length > MAX_CITATIONS || new Set(own.map((r) => sameLawKey(r.long ?? r.law))).size > MAX_LAWS) {
    return { ok: false, code: "citation_limit" };
  }

  const clientRefs = documentRefs([...documentStrings(clientInput(run.tool, run.input)), ...run.files], { contract, max: INPUT_REFS_MAX });
  const written = namedByHim(clientRefs);
  const copiedRefs = run.unreadFile ? documentRefs(copiedPassages(run.tool, run.output, run.raw, run.input), { contract, max: INPUT_REFS_MAX }) : [];
  const copied = namedByHim(copiedRefs);
  const cited = named(own);
  const reported = REVIEW_TOOLS.has(run.tool) ? clientRefs.filter((r) => !refKeys(r).some((key) => cited.has(key))) : [];
  const noted = documentRefs(notes, { contract, context: documentStrings(document) }).filter((r) => !refKeys(r).some((key) => cited.has(key)));
  const inNotes = named(noted);
  const refs = [...own, ...reported, ...noted].slice(0, MAX_CITATIONS);

  const read = (await checkCitations(admin, refs, Object.values(run.sources))).map((c, i): CitationResult => {
    const keys = refKeys(refs[i]);
    const origin = keys.some((key) => written.has(key)) ? "document" : keys.some((key) => copied.has(key)) ? "attachment"
      : keys.some((key) => inNotes.has(key)) ? "notes" : undefined;
    return origin ? { ...c, origin } : c;
  });
  // A law the library has under no such name, whose very article the document or the client names in full: that one, never an invention.
  const checks = read.map((c, i): CitationResult => {
    if (c.status !== "not_found" || c.missing !== "law" || c.origin) return c;
    const full = read.filter((x, n) => x.library_id && sameArticle(refs[i], { names: [x.law_title ?? x.law, ...asFull(refs[n]).names], number: numberOf(x) }));
    if (new Set(full.map((x) => x.library_id)).size === 1) return full[0];
    const origin = clientRefs.some((r) => sameArticle(refs[i], asFull(r))) ? "document" : copiedRefs.some((r) => sameArticle(refs[i], asFull(r))) ? "attachment" : undefined;
    return origin ? { ...c, origin } : c;
  });
  // One article read under two names («نظام العمل», «نظام العمل لزوم …») is one row.
  const listed = new Set<string>();
  const once = (c: CitationResult) => !c.library_id || (!listed.has(c.library_id) && listed.add(c.library_id).size > 0);
  // Which references: for the run's stored error alone (the team reads it), never the client's message.
  const refusedRefs = (list: readonly CitationResult[]) => list.slice(0, 5).map((c) => `${c.law || "?"} ${numberOf(c)}${c.missing ? ` (${c.missing})` : ""}`).join("; ");
  const invented = checks.filter((c) => c.status === "not_found" && !c.origin);
  if (invented.length > 0) {
    return { ok: false, code: run.unreadFile ? "citation_unread_file" : "citation_invented", refs: refusedRefs(invented), unconfirmed: invented };
  }
  // «المادة 12 من النظام» where no law is named: nothing to look up, so it is delivered as not checked (C2).
  const unread = checks.filter((c) => c.status === "unchecked" && c.missing !== "law_name" && !c.origin);
  if (unread.length > 0) return { ok: false, code: "citation_unavailable", refs: refusedRefs(unread) };
  return { ok: true, checks: checks.filter((c) => c.origin !== "notes" || c.status === "not_found" || c.status === "unchecked").filter(once) };
}

/**
 * For each text, the articles it names that neither `own` (the client's words) names nor the library's records
 * among those `sent` to the tool hold: they came from the model's memory. A library that does not answer
 * confirms none of them.
 */
export async function unsupportedRefs(
  admin: Parameters<typeof checkCitations>[0], texts: readonly string[], own: readonly string[], sent: ReadonlySet<string>,
): Promise<string[][]> {
  const ownRefs = documentRefs(own, { max: INPUT_REFS_MAX });
  const written = named(ownRefs);
  const numbers = [...ownRefs, ...unnamedArticles(own, [])].map((r): CitationResult => ({ cited: "", law: "", article: r.article, status: "unchecked" }));
  const each = texts.map((t) => documentRefs([t], { context: own }).filter((r) => !refKeys(r).some((key) => written.has(key))));
  const checks = await checkCitations(admin, each.flat());
  return each.map((refs, n) => [
    ...checks.splice(0, refs.length).filter((c) => !c.library_id || !sent.has(c.library_id)),
    ...unnamedArticles([texts[n]], [...numbers, ...refs.map((r): CitationResult => ({ cited: "", law: "", article: r.article, status: "unchecked" }))]),
  ].map((c) => c.cited));
}
