/**
 * memoReviewSettle.ts — the last look at a stage of «مراجعة المذكرة فقرة فقرة» before it is stored
 * (runCore.settleRunWith): what only the library can say.
 *
 *   - The articles the memo cites are read from the paragraphs he confirmed, and each is checked.
 *   - A basis is a text this run was sent.
 *   - A wording that would enter the memo names no article but the memo's own and those of the texts sent,
 *     carries none of the model's working words, and is otherwise withheld from «طبّق».
 *   - An article a note speaks of, that nobody sent, is listed as doubtful.
 */
import { enrichBriefCheck } from "./citationCheck.ts";
import { unsupportedRefs } from "./draftingSources.ts";
import type { MemoFinding } from "./memoReview.ts";
import { textPurityIssue } from "./memoPurityGate.ts";

type Fields = Record<string, unknown>;
type Admin = Parameters<typeof enrichBriefCheck>[0];
export type MemoSettled = { ok: true; output: Fields; cited: string[] } | { ok: false; code: "citation_invented" | "purity_blocked"; message: string };

export async function settleMemoReview(
  admin: Admin, output: Fields, input: Fields, sources: Readonly<Record<string, { id: string }>>,
): Promise<MemoSettled> {
  const sentIds = new Set(Object.values(sources).map((s) => s.id));
  const sent = (basis: unknown) => (basis as string[]).filter((sid) => Object.hasOwn(sources, sid));

  if (output.stage === "edit") {
    const text = String(output.text);
    if (textPurityIssue(text)) return { ok: false, code: "purity_blocked", message: "the paragraph carries the model's working words" };
    const own = [input.paragraph, input.before, input.after, input.request].filter((t): t is string => typeof t === "string");
    const [refs] = await unsupportedRefs(admin, [text], own, sentIds);
    if (refs.length) return { ok: false, code: "citation_invented", message: `an article nobody sent: ${refs.slice(0, 5).join("; ")}` };
    const basis = sent(output.basis);
    return { ok: true, output: { ...output, basis }, cited: basis };
  }
  if (output.stage !== "review") return { ok: true, output, cited: [] };

  const memo = input.paragraphs as string[];
  const found = output.findings as MemoFinding[];
  const texts = [String(output.summary), ...found.flatMap((f) => [f.text, `${f.title}\n${f.why}`])];
  const [refs, checked] = await Promise.all([unsupportedRefs(admin, texts, memo, sentIds), enrichBriefCheck(admin, {}, memo)]);
  const doubtful = (list: string[]) => (list.length ? { doubtful: list } : {});
  const findings = found.map((f, n): MemoFinding => {
    const said = { ...f, basis: sent(f.basis), ...doubtful(refs[2 * n + 2]) };
    if (textPurityIssue(f.text)) return { ...said, action: "none", text: "", withheld: "purity" };
    return refs[2 * n + 1].length ? { ...said, action: "none", withheld: "basis" } : said;
  });
  return { ok: true, output: { ...output, ...doubtful(refs[0]), findings, ...checked }, cited: [...new Set(findings.flatMap((f) => f.basis))] };
}
