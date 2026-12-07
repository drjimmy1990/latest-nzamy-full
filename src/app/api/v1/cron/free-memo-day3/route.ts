import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { cronSecretMatches } from "@/lib/payments/fulfillDecision";
import { FREE_MEMO_SOURCE } from "@/lib/membership/freeMemo";
import { day3Due, day3Payload, dispatchFreeMemoDay3, type Day3Candidate } from "@/lib/n8n/freeMemoDay3";

/**
 * POST /api/v1/cron/free-memo-day3 — the LAWYER30 free memo's day-3 WhatsApp
 * (owner v4.5 file 03 §4; the rule: src/lib/n8n/freeMemoDay3.ts). Opt-in
 * lawyers only (user_settings.whatsapp_notifications = true), once per credit:
 * the credit's free_memo_nudges.whatsapp_day3_at is CLAIMED first (an update
 * that matches only while it is null) and given back when n8n did not take
 * the message, so a re-run or two runs at once send nothing twice.
 *
 * Inert until N8N_WEBHOOK_BASE_URL is set: then it claims nothing and answers
 * { skipped: "n8n_not_configured" }. Before 20261220_20 runs → schema_missing.
 *
 * AUTH — fails CLOSED: header `x-cron-secret` must equal CRON_SECRET.
 * SCHEDULE (operator): once a day in the Riyadh morning — n8n Schedule
 * Trigger → HTTP POST https://nezamy.sa/api/v1/cron/free-memo-day3 with
 * x-cron-secret; and an n8n webhook `nzamy-ops/lawyer30-day3-reminder` (the
 * owner's file 02 contract: user_id, name_two_part, phone, days_left,
 * cta_url) that sends the template nezamy_lib30_day3_free_memo_v1 through the
 * Zernio path. A lawyer who stopped the LAWYER30 offers («إيقاف العروض») gets
 * nothing (l21 fixer); nor does a PAYER — a credit whose owner has no LAWYER30
 * redemption came with a paid /laws-offer order, and no paid-stage template
 * exists yet (l28 fix round 1, review M4).
 */

export const dynamic = "force-dynamic";

const SCHEMA_MISSING = new Set(["42P01", "PGRST205", "42703"]);
const MAX_ROWS = 2000;
const CHUNK = 150;

