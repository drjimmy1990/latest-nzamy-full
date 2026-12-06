/**
 * _firm.ts — ENH-15 «مساحة التفكير الحر»: whose firm a space can be shared
 * with, and whether a sharing owner is still in it.
 *
 * Type-only imports: `node --test` loads it with a fake client.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Is the space shared with the firm he is in TODAY? A row can still say
 * shared with a firm he no longer belongs to (e.g. the firm changed hands);
 * the owner's switch shows the share as it is now, not the stale flag (CP2).
 */
export function sharedNow(row: { shared_with_firm: boolean; firm_id: string | null }, firm: OwnFirm | null): boolean {
  return row.shared_with_firm && firm !== null && row.firm_id === firm.firmId;
}

export interface OwnFirm {
  firmId: string;
  /** his role as an active member; null for the firm's owner */
  role: string | null;
  isOwner: boolean;
}

export class FirmLookupError extends Error {}

/**
 * The caller's firm, read with HIS OWN RLS client: the firm he owns first,
 * else his active membership. null = no firm (a solo lawyer). A database
 * error throws FirmLookupError (the route answers 500, never "no firm").
 */
export async function resolveOwnFirm(supabase: SupabaseClient, userId: string): Promise<OwnFirm | null> {
  const owned = await supabase.from("firm_profiles").select("id").eq("owner_user_id", userId).order("id").limit(1).maybeSingle();
  if (owned.error) throw new FirmLookupError(owned.error.message);
  const ownedId = (owned.data as { id?: string } | null)?.id;
  if (ownedId) return { firmId: ownedId, role: null, isOwner: true };

  const member = await supabase
    .from("firm_members")
    .select("firm_id, role")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("firm_id")
    .limit(1)
    .maybeSingle();
  if (member.error) throw new FirmLookupError(member.error.message);
  const m = member.data as { firm_id?: string | null; role?: string | null } | null;
  if (!m?.firm_id) return null;
  return { firmId: m.firm_id, role: m.role ?? null, isOwner: false };
}

/**
 * Of `ownerIds`, those still in firm `firmId` — its owner or an active member.
 * A space shared by someone who has since left is not shown to anyone.
 * null when the database could not answer.
 */
export async function ownersStillInFirm(service: SupabaseClient, firmId: string, ownerIds: string[]): Promise<Set<string> | null> {
  if (ownerIds.length === 0) return new Set();
  const [firm, members] = await Promise.all([
    service.from("firm_profiles").select("owner_user_id").eq("id", firmId).maybeSingle(),
    service.from("firm_members").select("user_id").eq("firm_id", firmId).eq("status", "active").in("user_id", ownerIds),
  ]);
  if (firm.error || members.error) return null;
  const still = new Set<string>();
  const firmOwner = (firm.data as { owner_user_id?: string } | null)?.owner_user_id;
  if (firmOwner && ownerIds.includes(firmOwner)) still.add(firmOwner);
  for (const r of (members.data ?? []) as Array<{ user_id: string }>) still.add(r.user_id);
  return still;
}
