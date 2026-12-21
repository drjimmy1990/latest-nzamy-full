import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  titleAr: "محاكاة القضايا القانونية",
  titleEn: "Legal Case Simulation",
  descriptionAr: "حاكِ سير قضيتك: هجوم الخصم ونظر المحكمة وقوة موقفك — آلياً حيث تُتاح المحاكاة لحسابك، أو بطلب تحليل مكتوب يعدّه فريق نظامي",
  descriptionEn: "Simulate your case: the opponent's attack, the court's view and your position — automatically where the simulation is open to your account, or as a written analysis ordered from the Nezamy team",
  path: "/ai/wargaming",
  keywords: ["محاكاة قضائية","توقع نتيجة","استراتيجية قانونية"],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
