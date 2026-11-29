import { buildMetadata } from "@/lib/seo";

// Its own head (SEO audit ع3): it used to inherit the root layout's title,
// no canonical and og:url = the home page.
export const metadata = buildMetadata({
  titleAr: "من نحن",
  // Owner ٢٥٧: the registered name, and who gives the services.
  descriptionAr: "تعرّف على نظامي، المنصة القانونية التي تشغّلها شركة نيزامي للمحاماة والاستشارات القانونية، وتقدّم الاستشارات والخدمات القانونية بنفسها أو بواسطة المحامين المرخّصين المنضمين إليها.",
  path: "/about",
  keywords: ["من نحن", "عن نظامي"],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
