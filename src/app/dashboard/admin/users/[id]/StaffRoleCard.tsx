"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SpinnerGap } from "@phosphor-icons/react";
import { STAFF_ROLES_IN_ORDER, STAFF_ROLE_LABELS_AR, STAFF_ROLE_SUMMARY_AR } from "@/lib/auth/staffManagement";
import { toStaffRole, type StaffRole } from "@/lib/auth/staffRoles";
import { REASON_MAX_CHARS, parseReason } from "@/lib/libraryAccessAdmin";
import { apiErrorText } from "@/lib/services/apiErrorText";

/**
 * «الدور في فريق نظامي» (owner v9 OWN15-02 item 3): give this account a role
 * in the team, or change the role it has, with a reason. The super admin's
 * alone — the page mounts it for nobody else and the server asks again.
 * GET | PATCH /api/v1/admin/users/[id]/staff-role
 */
export default function StaffRoleCard({ userId, isStaff, typeLabel, card, onChanged }: { userId: string; isStaff: boolean; typeLabel: string; card: string; onChanged: () => void }) {
  const url = `/api/v1/admin/users/${encodeURIComponent(userId)}/staff-role`;
  const [current, setCurrent] = useState<StaffRole | null>(null);
  const [role, setRole] = useState<StaffRole | "">("");
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!isStaff) return;
    const ctrl = new AbortController();
    void (async () => {
      try {
        const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        const body = (await res.json().catch(() => null)) as { staffRole?: unknown } | null;
        if (res.ok) setCurrent(toStaffRole(body?.staffRole));
        else setMsg({ ok: false, text: apiErrorText(res.status, body, "تعذّر قراءة دور الحساب الآن.") });
      } catch {
        if (!ctrl.signal.aborted) setMsg({ ok: false, text: "تعذّر قراءة دور الحساب الآن." });
      }
    })();
    return () => ctrl.abort();
  }, [url, isStaff]);

  const ready = role !== "" && role !== current && parseReason(reason).ok && (isStaff || sure);
  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ staffRole: role, reason: reason.trim() }) });
      const body = (await res.json().catch(() => null)) as { staffRole?: unknown; message?: unknown } | null;
      if (!res.ok) return setMsg({ ok: false, text: apiErrorText(res.status, body, "تعذّر حفظ الدور. لم يتغيّر شيء.") });
      setCurrent(toStaffRole(body?.staffRole));
      setRole("");
      setReason("");
      setSure(false);
      setMsg({ ok: true, text: typeof body?.message === "string" ? body.message : "تم الحفظ." });
      onChanged();
    } catch {
      setMsg({ ok: false, text: "تعذّر الاتصال. حدّث الصفحة لمعرفة الدور الحالي قبل إعادة المحاولة." });
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-[12px] font-normal text-zinc-200 placeholder:text-zinc-600";
  return (
    <section className={`${card} p-5`} aria-label="الدور في فريق نظامي">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-bold text-white">الدور في فريق نظامي</h2>
        <Link href="/dashboard/admin/team" className="text-[12px] text-[#C8A762] underline underline-offset-4">إدارة الفريق والصلاحيات</Link>
      </div>
      <p className="mt-1 text-[12px] leading-6 text-zinc-400">
        {isStaff ? `الدور الحالي: ${current ? STAFF_ROLE_LABELS_AR[current] : "غير محدد"}. تعديل صلاحيات العضو بعينها وإخراجه من الفريق من صفحة الفريق.` : `هذا الحساب (${typeLabel}) ليس من فريق نظامي.`}
      </p>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void submit(); }}>
        <label className="block text-[12px] font-bold text-zinc-300">
          {isStaff ? "الدور الجديد" : "ضمّه إلى الفريق بدور"}
          <select className={field} value={role} onChange={(e) => setRole(toStaffRole(e.target.value) ?? "")}>
            <option value="">اختر الدور</option>
            {STAFF_ROLES_IN_ORDER.filter((r) => r !== current).map((r) => <option key={r} value={r}>{STAFF_ROLE_LABELS_AR[r]}</option>)}
          </select>
        </label>
        <label className="block text-[12px] font-bold text-zinc-300">
          السبب (يُحفظ في السجل)
          <input className={field} maxLength={REASON_MAX_CHARS} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {role ? <p className="text-[12px] leading-6 text-zinc-400 sm:col-span-2">{STAFF_ROLE_SUMMARY_AR[role]}</p> : null}
        {isStaff || !role ? null : (
          <label className="flex items-start gap-2 text-[12px] leading-6 text-amber-300 sm:col-span-2">
            <input type="checkbox" className="mt-1.5" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            أعلم أن نوع الحساب يتحوّل من «{typeLabel}» إلى حساب إدارة، فتُفتح له لوحة الإدارة بدل لوحته الحالية.
          </label>
        )}
        <div className="sm:col-span-2">
          <button type="submit" disabled={!ready || busy} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-2 text-[12px] font-bold text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-40">
            {busy ? <SpinnerGap size={13} className="animate-spin" aria-hidden /> : null}
            حفظ الدور
          </button>
        </div>
      </form>
      {msg ? <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-[12px] ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p> : null}
    </section>
  );
}
