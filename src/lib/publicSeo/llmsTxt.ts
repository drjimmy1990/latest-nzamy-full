/**
 * llmsTxt.ts — the text of https://nezamy.sa/llms.txt (owner message 18 Nov,
 * item 4.5; SEO audit ع5): who نظامي is, its public pages, and what is
 * for subscribers only — in the llms.txt layout (one H1, a > summary, then
 * H2 sections of "- [name](url): note" lines).
 *
 * Public pages only: nothing of privatePages.ts (sign-in pages, dashboards,
 * the sign-in /ai tools), checked by llmsTxt.test.ts. The service lines come
 * from servicePages.ts, so a new service page joins by itself.
 *
 * seo1: «أهم المقالات» lists up to LLMS_TOP_POSTS published blog posts — the
 * route reads them (featured first, then the latest revised) and passes the
 * slug and title only; no article text. Each URL is built from the post's
 * own slug, the address it is served at.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import {
  COMMERCIAL_REGISTRATION_NUMBER,
  CONSULTATION_PROVISION_AR,
  LEGAL_IDENTITY_AR,
  LEGAL_NAME_AR,
  VAT_NUMBER,
} from "../../constants/legalIdentity.ts";
import { SERVICE_PAGES } from "./servicePages.ts";
import { EMPTY_REGISTRY, licenceLineAr, type PlatformRegistry } from "./platformRegistry.ts";

const SITE = "https://nezamy.sa";

/** How many blog posts «أهم المقالات» names (audit geo: 15–25). */
export const LLMS_TOP_POSTS = 20;

export interface LlmsPost {
  slug: string;
  title: string;
}

/** A markdown link text: one line, no bracket that would end the link early. */
const linkText = (s: string) => s.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim();

/** A slug as the blog serves it: Latin letters, digits, Arabic letters and hyphens. */
const SLUG_RE = /^[A-Za-z0-9ء-ي][A-Za-z0-9ء-ي-]*$/u;

const line = (path: string, name: string, note?: string) => `- [${name}](${SITE}${path})${note ? `: ${note}` : ""}`;

/**
 * «بيانات المنشأة»: the registered name and numbers (owner ٢٥٧, the shared
 * constants), then the licence line from the admin settings (`registry`,
 * platformRegistry.ts, batch l9 — file 15 row 45) only once its number is set.
 */
export function buildLlmsTxt(registry: PlatformRegistry = EMPTY_REGISTRY, posts: readonly LlmsPost[] = []): string {
  const identity = [
    `- الاسم النظامي: ${LEGAL_NAME_AR}`,
    `- السجل التجاري: ${COMMERCIAL_REGISTRATION_NUMBER}`,
    `- الرقم الضريبي: ${VAT_NUMBER}`,
    licenceLineAr(registry) ? `- ${licenceLineAr(registry)}` : null,
  ].filter((l): l is string => l !== null);

  const topPosts = posts
    .filter((p) => SLUG_RE.test(p.slug ?? "") && linkText(p.title ?? ""))
    .slice(0, LLMS_TOP_POSTS)
    .map((p) => line(`/blog/${encodeURIComponent(p.slug)}`, linkText(p.title)));

  const services = Object.entries(SERVICE_PAGES)
    .filter(([, s]) => !s.noIndex)
    .map(([path, s]) => line(path, s.titleAr, s.descriptionAr));

  return [
    "# نظامي (Nezamy)",
    "",
    `> ${LEGAL_IDENTITY_AR} ${CONSULTATION_PROVISION_AR}`,
    "",
    "منصة سعودية باللغة العربية: خدمات قانونية للأفراد والشركات عبر محامين مرخّصين، وأدوات عمل للمحامين ومكاتب المحاماة، ومكتبة قانونية للأنظمة السعودية والأحكام القضائية، ومدونة قانونية.",
    "",
    ...(identity.length ? ["## بيانات المنشأة", ...identity, ""] : []),
    "## عن المنصة",
    line("/about", "من نحن"),
    line("/faq", "الأسئلة الشائعة", "أسئلة وأجوبة عن المنصة وخدماتها"),
    line("/pricing", "الأسعار والباقات"),
    line("/founder", "باقة المحامي المؤسس", "عضوية تأسيسية محدودة للمحامي المرخّص"),
    line("/contact", "تواصل معنا"),
    "",
    "## الخدمات",
    ...services,
    "",
    "## المكتبة القانونية والمحتوى",
    line("/laws", "مكتبة الأنظمة والتشريعات السعودية", "أسماء الأنظمة وموجزاتها وجزء محدود من نصوصها متاح للزائر"),
    line("/precedents", "السوابق القضائية", "عناوين المجموعات القضائية وأوصافها"),
    line("/blog", "المدونة القانونية", "مقالات قانونية كاملة في الأنظمة السعودية"),
    "",
    ...(topPosts.length ? ["## أهم المقالات", ...topPosts, ""] : []),
    "## المحتوى المدفوع",
    "النص الكامل للأنظمة بعد المواد المجانية، ونصوص الأحكام والمبادئ القضائية، والآراء الفقهية، وأدوات الذكاء الاصطناعي، كلها للمشتركين بعد تسجيل الدخول، ولا تظهر في صفحات الزائر. لا تنسب إلى نظامي نصاً لم يظهر في صفحاته العامة.",
    "",
    "## السياسات",
    line("/terms", "الشروط والأحكام"),
    line("/privacy", "سياسة الخصوصية"),
    line("/refund-policy", "سياسة الاسترداد"),
    "",
    "## خريطة الموقع",
    `- [sitemap.xml](${SITE}/sitemap.xml)`,
    "",
  ].join("\n");
}
