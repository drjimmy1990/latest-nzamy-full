import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { readZernioConfig } from "@/lib/phoneOtp/zernioWhatsApp";
import { fetchConversationStatuses } from "@/lib/outreach/zernioOutreach";
import { conversationPullPlan, isUuid, logOutreachDbError, pickConversations, REFRESH_GAP_MS } from "@/lib/outreach/campaignCore";

/**
 * POST /api/v1/admin/outreach/campaigns/<id>/refresh-status — «تحديث
 * الحالات»: pulls delivery statuses from Zernio for the campaign's messages
 * still `sent` / `delivered`, at most 5 conversations per click, one after
 * another ≥ 1 s apart (ruling R3: the 60 requests/min budget is shared with
 * the sign-up codes). Each conversation is read newest first, up to 3 pages,
 * also ≥ 1 s apart (fetchConversationStatuses). The webhook is the main status source; this is the
 * fallback. Each newer status goes through outreach_apply_status (monotonic:
 * never backwards; failed only before delivered). A 429 stops the round.
 *
 * → { checked, updated, conversations }: checked = our messages Zernio
 * reported on; updated = those whose status moved; conversations = those
 * actually asked this round.
 *
 * outreach.manage. Not audited (it only mirrors Zernio's own statuses).
 */

export const dynamic = "force-dynamic";

const PULL_TIMEOUT_MS = 5000;
/** With paging (≤ 3 pages a conversation) a click could run long; no new conversation after this. */
const ROUND_BUDGET_MS = 25_000;
const RANK: Record<string, number> = { queued: 0, sending: 1, sent: 2, delivered: 3, read: 4 };

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });
    if (!readZernioConfig(process.env).ready) {
      return NextResponse.json({ error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد." }, { status: 503 });
    }

    const admin = await createServiceClient();
    const { data: rows, error } = await admin
      .from("outreach_messages")
      .select("zernio_message_id, zernio_conversation_id, status, sent_at")
      .eq("campaign_id", id)
      .in("status", ["sent", "delivered"])
      .not("zernio_message_id", "is", null)
      .not("zernio_conversation_id", "is", null)
      .limit(1000);
    if (error) {
      logOutreachDbError("admin/outreach/campaigns/[id]/refresh-status", error);
      return NextResponse.json({ error: "تعذّر قراءة رسائل الحملة." }, { status: 500 });
    }
    const candidates = (rows ?? []) as { zernio_message_id: string; zernio_conversation_id: string; status: string; sent_at: string | null }[];
    const current = new Map(candidates.map((r) => [r.zernio_message_id, r.status]));
    const conversations = pickConversations(candidates);

    let checked = 0;
    let updated = 0;
    let asked = 0;
    const startedAt = Date.now();
    for (let i = 0; i < conversations.length; i++) {
      if (i > 0 && Date.now() - startedAt > ROUND_BUDGET_MS) break;
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, REFRESH_GAP_MS));
      // Newest first, paging back to this campaign's messages (owner's live
      // test: one oldest-first page never reached them → checked 0).
      const plan = conversationPullPlan(candidates, conversations[i]);
      const pulled = await fetchConversationStatuses({
        env: process.env,
        fetchImpl: fetch,
        conversationId: conversations[i],
        timeoutMs: PULL_TIMEOUT_MS,
        wantIds: plan.wantIds,
        since: plan.since,
      });
      asked++;
      if (!pulled.ok) {
        console.warn("[admin/outreach/refresh-status] Zernio:", pulled.error);
        if (pulled.httpStatus === 429) break;
        continue;
      }
      for (const s of pulled.statuses) {
        const wamid = s.ids.find((x) => current.has(x));
        if (!wamid) continue;
        checked++;
        const was = RANK[current.get(wamid) ?? ""] ?? 0;
        const moves = s.status === "failed" ? was < RANK.delivered : (RANK[s.status] ?? 0) > was;
        if (!moves) continue;
        const { data: matched, error: applyError } = await admin.rpc("outreach_apply_status", {
          p_wamid: wamid,
          p_status: s.status,
          p_at: s.at ?? new Date().toISOString(),
          p_error: s.error,
        });
        if (applyError) {
          logOutreachDbError("admin/outreach/refresh-status apply", applyError);
          continue;
        }
        if (matched === true) {
          updated++;
          current.set(wamid, s.status);
        }
      }
      if (pulled.rateLimited) {
        console.warn("[admin/outreach/refresh-status] Zernio: http_429 on a later page");
        break;
      }
    }

    return NextResponse.json({ checked, updated, conversations: asked });
  } catch (err) {
    console.error("[admin/outreach/refresh-status] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحديث الحالات." }, { status: 500 });
  }
}
