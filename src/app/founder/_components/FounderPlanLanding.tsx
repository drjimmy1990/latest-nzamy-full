import type { ReactNode } from "react";
import Link from "next/link";
import type { FounderPlanCampaignId } from "@/lib/membership/founderCampaigns";
import { FOUNDER_PLAN_CARDS } from "@/lib/pricing/founderPlanCards";
import { FounderPlanJoin, FounderPlanPriceRows } from "./FounderPlanJoin";

/**
 * The landing page shared by /founder/client and /founder/business (release
 * 30; owner v9, 16 Dec 2026, file 10 §2–4), in the look of /founder: its own
 * small header and footer, the dark hero, the white price card, then what the
 * year gives (for the company also what works today, what the workshop
 * delivers and what is coming), how the status continues and the questions.
 * Every word about the offer and every price comes from FOUNDER_PLAN_CARDS; the
 * seats, the last day and the button from the server (FounderPlanJoin). Nothing time-dependent
 * renders on the server. No video and no printed material: the owner has not
 * approved any yet (file 10 §4).
 */
const wrap = "mx-auto max-w-[1180px] px-4 sm:px-6";
const goldBtn =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-5 py-3 text-sm font-bold text-[#2A1F07] motion-safe:transition hover:brightness-105";
const h2Light = "font-brand text-[26px] font-extrabold leading-snug text-[#0B3D2E] dark:text-[#E6CD8E] md:text-[34px]";
const lightBase = "bg-[#F2F5F1] text-[#14261F] dark:bg-[#0c0f12] dark:text-zinc-200";
const frame = "rounded-[20px] border border-[#D9E1DB] bg-white dark:border-white/10 dark:bg-[#161b22]";
const footLink = "hover:text-[#E6CD8E]";
const JOIN_ID = "join";

/** One line of the benefits list. */
export const BENEFIT_LINE = `${frame} p-5 text-[15.5px] leading-relaxed text-[#14261F] dark:text-zinc-200`;

export function FounderPlanLanding({
  id,
  extraBenefits = null,
  messages = [],
  faq,
}: {
  id: FounderPlanCampaignId;
  /** <li> lines after the card's own benefits. */
  extraBenefits?: ReactNode;
  messages?: ReadonlyArray<{ title: string; text: string }>;
  faq: ReadonlyArray<{ q: string; a: string }>;
}) {
  const card = FOUNDER_PLAN_CARDS[id];
  return (
    <div dir="rtl" className="font-body text-[17px] leading-[1.85]">
      <header className="sticky top-0 z-30 bg-[#06201A]/95 text-white backdrop-blur">
        <div className={`${wrap} flex h-16 items-center justify-between gap-4`}>
          <Link href="/" className="font-brand text-[22px] font-extrabold">
            نظامي<b className="text-[#C8A762]"> · </b>
            <span className="hidden text-base font-medium sm:inline">{card.badgeAr}</span>
          </Link>
          <a href={`#${JOIN_ID}`} className={`${goldBtn} whitespace-nowrap`}>السعر والتفاصيل</a>
        </div>
      </header>

      <section
        aria-labelledby="founder-plan-h1"
        className="bg-[#06201A] bg-[radial-gradient(1200px_600px_at_85%_-10%,#146047_0%,transparent_60%)] pb-14 pt-14 text-white md:pt-[72px]"
      >
        <div className={`${wrap} grid items-center gap-10 lg:grid-cols-[1.05fr_1fr]`}>
          <div>
            <p className="mb-5 inline-block rounded-2xl border border-[#E6CD8E]/60 bg-[#E6CD8E]/10 px-4 py-2 text-[15px] font-extrabold text-[#E6CD8E]">
              {card.badgeAr}
            </p>
            <h1 id="founder-plan-h1" className="font-brand text-[30px] font-extrabold leading-snug md:text-[44px]">{card.titleAr}</h1>
            <p className="mt-5 max-w-[34em] text-[#CFE0D7]">{card.leadAr}</p>
          </div>

          <div id={JOIN_ID} className="scroll-mt-20 rounded-[26px] bg-gradient-to-br from-[#E6CD8E] via-[#C8A762] to-[#8F7433] p-[3px]">
            <div className="rounded-[23px] bg-white p-6 text-[#14261F] dark:bg-[#161b22] dark:text-zinc-200 sm:p-7">
              <h2 className="font-brand text-[22px] font-extrabold text-[#0B3D2E] dark:text-[#E6CD8E]">سعر السنة الأولى</h2>
              <p className="mt-2 text-sm text-[#4B6158] dark:text-zinc-400">
                {card.referenceNameAr}: <s className="font-bold text-[#9A3B2E] dark:text-[#F3B4A8]">{card.referenceAr} ر.س قبل الضريبة</s>
              </p>
              <p className="font-brand text-[38px] font-extrabold leading-tight text-[#0B3D2E] dark:text-[#E6CD8E] sm:text-[44px]">
                {card.priceAr} <small className="text-base font-medium text-[#4B6158] dark:text-zinc-400">ر.س قبل الضريبة</small>
              </p>
              <table className="my-3.5 w-full border-collapse text-[15px]" aria-label="تفصيل السعر">
                <tbody>
                  <FounderPlanPriceRows id={id} />
                </tbody>
              </table>
              <p className="mb-4 text-sm leading-relaxed text-[#4B6158] dark:text-zinc-400">{card.buyerAr}. {card.termAr}.</p>
              <FounderPlanJoin id={id} />
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="founder-plan-benefits" className={`${lightBase} py-14 md:py-20`}>
        <div className={wrap}>
          <h2 id="founder-plan-benefits" className={h2Light}>ما تشمله السنة</h2>
          <ul className="mt-7 grid gap-3.5 md:grid-cols-2">
            {card.benefitsAr.map((line) => <li key={line} className={BENEFIT_LINE}>{line}</li>)}
            {extraBenefits}
          </ul>
          {card.scopeAr.length > 0 ? (
            <div className="mt-10 grid gap-4 lg:grid-cols-3">
              {card.scopeAr.map((part) => (
                <div key={part.titleAr} className={`${frame} p-5`}>
                  <h3 className="font-brand text-lg font-bold text-[#0B3D2E] dark:text-[#E6CD8E]">{part.titleAr}</h3>
                  <ul className="mt-3 list-disc space-y-2 ps-5 text-[15px] leading-relaxed text-[#4B6158] dark:text-zinc-300">
                    {part.linesAr.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
          {messages.length > 0 ? (
            <div className="mt-10 grid gap-4 md:grid-cols-2">
              {messages.map((m) => (
                <div key={m.title} className="rounded-[20px] bg-gradient-to-br from-[#0F5240] to-[#06201A] p-6 text-white">
                  <h3 className="mb-1.5 font-brand text-lg font-bold text-[#E6CD8E]">{m.title}</h3>
                  <p className="text-[15.5px] text-[#CFE0D7]">{m.text}</p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="founder-plan-continuity" className={`${lightBase} pb-14 md:pb-20`}>
        <div className={wrap}>
          <h2 id="founder-plan-continuity" className={h2Light}>استمرار الصفة والخصم</h2>
          <p className="mt-3.5 max-w-[46em] text-[#4B6158] dark:text-zinc-400">{card.continuityAr}</p>
          <h2 className={`${h2Light} mt-12`}>أسئلة قبل أن تشترك</h2>
          <div className="mt-6">
            {faq.map(({ q, a }) => (
              <details key={q} className={`mb-2.5 ${frame} px-[18px] py-1`}>
                <summary className="min-h-[44px] cursor-pointer py-3 font-bold">{q}</summary>
                <p className="pb-3.5 text-[#4B6158] dark:text-zinc-400">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-[#06201A] py-8 text-sm text-[#9FB8AC]">
        <nav aria-label="روابط" className={`${wrap} flex flex-wrap gap-x-6 gap-y-2`}>
          <Link href="/" className={footLink}>نظامي</Link>
          <Link href="/pricing" className={footLink}>الباقات والأسعار</Link>
          <Link href="/terms" className={footLink}>الشروط والأحكام</Link>
          <Link href="/privacy" className={footLink}>سياسة الخصوصية</Link>
          <Link href="/refund-policy" className={footLink}>سياسة الاسترداد</Link>
        </nav>
      </footer>
    </div>
  );
}
