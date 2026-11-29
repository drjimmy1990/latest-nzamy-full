// /lawyers/in — the cities that have verified, listed lawyers (owner decision
// ٢٦١, batch seo3): the entry to every /lawyers/in/<city>. Server component,
// the same cached read as the city pages (./_cityData.ts), rebuilt every
// CITY_PAGES_REVALIDATE seconds (ISR). It links only the cities that pass the
// thin-page guard and is itself noindex while none does, and always while the
// lawyer directory is closed for the beta (cityHubNoIndex).

import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import JsonLd from "@/components/seo/JsonLd";
import {
  CITY_HUB_DESCRIPTION_AR,
  CITY_HUB_TITLE_AR,
  CITY_PAGES_BASE,
  buildCityHubJsonLd,
  cityHubNoIndex,
  indexableCities,
} from "@/lib/lawyers/cityPages";
import { CITY_DIRECTORY_CLOSED, loadCityDirectory } from "./_cityData";
import { CityHubView } from "./_CityViews";

// Literal, as Next requires: CITY_PAGES_REVALIDATE (src/lib/lawyers/cityPages.ts).
export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const load = await loadCityDirectory();
  return buildMetadata({
    titleAr: CITY_HUB_TITLE_AR,
    descriptionAr: CITY_HUB_DESCRIPTION_AR,
    path: CITY_PAGES_BASE,
    keywords: ["محامي", "محامون موثّقون", "محامي حسب المدينة"],
    noIndex: cityHubNoIndex(load, CITY_DIRECTORY_CLOSED),
  });
}

export default async function LawyerCitiesPage() {
  const load = await loadCityDirectory();
  const cities = load.kind === "ok" ? indexableCities(load) : null;
  const counts: Record<string, number> = {};
  if (load.kind === "ok") for (const [value, list] of Object.entries(load.byCity)) counts[value] = list.length;
  return (
    <>
      <JsonLd data={buildCityHubJsonLd(cities ?? [])} />
      <CityHubView cities={cities} counts={counts} />
    </>
  );
}
