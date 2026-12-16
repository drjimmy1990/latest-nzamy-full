"use client";

import { useState } from "react";
import { adminToast } from "@/components/admin/adminToast";

export default function ManualPhoneVerification({ id, phone, onDone }: {
  id: string; phone: string; onDone: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return <button type="button" className="mt-3 rounded-lg border px-3 py-2 text-sm font-bold"
    onClick={() => setOpen(true)}>توثيق الجوال يدويًا</button>;

  return <form className="mt-3 grid gap-3 rounded-xl border border-amber-500/40 p-4 text-sm"
    onSubmit={async (event) => {
      event.preventDefault();
      if (busy) return;
      const fields = new FormData(event.currentTarget);
      setBusy(true);
      setError("");
      try {
        const response = await fetch("/api/v1/admin/users/" + encodeURIComponent(id) + "/verify-phone", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, reason: fields.get("reason"), ownershipChecked: fields.has("checked") }),
        });
        const result = await response.json();
        if (!response.ok || result.ok !== true) {
          setError(result.error || "تعذّر التوثيق.");
          return;
        }
        adminToast("تم توثيق الجوال وتسجيل العملية.");
        await onDone();
      } catch {
        setError("تعذّر التأكد من النتيجة. حدّث الصفحة قبل إعادة المحاولة.");
      } finally { setBusy(false); }
    }}>
    <p>قد يُستخدم الجوال للدخول واستعادة الحساب. تأكد من هوية صاحب الحساب وملكيته للرقم بطريقة مستقلة قبل التوثيق.</p>
    <label>سبب التوثيق وطريقة التحقق (من ١٠ إلى ٣٠٠ حرف، دون رموز أو بيانات حساسة)
      <textarea required name="reason" minLength={10} maxLength={300} disabled={busy}
        className="mt-1 block w-full rounded-lg border bg-transparent p-2" />
    </label>
    <label><input type="checkbox" name="checked" required disabled={busy} /> تحققت من هوية صاحب الحساب وملكيته للرقم <bdi dir="ltr">{phone}</bdi></label>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    <div className="flex gap-3">
      <button disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white">{busy ? "جارٍ التوثيق…" : "تأكيد توثيق الجوال"}</button>
      <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(""); }}>إلغاء</button>
    </div>
  </form>;
}
