"use client";

import { FolderSimple, TextT, NotePencil } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { OfficialMetaLockedRow } from "../../components/OfficialMetaLockedRow";
import { orderMetaShown } from "../../orderMetaLabels";
import { type DemoOrder } from "../../demo-data-access";
import { orderTypeStyle, orderTypeLabelEn } from "../../components/ListItems";
import { ResearchWorkspace } from "@/components/ResearchWorkspace";
import { decreeCategoryLabel } from "@/lib/library/decreeDisplay";
import { decreeOfficialSource, type DecreeSideField } from "../../decreeSideFields";

interface SidebarPanelProps {
  isDark: boolean;
  isRTL: boolean;
  order: DemoOrder;
  issuerLabel: string;
  fontSize: "normal" | "large" | "xlarge";
  setFontSize: (size: "normal" | "large" | "xlarge") => void;
  noteText: string;
  setNoteText: (text: string) => void;
  noteSaved: boolean;
  handleSaveNote: () => void;
  handleClearNote: () => void;
  setShowFolderModal: (show: boolean) => void;
  /**
   * Owner 1–2 Dec, item ٩: the identity card's fields this card lacked
   * (decreeSideFields: تاريخ النشر، تاريخ النفاذ، عدد المواد، حالة السريان،
   * أداة آخر تحديث). A subscriber's only: the preamble they come from is.
   */
  extraFields?: readonly DecreeSideField[];
}

/**
 * «تفاصيل المستند»'s rows — the side card's, and the phone's folded copy of
 * them (page.tsx), so the two never disagree.
 */
