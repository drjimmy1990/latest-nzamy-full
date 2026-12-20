"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowClockwise, ChatCircleText, PaperPlaneTilt } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { dashboardPathFor } from "@/lib/auth/userTypes";
import {
  FOUNDER_NOTE_MAX, FOUNDER_NOTE_MIN, FOUNDER_NOTES_MISSING_AR, FOUNDER_NOTES_SHOWN, FOUNDER_NOTES_TITLE_AR, type FounderNotesReply,
} from "@/lib/membership/founderNotes";
import { toArabicDigits } from "@/lib/services/arabicCount";

/**
 * The founder writes a note and reads his own notes with the team's replies.
 *   GET / POST /api/v1/membership/founder/notes — the server decides who writes.
 */

const CARD = "rounded-[20px] border border-[#D9E1DB] bg-white p-5 dark:border-white/10 dark:bg-[#161b22]";
const MUTED = "text-[#4B6158] dark:text-zinc-400";
const HEADING = "text-[#0B3D2E] dark:text-[#E6CD8E]";
const LOAD_ERROR = "تعذّر تحميل ملاحظاتك الآن. حاول بعد قليل.";
const SEND_ERROR = "تعذّر الاتصال. حدّث الصفحة لتتأكد قبل إعادة الإرسال.";

