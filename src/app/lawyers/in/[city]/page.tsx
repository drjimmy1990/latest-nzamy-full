// /lawyers/in/<city> — «محامي في <المدينة>» (owner decision ٢٦١, batch seo3).
// One page per city of the fixed list (src/lib/lawyers/cityPages.ts
// LAWYER_CITIES); any other segment is a 404 (dynamicParams = false). Server
// component: the verified, listed lawyers of the city, in the fair daily
// order, with the fairness charter above them. One cached read shared by
// every city page (../_cityData.ts); rebuilt every CITY_PAGES_REVALIDATE
// seconds (ISR).
//
// Thin-page guard (the owner's condition): a city with no listed lawyer, or a
// list that could not be read, is noindex — the same predicate the sitemap
// uses (cityIsIndexable). While the lawyer directory is closed for the beta
// (BETA_MONOPOLY_MODE) every city page is noindex (cityPageNoIndex).

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildMetadata } from "@/lib/seo";
import JsonLd from "@/components/seo/JsonLd";
import {
  LAWYER_CITIES,
  buildCityPageJsonLd,
  cityPageNoIndex,
  cityLawyers,
  cityPageDescription,
  cityPagePath,
  cityPageTitle,
  fairOrder,
  lawyerCityBySlug,
  riyadhDayIndex,
} from "@/lib/lawyers/cityPages";
import { CITY_DIRECTORY_CLOSED, loadCityDirectory } from "../_cityData";
import { CityPageView } from "../_CityViews";

type Props = { params: Promise<{ city: string }> };

// Only the cities of the fixed list exist; any other answers 404.
export const dynamicParams = false;

// Literal, as Next requires: CITY_PAGES_REVALIDATE (src/lib/lawyers/cityPages.ts).
export const revalidate = 300;

export function generateStaticParams() {
  return LAWYER_CITIES.map((c) => ({ city: c.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city: slug } = await params;
  const city = lawyerCityBySlug(slug);
  if (!city) notFound();
  const load = await loadCityDirectory();
  return buildMetadata({
    titleAr: cityPageTitle(city),
    descriptionAr: cityPageDescription(city),
    path: cityPagePath(city),
    keywords: [`محامي في ${city.label}`, `محامي ${city.label}`, "محامون موثّقون"],
    noIndex: cityPageNoIndex(load, city, CITY_DIRECTORY_CLOSED),
  });
}

export default async function LawyerCityPage({ params }: Props) {
  const { city: slug } = await params;
  const city = lawyerCityBySlug(slug);
  if (!city) notFound();
  const load = await loadCityDirectory();
  const listed = cityLawyers(load, city);
  const lawyers = listed === null ? null : fairOrder(listed, riyadhDayIndex(new Date()));
  return (
    <>
      <JsonLd data={buildCityPageJsonLd(city, lawyers)} />
      <CityPageView city={city} lawyers={lawyers} />
    </>
  );
}
