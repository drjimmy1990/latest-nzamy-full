"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowClockwise, PaperPlaneTilt } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { staffMaySee } from "@/lib/auth/adminNavAccess";
import { FOUNDER_NOTE_REPLY_MAX, FOUNDER_NOTE_REPLY_MIN, type AdminFounderNoteDto } from "@/lib/membership/founderNotes";

/**
 * «ملاحظات المؤسسين» (owner v10, 19 Dec 2026, A 2.16 + 2.27): what the client
 * and company founders wrote to the team, and the team's replies.
 *   GET  /api/v1/admin/founder-notes?show=waiting|all&page=
 *   POST /api/v1/admin/founder-notes/[id]/reply { body } — tickets.manage.
 * The console is always dark.
 */

interface Reply {
  notes: AdminFounderNoteDto[];
  total: number;
  page: number;
  pages: number;
  migrationMissing: boolean;
  message?: string;
}
const LOAD_ERROR = "تعذّر تحميل ملاحظات المؤسسين.";
const pill = (on: boolean) => `rounded-xl px-4 py-2 text-[12px] font-bold ${on ? "bg-[#C8A762] text-[#0B3D2E]" : "bg-white/[0.06] text-zinc-300"}`;

function when(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("ar-SA-u-ca-gregory", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" }) : "—";
}

export default function AdminFounderNotesPage() {
  const { staffAccess } = useUser();
  const canReply = staffMaySee(staffAccess, "tickets.manage");
  const [show, setShow] = useState<"waiting" | "all">("waiting");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/founder-notes?show=${show}&page=${page}`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as (Reply & { error?: string }) | null;
      if (!res.ok || !body || !Array.isArray(body.notes)) {
        setData(null);
        setError(body?.error ?? LOAD_ERROR);
        return;
      }
      if (body.notes.length === 0 && page > 1) {
        setPage(1);
        return;
      }
      setData(body);
    } catch {
      setData(null);
      setError(LOAD_ERROR);
    }
  }, [show, page]);

  useEffect(() => { void load(); }, [load]);

  function choose(next: "waiting" | "all") {
    setShow(next);
    setPage(1);
    setNotice(null);
  }

  return (
    <div className="space-y-5 p-5 md:p-7" dir="rtl">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-white">ملاحظات المؤسسين</h1>
          <p className="mt-1 text-[12px] leading-6 text-zinc-400">ما كتبه العملاء المؤسسون والشركات المؤسسة لفريق نظامي. يصل ردك إلى صاحب الملاحظة باسم «فريق نظامي» دون اسمك.</p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-3 py-2 text-[12px] font-bold text-zinc-300">
          <ArrowClockwise size={14} aria-hidden="true" /> تحديث
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={show === "waiting"} onClick={() => choose("waiting")} className={pill(show === "waiting")}>بانتظار الرد</button>
        <button type="button" aria-pressed={show === "all"} onClick={() => choose("all")} className={pill(show === "all")}>الكل</button>
        {data && !data.migrationMissing && <span className="text-[12px] text-zinc-400">العدد: {data.total.toLocaleString("en-US")}</span>}
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[13px] text-red-300">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-500/10 p-3 text-[13px] text-emerald-300">{notice}</p>}
      {!data && !error && <p role="status" className="rounded-xl bg-white/[0.03] p-6 text-center text-[13px] text-zinc-400">جارٍ التحميل…</p>}
      {data?.migrationMissing && <p className="rounded-xl bg-amber-500/10 p-3 text-[13px] leading-6 text-amber-300">{data.message}</p>}
      {data && !data.migrationMissing && data.notes.length === 0 && (
        <p className="rounded-xl bg-white/[0.03] p-6 text-center text-[13px] text-zinc-400">{show === "waiting" ? "لا ملاحظة بانتظار الرد." : "لم يكتب أي مؤسس ملاحظة بعد."}</p>
      )}

      <ul className="space-y-3">
        {(data?.notes ?? []).map((note) => (
          <NoteCard key={note.id} note={note} canReply={canReply} onSent={async () => { setNotice("أُرسل الرد إلى صاحب الملاحظة."); await load(); }} />
        ))}
      </ul>

      {data && data.pages > 1 && (
        <nav aria-label="صفحات الملاحظات" className="flex items-center justify-center gap-3 text-[12px] text-zinc-300">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={`${pill(false)} disabled:opacity-40`}>السابق</button>
          <span>{data.page.toLocaleString("en-US")} من {data.pages.toLocaleString("en-US")}</span>
          <button type="button" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className={`${pill(false)} disabled:opacity-40`}>التالي</button>
        </nav>
      )}
    </div>
  );
}

function NoteCard({ note, canReply, onSent }: { note: AdminFounderNoteDto; canReply: boolean; onSent: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxId = `reply-${note.id}`;

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/founder-notes/${note.id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || body?.ok !== true) {
        setError(body?.error ?? "تعذّر إرسال الرد.");
        return;
      }
      setText("");
      await onSent();
    } catch {
      setError("تعذّر الاتصال. حدّث الصفحة لتتأكد قبل إعادة الإرسال.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="min-w-0 space-y-3 rounded-2xl border border-white/[0.06] bg-zinc-900/60 p-4">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <Link href={`/dashboard/admin/users/${encodeURIComponent(note.userId)}`} className="font-bold text-white underline decoration-dotted underline-offset-4">
          {note.user.name || note.user.email || note.userId}
        </Link>
        <span className="rounded-full bg-[#C8A762]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#E6CD8E]">{note.founder}</span>
        <span className="text-zinc-400">{when(note.at)}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-[14px] leading-7 text-zinc-200">{note.body}</p>
      {note.replies.length > 0 && (
        <ul className="space-y-2 border-s-2 border-[#C8A762] ps-3">
          {note.replies.map((r) => (
            <li key={r.id}>
              <p className="text-[11px] font-bold text-zinc-400">فريق نظامي · {when(r.at)}</p>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-7 text-zinc-200">{r.body}</p>
            </li>
          ))}
        </ul>
      )}
      {canReply && (
        <div className="space-y-2">
          <label htmlFor={boxId} className="block text-[12px] font-bold text-zinc-300">اكتب الرد</label>
          <textarea
            id={boxId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={FOUNDER_NOTE_REPLY_MAX}
            rows={3}
            className="w-full rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-[13px] leading-6 text-white focus:outline-none focus:ring-2 focus:ring-[#C8A762]"
          />
          {error && <p role="alert" className="text-[12px] text-red-300">{error}</p>}
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy || text.trim().length < FOUNDER_NOTE_REPLY_MIN}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#C8A762] px-4 py-2 text-[12px] font-bold text-[#0B3D2E] disabled:opacity-40"
          >
            <PaperPlaneTilt size={14} aria-hidden="true" /> {busy ? "جارٍ الإرسال…" : "إرسال الرد"}
          </button>
        </div>
      )}
    </li>
  );
}
