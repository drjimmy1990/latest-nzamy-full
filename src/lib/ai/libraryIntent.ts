import { normalizeSearch } from "../../utils/normalizeArabic.ts";

export function libraryIntent(question: string) {
  const q = normalizeSearch(question.replace(/[\u064b-\u065fـ]/gu, "")).replace(/[^\p{L}\d]+/gu, " ").trim();
  const circular = /(?:^| )(?:و|ب)?(?:ال)?(?:تعميم|تعاميم|تعميمات)(?: |$)/.test(q);
  const decree = circular || /(?:^| )(?:و)?(?:ال)?(?:مرسوم|مراسيم|اوامر ملكيه|امر ملكي)(?: |$)/.test(q);
  const sharia = /فقه (?:ال)?(?:شرعي|اسلامي)|فقهاء الشريعه|فقه (?:ال)?وضعي و(?:ال)?شرعي/.test(q);
  const wadi = /فقه (?:ال)?(?:وضعي|قانوني)|فقه (?:ال)?(?:شرعي|اسلامي) و(?:ال)?وضعي/.test(q);
  const fiqh = sharia || wadi || /(?:^| )(?:و|ب)?(?:ال)?(?:فقه|فقهاء|فقهي|فقهيه)(?: |$)/.test(q);

  // «الأحكام التي تنظم ...» and «المبادئ» can describe legislation.
  // Restrict the search only when the question actually identifies case law.
  const principles = /(?:^| )و?(?:ب?ال|لل|ب|ل)?(?:سوابق|(?:سابقه|مبادئ|احكام) (?:ال)?قضائيه|(?:مبدا|حكم) (?:ال)?قضائي|(?:احكام|حكم) (?:ال)?(?:محاكم|محكمه|ديوان المظالم)|احكام الديوان)(?: |$)/.test(q);
  const laws = /(?:نص|نصوص) (?:ال)?(?:قانون|نظام|ماده|لائحه)|(?:^| )(?:ال)?(?:مواد|انظمه|تشريعات|نصوص) و| و(?:ال)?(?:نصوص|مواد|انظمه|تشريعات)/.test(q)
    || /(?:مع|يدعمها|تدعمها|يدعمه|تدعمه) (?:ال)?(?:احكام|سوابق|مبادئ)/.test(q);
  const kinds: string[] = [];
  if (laws) kinds.push("article");
  if (principles) kinds.push("principle");
  if (decree) kinds.push("decree");
  if (fiqh) kinds.push("feqh");
  const only = kinds.length === 1 ? kinds[0] : null;
  return { only, laws, principles, circular, fiqh, decree, bookType: sharia === wadi ? null : sharia ? "sharia" : "wadi" };
}

export function orderLibrarySources<T extends { kind: string }>(sources: readonly T[], question: string): T[] {
  const { only } = libraryIntent(question);
  const order = [only, "article", "principle", "decree", "feqh"];
  return [...sources].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
