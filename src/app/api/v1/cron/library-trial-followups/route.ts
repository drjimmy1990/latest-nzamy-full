import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { cronSecretMatches } from "@/lib/payments/fulfillDecision";
import { planTrialFollowups, type TrialFollowupRow } from "@/lib/library/libraryTrialFollowups";
import { FREE_MEMO_SOURCE } from "@/lib/membership/freeMemo";

/**
 * POST /api/v1/cron/library-trial-followups — the LAWYER30 free month's
 * in-app follow-ups (spec v3.4 §5, T-LIB30-16; the schedule and the copy:
 * src/lib/library/libraryTrialFollowups.ts): day 0 welcome, day 8 founder
 * bridge (while the founder sale runs, not for founder members), day 23
 * «7 days left», day 28 «the last 48 hours». At most one notice per
 * redemption per run, once per step: the step row is claimed first
 * (public.library_trial_followups, PRIMARY KEY (redemption_id, step)) and the
 * notice is written only when the claim inserted a row — a re-run, or two
 * runs at once, send nothing twice.
 *
 * Not sent from here: day 5 «PQL < 25» (the PQL weights are not defined —
 * «قيد التفعيل»), e-mail and WhatsApp (the Zernio templates are operator
 * steps in the batch report).
 *
 * Before 20261215_10 runs the tables are missing → 200 {skipped: "schema_missing"}.
 *
 * AUTH — fails CLOSED: header `x-cron-secret` must equal CRON_SECRET.
 * SCHEDULE: once a day in the Riyadh morning (n8n Schedule Trigger → HTTP
 * POST https://nezamy.sa/api/v1/cron/library-trial-followups, x-cron-secret).
 */

export const dynamic = "force-dynamic";

const SCHEMA_MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202"]);
const MAX_ROWS = 5000;
const ID_CHUNK = 150;

export async function POST(request: NextRequest) {
  if (!cronSecretMatches(request.headers.get("x-cron-secret"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = await createServiceClient();
  const now = new Date();

  const { data: rows, error } = await admin
    .from("library_trial_coupon_redemptions")
    .select("id, user_id, granted_starts_at, granted_ends_at, followups_stopped_at")
    .gt("granted_ends_at", now.toISOString())
    .lte("granted_starts_at", now.toISOString())
    .is("followups_stopped_at", null)
    .order("granted_starts_at", { ascending: true })
    .limit(MAX_ROWS);
  if (error) {
    if (SCHEMA_MISSING.has(error.code ?? "")) return NextResponse.json({ ok: true, skipped: "schema_missing" });
    console.error("[cron/library-trial-followups] redemptions:", error.code);
    return NextResponse.json({ ok: false, error: "redemptions_failed" }, { status: 500 });
  }
  const list = (rows ?? []) as TrialFollowupRow[];
  if (list.length === 0) return NextResponse.json({ ok: true, sent: 0 });

  const ids = list.map((r) => r.id);
  const users = [...new Set(list.map((r) => r.user_id))];
  const sent = new Set<string>();
  const founders = new Set<string>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error: sentErr } = await admin
      .from("library_trial_followups")
      .select("redemption_id, step")
      .in("redemption_id", ids.slice(i, i + ID_CHUNK));
    if (sentErr) {
      console.error("[cron/library-trial-followups] sent steps:", sentErr.code);
      return NextResponse.json({ ok: false, error: "sent_failed" }, { status: 500 });
    }
    for (const r of (data ?? []) as Array<{ redemption_id: string; step: string }>) sent.add(`${r.redemption_id}:${r.step}`);
  }
  for (let i = 0; i < users.length; i += ID_CHUNK) {
    const { data, error: seatErr } = await admin
      .from("founder_seats")
      .select("user_id")
      .in("user_id", users.slice(i, i + ID_CHUNK))
      .eq("campaign_id", "founder-2026")
      .in("status", ["active", "pending_verification"]);
    if (seatErr) {
      // fail closed for the upgrade nudges: nobody is told to upgrade on a guess
      console.error("[cron/library-trial-followups] founder seats:", seatErr.code);
      for (const u of users) founders.add(u);
      break;
    }
    for (const r of (data ?? []) as Array<{ user_id: string }>) founders.add(r.user_id);
  }
  // l24 (owner item ١١ place ٤): day 0 names the free memo only for a user whose LAWYER30 credit
  // really exists; a failed read → undefined → no notice names it (fail closed: never promise it)
  const memoHolders = new Set<string>();
  let memoRead = true;
  for (let i = 0; i < users.length; i += ID_CHUNK) {
    const { data, error: memoErr } = await admin
      .from("membership_credits")
      .select("user_id")
      .in("user_id", users.slice(i, i + ID_CHUNK))
      .eq("source", FREE_MEMO_SOURCE);
    if (memoErr) {
      console.error("[cron/library-trial-followups] free memo credits:", memoErr.code);
      memoRead = false;
      break;
    }
    for (const r of (data ?? []) as Array<{ user_id: string }>) memoHolders.add(r.user_id);
  }
  const freeMemo = memoRead ? memoHolders : undefined;
  let founderSaleOpen = false;
  try {
    const { data, error: saleErr } = await admin.rpc("founder_campaign_active");
    founderSaleOpen = !saleErr && data === true;
  } catch {
    founderSaleOpen = false;
  }

  const notices = planTrialFollowups(list, { now, sent, founders, founderSaleOpen, freeMemo });
  let delivered = 0;
  for (const n of notices) {
    // claim the step first: only the run whose insert wins writes the notice
    const { data: claimed, error: claimErr } = await admin
      .from("library_trial_followups")
      .upsert({ redemption_id: n.redemptionId, step: n.step, user_id: n.userId }, { onConflict: "redemption_id,step", ignoreDuplicates: true })
      .select("redemption_id");
    if (claimErr) {
      console.error("[cron/library-trial-followups] claim:", claimErr.code);
      continue;
    }
    if (!Array.isArray(claimed) || claimed.length === 0) continue;
    const { error: noteErr } = await admin.from("notifications").insert({ user_id: n.userId, title: n.title, body: n.body, href: n.href });
    if (noteErr) {
      // give the step back so the next run retries it
      console.error("[cron/library-trial-followups] notice:", noteErr.code);
      await admin.from("library_trial_followups").delete().eq("redemption_id", n.redemptionId).eq("step", n.step);
      continue;
    }
    delivered += 1;
  }
  return NextResponse.json({ ok: true, due: notices.length, sent: delivered });
}
