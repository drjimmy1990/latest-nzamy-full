/**
 * negotiationSettle.ts — the last look at a round of «مفاوض العقود» before it is stored (runCore.settleRunWith):
 * what only the library can say.
 *
 *   - A basis is a text this run was sent; an issue left with none is «غير متحقق منه» on the page.
 *   - An article that neither his texts nor the texts sent name is listed as doubtful beside its issue.
 *   - A wording that carries the model's working words refuses the round: he would copy it into his contract.
 */
import { unsupportedRefs } from "./draftingSources.ts";
import { textPurityIssue } from "./memoPurityGate.ts";
import { negotiationTexts, roundWording, type RoundIssue, type TradePackage } from "../contracts/negotiation.ts";

type Fields = Record<string, unknown>;
type Settled = { ok: true; output: Fields; cited: string[] } | { ok: false; code: "purity_blocked"; message: string };

export async function settleNegotiation(
  admin: Parameters<typeof unsupportedRefs>[0], output: Fields, input: Fields, sources: Readonly<Record<string, { id: string }>>,
): Promise<Settled> {
  const asked = output.issues as RoundIssue[];
  const offered = output.packages as TradePackage[];
  const texts = [String(output.summary), ...asked.map(roundWording), ...offered.map((p) => [p.give.text, p.get.text, p.link].join("\n"))];
  const impure = texts.map(textPurityIssue).find(Boolean);
  if (impure) return { ok: false, code: "purity_blocked", message: `a wording carries the model's working words: ${impure}` };
  const refs = await unsupportedRefs(admin, texts, negotiationTexts(input), new Set(Object.values(sources).map((s) => s.id)));
  const doubtful = (n: number) => (refs[n].length ? { doubtful: refs[n] } : {});
  const issues = asked.map((i, n) => ({ ...i, basis: i.basis.filter((sid) => Object.hasOwn(sources, sid)), ...doubtful(n + 1) }));
  const packages = offered.map((p, n) => ({ ...p, ...doubtful(1 + asked.length + n) }));
  return { ok: true, output: { ...output, ...doubtful(0), issues, packages }, cited: [...new Set(issues.flatMap((i) => i.basis))] };
}
