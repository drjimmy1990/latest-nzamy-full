"use client";

import Link from "next/link";
import { BookOpen, Info } from "@phosphor-icons/react";
import { useLaunchPrices } from "@/hooks/useLaunchPrices";
import { consultantLibraryPasses, consultantLibraryRegisterHref, type ConsultantLibraryView } from "@/lib/pricing/consultantLibraryCard";
import { VatNoticeText } from "./VatNoticeText";

/**
 * The independent legal consultant's library passes on «مقدمو الخدمات» (owner
 * v10, 19 Dec 2026, live note 3): the price book's passes and prices, and one
 * sentence on who may buy them, as checkout decides. Who sees the card, and
 * whether it carries sign-up links (a guest) or only the prices (an admin), is
 * consultantLibraryView's decision; this draws it.
 */
export function ConsultantLibraryCard({ isAr, view }: { isAr: boolean; view: ConsultantLibraryView }) {
  return view === "hidden" ? null : <Passes isAr={isAr} signUp={view === "guest"} />;
}

/** Mounted only when the card is shown, so the other tabs do not read the launch prices twice. */
function Passes({ isAr, signUp }: { isAr: boolean; signUp: boolean }) {
  const launch = useLaunchPrices();
  const passes = consultantLibraryPasses(launch, isAr ? "ar" : "en");
  if (passes.length === 0) return null;
  const sar = isAr ? "ر.س" : "SAR";

  return (
    <section dir={isAr ? "rtl" : "ltr"} aria-labelledby="consultant-library-title" className="mx-auto max-w-3xl px-4 pb-10">
      <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-dark-card md:p-8">
        <h2 id="consultant-library-title" className="flex items-center gap-2 text-xl font-extrabold text-[#0B3D2E] dark:text-white">
          <BookOpen size={22} weight="fill" className="shrink-0 text-[#C8A762]" aria-hidden />
          {isAr ? "المكتبة القانونية للمستشار القانوني المستقل" : "The legal library for the independent legal consultant"}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
          {isAr
            ? "الأنظمة واللوائح والمبادئ القضائية لحساب مستخدم واحد، بالأسعار نفسها المعروضة للمحامي، ودفعة واحدة عن كل مدة."
            : "Laws, regulations and judicial principles for one user, at the same prices as a lawyer's, one payment per term."}
        </p>

        <ul className="my-5 grid gap-3 sm:grid-cols-2">
          {passes.map((pass) => (
            <li key={pass.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl border border-zinc-200 px-4 py-3 dark:border-white/10">
              <div className="min-w-0">
                <p className="text-xs font-bold text-zinc-600 dark:text-zinc-400">{pass.label}</p>
                <p className="font-brand text-xl font-extrabold tabular-nums text-[#0B3D2E] dark:text-[#C8A762]">
                  {pass.original && <s className="me-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">{pass.original}</s>}
                  {pass.price} <small className="text-xs font-medium text-zinc-600 dark:text-zinc-400">{sar}</small>
                </p>
              </div>
              {signUp && (
                <Link
                  href={consultantLibraryRegisterHref(pass.id)}
                  aria-label={isAr ? `سجّل واشترك في المكتبة: ${pass.label}` : `Sign up for the library: ${pass.label}`}
                  className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl bg-[#0B3D2E] px-4 py-2 text-sm font-bold text-white transition hover:brightness-110 dark:bg-[#C8A762] dark:text-[#0B3D2E]"
                >
                  {isAr ? "سجّل واشترك" : "Sign up"}
                </Link>
              )}
            </li>
          ))}
        </ul>

        <VatNoticeText lang={isAr ? "ar" : "en"} className="block text-xs text-zinc-600 dark:text-zinc-300" />
        <p role="note" className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-xs font-semibold leading-relaxed text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
          <Info size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {isAr
            ? "يشتريها هنا المستشار القانوني المستقل (م/١٨) بحساب مستشار. ولا تُباع لحسابات الموثّق والمحكّم والمراجع الحكومي."
            : "On this tab they are for the independent legal consultant (Art. 18), with a consultant account. They are not sold to notary, arbitrator or government agent accounts."}
        </p>
      </div>
    </section>
  );
}
