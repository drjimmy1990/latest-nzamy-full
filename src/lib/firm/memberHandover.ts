/**
 * memberHandover.ts — what came back to the office when a member left (owner
 * v10, 19 Dec 2026: «المكتب يرى ما انتقل إليه»).
 *
 * The database moves a removed member's office work to the office's account and
 * writes one line per row (firm_asset_transfers); public.firm_member_handover
 * (20270122_50) counts them by table for the firm account, a managing partner
 * and the HR manager. Numbers only: whoever manages the team may not read every
 * case, so no title is shown here.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { toArabicDigits } from "../services/arabicCount.ts";

export interface MemberHandover {
  /** When it moved (ISO): the last time this member was removed with work to hand over. */
  movedAt: string;
  /** False when the numbers are of an earlier removal than the last change of his membership. */
  thisChange: boolean;
  items: { label: string; count: number }[];
}

/** The order the page lists them in. */
const LABELS: readonly [label: string, tables: readonly string[]][] = [
  ["القضايا والطلبات", ["service_requests"]],
  ["بطاقات العملاء", ["lawyer_clients"]],
  ["الاستشارات", ["consultations"]],
  ["العقود", ["contracts"]],
  ["الجلسات والمواعيد", ["hearings"]],
  ["المهل", ["deadlines", "deadline_rules"]],
  ["المهام", ["tasks"]],
  ["كشوف الأتعاب", ["payments"]],
  ["المستندات", ["attachments"]],
  ["الملاحظات", ["case_notes", "dashboard_notes", "lawyer_client_notes", "consultation_notes"]],
  ["مراحل القضايا وخرائطها وسجلّها", ["case_stages", "case_graphs", "canvas_boards", "case_tracking_links", "activity_events"]],
  ["بيانات أطراف العقود", ["contract_party_national_ids"]],
];
const OTHER_AR = "سجلات أخرى";

export function handoverKindLabel(table: string): string {
  return LABELS.find(([, tables]) => tables.includes(table))?.[0] ?? OTHER_AR;
}

/** The function's rows, by member. An unreadable row is left out. */
export function groupHandover(rows: unknown): Map<string, MemberHandover> {
  const out = new Map<string, MemberHandover>();
  for (const raw of Array.isArray(rows) ? rows : []) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const count = Number(r.moved);
    if (typeof r.member_user_id !== "string" || !r.member_user_id || typeof r.kind !== "string" || typeof r.moved_at !== "string") continue;
    if (!Number.isInteger(count) || count < 1) continue;
    const entry = out.get(r.member_user_id) ?? { movedAt: r.moved_at, thisChange: r.this_change === true, items: [] };
    const label = handoverKindLabel(r.kind);
    const same = entry.items.find((i) => i.label === label);
    if (same) same.count += count;
    else entry.items.push({ label, count });
    out.set(r.member_user_id, entry);
  }
  const order = [...LABELS.map(([label]) => label), OTHER_AR];
  for (const entry of out.values()) entry.items.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  return out;
}

/** «القضايا والطلبات: ٤ · الملاحظات: ٥» */
export function handoverLineAr(handover: MemberHandover): string {
  return handover.items.map((i) => `${i.label}: ${toArabicDigits(i.count)}`).join(" · ");
}

/**
 * Read with the caller's own session: the function answers the firm account and
 * its team managers only. `null` = could not be read (also before the SQL of
 * release 33 has run) — never «nothing moved».
 */
export async function readFirmHandovers(supabase: SupabaseClient, firmId: string, memberUserId?: string): Promise<Map<string, MemberHandover> | null> {
  const { data, error } = await supabase.rpc("firm_member_handover", { p_firm: firmId, p_member: memberUserId ?? null });
  if (error) {
    console.error("[memberHandover] read failed:", error.code, error.message);
    return null;
  }
  return groupHandover(data);
}

/** What one removal moved, right after it: no items = nothing to hand over. */
export async function readFirmHandover(supabase: SupabaseClient, firmId: string, memberUserId: string): Promise<MemberHandover | null> {
  const all = await readFirmHandovers(supabase, firmId, memberUserId);
  if (!all) return null;
  const last = all.get(memberUserId);
  return last?.thisChange ? last : { movedAt: new Date().toISOString(), thisChange: true, items: [] };
}
