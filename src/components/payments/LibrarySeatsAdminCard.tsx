"use client";

/**
 * «مقاعد المكتبة بالاسم» on the admin user page (release 30, track B): the
 * named library seats of the entity this account owns — each seat's holder,
 * period, state and the order it came from. Read only: the holder is the
 * entity manager's choice; a refund (finish_payment_refund) closes the seats.
 * GET /api/v1/admin/library-seats?user=… (payments.read, the library area).
 * No entity (404) or a role the area is closed to (403): no card.
 */
import { useCallback, useEffect, useState } from "react";

type Seat = {
  id: string;
  position: number;
  source: string;
  order_id: string;
  starts_at: string;
  ends_at: string;
  holder_user_id: string | null;
  holder_name: string | null;
  holder_active: boolean | null;
  replacements_used: number;
  state: string;
};

const STATE_AR: Record<string, string> = { active: "سارٍ", upcoming: "يبدأ لاحقاً", ended: "انتهت مدته", closed: "مغلق" };
const SOURCE_AR: Record<string, string> = { bundle: "من الباقة", extra: "إضافي" };
const fmt = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t)
    ? new Date(t).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", dateStyle: "medium" })
    : "—";
};

export default function LibrarySeatsAdminCard({ userId, isDark, card }: { userId: string; isDark: boolean; card: string }) {
  const [state, setState] = useState<{ kind: "loading" } | { kind: "hidden" } | { kind: "error"; text: string } | { kind: "ready"; seats: Seat[]; entity: string }>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/admin/library-seats?user=${encodeURIComponent(userId)}`, { cache: "no-store" });
      if (res.status === 403 || res.status === 404 || res.status === 400) {
        setState({ kind: "hidden" });
        return;
      }
      const body = (await res.json().catch(() => null)) as { overview?: { seats?: Seat[]; entity_kind?: string }; error?: string } | null;
      if (!res.ok || !body?.overview) {
        setState({ kind: "error", text: body?.error ?? "تعذّر تحميل مقاعد المكتبة." });
        return;
      }
      setState({ kind: "ready", seats: Array.isArray(body.overview.seats) ? body.overview.seats : [], entity: body.overview.entity_kind ?? "" });
    } catch {
      setState({ kind: "error", text: "تعذّر الاتصال." });
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === "hidden") return null;
  const tp = isDark ? "text-white" : "text-slate-800";
  const ts = isDark ? "text-zinc-500" : "text-slate-400";
  const tv = isDark ? "text-zinc-300" : "text-slate-600";
  return (
    <div className={`${card} p-5`}>
      <p className={`text-[13px] font-bold mb-1 ${tp}`}>مقاعد المكتبة بالاسم</p>
      <p className={`text-[11px] mb-3 ${ts}`}>يسندها مدير الجهة من صفحة «مقاعد المكتبة». استرداد الطلب يغلق مقاعده فوراً.</p>
      {state.kind === "loading" ? (
        <p className={`text-[11px] ${ts}`}>جارٍ التحميل…</p>
      ) : state.kind === "error" ? (
        <p className="text-[11px] text-red-600 dark:text-red-400" role="alert">{state.text}</p>
      ) : state.seats.length === 0 ? (
        <p className={`text-[11px] ${ts}`}>لا توجد مقاعد مكتبة لهذه الجهة.</p>
      ) : (
        <ul className="space-y-2">
          {state.seats.map((s) => (
            <li key={s.id} className={`text-[12px] ${tv}`}>
              <span className={`font-bold ${tp}`}>المقعد {s.position}</span> ({SOURCE_AR[s.source] ?? s.source}) — {STATE_AR[s.state] ?? s.state} — {fmt(s.starts_at)} ← {fmt(s.ends_at)}
              <br />
              صاحبه: {s.holder_user_id ? `${s.holder_name ?? "الاسم غير متاح"}${s.holder_active === false ? " (غير مؤهل الآن)" : ""}` : "غير مسند"} · الاستبدال المستعمل: {s.replacements_used}
              <br />
              <span dir="ltr" className={ts}>{s.order_id}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
