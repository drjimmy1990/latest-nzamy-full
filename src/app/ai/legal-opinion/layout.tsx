import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  titleAr: "الاستشارة القانونية AI",
  titleEn: "AI Legal Opinion",
  // "فوري"/"instant" removed (Task C4 fix pass) — asserted a turnaround the
  // system doesn't enforce (fulfilment is manual). "بالذكاء الاصطناعي"/"AI"
  // removed too (Task C6) — same class of claim as the sibling
  // /ai/wargaming layout's description, which C4 had left as precedent for
  // keeping this one; that precedent no longer holds since C6 fixed
  // wargaming's too. A human admin now writes this opinion by hand.
  // L12 / OP-1 (owner 20 Dec 2026): the consultation and the letter now generate automatically
  // where the account may run them (both are «staff» on prod, 21 Dec 2026), else the team's
  // order; the study, research and due diligence are still the team's order.
  // titleAr/titleEn ("الاستشارة القانونية AI") are left as-is — a stable
  // product name matching the /ai/* URL family, not a capability claim.
  descriptionAr: "رأي قانوني مبني على الأنظمة السعودية: الاستشارة والخطاب آلياً حيث يُتاحان لحسابك، أو بطلب من فريق نظامي، والدراسة والبحث والعناية الواجبة طلب يعدّه الفريق",
  descriptionEn: "A legal opinion built on Saudi regulations: the consultation and the letter generated automatically where your account has them, or on request from the Nezamy team; the study, research and due diligence prepared by the team on request",
  path: "/ai/legal-opinion",
  keywords: ["استشارة قانونية","رأي قانوني","AI"],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