function when(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("ar-SA-u-ca-gregory", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" }) : "";
}

export function FounderNotesPanel() {
  const { userType, loading: userLoading } = useUser();
  const [data, setData] = useState<FounderNotesReply | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch("/api/v1/membership/founder/notes", { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as (FounderNotesReply & { error?: string }) | null;
      if (!res.ok || !body || !Array.isArray(body.notes)) {
        setData(null);
        setLoadError(body?.error ?? LOAD_ERROR);
      } else {
        setData(body);
      }
    } catch {
      setData(null);
      setLoadError(LOAD_ERROR);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setSendError(null);
    setSent(false);
    try {
      const res = await fetch("/api/v1/membership/founder/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || body?.ok !== true) {
        setSendError(body?.error ?? SEND_ERROR);
        return;
      }
      setText("");
      setSent(true);
      await load();
    } catch {
      setSendError(SEND_ERROR);
    } finally {
      setSending(false);
    }
  }

  const tooShort = text.trim().length < FOUNDER_NOTE_MIN;

  return (
    <main dir="rtl" className="min-h-[100dvh] bg-[#F2F5F1] px-4 py-8 text-[#14261F] dark:bg-[#0c0f12] dark:text-zinc-200 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className={`flex items-center gap-2 text-xl font-extrabold ${HEADING}`}>
              <ChatCircleText size={24} weight="duotone" aria-hidden="true" /> {FOUNDER_NOTES_TITLE_AR}
            </h1>
            <p className={`mt-1 text-sm leading-7 ${MUTED}`}>
              للعميل المؤسس والشركة المؤسسة. اكتب ملاحظتك على المنصة، يقرؤها فريق نظامي، ويظهر الرد هنا عند كتابته. لا يرى ملاحظاتك غيرك وفريق نظامي. للدعم العاجل أو
              مشكلة في الدفع استخدم <Link href="/settings?tab=help" className="font-bold underline underline-offset-4">تذاكر الدعم</Link>.
            </p>
          </div>
          <Link href={dashboardPathFor(userLoading || !userType ? "" : userType)} className={`text-sm font-bold underline underline-offset-4 ${HEADING}`}>
            العودة إلى لوحتك
          </Link>
        </div>

        {!data && !loadError && <p role="status" className={`${CARD} text-center text-sm ${MUTED}`}>جارٍ التحميل…</p>}
        {loadError && (
          <div className={CARD}>
            <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-300">{loadError}</p>
            <button type="button" onClick={() => void load()} className={`mt-2 inline-flex items-center gap-1.5 text-sm font-bold ${HEADING}`}>
              <ArrowClockwise size={14} aria-hidden="true" /> إعادة المحاولة
            </button>
          </div>
        )}
        {data && !data.ready && <p className={`${CARD} text-sm ${MUTED}`}>{FOUNDER_NOTES_MISSING_AR}</p>}

        {data?.ready && data.canWrite && (
          <form onSubmit={(e) => void send(e)} className={`${CARD} space-y-3`}>
            <label htmlFor="founder-note" className={`block text-sm font-bold ${HEADING}`}>ملاحظة جديدة</label>
            <textarea
              id="founder-note"
              value={text}
              onChange={(e) => { setText(e.target.value); setSent(false); }}
              maxLength={FOUNDER_NOTE_MAX}
              rows={5}
              aria-describedby="founder-note-hint"
              className="w-full rounded-xl border border-[#D9E1DB] bg-white px-3.5 py-3 text-[15px] leading-7 text-[#14261F] placeholder:text-[#4B6158]/70 focus:outline-none focus:ring-2 focus:ring-[#C8A762] dark:border-white/10 dark:bg-[#0c0f12] dark:text-zinc-200 dark:placeholder:text-zinc-500"
              placeholder="ما الذي أعجبك؟ ما الذي ينقصك؟"
            />
            <p id="founder-note-hint" className={`text-[12px] leading-6 ${MUTED}`}>
              نص فقط، حتى {toArabicDigits(FOUNDER_NOTE_MAX)} حرف ({toArabicDigits(text.length)} الآن). لا تكتب كلمة مرور ولا رقم بطاقة.
            </p>
            {sendError && <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-300">{sendError}</p>}
            {sent && <p role="status" className="text-sm font-bold text-emerald-700 dark:text-emerald-300">وصلت ملاحظتك إلى فريق نظامي.</p>}
            <button
              type="submit"
              disabled={sending || tooShort}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              <PaperPlaneTilt size={16} aria-hidden="true" /> {sending ? "جارٍ الإرسال…" : "إرسال الملاحظة"}
            </button>
          </form>
        )}
        {data?.ready && !data.canWrite && (
          <div className={`${CARD} text-sm leading-7`}>
            <p className={`font-bold ${HEADING}`}>الكتابة هنا لصاحب اشتراك مؤسس سارٍ</p>
            <p className={MUTED}>
              {data.notes.length > 0 ? "انتهى اشتراكك المؤسس، وتبقى ملاحظاتك السابقة والردود عليها ظاهرة لك. " : "هذه القناة لصاحب حساب «عميل مؤسس» أو «شركة مؤسسة». "}
              تفاصيل الباقتين: <Link href="/founder/client" className="font-bold underline underline-offset-4">العميل المؤسس</Link>
              {" · "}
              <Link href="/founder/business" className="font-bold underline underline-offset-4">الشركة المؤسسة</Link>
            </p>
          </div>
        )}

        {data?.ready && (data.canWrite || data.notes.length > 0) && (
          <section aria-labelledby="founder-notes-mine" className="space-y-3">
            <h2 id="founder-notes-mine" className={`text-base font-extrabold ${HEADING}`}>ملاحظاتك</h2>
            {data.notes.length === 0 && <p className={`${CARD} text-center text-sm ${MUTED}`}>لم تكتب ملاحظة بعد.</p>}
            {data.notes.map((note) => (
              <article key={note.id} className={CARD}>
                <p className={`text-[12px] ${MUTED}`}>{when(note.at)}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-7">{note.body}</p>
                {note.replies.length === 0 ? (
                  <p className={`mt-3 text-[12px] font-bold ${MUTED}`}>لم يصل رد بعد</p>
                ) : (
                  <ul className="mt-3 space-y-2 border-s-2 border-[#C8A762] ps-3">
                    {note.replies.map((r) => (
                      <li key={r.id}>
                        <p className={`text-[12px] font-bold ${HEADING}`}>فريق نظامي · {when(r.at)}</p>
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-7">{r.body}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
            {data.total > data.notes.length && <p className={`text-center text-[12px] ${MUTED}`}>تظهر آخر {toArabicDigits(FOUNDER_NOTES_SHOWN)} ملاحظة.</p>}
          </section>
        )}
      </div>
    </main>
  );
}
