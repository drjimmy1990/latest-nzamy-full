/**
 * accountBanServer.ts — the IO half of «حذف نهائي + حظر دائم» (owner v9, decision 5;
 * release 29, E5). The pure half is src/lib/auth/accountBan.ts; the rules are
 * supabase/migrations/20270117_50_delete_and_ban.sql.
 *
 * Every function takes the SERVICE-ROLE client. The two orders are database
 * functions that check the super admin again and write their own audit rows:
 * the ban and the purge claim are one transaction, so an account is never
 * deleted without the ban that was ordered, nor banned when the delete was
 * refused.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { banErrorAr, banErrorStatus, isBanIdentifier, type AccountBanRow, type BanIdentifier } from "../auth/accountBan.ts";
import { isMissingAccountDeletionSchema } from "../auth/accountFreeze.ts";

type Refusal = { ok: false; status: number; error: string };

const kindsOf = (value: unknown): BanIdentifier[] => (Array.isArray(value) ? value.filter(isBanIdentifier) : []);

function refusal(where: string, error: { code?: string; message?: string }): Refusal {
  const status = banErrorStatus(error);
  if (status >= 500) console.error(`[accountBan] ${where} failed:`, error.code, error.message);
  return { ok: false, status, error: banErrorAr(error) };
}

/** Bans the account's identifiers and claims its purge (purgeNowWith goes on from requestId). */
export async function banAndClaimWith(
  admin: SupabaseClient,
  args: { actorId: string; userId: string; reason: string },
): Promise<{ ok: true; banId: string; requestId: string; identifiers: BanIdentifier[] } | Refusal> {
  const { data, error } = await admin.rpc("account_ban_and_claim", {
    p_actor: args.actorId,
    p_user: args.userId,
    p_reason: args.reason,
  });
  if (error) return refusal("ban and claim", error);
  const row = (data ?? {}) as { ban_id?: unknown; request_id?: unknown; identifiers?: unknown };
  if (typeof row.ban_id !== "string" || typeof row.request_id !== "string") {
    return refusal("ban and claim", { message: "no ids in the answer" });
  }
  return { ok: true, banId: row.ban_id, requestId: row.request_id, identifiers: kindsOf(row.identifiers) };
}

/** Lifts an open ban, or one identifier of it (null: all). */
export async function liftAccountBanWith(
  admin: SupabaseClient,
  args: { actorId: string; banId: string; reason: string; identifier: BanIdentifier | null },
): Promise<{ ok: true; released: BanIdentifier[]; left: BanIdentifier[] } | Refusal> {
  const { data, error } = await admin.rpc("account_ban_lift", {
    p_actor: args.actorId,
    p_ban: args.banId,
    p_reason: args.reason,
    p_identifier: args.identifier,
  });
  if (error) return refusal("lift", error);
  const row = (data ?? {}) as { released?: unknown; left?: unknown };
  return { ok: true, released: kindsOf(row.released), left: kindsOf(row.left) };
}

/**
 * Is there an open ban on this account (its delete did not finish)? Before the
 * migration, or when the read fails, false: the ordinary delete and the
 * restore go on exactly as they did — an open ban still refuses the sign-up.
 */
export async function openAccountBanWith(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await admin.from("account_bans").select("id").eq("account_id", userId).is("lifted_at", null).maybeSingle();
  if (error) {
    if (!isMissingAccountDeletionSchema(error.code)) console.error("[accountBan] reading the open ban failed:", error.code, error.message);
    return false;
  }
  return data !== null;
}

/**
 * Release 32 (owner v10, 19 Dec 2026): the same question where «unknown» must stop the
 * order — «فك الإيقاف وتوثيق الجوال معًا» never opens a permanently banned account, so
 * a failed read is not «no ban». Before 20270117_50 there is no table and no ban.
 */
export async function readAccountBanWith(admin: SupabaseClient, userId: string): Promise<"banned" | "none" | "unknown"> {
  const { data, error } = await admin.from("account_bans").select("id").eq("account_id", userId).is("lifted_at", null).maybeSingle();
  if (!error) return data === null ? "none" : "banned";
  if (isMissingAccountDeletionSchema(error.code)) return "none";
  console.error("[accountBan] reading the open ban failed:", error.code, error.message);
  return "unknown";
}

/** The list's cap; `total` says when there are more. */
export const ACCOUNT_BANS_LIMIT = 200;

type BanDbRow = {
  id: string;
  account_id: string;
  phone_key: string | null;
  email_key: string | null;
  licence_key: string | null;
  reason: string;
  banned_by: string;
  banned_at: string;
};

/** The open bans, newest first. */
export async function listAccountBansWith(admin: SupabaseClient): Promise<{ ok: true; bans: AccountBanRow[]; total: number } | Refusal> {
  const { data, error, count } = await admin
    .from("account_bans")
    .select("id, account_id, phone_key, email_key, licence_key, reason, banned_by, banned_at", { count: "exact" })
    .is("lifted_at", null)
    .order("banned_at", { ascending: false })
    .limit(ACCOUNT_BANS_LIMIT);
  if (error) return refusal("list", error);
  const rows = (data ?? []) as BanDbRow[];

  const names = new Map<string, string | null>();
  let known = true;
  if (rows.length > 0) {
    const ids = [...new Set(rows.flatMap((r) => [r.account_id, r.banned_by]))];
    const people = await admin.from("profiles").select("id, display_name").in("id", ids);
    if (people.error) known = false;
    for (const p of (people.data ?? []) as Array<{ id: string; display_name: string | null }>) names.set(p.id, p.display_name);
  }
  return {
    ok: true,
    total: count ?? rows.length,
    bans: rows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      phone: r.phone_key ? `+${r.phone_key}` : null,
      email: r.email_key,
      licence: r.licence_key,
      reason: r.reason,
      bannedAt: r.banned_at,
      bannedBy: names.get(r.banned_by) ?? null,
      accountLeft: known ? names.has(r.account_id) : null,
    })),
  };
}
