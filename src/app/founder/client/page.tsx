import { buildMetadata } from "@/lib/seo";
import { FOUNDER_PLAN_CARDS } from "@/lib/pricing/founderPlanCards";
import { FounderClientTopups } from "../_components/FounderPlanJoin";
import { BENEFIT_LINE, FounderPlanLanding } from "../_components/FounderPlanLanding";

/** /founder/client — the client founder plan (release 30; owner v9, 16 Dec 2026, file 10 §2). */
const ID = "client-founder-2026";

export const metadata = buildMetadata({
  titleAr: FOUNDER_PLAN_CARDS[ID].titleAr,
  descriptionAr: "الباقة الذكية للأفراد لسنة كاملة بسعر التأسيس، بعدد مقاعد محدود، مع خصم ١٥٪ على الخدمات الإضافية ما دام الاشتراك السنوي مستمراً.",
  path: "/founder/client",
  keywords: ["العميل المؤسس", "الباقة الذكية", "باقات الأفراد"],
});

const FAQ = [
  {
    q: "متى يُحجز مقعدي؟",
    a: "يُحجز لك مقعد عند بدء الدفع لمدة ١٥ دقيقة، ويثبت بعد تأكيد الدفع، وإن لم يكتمل الدفع عاد المقعد متاحاً. وإن ضغطت زر الدفع بعد مرور وقت على فتح صفحة الدفع جدّدنا الحجز أولاً، فإن لم يبقَ مقعد متاح توقّف الدفع ولم يُخصم منك شيء. وفي الحالة النادرة التي يكتمل فيها الدفع بعد نفاد المقاعد يُردّ المبلغ كاملاً.",
  },
  {
    q: "لديّ الباقة الذكية من كود أو من إدارة المنصة، هل أستطيع الشراء؟",
    a: "نعم، في آخر ٧ أيام منها. وقبل ذلك تُبلَّغ عند الدفع بتاريخ انتهائها، لأن الباقة نفسها مفعّلة لك.",
  },
  { q: "لدي اشتراك في الباقة الذكية، هل أخسر ما بقي منه؟", a: "لا. إن كان اشتراكك مدفوعاً بدأت سنة باقة المؤسس بعد انتهاء مدته." },
  { q: "هل يُجمع خصم ١٥٪ مع عرض آخر؟", a: "لا. يُطبَّق السعر الأقل وحده، ويُحسب قبل ضريبة القيمة المضافة." },
  { q: "هل يتجدد الاشتراك تلقائياً؟", a: "لا. لا يُسحب أي مبلغ من بطاقتك بعد السنة الأولى، ونذكّرك قبل انتهائها لتقرر التجديد بالسعر المعلن وقتها." },
  { q: "هل أستطيع الاسترداد؟", a: "نعم، وفق سياسة الاسترداد. وإذا رُدّ المبلغ كاملاً انتهت الباقة وصفة «عميل مؤسس» وعاد المقعد متاحاً." },
];

export default function ClientFounderPage() {
  return <FounderPlanLanding id={ID} extraBenefits={<FounderClientTopups className={BENEFIT_LINE} />} faq={FAQ} />;
}
