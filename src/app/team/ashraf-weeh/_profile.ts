/**
 * /team/ashraf-weeh — his page's text and JSON-LD (owner decision ٢٦٠).
 *
 * SOURCE. Every fact below is stated on his own site, https://drashrafweeh.com
 * (read 2026-11-29): his post at the Faculty of Law of Tanta University and
 * the earlier ones in the same department, his three degrees, his admission
 * before the Court of Cassation and the Supreme Administrative Court, and the
 * titles of his books. Left out on purpose: the site's consultancy lines
 * (a «مستشار» title reads as a practising title in the Kingdom), years and
 * counts of experience (they differ between sources), services, prices,
 * reviews and contact details. A fact not on his site is not added here.
 *
 * The one-line description is the owner's, word for word, from
 * src/constants/authors.ts — never a wording that presents him as licensed
 * to practise in the Kingdom.
 *
 * Pure, so `node --test` loads it.
 */

import { ASHRAF_WEEH } from "../../../constants/authors.ts";

const SITE_URL = "https://nezamy.sa";

export const PROFILE = ASHRAF_WEEH;

export interface BioSection {
  titleAr: string;
  titleEn: string;
  itemsAr: readonly string[];
  itemsEn: readonly string[];
}

export const INTRO_AR = `${ASHRAF_WEEH.nameAr}، ${ASHRAF_WEEH.descriptionAr}، يكتب في المدونة القانونية لمنصة نظامي.`;
export const INTRO_EN = `${ASHRAF_WEEH.nameEn} is an ${ASHRAF_WEEH.descriptionEn}, and writes for the Nezamy legal blog.`;

export const BIO_SECTIONS: readonly BioSection[] = [
  {
    titleAr: "المسار الأكاديمي",
    titleEn: "Academic path",
    itemsAr: [
      "أستاذ دكتور بقسم الشريعة الإسلامية في كلية الحقوق بجامعة طنطا.",
      "عمل في القسم نفسه مدرساً مساعداً، ثم أستاذاً مساعداً.",
      "الدكتوراه من كلية الشريعة والقانون.",
      "الماجستير من كلية الشريعة والقانون بالقاهرة.",
      "ليسانس الشريعة والقانون.",
    ],
    itemsEn: [
      "Professor in the Department of Islamic Sharia, Faculty of Law, Tanta University.",
      "Earlier an assistant lecturer, then an assistant professor, in the same department.",
      "Doctorate from the Faculty of Sharia and Law.",
      "Master's degree from the Faculty of Sharia and Law, Cairo.",
      "Bachelor's degree in Sharia and Law.",
    ],
  },
  {
    titleAr: "الممارسة المهنية",
    titleEn: "Practice",
    itemsAr: ["محامٍ مقيّد بدرجة النقض والإدارية العليا في جمهورية مصر العربية."],
    itemsEn: ["Lawyer admitted before the Court of Cassation and the Supreme Administrative Court, Arab Republic of Egypt."],
  },
];

/** Book titles as his site lists them (Arabic only: the books are in Arabic). */
export const WORKS_AR: readonly string[] = [
  "العمل بالوكالة بالخصومة (المحاماة)",
  "الوسيط في البيع بالتقسيط",
  "التعزير بالحبس في الشريعة الإسلامية",
  "أحكام الأسرة في التشريع الإسلامي",
  "محاضرات في الشريعة الإسلامية",
  "أصول الفقه الإسلامي",
  "تاريخ التشريع والفقه الإسلامي",
];

export const PAGE_TITLE_AR = `${ASHRAF_WEEH.nameAr} — ${ASHRAF_WEEH.descriptionAr}`;
export const PAGE_DESCRIPTION_AR =
  `${ASHRAF_WEEH.nameAr}، ${ASHRAF_WEEH.descriptionAr} في كلية الحقوق بجامعة طنطا، وكاتب في المدونة القانونية لمنصة نظامي: مساره الأكاديمي ومؤلفاته وأحدث مقالاته.`;

/**
 * ProfilePage whose main entity is the Person — the same @id the articles'
 * BlogPosting author carries (src/lib/publicSeo/structuredData.ts), so the
 * two connect — and the breadcrumb الرئيسية › من نحن › his name.
 */
export function buildAuthorProfileJsonLd(): Record<string, unknown>[] {
  const p = ASHRAF_WEEH;
  return [
    {
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      "@id": `${p.url}#page`,
      url: p.url,
      name: PAGE_TITLE_AR,
      inLanguage: "ar",
      isPartOf: { "@id": `${SITE_URL}/#website` },
      mainEntity: {
        "@type": "Person",
        "@id": p.personId,
        name: p.nameAr,
        alternateName: p.nameEn,
        description: p.descriptionAr,
        url: p.url,
        sameAs: [...p.sameAs],
        jobTitle: "أستاذ دكتور بقسم الشريعة الإسلامية",
        affiliation: { "@type": "CollegeOrUniversity", name: "جامعة طنطا — كلية الحقوق" },
      },
      breadcrumb: { "@id": `${p.url}#breadcrumb` },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "@id": `${p.url}#breadcrumb`,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: "من نحن", item: `${SITE_URL}/about` },
        { "@type": "ListItem", position: 3, name: p.nameAr, item: p.url },
      ],
    },
  ];
}
