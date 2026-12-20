/**
 * founderNotes.ts — «قناة ملاحظات المؤسسين» (owner v10, 19 Dec 2026, A 2.16 +
 * 2.27; R30 Q7, file 10): the pure half. A client or company founder writes a
 * plain-text note to the team and reads his own notes with the team's replies.
 * The seat, the ten notes a day and the fifty replies are decided by the
 * database (20270122_31); this file holds the words, the lengths and the shapes.
 *
 * A founder whose status ended keeps reading; he writes no new note. The
 * lawyer founder (founder-2026) is not in this channel. No reply time is
 * promised: the owner has set none.
 *
 * Pure: `node --test` and the browser load it.
 */
import { toArabicDigits } from "../services/arabicCount.ts";
import { founderPlanStatusAr } from "./founderCampaigns.ts";

/** Not under /founder: that prefix carries analytics and screen recording (analytics.ts). */
export const FOUNDER_NOTES_PATH = "/founder-notes";
export const FOUNDER_NOTES_ADMIN_PATH = "/dashboard/admin/founder-notes";
export const FOUNDER_NOTES_TITLE_AR = "قناة ملاحظات المؤسسين";
/** The line on the two founder plan cards. */
export const FOUNDER_NOTES_LINE_AR = "قناة ملاحظات المؤسسين: تكتب ملاحظتك لفريق نظامي من حسابك، وتقرأ الرد في الصفحة نفسها";

export const FOUNDER_NOTE_MIN = 5;
export const FOUNDER_NOTE_MAX = 2000;
export const FOUNDER_NOTE_REPLY_MIN = 2;
export const FOUNDER_NOTE_REPLY_MAX = 4000;
/** The founder's page shows his latest notes; the admin's page is paged. */
export const FOUNDER_NOTES_SHOWN = 100;

export const FOUNDER_NOTES_MISSING_AR = "قناة ملاحظات المؤسسين قيد التفعيل. تُفتح في هذه الصفحة عند تشغيلها.";

export type NoteText = { ok: true; body: string } | { ok: false; error: string };

/** Everything but a line break and a tab: a note is plain text. */
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function textOf(input: unknown, what: string, min: number, max: number): NoteText {
  const b = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if (typeof b.body !== "string" || Object.keys(b).length !== 1) return { ok: false, error: `نص ${what} مطلوب.` };
  const body = b.body.replace(/\r\n?/g, "\n").replace(CONTROL_RE, "").trim();
  if (body.length < min) return { ok: false, error: `نص ${what} قصير جداً.` };
  if (body.length > max) return { ok: false, error: `نص ${what} أطول من ${toArabicDigits(max)} حرف.` };
  return { ok: true, body };
}

export const parseFounderNote = (input: unknown): NoteText => textOf(input, "الملاحظة", FOUNDER_NOTE_MIN, FOUNDER_NOTE_MAX);
export const parseFounderNoteReply = (input: unknown): NoteText => textOf(input, "الرد", FOUNDER_NOTE_REPLY_MIN, FOUNDER_NOTE_REPLY_MAX);

export interface NoteAnswer {
  status: number;
  /** Absent when the text was saved. */
  error?: string;
}
const resultOf = (data: unknown): { result?: unknown; limit?: unknown } => (data && typeof data === "object" ? (data as { result?: unknown; limit?: unknown }) : {});

/** founder_note_add's answer; anything unknown is a failure, never a saved note. */
export function founderNoteAddAnswer(data: unknown): NoteAnswer {
  const r = resultOf(data);
  if (r.result === "added") return { status: 201 };
  if (r.result === "not_founder") return { status: 403, error: "الكتابة في هذه القناة لصاحب اشتراك مؤسس سارٍ (عميل مؤسس أو شركة مؤسسة)." };
  if (r.result === "daily_limit") {
    const limit = typeof r.limit === "number" ? toArabicDigits(r.limit) : toArabicDigits(10);
    return { status: 429, error: `بلغت الحد اليومي (${limit} ملاحظات). أكمل غداً.` };
  }
  return { status: 500, error: "تعذّر حفظ الملاحظة، ولم تُرسل. حاول مرة أخرى." };
}

/** founder_note_reply's answer. */
export function founderNoteReplyAnswer(data: unknown): NoteAnswer {
  const r = resultOf(data);
  if (r.result === "added") return { status: 201 };
  if (r.result === "not_found") return { status: 404, error: "الملاحظة غير موجودة." };
  if (r.result === "reply_limit") return { status: 409, error: "بلغت هذه الملاحظة الحد الأقصى للردود." };
  return { status: 500, error: "تعذّر حفظ الرد، ولم يُرسل." };
}

export interface FounderNoteRow {
  id: string;
  campaign_id: string;
  body: string;
  created_at: string;
  founder_note_replies?: Array<{ id: string; body: string; created_at: string }> | null;
}
export interface FounderNoteDto {
  id: string;
  body: string;
  at: string;
  replies: Array<{ id: string; body: string; at: string }>;
}

export function founderNoteDto(row: FounderNoteRow): FounderNoteDto {
  return {
    id: row.id,
    body: row.body,
    at: row.created_at,
    replies: (row.founder_note_replies ?? [])
      .map((r) => ({ id: r.id, body: r.body, at: r.created_at }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
  };
}

/** GET /api/v1/membership/founder/notes. */
export interface FounderNotesReply {
  /** False until the channel's tables exist. */
  ready: boolean;
  /** His founder status runs now: he may write. */
  canWrite: boolean;
  notes: FounderNoteDto[];
  total: number;
}

export interface AdminFounderNoteDto extends FounderNoteDto {
  userId: string;
  user: { name: string | null; email: string | null };
  /** «عميل مؤسس» / «شركة مؤسسة». */
  founder: string;
}
export const adminFounderNoteDto = (
  row: FounderNoteRow & { user_id: string },
  person: { name: string | null; email: string | null } | undefined,
): AdminFounderNoteDto => ({
  ...founderNoteDto(row),
  userId: row.user_id,
  user: { name: person?.name ?? null, email: person?.email ?? null },
  founder: founderPlanStatusAr(row.campaign_id) ?? "مؤسس",
});
