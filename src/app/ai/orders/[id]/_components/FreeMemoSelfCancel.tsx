"use client";

/**
 * FreeMemoSelfCancel.tsx — batch l23 «memo» (owner replies of 1 Dec 2026, §٥
 * س٨): «إلغاء الطلب» for the lawyer's own LAWYER30 free-memo request.
 *
 * Shown ONLY when the server says so: the order looks like a candidate
 * (freeMemoSelfCancelCandidate — a free memo, still being prepared, nobody
 * assigned, nothing delivered), then GET /api/v1/ai/free-memo/cancel asks the
 * SQL function itself (check-only), which also knows the once-per-credit
 * count. The confirm dialog says it can be done once and that the memo comes
 * back (or, when its period has ended, that it cannot be asked for again).
 * POST cancels; a refusal shows the server's Arabic sentence (and the order is
 * reloaded when the dialog closes); success reloads the order (its cancelled
 * panel then says the memo is back).
 *
 * The generic cancel (OrderActions) stays hidden for a free memo: its PATCH is
 * refused for this kind of request (trg_01 keeps sessions out of its status).
 */

import { useEffect, useState } from "react";
import { AnimatePresence } from "framer-motion";
import ModalShell from "@/components/ui/ModalShell";
import type { ServiceOrder } from "@/lib/services/serviceOrders";
import {
  FREE_MEMO_CANCEL_ENDPOINT,
  FREE_MEMO_SELF_CANCEL_BACK_AR,
  FREE_MEMO_SELF_CANCEL_BUTTON_AR,
  FREE_MEMO_SELF_CANCEL_CONFIRM_AR,
  FREE_MEMO_SELF_CANCEL_NOTE_AR,
  FREE_MEMO_SELF_CANCEL_TITLE_AR,
  FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR,
  freeMemoSelfCancelBodyAr,
  freeMemoSelfCancelCandidate,
  parseFreeMemoSelfCancelCheck,
  type FreeMemoSelfCancelCheck,
} from "@/lib/membership/freeMemo";

export function FreeMemoSelfCancel({
  order,
  isDark,
  onChanged,
}: {
  order: ServiceOrder;
  isDark: boolean;
  /** Reload the order (page.tsx's load). */
  onChanged: () => void;
}) {
  const candidate = freeMemoSelfCancelCandidate(order);
  const [check, setCheck] = useState<FreeMemoSelfCancelCheck | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!candidate) {
      setCheck(null);
      return;
    }
    let live = true;
    fetch(`${FREE_MEMO_CANCEL_ENDPOINT}?requestId=${encodeURIComponent(order.id)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => { if (live) setCheck(parseFreeMemoSelfCancelCheck(body)); })
      // no answer → no button (never offer what the server may refuse)
      .catch(() => { if (live) setCheck(null); });
    return () => { live = false; };
  }, [candidate, order.id, order.status]);

  if (!candidate || !check?.allowed) return null;

  async function doCancel() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(FREE_MEMO_CANCEL_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ requestId: order.id }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        // the route's refusals are Arabic sentences (freeMemo.ts); anything else → the generic one
        setErr(res.status === 409 || res.status === 404
          ? (typeof body?.error === "string" ? body.error : FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR)
          : FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR);
        setBusy(false);
        return;
      }
      setBusy(false);
      setOpen(false);
      onChanged();
    } catch {
      setErr("تعذّر إلغاء الطلب. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.");
      setBusy(false);
    }
  }

  // After a refusal (the team took it meanwhile) the order is reloaded on
  // close, so the button goes with the state that refused it — not before the
  // sentence could be read.
  function close() {
    setOpen(false);
    if (err) onChanged();
  }

  const muted = isDark ? "text-zinc-400" : "text-zinc-600";

  return (
    <div className="w-full space-y-1.5" dir="rtl">
      <button
        type="button"
        onClick={() => { setErr(""); setOpen(true); }}
        className="rounded-xl border border-red-500/30 px-4 py-2 text-[12px] font-bold text-red-500"
      >
        {FREE_MEMO_SELF_CANCEL_BUTTON_AR}
      </button>
      <p className={`text-[11px] leading-[1.8] ${muted}`}>{FREE_MEMO_SELF_CANCEL_NOTE_AR}</p>
      <AnimatePresence>
        {open && (
          <ModalShell
            title={FREE_MEMO_SELF_CANCEL_TITLE_AR}
            onClose={close}
            isDark={isDark}
            busy={busy}
          >
            <div className="space-y-4" dir="rtl">
              <p className={`text-[13px] leading-[1.9] ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                {freeMemoSelfCancelBodyAr(check.endsAt, new Date())}
              </p>
              {err && <p role="alert" className="text-[12px] text-red-500">{err}</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={doCancel}
                  disabled={busy}
                  className="rounded-xl bg-red-600 px-4 py-2 text-[12px] font-bold text-white disabled:opacity-40"
                >
                  {busy ? "جارٍ الإلغاء..." : FREE_MEMO_SELF_CANCEL_CONFIRM_AR}
                </button>
                <button
                  type="button"
                  onClick={close}
                  disabled={busy}
                  className={`rounded-xl border px-4 py-2 text-[12px] font-bold disabled:opacity-40 ${
                    isDark ? "border-white/10 text-zinc-300" : "border-zinc-200 text-zinc-600"}`}
                >
                  {FREE_MEMO_SELF_CANCEL_BACK_AR}
                </button>
              </div>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>
    </div>
  );
}
