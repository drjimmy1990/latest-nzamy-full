"use client";

import { useEffect, useState } from "react";
import { adminToast } from "@/components/admin/adminToast";

/**
 * «تطبيق المصادقة» on the admin user page (release 30, M3): the super admin
 * resets a team member's lost authenticator. Draws nothing for an account that
 * is not the team's, or for the super admin's own.
 * GET / POST /api/v1/admin/users/[id]/authenticator — the server decides.
 */
export default function StaffAuthenticatorReset({ id }: { id: string }) {
  const url = "/api/v1/admin/users/" + encodeURIComponent(id) + "/authenticator";
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      try {
        const res = await fetch(url, { cache: "no-store", signal: stop.signal });
        const body = await res.json().catch(() => null);
        if (res.ok && body?.team === true) setEnrolled(body.enrolled === true);
        else if (!res.ok && res.status !== 403) setError(body?.error || "تعذّر قراءة حالة تطبيق المصادقة.");
      } catch {
        if (!stop.signal.aborted) setError("تعذّر قراءة حالة تطبيق المصادقة.");
      }
    })();
    return () => stop.abort();
  }, [url]);

  if (enrolled === null) return error ? <p role="alert" className="mt-4 text-sm text-red-500">{error}</p> : null;

  return (
    <section className="mt-4 rounded-2xl border border-indigo-400/40 p-4 text-sm" aria-label="تطبيق المصادقة لعضو الفريق">
      <p className="font-bold">تطبيق المصادقة: {enrolled ? "مربوط" : "غير مربوط"}</p>
      <p className="mt-2 leading-7">
        {enrolled
          ? "إن فقد العضو هاتفه ورموز الاحتياط فأعد التعيين: تُستبدل كلمة مروره بكلمة عشوائية، وتنتهي كل جلساته، وتصله على بريده طريقة تعيين كلمة مرور جديدة. لا يدخل بعدها إلا بكلمة مروره الجديدة وتطبيق مصادقة جديد."
          : "يُطلب من العضو ربط تطبيق المصادقة عند الدخول. إعادة التعيين تُستبدل بها كلمة مروره، وتنتهي جلساته المفتوحة ورموز الاحتياط القديمة، وتصله على بريده طريقة تعيين كلمة مرور جديدة."}
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-3 rounded-lg border px-3 py-2 font-bold">
          إعادة تعيين تطبيق المصادقة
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
                body: JSON.stringify({ reason }),
              });
              const body = await res.json().catch(() => null);
              if (!res.ok || body?.ok !== true) {
                setError(body?.error || "تعذّرت إعادة التعيين.");
                return;
              }
              adminToast(body.message);
              setEnrolled(false);
              setOpen(false);
            } catch {
              setError("تعذّر التأكد من النتيجة. حدّث الصفحة قبل إعادة المحاولة.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            السبب وكيف تأكدت من هوية العضو (من ١٠ إلى ٣٠٠ حرف، دون رموز أو كلمات مرور)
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
            <button disabled={busy} className="rounded-lg bg-red-700 px-3 py-2 font-bold text-white disabled:opacity-50">
              {busy ? "جارٍ التنفيذ…" : "تأكيد إعادة التعيين"}
            </button>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(""); }} className="px-3 py-2">
              إلغاء
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
