/**
 * memoReviewRead.ts — one memo of «مراجعة المذكرة فقرة فقرة» as its page opens it, after a reload or from the
 * history: what was read from its file, the review and the paragraphs it was made on, the edits left, and the
 * run still at work. Behind GET /api/v1/ai/memo-review/<conversation>.
 *
 * The session's own id filters the read, so another's memo is 404, as is one deleted from the history. The
 * decisions he takes on the notes are not here: they are his browser's (memoReviewState.ts). Never throws.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMemoReviewInput, MEMO_EDITS_MAX, type MemoStage } from "./memoReview.ts";

export const MEMO_READ_COPY = {
  notFound: "غير موجود",
  loadFailed: "تعذّر تحميل المراجعة — حاول بعد قليل",
} as const;

type Fields = Record<string, unknown>;
export interface MemoReviewView {
  conversationId: string;
  /** The case as he described it with the first run. */
  case: Fields;
  read: { paragraphs: string[]; unreadable: string[] } | null;
  review: { runId: string; paragraphs: string[]; output: Fields; citations: unknown[] } | null;
  /** The last paragraph rewritten at his request: he may not have answered it before the page was closed. */
  edit: { runId: string; paragraph: string; text: string; note: string; citations: unknown[] } | null;
  editsLeft: number;
  running: { runId: string; stage: MemoStage } | null;
}

export async function memoReviewWith(
  admin: SupabaseClient, userId: string, conversationId: string,
): Promise<{ status: number; body: MemoReviewView | { error: string } }> {
  const failed = (code: unknown) => {
    console.error("[ai/memo-review] read failed:", code);
    return { status: 503, body: { error: MEMO_READ_COPY.loadFailed } };
  };
  try {
    const { data, error } = await admin
      .from("ai_runs")
      .select("id, status, input, output, citations")
      .eq("user_id", userId)
      .eq("tool", "brief-check")
      .eq("conversation_id", conversationId)
      .in("status", ["running", "succeeded"])
      .order("created_at", { ascending: true })
      .limit(MEMO_EDITS_MAX + 4);
    if (error) return failed(error.code);
    const runs = ((data ?? []) as Array<{ id: string; status: string; input: unknown; output: unknown; citations: unknown }>).flatMap((r) =>
      isMemoReviewInput(r.input) ? [{ ...r, input: r.input, output: (r.output ?? {}) as Fields }] : []);
    if (runs.length === 0) return { status: 404, body: { error: MEMO_READ_COPY.notFound } };
    const done = (stage: MemoStage) => runs.filter((r) => r.input.stage === stage && r.status === "succeeded");
    const working = runs.find((r) => r.status === "running");
    const [read] = done("read");
    const [review] = done("review");
    const edits = done("edit");
    const edit = edits.at(-1);
    const citationsOf = (r: { citations: unknown }) => (Array.isArray(r.citations) ? r.citations : []);
    const { client_capacity, court, case_type, notes } = runs[0].input;
    return {
      status: 200,
      body: {
        conversationId,
        case: { client_capacity, court, case_type, notes },
        read: read ? { paragraphs: read.output.paragraphs as string[], unreadable: read.output.unreadable as string[] } : null,
        review: review
          ? { runId: review.id, paragraphs: review.input.paragraphs as string[], output: review.output, citations: citationsOf(review) }
          : null,
        edit: edit
          ? { runId: edit.id, paragraph: String(edit.input.paragraph), text: String(edit.output.text ?? ""), note: String(edit.output.note ?? ""), citations: citationsOf(edit) }
          : null,
        editsLeft: Math.max(0, MEMO_EDITS_MAX - edits.length),
        running: working ? { runId: working.id, stage: working.input.stage } : null,
      },
    };
  } catch (err) {
    return failed((err as { name?: string } | null)?.name ?? "error");
  }
}
