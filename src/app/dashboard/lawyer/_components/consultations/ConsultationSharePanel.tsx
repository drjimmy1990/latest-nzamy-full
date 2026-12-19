"use client";

/**
 * «من يعمل على هذه الاستشارة» — owner v9 (16 Dec 2026), rule ح٦: no colleague
 * opens a consultation until its lawyer shares it. This panel is that explicit
 * share: it lists who works on the consultation and lets its lawyer (or who
 * filed it) add or remove a colleague of the same firm.
 *
 * Owner v10 (19 Dec 2026, R30 Q14): the firm account and the managing partner
 * read every consultation of the firm without being added; the panel says so.
 * They change nothing on it and cannot share it.
 *
 * It rides on the case team of the same request (/api/v1/cases/[id]/team); the
 * database decides who may add and what each one reads (20270121_31).
 */

import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, Plus, Spinner, UsersThree, X } from "@phosphor-icons/react";
import { addCaseTeamMember, getCaseTeam, removeCaseTeamMember, type CaseTeamDto } from "@/lib/services/caseTeamService";

const VIA_AR = { lead: "محامي الاستشارة", filer: "من سجّل الاستشارة", member: "شوركت معه" } as const;

export default function ConsultationSharePanel({ requestId, isDark, card }: { requestId: string; isDark: boolean; card: string }) {
  const [team, setTeam] = useState<CaseTeamDto | null | undefined>(undefined);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    void getCaseTeam(requestId).then(setTeam);
  }, [requestId]);
  useEffect(() => { load(); }, [load]);

  const muted = isDark ? "text-zinc-500" : "text-slate-500";
  const strong = isDark ? "text-zinc-200" : "text-slate-700";

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      if (key === "add") setPick("");
      load();
    } catch (e) {
      console.error("[ConsultationSharePanel] change failed:", e);
      setError("تعذّر حفظ التغيير على المشاركة. حاول مرة أخرى.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={`${card} p-4`}>
      <div className="flex items-center gap-2 mb-1">
        <UsersThree size={15} weight="duotone" className="text-royal" />
        <p className={`text-[12px] font-bold ${strong}`}>من يعمل على هذه الاستشارة</p>
      </div>
      <p className={`text-[10px] leading-relaxed mb-3 ${muted}`}>
        يطّلع حساب المكتب والشريك المدير على استشارات المكتب للإشراف دون تعديل. ولا يفتحها زميل آخر إلا إذا أُضيف هنا أو أُسندت إليه مهمة عليها.
      </p>

      {team === undefined && (
        <div className={`flex items-center gap-2 text-[11px] ${muted}`}><Spinner size={13} className="animate-spin" /> جارٍ التحميل…</div>
      )}
      {team === null && (
        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-red-500 font-semibold">تعذّرت قراءة قائمة المشاركة.</span>
          <button type="button" onClick={load} className="flex items-center gap-1 font-bold text-royal hover:underline">
            <ArrowClockwise size={12} /> إعادة المحاولة
          </button>
        </div>
      )}
      {team && (
        <>
          <ul className="space-y-1.5">
            {team.team.map((p) => (
              <li key={p.userId} className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${isDark ? "bg-white/[0.03]" : "bg-slate-50"}`}>
                <div className="min-w-0">
                  <p className={`text-[12px] font-semibold truncate ${p.name ? strong : muted}`}>{p.name ?? "عضو بلا اسم معروض"}{p.isMe ? " (أنت)" : ""}</p>
                  <p className={`text-[10px] ${muted}`}>{VIA_AR[p.via]}{p.roleLabel ? ` · ${p.roleLabel}` : ""}</p>
                </div>
                {p.removable && (
                  <button
                    type="button"
                    onClick={() => void run(p.userId, () => removeCaseTeamMember(requestId, p.userId))}
                    disabled={busy !== null}
                    aria-label={`إيقاف المشاركة مع ${p.name ?? "العضو"}`}
                    className={`flex-shrink-0 p-1 rounded-md disabled:opacity-50 disabled:cursor-not-allowed ${isDark ? "text-zinc-500 hover:text-red-400" : "text-slate-400 hover:text-red-500"}`}
                  >
                    {busy === p.userId ? <Spinner size={12} className="animate-spin" /> : <X size={12} weight="bold" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {team.canManage && team.candidates.length > 0 && (
            <div className="mt-3 flex items-center gap-2">
              <select
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                disabled={busy !== null}
                aria-label="زميل من المكتب"
                className={`flex-1 min-w-0 rounded-lg border px-2 py-1.5 text-[11px] outline-none ${isDark ? "border-white/[0.08] bg-zinc-800 text-zinc-200" : "border-slate-200 bg-white text-slate-700"}`}
              >
                <option value="">اختر زميلاً من المكتب…</option>
                {team.candidates.map((c) => (
                  <option key={c.userId} value={c.userId}>{(c.name ?? "عضو بلا اسم معروض") + (c.roleLabel ? ` — ${c.roleLabel}` : "")}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void run("add", () => addCaseTeamMember(requestId, pick))}
                disabled={!pick || busy !== null}
                title={!pick ? "اختر زميلاً أولاً" : undefined}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#0B3D2E] text-[#C8A762] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {busy === "add" ? <Spinner size={12} className="animate-spin" /> : <Plus size={12} weight="bold" />}
                مشاركة
              </button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-2 text-[11px] font-semibold text-red-500">{error}</p>}
    </div>
  );
}
