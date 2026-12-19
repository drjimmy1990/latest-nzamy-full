/**
 * firmRecordScope.ts — which firm a client card, a contract, or a task or a
 * hearing on no case is filed under, and which card a record may name
 * (owner v10, 19 Dec 2026, R30 Q17). The rule is the one a new case follows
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
 * Is a stored row his private work? «تتبع باقته الشخصية» holds for an edit as
 * for an addition (owner v10, 19 Dec 2026, R30 Q17; release 33). Private = no
 * firm on it, and on no case or on one HE filed in no firm. A platform client's
 * case is not: it stays open on his office's plan, as when a row is added to it.
 * A case he does not read opens nothing ("yes"); "unread" = a read failed.
 */
export async function privateRow(
  supabase: SupabaseClient,
  userId: string,
  row: { firmId: string | null | undefined; caseId?: string | null },
): Promise<"yes" | "no" | "unread"> {
  if (row.firmId) return "no";
  if (!row.caseId) return "yes";
  const { data, error } = await supabase.from("service_requests").select("firm_id, requester_user_id").eq("id", row.caseId).maybeSingle();
  if (error) {
    console.error("[privateRow] case read failed:", error.message, error.code);
    return "unread";
  }
  const kase = data as { firm_id: string | null; requester_user_id: string | null } | null;
  return kase && (kase.firm_id || kase.requester_user_id !== userId) ? "no" : "yes";
}

/** The tables whose rows a route changes by id. A contract's and a card's space is their own, whatever case they name. */
const ROW_CASE = {
  contracts: null,
  lawyer_clients: null,
  time_entries: "case_request_id",
  lawyer_expenses: "case_request_id",
  client_trust_ledger: "case_request_id",
  legal_ledger_entries: "case_request_id",
} as const;
export type StoredRowTable = keyof typeof ROW_CASE;

/** privateRow() of a row not read yet. One he does not read is "no": the route answers its own 404. */
export async function storedPrivateRow(
  supabase: SupabaseClient,
  userId: string,
  table: StoredRowTable,
  id: string,
): Promise<"yes" | "no" | "unread"> {
  const column = ROW_CASE[table];
  const { data, error } = await supabase.from(table).select(column ? `firm_id, ${column}` : "firm_id").eq("id", id).maybeSingle();
  if (error) {
    console.error(`[privateRow] ${table} read failed:`, error.message, error.code);
    return "unread";
  }
  if (!data) return "no";
  const row = data as unknown as Record<string, string | null>;
  return privateRow(supabase, userId, { firmId: row.firm_id, caseId: column ? row[column] : null });
}

/**
 * A record and the client card it names are in one space (owner v10, 19 Dec
 * 2026, R30 Q17): the card brings its client's name, phone and register number
 * with it. The forms offer the cards of their own space (cardInSpace); the
 * routes ask here, on a new record and when the card of an old one changes.
 * The firm account has one space, so any card it opens goes with any record of
 * its own; a lawyer outside any office has no firm on either side.
 *
 * An office card on a private record is refused too. The office reads nothing
 * of that record, but the two do not work together: no expense, time or trust
 * money may name both (finance_target_ok, trust_target_ok).
 */
export const CARD_NOT_OFFICE_AR =
  "بطاقة هذا الموكّل ليست من بطاقات المكتب، وهذا السجل يُحفظ في المكتب ويطّلع عليه أعضاؤه بحسب أدوارهم. اختر بطاقة من موكلي المكتب، أو أضف الموكّل من لوحة المكتب أولًا.";
export const CARD_NOT_PRIVATE_AR =
  "بطاقة هذا الموكّل من بطاقات المكتب، وهذا السجل في مساحتك الشخصية. اختر بطاقة من موكليك، أو أضف الموكّل في مساحتك الشخصية أولًا.";

export function cardSpaceRefusal(
  cardFirmId: string | null | undefined,
  recordFirmId: string | null | undefined,
  userType: string | null | undefined,
): { status: 409; error: string } | null {
  if (userType === "firm" || (cardFirmId ?? null) === (recordFirmId ?? null)) return null;
  return { status: 409, error: recordFirmId ? CARD_NOT_OFFICE_AR : CARD_NOT_PRIVATE_AR };
}

