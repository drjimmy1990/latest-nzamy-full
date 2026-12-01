import Link from "next/link";
import { buildMetadata } from "@/lib/seo";
import { readLibraryTrialCampaign } from "@/lib/campaigns/libraryTrialCampaignServer";
import { LAWS_OFFER_PATH } from "@/lib/campaigns/libraryTrialOffer";
import { lawsOfferSaving } from "@/lib/campaigns/lawsOfferV4";
import { LAWS_OFFER_TERMS_TITLE, lawsOfferTermsItems } from "@/lib/campaigns/lawsOfferTerms";
import { riyadhDateAr } from "@/lib/founder/founderWindow";

/**
 * /laws-offer-terms — the terms of the LAWYER30 library offer (batch l21,
 * owner package v4.5 «07_استقاء…» §1 item ٥), on the shape of /founder-terms.
 * The words are lawsOfferTerms.ts; the campaign's dates are the campaign
 * row's (readLibraryTrialCampaign), read per request — `force-dynamic`, no
 * ISR, no URL params. Like /laws-offer it is noindex and not in the sitemap
 * (the offer is an ad landing page); it is public, and stays readable after
 * the campaign ends, for lawyers who activated it.
 */

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  titleAr: LAWS_OFFER_TERMS_TITLE,
  titleEn: "Legal Library offer for lawyers — terms",
  descriptionAr: "شروط عرض المكتبة القانونية للمحامين المرخّصين: الأهلية، ومدة الحملة ومدة الاستحقاق، والمذكرة القانونية المجانية.",
  path: "/laws-offer-terms",
  noIndex: true,
});

const SAVING = lawsOfferSaving();
const linkClass = "font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]";

export default async function LawsOfferTermsPage() {
  const campaign = await readLibraryTrialCampaign(new Date());
  const startsOnAr = campaign ? riyadhDateAr(Date.parse(campaign.startsAt)) : null;
  const endsOnAr = campaign ? riyadhDateAr(Date.parse(campaign.endsAt)) : null;
  const items = lawsOfferTermsItems({ startsOnAr, endsOnAr, saving: SAVING });

  return (
    <div dir="rtl" className="min-h-[70vh] bg-[#F2F5F1] py-14 text-[#14261F] dark:bg-[#0c0f12] dark:text-zinc-200">
      <article className="mx-auto max-w-3xl px-4 sm:px-6">
        <p className="mb-4 text-sm">
          <Link href={LAWS_OFFER_PATH} className={linkClass}>
            عرض المكتبة القانونية للمحامين
          </Link>
        </p>
        <h1 className="mb-8 font-brand text-3xl font-extrabold text-[#0B3D2E] dark:text-[#E6CD8E]">{LAWS_OFFER_TERMS_TITLE}</h1>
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
