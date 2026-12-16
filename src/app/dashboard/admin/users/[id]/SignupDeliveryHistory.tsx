"use client";

import { useState } from "react";

const labels: Record<string, string> = {
  unknown: "لا يوجد تأكيد للتسليم",
  rejected: "تعذّر إرسال الطلب",
  accepted: "قَبِل المزوّد الطلب ولم يؤكّد التسليم بعد",
  sent: "أُرسلت ولم يتأكد التسليم بعد",
  delivered: "تم التسليم",
  read: "تمت القراءة",
  failed: "فشل التسليم",
};

type Attempt = { at: string; state: string; code: string | null };

export default function SignupDeliveryHistory({ id }: { id: string }) {
  const [rows, setRows] = useState<Attempt[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function refresh() {
    setLoading(true);
    setError(false);
    try {
      const response = await fetch("/api/v1/admin/users/" + encodeURIComponent(id) + "/signup-delivery", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setRows((await response.json()).attempts);
    } catch {
      setError(true);
      setRows(null);
    } finally { setLoading(false); }
  }
  return <div className="mt-3 text-sm">
    <button type="button" className="rounded-lg border px-3 py-2 font-bold" onClick={refresh} disabled={loading}>
      {loading ? "جارٍ التحميل…" : rows ? "تحديث سجل رسائل التفعيل" : "عرض سجل رسائل التفعيل"}
    </button>
    <div aria-live="polite">
      {error && <p>تعذّر تحميل السجل. حاول مجددًا.</p>}
      {rows?.length === 0 && <p>لا توجد محاولات مسجّلة.</p>}
      {rows && rows.length > 0 && <>
        <p className="mt-2">آخر خمس محاولات لهذا الحساب بتوقيت الرياض. وصول الرسالة لا يعني إتمام التفعيل.</p>
        <ul>{rows.map((row, index) => <li className="border-b py-2" key={index}>
          <time dateTime={row.at}>{new Date(row.at).toLocaleString("ar-SA", { timeZone: "Asia/Riyadh" })}</time>
          {" — "}{labels[row.state] ?? labels.unknown}{row.code && <> · رمز الخطأ <bdi>{row.code}</bdi></>}
        </li>)}</ul>
      </>}
    </div>
  </div>;
}
