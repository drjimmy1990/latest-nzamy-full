/**
 * accountKindServer.ts — batch l24 (owner item ١٤, 2 Dec): the ONE read the
 * admin routes share to tell a legal consultant from a licensed advocate, and
 * a notary from an arbitrator, before they label an account.
 *
 *   profiles.user_type = 'lawyer'   → lawyer_profiles.practice_kind
 *                                     (advocate | consultant, NOT NULL — 20261019_20)
 *   profiles.user_type = 'provider' → provider_profiles.sub_role
 *                                     (notary | arbitrator | bailiff)
 *
 * The map it returns has, per id:
 *   - the kind (a string) — the sector row was read;
 *   - `null` — the read worked and there is NO sector row → «غير مصنّف»;
 *   - no entry at all — not a lawyer/provider, or the read FAILED → the
 *     base label (accountTypeConvert.ts), which makes no claim. A failed read
 *     never turns into «غير مصنّف» or into a guessed kind: that is the same
 *     wrong-but-plausible label this batch removes.
 *
 * The caller has passed requireStaff and holds the service client.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountKindKey, accountTypeLabelAr, type AccountKindInput, type AccountKindKey } from "./accountTypeConvert.ts";

/** PostgREST `in.(…)` lists are kept short (URL length). */
const CHUNK = 150;

type KindTable = { table: "lawyer_profiles"; column: "practice_kind" } | { table: "provider_profiles"; column: "sub_role" };

const LAWYER: KindTable = { table: "lawyer_profiles", column: "practice_kind" };
const PROVIDER: KindTable = { table: "provider_profiles", column: "sub_role" };

const logged = new Set<string>();
function logOnce(table: string, code: unknown) {
  const key = `${table}:${String(code ?? "?")}`;
  if (logged.has(key)) return;
  logged.add(key);
  console.error(`[admin] account kind read failed (${table}): ${String(code ?? "?")}`);
}

async function readTable(admin: SupabaseClient, t: KindTable, ids: string[], out: Map<string, string | null>): Promise<void> {
  if (ids.length === 0) return;
  const found = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    try {
      const { data, error } = await admin.from(t.table).select(`user_id, ${t.column}`).in("user_id", part);
      if (error) {
        logOnce(t.table, error.code);
        return; // nothing from this table is claimed — not even the chunks that worked
      }
      for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
        const id = typeof row.user_id === "string" ? row.user_id : null;
        const kind = row[t.column];
        if (id) found.set(id, typeof kind === "string" && kind ? kind : null);
      }
    } catch {
      logOnce(t.table, "exception");
      return;
    }
  }
  for (const id of ids) out.set(id, found.has(id) ? found.get(id) ?? null : null);
}

/**
 * id → kind (see the header). Rows of any other user_type are ignored.
 * Never throws; a failed table read leaves its ids out of the map.
 */
export async function readAccountKinds(
  admin: SupabaseClient,
  rows: ReadonlyArray<{ id: unknown; user_type: unknown }>,
): Promise<Map<string, string | null>> {
  const lawyers: string[] = [];
  const providers: string[] = [];
  for (const r of rows) {
    if (typeof r.id !== "string") continue;
    if (r.user_type === "lawyer") lawyers.push(r.id);
    else if (r.user_type === "provider") providers.push(r.id);
  }
  const out = new Map<string, string | null>();
  await Promise.all([
    readTable(admin, LAWYER, [...new Set(lawyers)], out),
    readTable(admin, PROVIDER, [...new Set(providers)], out),
  ]);
  return out;
}

/** The kind the map holds for an id: a string, null («غير مصنّف») or undefined (not known). */
export function kindFor(kinds: ReadonlyMap<string, string | null>, id: unknown): AccountKindInput {
  return typeof id === "string" && kinds.has(id) ? kinds.get(id) ?? null : undefined;
}

/**
 * Stats (owner item ١٤ §5): lawyer / provider accounts per kind key
 * (accountKindKey) — advocate, consultant, lawyer_unclassified (no row),
 * notary, arbitrator, bailiff, provider_unclassified. A kind that was NOT
 * read (a failed read) counts under
 * lawyer_unknown / provider_unknown — never as an advocate, never as zero —
 * so the keys of one type always add up to that type's count.
 */
export function countAccountKinds(
  rows: ReadonlyArray<{ id: unknown; user_type: unknown }>,
  kinds: ReadonlyMap<string, string | null>,
): Partial<Record<AccountKindKey, number>> {
  const out: Partial<Record<AccountKindKey, number>> = {};
  for (const r of rows) {
    if (r.user_type !== "lawyer" && r.user_type !== "provider") continue;
    const key = accountKindKey(r.user_type, kindFor(kinds, r.id));
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

/**
 * The two fields every admin API adds to a person it returns:
 * `account_kind` (absent when unknown) and `account_type_label` (Arabic).
 */
export function accountKindFields(
  kinds: ReadonlyMap<string, string | null>,
  id: unknown,
  userType: unknown,
): { account_kind?: string | null; account_type_label: string } {
  const kind = kindFor(kinds, id);
  const label = accountTypeLabelAr(userType, kind);
  return kind === undefined ? { account_type_label: label } : { account_kind: kind, account_type_label: label };
}
