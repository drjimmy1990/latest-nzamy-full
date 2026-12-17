"use client";

import { useCallback, useEffect, useState } from "react";
import { SpinnerGap } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { PERMISSION_GROUPS, permissionLists, rolePermissionsSwitchable } from "@/lib/admin/staffPermissions";
import { toStaffRole, type StaffAction, type StaffRole } from "@/lib/auth/staffRoles";
import { apiErrorText } from "@/lib/services/apiErrorText";

/**
 * One staff member's permissions (owner package v9, OWN16-02): a switch for
 * each action the super admin may add to the member's role or take from it.
 * What differs from the role is marked. Saving needs a reason; the server
 * checks everything again.
 */
type Loaded = { role: StaffRole; on: StaffAction[]; version: string | null; ready: boolean };

export default function StaffPermissionsCard({ userId, name }: { userId: string; name: string }) {
  const { isDark } = useTheme();
  const [member, setMember] = useState<Loaded | null>(null);
  const [on, setOn] = useState<StaffAction[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/admin/teams/permissions?userId=${encodeURIComponent(userId)}`);
      const body = await res.json().catch(() => null);
      const role = toStaffRole(body?.role);
      if (!res.ok || !role) {
        setNote({ ok: false, text: apiErrorText(res.status, body, "تعذّر تحميل صلاحيات العضو") });
        return;
      }
      setMember({ role, on: body.on, version: body.version ?? null, ready: body.ready === true });
      setOn(body.on);
    } catch {
      setNote({ ok: false, text: "تعذّر الاتصال بالخادم" });
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const muted = isDark ? "text-gray-400" : "text-gray-500";
  const strong = isDark ? "text-white" : "text-gray-900";

  if (!member) {
    return (
      <div className={`py-4 text-sm ${muted}`}>
        {note ? <p className="text-red-500" role="alert">{note.text}</p> : <SpinnerGap size={18} className="animate-spin" aria-label="جارٍ التحميل" />}
      </div>
    );
  }
  if (!rolePermissionsSwitchable(member.role)) {
    return <p className={`py-3 text-sm ${muted}`}>صلاحيات هذا الدور ثابتة ولا تُخصَّص.</p>;
  }

  const { extra, revoked } = permissionLists(member.role, on);
  const same = on.length === member.on.length && on.every((a) => member.on.includes(a));
  const canSave = member.ready && !busy && !same && reason.trim().length >= 10;

  const toggle = (action: StaffAction) =>
    setOn((prev) => (prev.includes(action) ? prev.filter((a) => a !== action) : [...prev, action]));

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/v1/admin/teams/permissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role: member.role, on, version: member.version, reason: reason.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setNote({ ok: false, text: apiErrorText(res.status, body, "تعذّر حفظ الصلاحيات. لم يتغيّر شيء.") });
        return;
      }
      setReason("");
      await load();
      setNote({ ok: true, text: "حُفظت الصلاحيات. تسري على العضو من أول صفحة يفتحها." });
    } catch {
      setNote({ ok: false, text: "تعذّر الاتصال بالخادم" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`mt-2 rounded-xl border p-4 space-y-4 ${isDark ? "border-white/10 bg-white/[0.02]" : "border-gray-200 bg-gray-50"}`}>
      <p className={`text-xs leading-relaxed ${muted}`}>
        ما تفعّله أو تعطّله هنا يخص {name} وحده ويُضاف إلى دوره. الاسترداد المالي، وإدارة الفريق، وحذف الحسابات، والعرض كمستخدم
        للمشرف الرئيسي وحده. تغيير الدور يعيد الصلاحيات إلى الدور الجديد كما هو.
      </p>
      {PERMISSION_GROUPS.map((group) => (
        <fieldset key={group.title} className="space-y-1">
          <legend className={`text-xs font-black mb-1 ${strong}`}>{group.title}</legend>
          <div className="grid sm:grid-cols-2 gap-x-4">
            {group.items.map(({ action, label, hint }) => (
              <label key={action} className={`flex items-start gap-2 py-1.5 text-sm cursor-pointer ${strong}`}>
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-[#0B3D2E]"
                  checked={on.includes(action)}
                  disabled={busy || !member.ready}
                  onChange={() => toggle(action)}
                />
                <span>
                  {label}
                  {extra.includes(action) && <span className={`ms-1 text-[11px] font-bold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>(مضافة)</span>}
                  {revoked.includes(action) && <span className={`ms-1 text-[11px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>(مسحوبة)</span>}
                  {hint && <span className={`block text-[11px] ${muted}`}>{hint}</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      {!member.ready && <p className={`text-sm ${muted}`}>تخصيص الصلاحيات يعمل بعد تطبيق تحديث قاعدة البيانات.</p>}

      <label className={`block text-xs font-bold ${strong}`}>
        سبب التغيير (يُحفظ في السجل)
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={300}
          disabled={busy || !member.ready}
          className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal outline-none ${isDark ? "bg-[#0c0f12] border-white/10 text-zinc-200" : "bg-white border-gray-200 text-gray-800"}`}
        />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!canSave}
          className="px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? "جارٍ الحفظ…" : "حفظ الصلاحيات"}
        </button>
        {!same && (
          <button type="button" onClick={() => setOn(member.on)} disabled={busy} className={`text-sm font-bold underline underline-offset-4 ${muted}`}>
            تراجع عن التغييرات
          </button>
        )}
        {note && (
          <p role="status" className={`text-sm ${note.ok ? (isDark ? "text-emerald-400" : "text-emerald-700") : "text-red-500"}`}>
            {note.text}
          </p>
        )}
      </div>
    </div>
  );
}
