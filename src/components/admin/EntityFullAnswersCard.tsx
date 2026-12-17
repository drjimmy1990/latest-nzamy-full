"use client";

import { useCallback, useEffect, useState } from "react";
import { adminToast } from "@/components/admin/adminToast";

interface EntityState {
  name: string | null;
  verified_at: string | null;
  claims_legal_department?: boolean;
  status: string | null;
}

/**
 * OWN16-23 (release 30) on the admin user page: the team verifies the entity's legal
 * department, lawyer or adviser, and its people get the professional AI level. Draws
 * nothing for an account that owns no company, body or association, for a member of
 * the team without the verification permission, and before the SQL has run.
 * GET / POST /api/v1/admin/users/[id]/full-answers — the server decides.
 */
export default function EntityFullAnswersCard({ id }: { id: string }) {
  const url = "/api/v1/admin/users/" + encodeURIComponent(id) + "/full-answers";
  const [entity, setEntity] = useState<EntityState | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await fetch(url, { cache: "no-store", signal });
        const body = await res.json().catch(() => null);
        if (res.ok) setEntity((body?.entity as EntityState | null) ?? null);
        else if (res.status !== 403) setError(body?.error || "تعذّر قراءة حالة الإدارة القانونية.");
      } catch {
        if (!signal?.aborted) setError("تعذّر قراءة حالة الإدارة القانونية.");
      }
    },
    [url],
  );
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(() => void load(stop.signal), 0);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [load]);

  if (!entity) return error ? <p role="alert" className="mt-4 text-sm text-red-500">{error}</p> : null;
  const on = entity.verified_at !== null;

  return (
    <section className="mt-4 rounded-2xl border border-indigo-400/40 p-4 text-sm" aria-label="التحقق من الإدارة القانونية للمنشأة">
      <p className="font-bold">الإدارة القانونية لـ«{entity.name || "المنشأة"}»: {on ? "متحقق منها" : "غير متحقق منها"}</p>
      <p className="mt-2 leading-7">
        {on
          ? "يحصل المالك والأعضاء الذين قبلوا الدعوة على المستوى المهني الكامل في أدوات الذكاء القانوني، بنصوص المواد."
          : "أعضاؤها على المستوى العملي المبسّط. فعّل المستوى المهني الكامل بعد الاطلاع على ما يثبت وجود إدارة قانونية أو محامٍ أو مستشار مرخّص."}
      </p>
      {!on && entity.claims_legal_department === true && (
        <p className="mt-1 leading-7">ذكرت الشركة في بياناتها أن لديها إدارة قانونية داخلية. هذا قولها وحدها ولا يكفي للتحقق.</p>
      )}
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setError(""); }} className="mt-3 rounded-lg border px-3 py-2 font-bold">
          {on ? "إلغاء المستوى المهني الكامل" : "تفعيل المستوى المهني الكامل"}
        </button>
      ) : (
        <form
          className="mt-3 grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const reason = new FormData(event.currentTarget).get("reason");
            setBusy(true);
            setError("");
            try {
              const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ on: !on, reason }),
              });
              const body = await res.json().catch(() => null);
              if (!res.ok || body?.ok !== true) {
                setError(body?.error || "تعذّر الحفظ.");
                return;
              }
              adminToast(body.message);
              setOpen(false);
              await load();
            } catch {
              setError("تعذّر التأكد من النتيجة. حدّث الصفحة قبل إعادة المحاولة.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            {on ? "سبب الإلغاء" : "ما الذي اطلعت عليه"} (من ١٠ إلى ٣٠٠ حرف، يُسجّل في سجل التدقيق)
            <textarea
              required
              name="reason"
              minLength={10}
              maxLength={300}
              disabled={busy}
              className="mt-1 block w-full rounded-lg border bg-transparent p-2"
            />
          </label>
          {error && <p role="alert" className="text-red-500">{error}</p>}
          <div className="flex flex-wrap gap-3">
            <button disabled={busy} className={`rounded-lg px-3 py-2 font-bold text-white disabled:opacity-50 ${on ? "bg-red-700" : "bg-emerald-700"}`}>
              {busy ? "جارٍ الحفظ…" : on ? "تأكيد الإلغاء" : "تأكيد التفعيل"}
            </button>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(""); }} className="px-3 py-2">
              تراجع
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
