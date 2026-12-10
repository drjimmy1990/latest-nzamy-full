/**
 * The request behind «حفظ» on the broadcasts page (profile audit 2026-12-10,
 * F-08). A new message is POSTed as a draft; an existing draft or scheduled
 * message is edited through PATCH /api/v1/admin/broadcasts/[id], which
 * accepts title, body and audience (and is gated by broadcasts.send on the
 * server). The edit never sends a status, so saving does not send anything.
 *
 * Pure, no imports: `node --test` loads it.
 */

export interface BroadcastForm {
  title: string;
  body: string;
  audience: string;
}

export interface BroadcastSaveRequest {
  url: string;
  method: "POST" | "PATCH";
  body: Record<string, string>;
}

export function broadcastSaveRequest(editingId: string | null, form: BroadcastForm): BroadcastSaveRequest {
  const fields = { title: form.title, body: form.body, audience: form.audience };
  if (editingId === null) {
    return { url: "/api/v1/admin/broadcasts", method: "POST", body: { ...fields, status: "draft" } };
  }
  return { url: `/api/v1/admin/broadcasts/${encodeURIComponent(editingId)}`, method: "PATCH", body: fields };
}
