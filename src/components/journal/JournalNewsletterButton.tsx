"use client";

/**
 * JournalNewsletterButton — «اشترك في المجلة» (batch l21-journal; delivery
 * 30 Nov §1.7, owner decision: no e-mail box without an account).
 *
 *   visitor     → «سجّل الدخول لتصلك المجلة» (back to the page after login);
 *   signed in   → one press turns user_settings.newsletter on (PUT
 *                 /api/v1/settings, the same switch as Settings → Privacy),
 *                 one press turns it off again;
 *   variant "offer" (the library payment receipt): «أرسل لي العدد شهرياً» —
 *                 shown only while the switch is off and the journal is on;
 *                 nothing is ever turned on without the press.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { EnvelopeSimple } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { useJournalStatus } from "@/lib/journal/useJournalStatus";

type State = "loading" | "off" | "on" | "error";

export default function JournalNewsletterButton({
  variant = "page",
  returnTo = "/journal",
}: {
  variant?: "page" | "offer";
  returnTo?: string;
}) {
  const { isLoggedIn, loading } = useUser();
  const journal = useJournalStatus(variant === "offer");
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !isLoggedIn) return;
    let live = true;
    fetch("/api/v1/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("settings"))))
      .then((b: { settings?: { newsletter?: unknown } }) => {
        if (live) setState(b?.settings?.newsletter === true ? "on" : "off");
      })
      .catch(() => {
        if (live) setState("error");
      });
    return () => {
      live = false;
    };
  }, [isLoggedIn, loading]);

  async function toggle(next: boolean) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await fetch("/api/v1/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newsletter: next }),
      });
      if (!r.ok) throw new Error("save");
      setState(next ? "on" : "off");
      setMessage(
        next
          ? "سيصلك العدد الشهري على بريدك. تستطيع إيقافه من هنا أو من الإعدادات ← الخصوصية."
          : "أُوقف إرسال المجلة إلى بريدك.",
      );
    } catch {
      setMessage("لم يُحفظ الاختيار — حاول مجدداً.");
    } finally {
      setBusy(false);
    }
  }

  const btn = "inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold disabled:opacity-50";
  const main = `${btn} bg-[#0B3D2E] text-white hover:bg-[#0F5A43]`;
  const soft = `${btn} border border-[#C8A762] text-[#7D5F1C] dark:text-[#d9bd80]`;

  if (variant === "offer") {
    if (loading || !isLoggedIn || !journal.enabled || state !== "off") {
      return message ? <p role="status" className="text-sm">{message}</p> : null;
    }
    return (
      <div className="space-y-2">
        <button type="button" disabled={busy} onClick={() => void toggle(true)} className={soft}>
          <EnvelopeSimple size={18} /> أرسل لي العدد شهرياً
        </button>
        {message && <p role="status" className="text-sm">{message}</p>}
      </div>
    );
  }

  if (loading) return null;
  if (!isLoggedIn) {
    return (
      <Link href={`/login?from=${encodeURIComponent(returnTo)}`} className={main}>
        <EnvelopeSimple size={18} /> سجّل الدخول لتصلك المجلة
      </Link>
    );
  }
  if (state === "loading" || state === "error") return null;
  return (
    <div className="space-y-2">
      {state === "on" ? (
        <button type="button" disabled={busy} onClick={() => void toggle(false)} className={soft}>
          <EnvelopeSimple size={18} /> أنت مشترك في المجلة — إلغاء الاشتراك
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={() => void toggle(true)} className={main}>
          <EnvelopeSimple size={18} /> اشترك في المجلة
        </button>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
