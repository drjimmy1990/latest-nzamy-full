/**
 * providerRequests.ts — owner v9 (16 Dec 2026), rule ح١٨: «فصل «طلباتي» عما
 * ينفذه في «طلبات العملاء» ومنع رؤية طلبات غيره».
 *
 * The server already returns only the rows RLS gives this account (filed by
 * him, assigned to him, or of a company he belongs to). Here they are split:
 *   mine       — he filed it;
 *   customers  — somebody else filed it and it is assigned to him.
 * A row that is neither (a company colleague's) appears in no list.
 * Pure, so node --test can run it.
 */
export type ProviderRequestsSide = "mine" | "customers";

export interface ProviderRequestRow {
  id: string;
  title: string;
  status: string;
  createdAt: string | null;
  href: string | null;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

export function providerRequestRows(
  rows: readonly Record<string, unknown>[],
  uid: string | null | undefined,
  side: ProviderRequestsSide,
): ProviderRequestRow[] {
  if (!uid) return [];
  return rows
    .filter((r) => {
      const filed = r.requester_user_id === uid;
      return side === "mine" ? filed : !filed && r.assigned_to === uid;
    })
    .map((r) => ({
      id: text(r.id),
      title: text(r.title).trim() || "طلب بلا عنوان",
      status: text(r.status),
      createdAt: text(r.created_at) || text(r.createdAt) || null,
      href: side === "mine" && r.receiver === "ai_workspace" ? `/ai/orders/${encodeURIComponent(text(r.id))}` : null,
    }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}
