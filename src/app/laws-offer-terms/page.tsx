import { cache } from "react";
import Link from "next/link";
import { buildMetadata } from "@/lib/seo";
import { readLibraryTrialCampaign } from "@/lib/campaigns/libraryTrialCampaignServer";
import { LAWS_OFFER_PATH } from "@/lib/campaigns/libraryTrialOffer";
import { lawsOfferSaving } from "@/lib/campaigns/lawsOfferV4";
import { lawsOfferTermsItems, lawsOfferTermsTitle } from "@/lib/campaigns/lawsOfferTerms";
import { riyadhDateAr } from "@/lib/founder/founderWindow";
import { readLawsOfferStage, readLawsOfferVatPercent } from "@/lib/campaigns/lawsOfferServer";
import { isPaidStage, lastInstantMs } from "@/lib/campaigns/lawsOfferStage";
import { lawsOfferPaidCopy } from "@/lib/campaigns/lawsOfferStageCopy";

/**
 * /laws-offer-terms — the terms of the LAWYER30 library offer (batch l21,
 * owner package v4.5 «07_استقاء…» §1 item ٥), on the shape of /founder-terms.
 * The words are lawsOfferTerms.ts; the campaign's dates are the campaign
 * row's (readLibraryTrialCampaign), read per request — `force-dynamic`, no
 * ISR, no URL params. Like /laws-offer it is noindex and not in the sitemap
 * (the offer is an ad landing page); it is public, and stays readable after
 * the campaign ends, for lawyers who activated it.
 *
 * l28 (Track O): in the paid stages (150 / 300 SAR) the terms are the paid
 * offer's (lawsOfferTerms.ts with `paid`): the price and its stage, a payment
 * once, no coupon — read per request with the stage, so the page is never
 * cached (next.config.ts: «private, no-store»). Ends are exclusive: the day
 * named is that of ends_at − 1 ms.
 */

export const dynamic = "force-dynamic";

const SAVING = lawsOfferSaving();

/** One stage read per request, shared by the metadata and the page. */
const loadPaid = cache(async () => {
  const now = new Date();
  const info = await readLawsOfferStage(now);
  if (!isPaidStage(info.stage)) return null;
  return lawsOfferPaidCopy({
    stage: info.stage,
    vatPercent: await readLawsOfferVatPercent(),
    saving: SAVING,
    stageLastDayAr: riyadhDateAr(lastInstantMs(info.endsAt)),
  });
});

export async function generateMetadata() {
  const paid = await loadPaid();
  return buildMetadata({
    titleAr: lawsOfferTermsTitle(paid),
    titleEn: "Legal Library offer for lawyers — terms",
    descriptionAr: paid
      ? "شروط العرض الترحيبي للمحامين المرخّصين: الأهلية، والسعر والمدة، والمذكرة القانونية المشمولة."
      : "شروط عرض المكتبة القانونية للمحامين المرخّصين: الأهلية، ومدة الحملة ومدة الاستحقاق، والمذكرة القانونية المجانية.",
    path: "/laws-offer-terms",
    noIndex: true,
  });
}
const linkClass = "font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]";

export default async function LawsOfferTermsPage() {
  const paid = await loadPaid();
  // the paid stages name no campaign window (the LAWYER30 row has ended)
  const campaign = paid ? null : await readLibraryTrialCampaign(new Date());
  const startsOnAr = campaign ? riyadhDateAr(Date.parse(campaign.startsAt)) : null;
  const endsOnAr = campaign ? riyadhDateAr(lastInstantMs(campaign.endsAt)) : null;
  const items = lawsOfferTermsItems({ startsOnAr, endsOnAr, saving: SAVING, paid });

  return (
    <div dir="rtl" className="min-h-[70vh] bg-[#F2F5F1] py-14 text-[#14261F] dark:bg-[#0c0f12] dark:text-zinc-200">
      <article className="mx-auto max-w-3xl px-4 sm:px-6">
        <p className="mb-4 text-sm">
          <Link href={LAWS_OFFER_PATH} className={linkClass}>
            عرض المكتبة القانونية للمحامين
          </Link>
        </p>
        <h1 className="mb-8 font-brand text-3xl font-extrabold text-[#0B3D2E] dark:text-[#E6CD8E]">{lawsOfferTermsTitle(paid)}</h1>
        {items.map((item) => (
          <section key={item.id} id={item.id} className="mb-6 scroll-mt-24">
            <h2 className="mb-2 font-brand text-lg font-bold text-[#0B3D2E] dark:text-[#E6CD8E]">{item.title}</h2>
            {item.paragraphs.map((p) => (
              <p key={p} className="mb-2 leading-loose">
                {p}
              </p>
            ))}
          </section>
        ))}
        <p className="mt-8 text-sm">
          تُقرأ هذه الشروط مع{" "}
          <Link href="/terms" className={linkClass}>
            الشروط والأحكام العامة
          </Link>{" "}
          و
          <Link href="/privacy" className={linkClass}>
            سياسة الخصوصية
          </Link>
          .
        </p>
      </article>
    </div>
  );
}
