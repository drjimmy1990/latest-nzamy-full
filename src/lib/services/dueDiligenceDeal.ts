/**
 * dueDiligenceDeal.ts — what «العناية الواجبة» asks before the papers are read (OP-4; owner's prompt
 * BIZ-02, mode «عناية واجبة»: the deal's structure, the filters of «بوابة الانطباق», the data room and
 * the cut-off date), and the areas it examines.
 *
 * Pure: no I/O. The answers are stored as these Arabic labels (settings.deal), so the team reads them as
 * written; the area ids are the form's (settings.scope).
 */

export const DEAL_STRUCTURES = ["شراء حصص أو أسهم", "شراء أصول", "اندماج", "مشروع مشترك", "لم يُحدد بعد"] as const;
export const DEAL_LEGAL_FORMS = ["ذات مسؤولية محدودة", "مساهمة", "مساهمة مبسطة", "تضامن", "توصية بسيطة", "مؤسسة فردية", "لا ينطبق", "لم يُحدد بعد"] as const;
export const DEAL_LISTED = ["الهدف", "المستحوذ", "كلاهما", "لا أحد منهما", "لا أعلم"] as const;
export const DEAL_FOREIGN = ["في الهدف", "في المستحوذ", "في الطرفين", "لا يوجد", "لا أعلم"] as const;
export const DEAL_ROOMS = ["مكتملة", "مقيدة الوصول أو لم تكتمل", "لا توجد بعد"] as const;
/** The one answer that says the seller's papers are all there. */
export const DEAL_ROOM_COMPLETE: (typeof DEAL_ROOMS)[number] = "مكتملة";
export const DEAL_TEXT_MAX = 120;

/** The one-choice rows, in the card's order: `title` asks, `label` names the answer everywhere else. */
export const DEAL_CHOICES = [
  { key: "structure", title: "هيكل الصفقة", label: "هيكل الصفقة", options: DEAL_STRUCTURES },
  { key: "legalForm", title: "الشكل القانوني للهدف", label: "الشكل القانوني للهدف", options: DEAL_LEGAL_FORMS },
  { key: "listed", title: "هل أحد الطرفين مدرج في السوق المالية؟", label: "المدرج في السوق المالية", options: DEAL_LISTED },
  { key: "foreign", title: "هل في الصفقة طرف أجنبي؟", label: "الطرف الأجنبي", options: DEAL_FOREIGN },
  { key: "room", title: "غرفة البيانات", label: "غرفة البيانات", options: DEAL_ROOMS },
] as const;
export const DEAL_TEXTS = [
  { key: "sector", title: "قطاع الهدف ونشاطه", label: "قطاع الهدف ونشاطه", placeholder: "مثال: مقاولات عامة بترخيص بلدي" },
  { key: "cutoff", title: "تاريخ القطع", label: "تاريخ القطع", placeholder: "آخر تاريخ تشمله المستندات، مثال: ٣٠ نوفمبر ٢٠٢٦" },
] as const;

export type DealKey = (typeof DEAL_CHOICES)[number]["key"] | (typeof DEAL_TEXTS)[number]["key"];
/** Each answer, or "" until given. */
export type DealFacts = Record<DealKey, string>;
export const EMPTY_DEAL: DealFacts = { structure: "", legalForm: "", listed: "", foreign: "", room: "", sector: "", cutoff: "" };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The answers from the lists, the two texts within their length; null when any is not one of them. */
export function asDealFacts(v: unknown): DealFacts | null {
  if (!isObject(v)) return null;
  const out = { ...EMPTY_DEAL };
  for (const { key, options } of DEAL_CHOICES) {
    const x = v[key] ?? "";
    if (x !== "" && !(options as readonly unknown[]).includes(x)) return null;
    out[key] = x as string;
  }
  for (const { key } of DEAL_TEXTS) {
    const x = v[key] ?? "";
    if (typeof x !== "string" || x.trim().length > DEAL_TEXT_MAX) return null;
    out[key] = x.trim();
  }
  return out;
}

/** The choices still unanswered, by name (the two texts are optional). */
export const dealMissing = (d: DealFacts): string[] => DEAL_CHOICES.filter((c) => !d[c.key]).map((c) => c.label);

/** What was answered, for the recap and the order. */
export const dealRows = (d: DealFacts): { label: string; value: string }[] =>
  [...DEAL_CHOICES, ...DEAL_TEXTS].filter((c) => d[c.key]).map((c) => ({ label: c.label, value: d[c.key] }));
export const dealForOrder = (d: DealFacts): Partial<DealFacts> | null => {
  const given = Object.entries(d).filter(([, v]) => v);
  return given.length ? (Object.fromEntries(given) as Partial<DealFacts>) : null;
};

/**
 * The areas of the examination. `covers` is what the tool looks for in each (BIZ-02: the inputs of the
 * mode and the Saudi records it names); the first six are the form's since C4.
 */
export const DD_SCOPE_ITEMS = [
  { id: "legal_structure", label: "الهيكل القانوني", default: true, covers: "السجل التجاري وتأكيده السنوي، وعقد التأسيس أو النظام الأساس، والملاك والمستفيد الحقيقي، وقيود التصرف في الحصص وحقوق الأولوية أو الاسترداد، وقرارات الشركاء" },
  { id: "regulatory", label: "الالتزامات التنظيمية", default: true, covers: "تراخيص النشاط والتراخيص القطاعية وسريانها، والمخالفات" },
  { id: "contracts", label: "العقود القائمة", default: true, covers: "العقود الجوهرية: تغيّر السيطرة والتنازل والإنهاء والحصرية، وما يحتاج موافقة الطرف الآخر" },
  { id: "employment", label: "الموظفون والتأمينات", default: true, covers: "عقود العمل والمستحقات ونهاية الخدمة، وملفات قوى والتأمينات الاجتماعية" },
  { id: "tax", label: "الزكاة والضريبة والجمارك", default: true, covers: "الشهادات والإقرارات والربوط والاعتراضات لدى هيئة الزكاة والضريبة والجمارك" },
  { id: "disputes", label: "النزاعات المعلقة", default: false, covers: "الدعاوى القائمة والمتوقعة والمطالبات والأحكام غير المنفذة" },
  { id: "real_estate", label: "العقارات", default: false, covers: "الصكوك والإيجارات والرهون والقيود" },
  { id: "ip", label: "الملكية الفكرية", default: true, covers: "العلامات والحقوق المسجلة ومالكها والتراخيص" },
  { id: "data", label: "حماية البيانات الشخصية", default: false, covers: "أساس معالجة بيانات العملاء والموظفين ونقلها" },
  { id: "financial", label: "البنية المالية (للاطلاع فقط)", default: false, covers: "الالتزامات والضمانات الظاهرة في المستندات، للاطلاع فقط: بلا تقييم ولا رأي في السعر" },
] as const;
export type DdAreaId = (typeof DD_SCOPE_ITEMS)[number]["id"];
