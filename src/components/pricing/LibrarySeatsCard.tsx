"use client";

import Link from "next/link";
import { BookOpen, CheckCircle, Info } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import type { AudienceTab } from "@/constants/pricing/pricing.types";
import { signInHrefForNext } from "@/lib/auth/signupNext";
import { LIBRARY_SEATS_ANCHOR } from "@/lib/pricing/plansStep";
import { LIBRARY_SEAT_ENTITY_NOTICE_AR, LIBRARY_SEAT_RULES_AR } from "@/lib/pricing/librarySeats";
import { librarySeatNoticeShown, librarySeatPriceBlock, librarySeatsPageForAudience } from "./pricingSections";
import { NOT_YET_AVAILABLE_AR, type SeatSaleState } from "./memberPlans";
import { VatNoticeText } from "./VatNoticeText";

/**
 * The named library-seat card of /pricing (release 30, track F; owner v9,
 * 16 Dec 2026 — OWN16-28, OWN16-15, OWN16-08): the yearly ladder per seat
 * (owner v10, 19 Dec 2026: on the firms tab also, or only, the 1,990 of a
 * firm on a running bundle — librarySeatPriceBlock), the published rules, the page's VAT sentence (VatNoticeText: the server's
 * VAT answer) and, for a company, a government body or an
 * association, the notice that the library is for a lawyer or a legal
 * department. Every word and number is librarySeats.ts's (track B); no total
 * is computed here — the seat page prices the order on the server. The
 * button opens the account's own «مقاعد المكتبة» page (sign-in first for a
 * guest). Review L3 (18 Dec 2026): when the seats' API answers that seats
 * cannot be bought yet (the same 503 checkout answers before 20270119_60
 * runs) the card says «غير متاح بعد» and has no button; when this manager's
 * account is not the one that buys (B's canBuy) it says who buys.
 */
export function LibrarySeatsCard({ audience, isAr, sale = "unknown", bundleFirm = false }: { audience: AudienceTab; isAr: boolean; sale?: SeatSaleState; bundleFirm?: boolean }) {
  const { isLoggedIn, loading } = useUser();
  const page = librarySeatsPageForAudience(audience);
  if (!page) return null;
  const href = !loading && isLoggedIn ? page : signInHrefForNext(page);
  const prices = librarySeatPriceBlock(audience, bundleFirm, isAr);

  return (
    <section id={LIBRARY_SEATS_ANCHOR} dir={isAr ? "rtl" : "ltr"} className="mx-auto max-w-3xl scroll-mt-24 px-4 pt-10">
      <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-dark-card md:p-8">
        <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#0B3D2E] dark:text-white">
          <BookOpen size={22} weight="fill" className="shrink-0 text-[#C8A762]" aria-hidden />
          {isAr ? "مقاعد المكتبة القانونية بالاسم" : "Named legal library seats"}
        </h2>
        <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-300">
          {isAr
            ? "يُشترى المقعد بالسنة، ويفتح المكتبة لصاحبه وحده بعد ربطه به. لا يُباع اشتراك مكتبة مفتوح لكل المستخدمين."
            : "A seat is bought by the year and opens the library to its named holder only. The library is never sold open to every user."}
        </p>

        <ul className="my-5 space-y-2 border-y border-zinc-200 py-4 dark:border-zinc-700">
          {prices.bundleLine && (
            <li className="text-sm font-bold tabular-nums leading-relaxed text-[#0B3D2E] dark:text-[#C8A762]">{prices.bundleLine}</li>
          )}
          {prices.ladderTitle && <li className="pt-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{prices.ladderTitle}</li>}
          {prices.ladder.map((line) => (
            <li key={line} className="text-sm font-bold tabular-nums text-[#0B3D2E] dark:text-[#C8A762]">{line}</li>
          ))}
          <li><VatNoticeText lang={isAr ? "ar" : "en"} className="text-xs text-zinc-600 dark:text-zinc-300" /></li>
        </ul>

        {isAr && (
          <ul className="space-y-2.5">
            {LIBRARY_SEAT_RULES_AR.map((rule) => (
              <li key={rule} className="flex items-start gap-2 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-[#0B3D2E] dark:text-[#C8A762]" aria-hidden />
                <span>{rule}</span>
              </li>
            ))}
          </ul>
        )}

        {isAr && librarySeatNoticeShown(audience) && (
          <p role="note" className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-xs font-semibold leading-relaxed text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
            <Info size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
            {LIBRARY_SEAT_ENTITY_NOTICE_AR}
          </p>
        )}

        {sale === "unavailable" ? (
          <p role="status" className="mt-6 rounded-xl bg-slate-100 px-5 py-3 text-center text-sm font-bold text-slate-600 dark:bg-white/5 dark:text-gray-300">
            {isAr ? `${NOT_YET_AVAILABLE_AR}: شراء مقاعد المكتبة بالاسم يُفتح قريباً.` : "Not available yet: buying named library seats opens soon."}
          </p>
        ) : (
          <>
            {sale === "owner-only" && (
              <p className="mt-6 text-center text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                {isAr ? "تدير المقاعد من حسابك، ويشتري المقاعد الإضافية حساب الجهة وحده." : "You manage the seats; only the entity's own account buys more."}
              </p>
            )}
            <Link
              href={href}
              className={`${sale === "owner-only" ? "mt-2" : "mt-6"} inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-3 text-sm font-bold text-white transition hover:brightness-110 dark:bg-[#C8A762] dark:text-[#0B3D2E]`}
            >
              {isAr ? "مقاعد المكتبة في حسابك" : "Library seats in your account"}
            </Link>
          </>
        )}
        <Link href="/contact" className="mt-2.5 block text-center text-xs font-semibold text-[#0B3D2E] underline underline-offset-4 dark:text-[#C8A762]">
          {isAr ? "أكثر من ١٥ مقعداً: تواصل مع المبيعات" : "More than 15 seats: contact sales"}
        </Link>
      </div>
    </section>
  );
}