/**
 * A member's fee statements are issued in his firm's name, with its VAT number
 * (owner Q484, public.invoice_issuer_vat), and its finance reads them. One that
 * names a private case, contract or client would tell the office about it and
 * put the office's name on a document it knows nothing of. The owner has not
 * said who issues it, so nothing is issued (owner v10, 19 Dec 2026, R30 Q17).
 * Private = a case with no firm that HE filed, or a contract or a card with no
 * firm. Every record the statement names is looked at.
 */
export const PRIVATE_STATEMENT_AR =
  "هذا السجل في مساحتك الشخصية، وبيانات أتعابك تصدر باسم مكتبك ويطّلع عليها قسمه المالي. لم يُصدر أي بيان.";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (v: unknown) => (typeof v === "string" && v ? v : null);

interface Named {
  firm_id: string | null;
  requester_user_id?: string | null;
  request_id?: string | null;
  client_user_id?: string | null;
  lawyer_client_id?: string | null;
}

/** null = nothing stands in the way; ownership stays the database's answer. `admin` is the service client. */
export async function privateStatementRefusal(
  admin: SupabaseClient,
  userId: string,
  userType: string | null | undefined,
  body: unknown,
): Promise<{ status: 409 | 503; error: string } | null> {
  if (userType === "firm") return null;
  const b = (body ?? {}) as Record<string, unknown>;
  const caseIds = [...new Set([idOf(b.caseId), idOf(b.requestId)].filter((v): v is string => v !== null))];
  const contractId = idOf(b.contractId);
  const clientId = UUID_RE.test(String(b.clientId)) ? idOf(b.clientId) : null;
  if (!caseIds.length && !contractId && !clientId) return null;
  const failed = (why: string | undefined) => {
    console.error("[privateStatementRefusal] read failed:", why);
    return { status: 503 as const, error: MEMBERSHIP_UNREAD_AR };
  };
  const { data: member, error: memberError } = await admin
    .from("firm_members").select("firm_id").eq("user_id", userId).eq("status", "active").limit(1).maybeSingle();
  if (memberError) return failed(memberError.message);
  if (!member) return null;

  const read = (table: string, columns: string, id: string) => admin.from(table).select(columns).eq("id", id).maybeSingle();
  const [contract, card] = await Promise.all([
    contractId ? read("contracts", "firm_id, request_id, client_user_id, lawyer_client_id", contractId) : null,
    clientId ? read("lawyer_clients", "firm_id, client_user_id", clientId) : null,
  ]);
  if (contract?.error || card?.error) return failed((contract?.error ?? card?.error)?.message);
  const contractRow = contract?.data as unknown as Named | null | undefined;
  const cardRow = card?.data as unknown as Named | null | undefined;
  if (contractRow?.request_id && !caseIds.includes(contractRow.request_id)) caseIds.push(contractRow.request_id);
  const cases = await Promise.all(caseIds.map((id) => read("service_requests", "firm_id, requester_user_id, lawyer_client_id", id)));
  const caseError = cases.find((c) => c.error)?.error;
  if (caseError) return failed(caseError.message);

  const refused = { status: 409 as const, error: PRIVATE_STATEMENT_AR };
  const noFirm = cases.map((c) => c.data as unknown as Named | null).filter((c): c is Named => !!c && !c.firm_id);
  if (noFirm.some((c) => c.requester_user_id === userId)) return refused;
  // What is left with no firm is a platform client's case given to him: billed
  // as before, with that client's own card and contract.
  const theirs = new Set(noFirm.flatMap((c) => [c.requester_user_id, c.lawyer_client_id]).filter(Boolean));
  const ofTheirs = (...ids: (string | null | undefined)[]) => ids.some((id) => !!id && theirs.has(id));
  const contractCase = contractRow?.request_id
    ? cases[caseIds.indexOf(contractRow.request_id)].data as unknown as Named | null : null;
  if (contractRow && !contractRow.firm_id && !(contractCase && !contractCase.firm_id)
      && !ofTheirs(contractRow.client_user_id, contractRow.lawyer_client_id)) return refused;
  if (cardRow && !cardRow.firm_id && !ofTheirs(clientId, cardRow.client_user_id)) return refused;
  return null;
}