export async function POST(request: NextRequest) {
  if (!cronSecretMatches(request.headers.get("x-cron-secret"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!process.env.N8N_WEBHOOK_BASE_URL) return NextResponse.json({ ok: true, skipped: "n8n_not_configured" });

  const admin = await createServiceClient();
  const now = new Date();
  const from = new Date(now.getTime() - 14 * 86_400_000).toISOString();
  const until = new Date(now.getTime() - 2 * 86_400_000).toISOString();

  const { data: credits, error } = await admin
    .from("membership_credits")
    .select("id, user_id, created_at, ends_at, remaining")
    .eq("source", FREE_MEMO_SOURCE)
    .gt("remaining", 0)
    .gt("ends_at", now.toISOString())
    .gt("created_at", from)
    .lte("created_at", until)
    .order("created_at", { ascending: true })
    .limit(MAX_ROWS);
  if (error) {
    if (SCHEMA_MISSING.has(error.code ?? "")) return NextResponse.json({ ok: true, skipped: "schema_missing" });
    console.error("[cron/free-memo-day3] credits:", error.code);
    return NextResponse.json({ ok: false, error: "credits_failed" }, { status: 500 });
  }
  const rows = (credits ?? []) as Array<{ id: string; user_id: string; created_at: string; ends_at: string; remaining: number }>;
  if (rows.length === 0) return NextResponse.json({ ok: true, due: 0, sent: 0 });

  const nudges = new Map<string, { whatsapp_day3_at: string | null; popup_never_at: string | null }>();
  const settings = new Map<string, boolean>();
  const stopped = new Set<string>();
  const redeemed = new Set<string>();
  const people = new Map<string, { phone: string | null; name: string | null }>();
  const creditIds = rows.map((r) => r.id);
  const userIds = [...new Set(rows.map((r) => r.user_id))];
  for (let i = 0; i < creditIds.length; i += CHUNK) {
    const { data, error: e } = await admin
      .from("free_memo_nudges")
      .select("credit_id, whatsapp_day3_at, popup_never_at")
      .in("credit_id", creditIds.slice(i, i + CHUNK));
    if (e) {
      console.error("[cron/free-memo-day3] nudges:", e.code);
      return NextResponse.json({ ok: false, error: "nudges_failed" }, { status: 500 });
    }
    for (const n of (data ?? []) as Array<{ credit_id: string; whatsapp_day3_at: string | null; popup_never_at: string | null }>) {
      nudges.set(n.credit_id, n);
    }
  }
  for (let i = 0; i < userIds.length; i += CHUNK) {
    const slice = userIds.slice(i, i + CHUNK);
    const [s, p, o] = await Promise.all([
      admin.from("user_settings").select("user_id, whatsapp_notifications").in("user_id", slice),
      admin.from("profiles").select("id, phone, display_name").in("id", slice),
      // «إيقاف العروض» (l20 follow-ups' opt-out) covers this nudge too; no redemption at all
      // = a payer's credit (l28 review M4) — every redemption is read, not only the stopped ones
      admin.from("library_trial_coupon_redemptions").select("user_id, followups_stopped_at").in("user_id", slice),
    ]);
    if (s.error || p.error || o.error) {
      // fail closed: nobody is messaged on a guess about his consent
      console.error("[cron/free-memo-day3] settings / profiles / opt-out:", s.error?.code ?? p.error?.code ?? o.error?.code);
      return NextResponse.json({ ok: false, error: "consent_failed" }, { status: 500 });
    }
    for (const r of (o.data ?? []) as Array<{ user_id: string; followups_stopped_at: string | null }>) {
      redeemed.add(r.user_id);
      if (r.followups_stopped_at !== null) stopped.add(r.user_id);
    }
    for (const r of (s.data ?? []) as Array<{ user_id: string; whatsapp_notifications: boolean | null }>) {
      settings.set(r.user_id, r.whatsapp_notifications === true);
    }
    for (const r of (p.data ?? []) as Array<{ id: string; phone: string | null; display_name: string | null }>) {
      people.set(r.id, { phone: r.phone, name: r.display_name });
    }
  }

  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  let due = 0;
  let sent = 0;
  for (const r of rows) {
    const c: Day3Candidate = {
      creditId: r.id,
      userId: r.user_id,
      createdAt: r.created_at,
      endsAt: r.ends_at,
      remaining: r.remaining,
      whatsappDay3At: nudges.get(r.id)?.whatsapp_day3_at ?? null,
      popupNeverAt: nudges.get(r.id)?.popup_never_at ?? null,
      optedIn: settings.get(r.user_id) === true,
      offersStopped: stopped.has(r.user_id),
      payer: !redeemed.has(r.user_id),
      phone: people.get(r.user_id)?.phone ?? null,
      name: people.get(r.user_id)?.name ?? null,
    };
    if (!day3Due(c, now)) continue;
    const payload = day3Payload(c, site, now);
    if (!payload) continue;
    due += 1;

    // claim: make sure the row exists, then take it only while unclaimed
    await admin.from("free_memo_nudges").upsert({ credit_id: r.id, user_id: r.user_id }, { onConflict: "credit_id", ignoreDuplicates: true });
    const stamp = new Date().toISOString();
    const { data: claimed, error: claimErr } = await admin
      .from("free_memo_nudges")
      .update({ whatsapp_day3_at: stamp, updated_at: stamp })
      .eq("credit_id", r.id)
      .is("whatsapp_day3_at", null)
      .select("credit_id");
    if (claimErr || !Array.isArray(claimed) || claimed.length === 0) continue;

    const out = await dispatchFreeMemoDay3(payload);
    if (!out.delivered) {
      await admin.from("free_memo_nudges").update({ whatsapp_day3_at: null }).eq("credit_id", r.id).eq("whatsapp_day3_at", stamp);
      continue;
    }
    sent += 1;
  }
  return NextResponse.json({ ok: true, due, sent });
}
