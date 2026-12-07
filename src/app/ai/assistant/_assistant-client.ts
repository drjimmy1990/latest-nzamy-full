/**
 * The assistant page's one call (plan §5 L4): POST /api/v1/ai/runs with tool
 * `assistant`. The server keeps the conversation: it hands back a
 * conversationId on the first message, reads the earlier turns itself for the
 * next ones, charges the first message for up to five (D3), and answers each
 * one only from the library texts it found.
 *
 * Nothing here invents a reply: the text is the server's answer or the
 * server's refusal.
 */
import { libraryToolRefusal } from "../../../lib/ai/libraryToolRefusal.ts";
import { cleanFollowups } from "../../../lib/ai/followups.ts";

export interface AssistantAnswer {
  ok: boolean;
  text: string;
  citations: unknown[];
  /** Present once the server has started (or continued) a conversation. */
  conversationId?: string;
  chargedPoints?: number;
  /** The server's code on a refusal (conversation_full, no_sources…). */
  code?: string;
  /** l28 Track F: the model's suggested next questions, cleaned (followups.ts). */
  followups?: string[];
}

const FALLBACK = "تعذّر الاتصال بالخادم — حاول مرة أخرى";

function newKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export async function askAssistant(
  input: { message: string; context: string; conversationId: string | null; userType?: string | null; mode?: "direct" | "grill"; caseId?: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<AssistantAnswer> {
  let res: Response;
  try {
    res = await fetchImpl("/api/v1/ai/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "assistant",
        // Q481: «استجوبني» is sent as mode "grill"; «مباشر» sends no mode (today's input).
        input: {
          message: input.message,
          context: input.context,
          ...(input.mode === "grill" ? { mode: "grill" } : {}),
          // T17a: «قضية محددة» with a chosen case; the server reads it (own cases only).
          ...(input.context === "case" && input.caseId ? { case_id: input.caseId } : {}),
        },
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        idempotencyKey: newKey(),
      }),
    });
  } catch {
    return { ok: false, text: FALLBACK, citations: [] };
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const output = (json.output ?? null) as Record<string, unknown> | null;
  const conversationId = typeof json.conversationId === "string" ? json.conversationId : undefined;
  const code = typeof json.code === "string" ? json.code : undefined;

  if (res.ok && typeof output?.reply === "string" && output.reply.trim()) {
    const followups = cleanFollowups(output.followups);
    return {
      ok: true,
      text: output.reply,
      citations: Array.isArray(json.citations) ? json.citations : [],
      conversationId,
      chargedPoints: typeof json.chargedPoints === "number" ? json.chargedPoints : 0,
      ...(followups.length > 0 ? { followups } : {}),
    };
  }
  if (res.status === 401) return { ok: false, text: "سجّل الدخول لاستخدام المستشار القانوني الذكي", citations: [], code };
  if (code === "case_not_found") return { ok: false, text: typeof json.error === "string" ? json.error : FALLBACK, citations: [], conversationId, code };
  // Lawyers and firms (owner ٤١٧, 8 Nov); the library's AI tier still gates it, in this tool's name.
  const library = libraryToolRefusal(code, "المستشار القانوني الذكي", input.userType ?? null);
  if (library) return { ok: false, text: library.text, citations: [], conversationId, code };
  return { ok: false, text: typeof json.error === "string" && json.error ? json.error : FALLBACK, citations: [], conversationId, code };
}

/** T17a: one of the caller's own cases, as the «قضية محددة» picker lists it. */
export interface AssistantCaseOption {
  id: string;
  title: string;
  type: string | null;
}

/** The caller's own cases (GET /api/v1/ai/assistant-cases); null when they could not be read. */
export async function listAssistantCases(fetchImpl: typeof fetch = fetch): Promise<AssistantCaseOption[] | null> {
  try {
    const res = await fetchImpl("/api/v1/ai/assistant-cases", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { data?: unknown } | null;
    if (!Array.isArray(body?.data)) return null;
    return body.data.filter(
      (c): c is AssistantCaseOption => typeof c === "object" && c !== null && typeof (c as AssistantCaseOption).id === "string" && typeof (c as AssistantCaseOption).title === "string",
    );
  } catch {
    return null;
  }
}
