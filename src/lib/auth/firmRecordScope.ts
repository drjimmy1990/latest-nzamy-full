/**
 * firmRecordScope.ts — which firm a client card, a contract, or a task or a
 * hearing on no case is filed under (owner v10, 19 Dec 2026, R30 Q17). The rule is the one a new case follows
 * (serviceRequestEntityScope.ts): the screen names the space, the server proves
 * the membership, and a lawyer's record with no named space is his own. A card
 * or a contract that carried the firm by itself would show the office the
 * client of a case its member keeps private.
 *
 * Relative imports only, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveServiceRequestEntityScope } from "./serviceRequestEntityScope.ts";

export const SCOPE_INVALID_AR = "سياق الجهة غير صالح.";
export const SCOPE_UNAUTHORIZED_AR = "لا تملك عضوية نشطة في الجهة المطلوبة.";
export const MEMBERSHIP_UNREAD_AR = "تعذّر التحقق من عضويتك في المكتب الآن. حاول مرة أخرى بعد قليل.";

export type FirmRecordScope =
  | { ok: true; firmId: string | null }
  | { ok: false; status: 400 | 403 | 503; error: string };

export async function firmForRecord(
  supabase: SupabaseClient,
  userId: string,
  input: { requestedScope: unknown; userType: string | null | undefined },
): Promise<FirmRecordScope> {
  const ownAccount = input.userType === "firm";
  if (input.requestedScope === "personal" && !ownAccount) return { ok: true, firmId: null };
  const { data, error } = await supabase
    .from("firm_members")
    .select("firm_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[firmForRecord] firm_members lookup failed:", error.message, error.code);
    // Asked for the firm, or is the firm: say it could not be checked, never file it elsewhere.
    if (input.requestedScope === "firm" || ownAccount) return { ok: false, status: 503, error: MEMBERSHIP_UNREAD_AR };
  }
  const scope = resolveServiceRequestEntityScope({
    requestedScope: input.requestedScope,
    userType: input.userType,
    firmId: (data as { firm_id?: string | null } | null)?.firm_id ?? null,
    businessId: null,
  });
  if (scope.error === "invalid_scope") return { ok: false, status: 400, error: SCOPE_INVALID_AR };
  if (scope.error) return { ok: false, status: 403, error: SCOPE_UNAUTHORIZED_AR };
  return { ok: true, firmId: scope.firmId };
}

/**
 * A member's fee statements are issued in his firm's name, with its VAT number
 * (owner Q484, public.invoice_issuer_vat), and its finance reads them. One that
 * names a private case, contract or client would tell the office about it and
 * put the office's name on a document it knows nothing of. The owner has not
 * said who issues it, so nothing is issued (owner v10, 19 Dec 2026, R30 Q17).
 */
export const PRIVATE_STATEMENT_AR =
  "هذا السجل في مساحتك الشخصية، وبيانات أتعابك تصدر باسم مكتبك ويطّلع عليها قسمه المالي. لم يُصدر أي بيان.";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (v: unknown) => (typeof v === "string" && v ? v : null);

/** null = nothing stands in the way; ownership stays the database's answer. `admin` is the service client. */
export async function privateStatementRefusal(
  admin: SupabaseClient,
  userId: string,
  userType: string | null | undefined,
  body: unknown,
): Promise<{ status: 409 | 503; error: string } | null> {
  if (userType === "firm") return null;
  const b = (body ?? {}) as Record<string, unknown>;
  const request = idOf(b.caseId) ?? idOf(b.requestId);
  const contract = idOf(b.contractId);
  const client = idOf(b.clientId);
  const [table, id] = request ? ["service_requests", request]
    : contract ? ["contracts", contract]
    : client && UUID_RE.test(client) ? ["lawyer_clients", client]
    : [null, null];
  if (!table) return null;
  const { data: member, error: memberError } = await admin
    .from("firm_members").select("firm_id").eq("user_id", userId).eq("status", "active").limit(1).maybeSingle();
  if (!memberError && !member) return null;
  const { data: row, error: rowError } = memberError
    ? { data: null, error: null }
    : await admin.from(table).select("firm_id").eq("id", id).maybeSingle();
  if (memberError || rowError) {
    console.error("[privateStatementRefusal] read failed:", (memberError ?? rowError)?.message);
    return { status: 503, error: MEMBERSHIP_UNREAD_AR };
  }
  return row && !(row as { firm_id?: string | null }).firm_id ? { status: 409, error: PRIVATE_STATEMENT_AR } : null;
}
