/**
 * The assistant page's one call (plan §5 L4): a run of tool `assistant` over the
 * shared run client (src/lib/ai/aiRunClient.ts). The server keeps the
 * conversation: it reads the earlier turns itself, charges the first message for
 * up to five (D3), and answers each one only from the library texts it found.
 *
 * Owner CHAT-13 (v10, 19 Dec 2026), a lost connection never charges twice: the
 * shared client asks what happened to the run before «حاول مرة أخرى», and the
 * conversation's id is made here, before the first message is sent, and handed
 * back with every answer, a failed one too. So when the first reply never comes,
 * the next message still lands in the conversation that message paid for.
 *
 * Nothing here invents a reply: the text is the server's answer or the
 * server's refusal.
 */
import { SIGNED_OUT_CODE, type RunAsker } from "../../../lib/ai/aiRunClient.ts";
import { libraryToolRefusal } from "../../../lib/ai/libraryToolRefusal.ts";
import { cleanFollowups } from "../../../lib/ai/followups.ts";

export interface AssistantAnswer {
  ok: boolean;
  text: string;
  citations: unknown[];
  /** The conversation this message was sent in: the page sends the next one with it. */
  conversationId?: string;
  chargedPoints?: number;
  /** The server's code on a refusal (conversation_full, no_sources…). */
  code?: string;
  /** l28 Track F: the model's suggested next questions, cleaned (followups.ts). */
  followups?: string[];
}

const FALLBACK = "تعذّر الاتصال بالخادم — حاول مرة أخرى";

/** A conversation id the server takes as a new one; undefined (the server then makes it) where the browser cannot make a UUID. */
function newConversationId(): string | undefined {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : undefined;
}

/** The answer, or null when the page stopped waiting for it (runs.stop()). */
export async function askAssistant(
  input: { message: string; context: string; conversationId: string | null; userType?: string | null; mode?: "direct" | "grill"; caseId?: string | null },
  runs: Pick<RunAsker, "ask">,
): Promise<AssistantAnswer | null> {
  const sentIn = input.conversationId ?? newConversationId();
  const run = await runs.ask(
    "assistant",
    {
      message: input.message,
      context: input.context,
      // Q481: «استجوبني» is sent as mode "grill"; «مباشر» sends no mode (today's input).
      ...(input.mode === "grill" ? { mode: "grill" } : {}),
      // T17a: «قضية محددة» with a chosen case; the server reads it (own cases only).
      ...(input.context === "case" && input.caseId ? { case_id: input.caseId } : {}),
    },
    sentIn ? { conversationId: sentIn } : {},
  );
  if (!run) return null;
  const conversationId = run.conversationId ?? sentIn;
  const code = run.code ?? undefined;

  const output = run.phase === "done" ? run.output : null;
  if (typeof output?.reply === "string" && output.reply.trim()) {
    const followups = cleanFollowups(output.followups);
    return {
      ok: true,
      text: output.reply,
      citations: run.citations,
      conversationId,
      chargedPoints: run.chargedPoints,
      ...(followups.length > 0 ? { followups } : {}),
    };
  }
  if (code === SIGNED_OUT_CODE) return { ok: false, text: "سجّل الدخول لاستخدام المستشار القانوني الذكي", citations: [], conversationId, code };
  if (code === "case_not_found") return { ok: false, text: run.error || FALLBACK, citations: [], conversationId, code };
  // Lawyers and firms (owner ٤١٧, 8 Nov); the library's AI tier still gates it, in this tool's name.
  const library = libraryToolRefusal(code, "المستشار القانوني الذكي", input.userType ?? null);
  if (library) return { ok: false, text: library.text, citations: [], conversationId, code };
  return { ok: false, text: run.error || FALLBACK, citations: [], conversationId, code };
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
