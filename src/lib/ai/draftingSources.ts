import { citedSourceIds } from "./citationMarkers.ts";
import { cleanCited } from "./citationCheck.ts";

export const DOCUMENT_TOOLS = new Set([
  "contract-drafter", "simple-contract", "contracts-pro", "contract-review", "contract-negotiator",
  "legal-opinion-letter", "legal-opinion-consult", "legal-drafter", "sayegh-v2",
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
    case "contract-review": parts = [input.contract_type, input.concerns, input.contract_text]; break;
    case "contract-negotiator": parts = [input.contract_type, ...(Array.isArray(input.clauses) ? input.clauses.map(c => c?.text) : [])]; break;
    case "contracts-pro": parts = [input.type_name, input.description]; break;
    case "legal-opinion-letter": parts = [input.subject, input.legal_ref]; break;
    default: return fallback;
  }
  return parts.filter(v => typeof v === "string" && v.trim()).join("\n").slice(0, 2500) || "الالتزامات التعاقدية";
}

export function documentStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(documentStrings);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) =>
    ["cited", "citation_check", "followups", "notice_href"].includes(key) ? [] : documentStrings(item));
}

export function unsupportedCitation(
  output: Record<string, unknown>, markers: unknown, sources: Record<string, unknown>,
): boolean {
  const ids = [...(Array.isArray(markers) ? markers : []), ...documentStrings(output).flatMap(citedSourceIds)];
  if (ids.some(id => typeof id !== "string" || !Object.hasOwn(sources, id))) return true;
  if (output.cited !== undefined && (!Array.isArray(output.cited) ||
    output.cited.length > 30 || output.cited.some(c => !cleanCited([c]).length))) return true;
  return false;
}
