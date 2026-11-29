// The visible part of /lawyers/in and /lawyers/in/<city> (owner decision ٢٦١,
// batch seo3). Server components: the heading, the fairness charter and the
// list are in the first HTML. Arabic only, like their heads. No entrance
// animation. Copy and rules: src/lib/lawyers/cityPages.ts.

import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import {
  CITY_HUB_DESCRIPTION_AR,
  CITY_HUB_TITLE_AR,
  CITY_PAGES_BASE,
  CONSULTATION_PATH,
  EMPTY_CITY_AR,
  FAIRNESS_CHARTER_AR,
  FAIRNESS_CHARTER_TITLE_AR,
  NAMELESS_LAWYER_AR,
  UNAVAILABLE_AR,
  arabicDigits,
  cityPageHeading,
  cityPagePath,
  lawyerProfilePath,
  type CityLawyer,
  type LawyerCity,
} from "@/lib/lawyers/cityPages";

const card = "rounded-2xl border p-6 bg-white border-gray-200 dark:bg-[#161b22] dark:border-[#2d3748]";
const muted = "text-gray-500 dark:text-gray-400";
const body = "text-gray-700 dark:text-gray-300";
const accent = "text-[#0B3D2E] dark:text-[#C8A762]";

function Shell({ crumbs, children }: { crumbs: Array<{ label: string; href?: string }>; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900 dark:bg-[#0c0f12] dark:text-white" dir="rtl">
      <Navbar />
      {/* pt-32 clears the fixed Navbar — the blog article's convention. */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 pt-32 pb-12">
        <nav aria-label="مسار الصفحة" className={`flex flex-wrap items-center gap-2 text-xs mb-6 ${muted}`}>
          {crumbs.map((c, i) => (
            <span key={c.label} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true">/</span>}
              {c.href ? <Link href={c.href} className="hover:underline underline-offset-4">{c.label}</Link> : <span>{c.label}</span>}
            </span>
          ))}
        </nav>
        {children}
      </main>
      <Footer />
    </div>
  );
}

function FairnessCharter() {
  return (
    <section className={`${card} mb-6`} aria-labelledby="fairness-charter">
      <h2 id="fairness-charter" className={`text-lg font-bold mb-3 ${accent}`}>{FAIRNESS_CHARTER_TITLE_AR}</h2>
      <ul className={`space-y-2 text-sm leading-relaxed ${body}`}>
        {FAIRNESS_CHARTER_AR.map((line) => (
          <li key={line} className="flex items-start gap-2"><span className="text-[#C8A762] mt-0.5" aria-hidden="true">•</span><span>{line}</span></li>
        ))}
      </ul>
    </section>
  );
}

function ConsultationLink({ label }: { label: string }) {
  return (
    <Link href={CONSULTATION_PATH} className={`inline-flex items-center gap-2 text-sm font-bold underline-offset-4 hover:underline ${accent}`}>
      {label} <span aria-hidden="true">←</span>
    </Link>
  );
}

function LawyerCard({ lawyer }: { lawyer: CityLawyer }) {
  return (
    <li className={card}>
      <Link href={lawyerProfilePath(lawyer)} className="group block">
        <span className={`block text-base font-bold group-hover:underline underline-offset-4 ${accent}`}>{lawyer.name ?? NAMELESS_LAWYER_AR}</span>
        {lawyer.specialties.length > 0 && (
          <span className={`block text-sm mt-2 ${body}`}>{lawyer.specialties.join("، ")}</span>
        )}
        {lawyer.yearsExperience > 0 && (
          <span className={`block text-xs mt-2 ${muted}`}>سنوات الخبرة: {arabicDigits(lawyer.yearsExperience)}</span>
        )}
        <span className={`block text-xs mt-3 ${muted}`}>الملف المهني</span>
      </Link>
    </li>
  );
}

/** /lawyers/in/<city>. `lawyers` null = the list could not be read. */
export function CityPageView({ city, lawyers }: { city: LawyerCity; lawyers: CityLawyer[] | null }) {
  return (
    <Shell crumbs={[{ label: "الرئيسية", href: "/" }, { label: CITY_HUB_TITLE_AR, href: CITY_PAGES_BASE }, { label: cityPageHeading(city) }]}>
      <header className="mb-6">
        <h1 className="text-2xl md:text-3xl font-black mb-2">{cityPageHeading(city)}</h1>
        <p className={`text-sm leading-relaxed ${body}`}>
          يظهر في هذه الصفحة المحامون الموثّقون الذين يمارسون في {city.label}، كلٌّ بملفه المهني على منصة نظامي.
        </p>
      </header>

      <FairnessCharter />

      {lawyers === null ? (
        <p className={`${card} text-sm ${body}`}>{UNAVAILABLE_AR}</p>
      ) : lawyers.length === 0 ? (
        <section className={card}>
          <p className={`text-sm leading-relaxed mb-4 ${body}`}>{EMPTY_CITY_AR(city)}</p>
          <ConsultationLink label="اطلب استشارة قانونية" />
        </section>
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 mb-6">
            {lawyers.map((l) => <LawyerCard key={l.id} lawyer={l} />)}
          </ul>
          <ConsultationLink label="أو اطلب استشارة قانونية من المنصة مباشرة" />
        </>
      )}
    </Shell>
  );
}

/** /lawyers/in: the cities that have at least one listed lawyer. `cities` null = not read. */
export function CityHubView({ cities, counts }: { cities: LawyerCity[] | null; counts: Record<string, number> }) {
  return (
    <Shell crumbs={[{ label: "الرئيسية", href: "/" }, { label: CITY_HUB_TITLE_AR }]}>
      <header className="mb-6">
        <h1 className="text-2xl md:text-3xl font-black mb-2">{CITY_HUB_TITLE_AR}</h1>
        <p className={`text-sm leading-relaxed ${body}`}>{CITY_HUB_DESCRIPTION_AR}</p>
      </header>

      <FairnessCharter />

      {cities === null ? (
        <p className={`${card} text-sm ${body}`}>{UNAVAILABLE_AR}</p>
      ) : cities.length === 0 ? (
        <section className={card}>
          <p className={`text-sm leading-relaxed mb-4 ${body}`}>
            لا يظهر حالياً على منصة نظامي محامٍ موثّق اختار الظهور العلني. يمكنك طلب استشارة قانونية من المنصة مباشرة.
          </p>
          <ConsultationLink label="اطلب استشارة قانونية" />
        </section>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          {cities.map((c) => (
            <li key={c.slug}>
              <Link href={cityPagePath(c)} className={`${card} block hover:underline underline-offset-4`}>
                <span className={`block font-bold ${accent}`}>{cityPageHeading(c)}</span>
                <span className={`block text-xs mt-1 ${muted}`}>عدد المحامين: {arabicDigits(counts[c.value] ?? 0)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