export function DecreeMetaRows({
  isDark,
  isRTL,
  order,
  issuerLabel,
  extraFields = [],
}: {
  isDark: boolean;
  isRTL: boolean;
  order: DemoOrder;
  issuerLabel: string;
  extraFields?: readonly DecreeSideField[];
}) {
  const router = useRouter();
  const categoryLabel = decreeCategoryLabel(order.cat, isRTL);
  const officialSource = decreeOfficialSource(order.official_url);
  return (
    <>
      <div className="flex justify-between">
        <span className={isDark ? "text-gray-500" : "text-gray-400"}>{isRTL ? "نوع المستند:" : "Doc Type:"}</span>
        <span className={`font-bold ${isDark ? "text-white" : "text-gray-900"}`}>
          {/* Shared map — the old ternary called every unknown type a تعميم. */}
          {isRTL ? orderTypeStyle(order.type).label : orderTypeLabelEn(order.type)}
        </span>
      </div>
      <div className="flex justify-between">
        <span className={isDark ? "text-gray-500" : "text-gray-400"}>{isRTL ? "الجهة المصدرة:" : "Issuer:"}</span>
        <span className={`font-bold ${isDark ? "text-white" : "text-gray-900"}`}>{issuerLabel}</span>
      </div>
      {/* Owner ٤٢٤ / ٣٨٠: the number, date and official link are a
          subscriber's — a visitor gets one «للمشتركين» row instead. */}
      {order.officialMetaLocked ? (
        <OfficialMetaLockedRow isDark={isDark} onUnlock={() => router.push("/laws/subscribe")} textSize="text-[11px]" />
      ) : (
        <>
          {orderMetaShown(order.ref) && (
            <div className="flex justify-between">
              <span className={isDark ? "text-gray-500" : "text-gray-400"}>{isRTL ? "رقم المرجع:" : "Ref No:"}</span>
              <span className="font-mono font-bold text-amber-500">{order.ref}</span>
            </div>
          )}
          {orderMetaShown(order.date) && (
            <div className="flex justify-between">
              <span className={isDark ? "text-gray-500" : "text-gray-400"}>{isRTL ? "تاريخ الإصدار:" : "Date:"}</span>
              <span className={`font-bold ${isDark ? "text-white" : "text-gray-900"}`}>{order.date}</span>
            </div>
          )}
        </>
      )}
      {/* Owner item ٩: the identity card's own fields, once, here — no table in the preamble. */}
      {extraFields.map((f) => (
        <div key={f.id} data-decree-side-field={f.id} className="flex justify-between gap-3">
          <span className={`shrink-0 ${isDark ? "text-gray-500" : "text-gray-400"}`}>{isRTL ? `${f.label}:` : `${f.labelEn}:`}</span>
          <span className={`font-bold text-end ${isDark ? "text-gray-300" : "text-gray-700"}`}>{f.value}</span>
        </div>
      ))}
      {/* File 03 New 5 (lib07): the section's name, never the bare code («30»); unknown → no row. */}
      {categoryLabel && (
        <div className="flex justify-between gap-3">
          <span className={isDark ? "text-gray-500" : "text-gray-400"}>{isRTL ? "تصنيف الملف:" : "Category:"}</span>
          <span className={`font-bold text-end ${isDark ? "text-gray-300" : "text-gray-700"}`}>{categoryLabel}</span>
        </div>
      )}
      {/* l26 (owner ١٠): a link only for an http(s) URL; an issuer's name
          in official_url («المركز الوطني للوثائق والمحفوظات») is its text. */}
      {officialSource && (
        <div className="flex justify-between items-center gap-3 border-t border-black/5 dark:border-white/5 pt-2.5 mt-1">
          <span className={`shrink-0 ${isDark ? "text-gray-500" : "text-gray-400"}`}>
            {officialSource.kind === "link" ? (isRTL ? "الرابط الرسمي:" : "Official Link:") : (isRTL ? "المصدر الرسمي:" : "Official Source:")}
          </span>
          {officialSource.kind === "link" ? (
            <a
              href={officialSource.href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-[#C8A762] hover:underline flex items-center gap-1"
            >
              <span>{isRTL ? "عرض المصدر" : "View Source"}</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"/></svg>
            </a>
          ) : (
            <span className={`font-bold text-end break-words min-w-0 ${isDark ? "text-gray-300" : "text-gray-700"}`}>{officialSource.text}</span>
          )}
        </div>
      )}
    </>
  );
}

export default function SidebarPanel({
  isDark,
  isRTL,
  order,
  issuerLabel,
  fontSize,
  setFontSize,
  noteText,
  setNoteText,
  noteSaved,
  handleSaveNote,
  handleClearNote,
  setShowFolderModal,
  extraFields = [],
}: SidebarPanelProps) {
  return (
    <div className="relative z-50 space-y-3">
      {/* Metadata Card */}
      <div className={`p-5 rounded-[2rem] border ${isDark ? "bg-[#161b22]/40 border-white/[0.06]" : "bg-white border-gray-200 shadow-sm"}`}>
        <h3 className={`text-xs font-black uppercase tracking-wider mb-4 pb-2 border-b ${isDark ? "border-white/5 text-zinc-400" : "border-slate-100 text-gray-600"}`}>
          {isRTL ? "تفاصيل المستند" : "Document Meta"}
        </h3>
        <div className="space-y-3.5 text-xs">
          <DecreeMetaRows isDark={isDark} isRTL={isRTL} order={order} issuerLabel={issuerLabel} extraFields={extraFields} />

          {/* Smart Folders Button */}
          <button
            onClick={() => setShowFolderModal(true)}
            className={`w-full mt-4 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold transition-all border ${
              isDark
                ? "bg-white/5 border-white/10 text-white hover:bg-white/10"
                : "bg-[#0B3D2E]/5 border-[#0B3D2E]/10 text-[#0B3D2E] hover:bg-[#0B3D2E]/10"
            }`}
          >
            <FolderSimple size={15} weight="bold" />
            {isRTL ? "حفظ في المجلدات" : "Save to Folders"}
          </button>
        </div>
      </div>

      {/* Research Workspace */}
    </div>
  );
}
