"use client";

import { LIBRARY_READ_MIN_POINTS } from "@/lib/library/pointsGate";
import { toArabicDigits } from "@/lib/services/arabicCount";

/**
 * «بوابة النقاط للمكتبة» on the admin settings page. Batch l9 built it as an
 * editable minimum (library_min_points_to_browse). L20-02 (owner ٢٤٥, 28 Nov
 * 2026) removed the gate everywhere: the server applies
 * LIBRARY_READ_MIN_POINTS (0) whatever the setting says, so the card no
 * longer offers a field that would change nothing — it states the rule.
 */
export function LibraryPointsGateSettings({ isDark }: { isDark: boolean }) {
  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  return (
    <div dir="rtl">
      <h3 className={`text-sm font-bold mb-1 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>بوابة النقاط للمكتبة</h3>
      <p className={`text-xs ${muted}`}>
        أُلغي شرط الرصيد لقراءة المكتبة بقرار المالك (٢٤٥): يقرأ المشترك نصوص المكتبة والإحالات ويبحث فيها طوال مدة اشتراكه
        ولو كان رصيد نقاطه {toArabicDigits(String(LIBRARY_READ_MIN_POINTS))}. النقاط لمساعد المكتبة الذكي وحده، ويتوقف المساعد إذا قلّ الرصيد عن كلفة السؤال.
      </p>
    </div>
  );
}
