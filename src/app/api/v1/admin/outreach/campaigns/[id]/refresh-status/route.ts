import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { readZernioConfig } from "@/lib/phoneOtp/zernioWhatsApp";
import { fetchConversationStatuses } from "@/lib/outreach/zernioOutreach";
import {
  chunkIds,
  conversationPullPlan,
  isUuid,
  logOutreachDbError,
  pickConversations,
  readByReplyPlan,
  REFRESH_GAP_MS,
} from "@/lib/outreach/campaignCore";

/**
 * POST /api/v1/admin/outreach/campaigns/<id>/refresh-status — «تحديث
 * الحالات», in two steps:
 *
 *   1. Read by reply (owner's note 2, 2026-12-08) — no Zernio call: a
 *      message still `sent` / `delivered` whose contact replied at or after
 *      its send is marked read at the first such reply (readByReplyPlan).
 *      The webhook does this for each NEW reply; this step catches the
 *      replies already stored (older campaigns, a failed webhook step). It
 *      runs first, so it works while Zernio is down or unset.
 *   2. The Zernio pull: delivery statuses for the campaign's messages still
 *      `sent` / `delivered`, at most 5 conversations per click, one after
 *      another ≥ 1 s apart (ruling R3: the 60 requests/min budget is shared
 *      with the sign-up codes). Each conversation is read newest first, up to
 *      3 pages, also ≥ 1 s apart (fetchConversationStatuses, which retries a
 *      transient 502 / 503 / 504 inside its own time cap — note 3). The
 *      webhook is the main status source; this is the fallback. A 429 stops
 *      the round.
 *
 * Every change goes through outreach_apply_status (monotonic: never
 * backwards; read_at kept once set; failed only before delivered), so a
 * second click changes nothing more.
 *
 * → { checked, updated, conversations, readByReply }: checked = our messages
 * Zernio reported on; updated = those whose status moved by the pull;
 * conversations = those actually asked this round; readByReply = messages
 * marked read in step 1.
 *
 * outreach.manage. Not audited (it only mirrors statuses that already exist).
 */

export const dynamic = "force-dynamic";

const PULL_TIMEOUT_MS = 5000;
/** With paging (≤ 3 pages a conversation) a click could run long; no new conversation after this. */
const ROUND_BUDGET_MS = 25_000;
const RANK: Record<string, number> = { queued: 0, sending: 1, sent: 2, delivered: 3, read: 4 };

type SentRow = {
  zernio_message_id: string;
  zernio_conversation_id: string | null;
  contact_id: string;
  status: string;
  sent_at: string | null;
};

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });

    const admin = await createServiceClient();
    const { data: rows, error } = await admin
      .from("outreach_messages")
      .select("zernio_message_id, zernio_conversation_id, contact_id, status, sent_at")
      .eq("campaign_id", id)
      .in("status", ["sent", "delivered"])
      .not("zernio_message_id", "is", null)
      .limit(1000);
    if (error) {
      logOutreachDbError("admin/outreach/campaigns/[id]/refresh-status", error);
      return NextResponse.json({ error: "تعذّر قراءة رسائل الحملة." }, { status: 500 });
    }
    const sentRows = (rows ?? []) as SentRow[];
    const current = new Map(sentRows.map((r) => [r.zernio_message_id, r.status]));

    // ── 1. read by reply (note 2) ──────────────────────────────────────────
    let readByReply = 0;
    const contactIds = [...new Set(sentRows.map((r) => r.contact_id).filter((c) => typeof c === "string" && c !== ""))];
    const sendTimes = sentRows.map((r) => (r.sent_at ? Date.parse(r.sent_at) : NaN)).filter((t) => Number.isFinite(t));
    if (contactIds.length > 0 && sendTimes.length > 0) {
      const since = new Date(Math.min(...sendTimes)).toISOString();
      const replies: { contact_id: string | null; received_at: string }[] = [];
      let repliesRead = true;
      // Review M1: the ids ride in the URL, so 150 at a time.
      for (const part of chunkIds(contactIds)) {
        const { data: got, error: repliesError } = await admin
          .from("outreach_replies")
          .select("contact_id, received_at")
          .in("contact_id", part)
          .gte("received_at", since)
          .order("received_at", { ascending: true })
          .limit(5000);
        if (repliesError) {
          // best effort: the Zernio pull below still runs
          logOutreachDbError("admin/outreach/refresh-status replies", repliesError);
          repliesRead = false;
          break;
        }
        replies.push(...((got ?? []) as { contact_id: string | null; received_at: string }[]));
      }
      if (repliesRead) {
        for (const p of readByReplyPlan(sentRows, replies)) {
          const { data: matched, error: applyError } = await admin.rpc("outreach_apply_status", {
            p_wamid: p.wamid,
            p_status: "read",
            p_at: p.at,
            p_error: null,
          });
          if (applyError) {
            logOutreachDbError("admin/outreach/refresh-status read-by-reply", applyError);
            continue;
          }
          if (matched === true) {
            readByReply++;
            current.set(p.wamid, "read");
          }
        }
      }
    }

    // ── 2. the Zernio pull ─────────────────────────────────────────────────
    if (!readZernioConfig(process.env).ready) {
      return NextResponse.json({ error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد.", readByReply }, { status: 503 });
    }
    const candidates = sentRows.filter(
      (r) => typeof r.zernio_conversation_id === "string" && r.zernio_conversation_id !== "" && current.get(r.zernio_message_id) !== "read",
    );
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

    return NextResponse.json({ checked, updated, conversations: asked, readByReply });
  } catch (err) {
    console.error("[admin/outreach/refresh-status] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحديث الحالات." }, { status: 500 });
  }
}
