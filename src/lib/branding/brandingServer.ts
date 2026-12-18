/**
 * brandingServer.ts — who is asking for which vault (D4, owner ٢٥٦), shared by
 * /api/v1/branding and /api/v1/branding/logo.
 *
 * Two scopes, the two owners 20261026_63 allows:
 *   lawyer — the caller's own vault; the account must be a lawyer account
 *            (an admin passes assertRole but is not a lawyer, so is refused:
 *            the table's RLS would refuse the write anyway).
 *   firm   — the caller's firm (resolveCallerFirm: the firm he owns, else his
 *            first active membership), and only for a caller who holds the
 *            NAMED permission the handler asks for (owner answer ٣١٥,
 *            firmLetterheadPermissions.ts): `letterhead.print` to read the
 *            identity for printing, `branding.manage` to change it. Both are
 *            granted to the owner, managing_partner and office_admin — the
 *            same set as public.can_manage_branding_vault. Anyone else: 403.
 *
 * This is the first gate; RLS on branding_vaults is the second. The routes
 * use the service role only AFTER an RLS read of the vault has succeeded
 * (logo upload, signed URL), never instead of it.
 */
import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { assertRole } from "@/lib/auth/assertRole";
import { resolveCallerFirm } from "@/lib/auth/firmMembershipAccess";
import { isMissingBrandingTable, type BrandingScope } from "./brandingVault";
import {
  LETTERHEAD_PERMISSION_DENIED_AR,
  firmHas,
  letterheadPermissionsFor,
  type LetterheadPermission,
  type LetterheadPermissions,
} from "./firmLetterheadPermissions";
import { isMissingMarginColumns } from "./letterheadMargins";
import { readVaultForPrintWith, type PrintAssetRow, type VaultForPrint } from "./vaultForPrint";

export interface BrandingOwner {
  scope: BrandingScope;
  /** lawyer: the user id; firm: firm_profiles.id. */
  ownerId: string;
  /** firm only: the caller's role in the firm. */
  firmRole?: string;
  /** What this caller may do with this letterhead (owner ٣١٥) — sent to the page. */
  permissions: LetterheadPermissions;
}

export type BrandingCaller =
  | { ok: true; supabase: SupabaseClient; user: User; owner: BrandingOwner }
  | { ok: false; response: NextResponse };

export function parseBrandingScope(value: string | null): BrandingScope | null {
  return value === "lawyer" || value === "firm" ? value : null;
}

export async function resolveBrandingCaller(
  scopeParam: string | null,
  need: LetterheadPermission = "branding.manage",
): Promise<BrandingCaller> {
  const scope = parseBrandingScope(scopeParam);
  if (!scope) {
    return { ok: false, response: NextResponse.json({ error: "النطاق غير صالح (lawyer أو firm)" }, { status: 400 }) };
  }
  const auth = await assertRole();
  if (!auth.ok) return auth;
  const { supabase, user, userType } = auth;

  if (scope === "lawyer") {
    if (userType !== "lawyer") {
      return { ok: false, response: NextResponse.json({ error: "الورق المروّس الشخصي متاح للمحامي المرخّص فقط" }, { status: 403 }) };
    }
    return { ok: true, supabase, user, owner: { scope, ownerId: user.id, permissions: letterheadPermissionsFor("lawyer") } };
  }

  const { data: firm, error } = await resolveCallerFirm(supabase, user.id);
  if (error) {
    return { ok: false, response: NextResponse.json({ error: "تعذّر التحقق من عضويتك في المكتب" }, { status: 500 }) };
  }
  if (!firm) {
    return { ok: false, response: NextResponse.json({ error: "لا يوجد مكتب مرتبط بحسابك" }, { status: 404 }) };
  }
  // Explicit permission, never an implied role (owner ٣١٥).
  if (!firmHas(firm, need)) {
    return {
      ok: false,
      response: NextResponse.json({ error: LETTERHEAD_PERMISSION_DENIED_AR[need], permission: need }, { status: 403 }),
    };
  }
  return {
    ok: true, supabase, user,
    owner: { scope, ownerId: firm.id, firmRole: firm.isOwner ? "owner" : firm.role, permissions: letterheadPermissionsFor("firm", firm) },
  };
}

/** The vault row as the session may see it (RLS). */
export const VAULT_COLUMNS =
  "id, lawyer_user_id, firm_id, display_name_ar, display_name_en, address, phone, email, website, accent_color, logo_path, updated_at";

export interface VaultRow {
  id: string;
  lawyer_user_id: string | null;
  firm_id: string | null;
  display_name_ar: string;
  display_name_en: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  accent_color: string;
  logo_path: string | null;
  updated_at: string;
}

/** Reads the caller's vault through RLS. `missing` = 63 has not run. */
export async function readOwnVault(
  supabase: SupabaseClient,
  owner: BrandingOwner,
): Promise<{ row: VaultRow | null; error: { code?: string; message?: string } | null }> {
  const column = owner.scope === "lawyer" ? "lawyer_user_id" : "firm_id";
  const { data, error } = await supabase
    .from("branding_vaults")
    .select(VAULT_COLUMNS)
    .eq(column, owner.ownerId)
    .maybeSingle();
  return { row: (data as VaultRow | null) ?? null, error };
}

/**
 * The print path's read (q344, R32): the vault and its letterhead files through
 * the session, so RLS has the last word, and nothing at all without
 * `permissions.print`. Paths it returns have passed the shape checks; only then
 * may a route sign or download them with the service role.
 */
export async function readVaultForPrint(supabase: SupabaseClient, owner: BrandingOwner): Promise<VaultForPrint> {
  return readVaultForPrintWith(owner, {
    readVault: () => readOwnVault(supabase, owner),
    readAssets: async (vaultId) => {
      const full = await supabase.from("branding_assets").select("kind, path, margin_top_mm, margin_bottom_mm").eq("vault_id", vaultId);
      if (!isMissingMarginColumns(full.error)) return { data: full.data as PrintAssetRow[] | null, error: full.error };
      // before 20270119_40: the letterhead has no margins, so the export keeps the generated header
      const base = await supabase.from("branding_assets").select("kind, path").eq("vault_id", vaultId);
      return { data: base.data as PrintAssetRow[] | null, error: base.error };
    },
  });
}

/**
 * The caller's vault through RLS, created first if the office never saved its
 * identity — the proof this caller manages this vault, BEFORE any service-role
 * write (used by /api/v1/branding/assets; the logo route keeps its own copy).
 * `missing` = 20261026_63 has not run.
 */
export async function ensureOwnVault(
  supabase: SupabaseClient,
  owner: BrandingOwner,
): Promise<{ ok: true; row: VaultRow } | { ok: false; reason: "missing" | "failed" }> {
  let { row, error } = await readOwnVault(supabase, owner);
  if (error) return { ok: false, reason: isMissingBrandingTable(error) ? "missing" : "failed" };
  if (!row) {
    const created = await supabase
      .from("branding_vaults")
      .insert(owner.scope === "lawyer" ? { lawyer_user_id: owner.ownerId } : { firm_id: owner.ownerId })
      .select("id")
      .maybeSingle();
    if (created.error || !created.data) return { ok: false, reason: "failed" };
    ({ row, error } = await readOwnVault(supabase, owner));
    if (error || !row) return { ok: false, reason: "failed" };
  }
  return { ok: true, row };
}
