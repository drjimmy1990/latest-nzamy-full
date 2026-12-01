"use client";

/**
 * «لائحة عامة» and «آليات مرتبطة» on the law page (library delivery 30-Nov
 * §2.3; library plan «خطة ربط اللوائح» §4 step 8).
 *
 * «لائحة عامة»: the items of an instrument merged into this file that name no
 * article of the law — shown after the law's articles (and in the
 * «التشريعات الفرعية» tab), grouped by instrument, with «صدرت بتفويض …» when
 * the file states the empowering article. Mechanisms («آلية …») sit under
 * «آليات مرتبطة» instead.
 * «آليات مرتبطة» of another law: a mechanism merged into another file that
 * names this law too (LAW-00-1095) — a link to it, never its text.
 *
 * Renders NOTHING unless the law route sent the data, which it sends only
 * after the full library reload (`--regulation-sections`); until then every
 * law page is exactly as before. A locked viewer sees names and counts and
 * the upgrade button, never an item's text (the route sends none).
 */

import Link from "next/link";
import { Lock } from "@phosphor-icons/react";
import { MD } from "./_components";
import type { LawSystem } from "../data";

type General = NonNullable<LawSystem["generalRegulations"]>;
type Group = General["groups"][number];

/** The library council's tag for a merged executive regulation shown as a parallel document (plan §4 step 8). */
export const GENERAL_REGULATION_TAG = "لائحة تنفيذية مدمجة في المطبوع الأصلي — معروضة كوثيقة موازية للنظام";

/** True when the law page has anything for this block. */
export function hasGeneralRegulationsBlock(law: Pick<LawSystem, "generalRegulations" | "relatedMechanisms"> | null | undefined): boolean {
  return (law?.generalRegulations?.groups?.length ?? 0) > 0 || (law?.relatedMechanisms?.length ?? 0) > 0;
}

export function GeneralRegulationsSection({
  general,
  related,
  onLocked,
  isDark,
  isRTL = true,
  fontClass,
}: {
  general: LawSystem["generalRegulations"];
  related: LawSystem["relatedMechanisms"];
  onLocked: () => void;
  isDark: boolean;
  isRTL?: boolean;
  fontClass: string;
}) {
  const groups = general?.groups ?? [];
  const regulations = groups.filter((g) => !g.isMechanism);
  const mechanisms = groups.filter((g) => g.isMechanism);
  const links = related ?? [];
  if (regulations.length === 0 && mechanisms.length === 0 && links.length === 0) return null;

  const heading = `px-1 text-[13px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`;
  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const cardCls = `rounded-xl border p-4 ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"}`;

  const renderGroup = (g: Group, tag: boolean) => (
    <div key={g.ref} className="space-y-3" data-general-regulation={g.ref}>
      <h4 className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-1 text-[12.5px] font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>
        {g.label}
        <span className={`text-[10.5px] font-normal ${muted}`}>({g.count})</span>
      </h4>
      {g.enablingArticle && (
        <p className={`px-1 text-[11.5px] ${muted}`}>{`صدرت بتفويض ${g.enablingArticle}`}</p>
      )}
      {tag && <p className={`px-1 text-[11px] ${muted}`}>{GENERAL_REGULATION_TAG}</p>}
      {general?.locked ? (
        <div className={`${cardCls} text-center space-y-2.5`}>
          <p className={`text-[12px] font-bold leading-relaxed ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
            {isRTL ? `${g.count} من مواد هذه الوثيقة للمشتركين` : `${g.count} item(s) of this document are for subscribers`}
          </p>
          <button
            type="button"
            onClick={onLocked}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B3D2E] text-white text-[11px] font-bold shadow"
          >
            <Lock size={11} /> {isRTL ? "اشترك للوصول" : "Subscribe to access"}
          </button>
        </div>
      ) : (
        g.articles.map((a, i) => (
          <div key={`${g.ref}-${a.regNum ?? i}-${i}`} className={cardCls}>
            {a.regNum && (
              <p className={`mb-2 text-[11px] font-bold ${muted}`}>{isRTL ? `المادة ${a.regNum}` : `Article ${a.regNum}`}</p>
            )}
            <MD text={a.text} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
          </div>
        ))
      )}
    </div>
  );

  return (
    <section id="general-regulations" className="space-y-5 pt-2" data-testid="law-general-regulations">
      {regulations.length > 0 && (
        <div className="space-y-4">
          <h3 className={heading}>{isRTL ? "لائحة عامة" : "General regulation"}</h3>
          {regulations.map((g) => renderGroup(g, true))}
        </div>
      )}
      {(mechanisms.length > 0 || links.length > 0) && (
        <div className="space-y-4">
          <h3 className={heading}>{isRTL ? "آليات مرتبطة" : "Related mechanisms"}</h3>
          {mechanisms.map((g) => renderGroup(g, false))}
          {links.length > 0 && (
            <ul className={`${cardCls} space-y-2`}>
              {links.map((m) => (
                <li key={`${m.hostSlug}|${m.label}`} className="text-[12.5px] leading-relaxed">
                  <Link
                    href={`/laws/${encodeURIComponent(m.hostSlug)}#general-regulations`}
                    className={`font-bold underline-offset-2 hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
                  >
                    {m.label}
                  </Link>
                  <span className={`ms-1 text-[11px] ${muted}`}>{isRTL ? `— مدمجة في ${m.hostTitle}` : `— merged in ${m.hostTitle}`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
