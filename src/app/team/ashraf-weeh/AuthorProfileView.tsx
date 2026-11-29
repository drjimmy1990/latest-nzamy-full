"use client";

// The visible part of /team/ashraf-weeh (./page.tsx). Rendered on the server
// first — Arabic by default, as every public page — and switches language
// with the site's toggle. No entrance animation: the text is in the first
// paint as it finally looks.

import Link from "next/link";
import { ArrowLeft, BookOpen, GraduationCap, Scales, Newspaper, Globe } from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useTheme } from "@/components/ThemeProvider";
import type { BlogListItem } from "../../blog/_listItems";
import { BIO_SECTIONS, INTRO_AR, INTRO_EN, PROFILE, WORKS_AR } from "./_profile";

const SECTION_ICONS = [GraduationCap, Scales];

export default function AuthorProfileView({
  articles,
  total,
}: {
  /** His newest articles, or null when the list could not be read (the build). */
  articles: BlogListItem[] | null;
  total: number | null;
}) {
  const { lang, theme } = useTheme();
  const isRTL = lang === "ar";
  const isDark = theme === "dark";
  const muted = isDark ? "text-gray-400" : "text-gray-500";
  const card = `rounded-2xl border p-6 ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`;
  const heading = `text-lg font-bold mb-4 flex items-center gap-2 ${isDark ? "text-white" : "text-[#0B3D2E]"}`;
  const site = PROFILE.sameAs[0];

  return (
    <div className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12] text-white" : "bg-gray-50 text-gray-900"}`} dir={isRTL ? "rtl" : "ltr"}>
      <Navbar />

      {/* pt-32 clears the fixed Navbar — the blog article's convention. */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 pt-32 pb-12">
        <nav aria-label={isRTL ? "مسار الصفحة" : "Breadcrumb"} className={`flex items-center gap-2 text-xs mb-6 ${muted}`}>
          <Link href="/" className="hover:text-[#0B3D2E] dark:hover:text-[#C8A762] transition">{isRTL ? "الرئيسية" : "Home"}</Link>
          <span aria-hidden="true">/</span>
          <Link href="/about" className="hover:text-[#0B3D2E] dark:hover:text-[#C8A762] transition">{isRTL ? "من نحن" : "About"}</Link>
          <span aria-hidden="true">/</span>
          <span>{isRTL ? PROFILE.nameAr : PROFILE.nameEn}</span>
        </nav>

        <header className={`${card} mb-6 flex flex-col sm:flex-row gap-5 items-start`}>
          <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-[#0B3D2E] to-[#0f5a42] flex items-center justify-center flex-shrink-0">
            <span className="font-brand text-2xl font-bold text-[#C8A762]">{isRTL ? "أو" : "AW"}</span>
          </div>
          <div className="flex-1">
            <h1 className={`text-2xl font-black mb-2 ${isDark ? "text-white" : "text-gray-900"}`}>
              {isRTL ? PROFILE.nameAr : PROFILE.nameEn}
            </h1>
            <p className={`text-base font-medium mb-3 ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
              {isRTL ? PROFILE.descriptionAr : PROFILE.descriptionEn}
            </p>
            <p className={`text-sm leading-relaxed ${isDark ? "text-gray-300" : "text-gray-700"}`}>{isRTL ? INTRO_AR : INTRO_EN}</p>
            <a
              href={site}
              target="_blank"
              rel="me noopener noreferrer"
              className={`mt-4 inline-flex items-center gap-2 text-sm font-bold underline-offset-4 hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
            >
              <Globe size={16} /> {isRTL ? "موقعه الشخصي" : "His website"} <span dir="ltr">{site.replace(/^https:\/\//, "")}</span>
            </a>
          </div>
        </header>

        <div className="grid gap-6 md:grid-cols-2 mb-6">
          {BIO_SECTIONS.map((section, i) => {
            const Icon = SECTION_ICONS[i] ?? GraduationCap;
            return (
              <section key={section.titleAr} className={card}>
                <h2 className={heading}><Icon size={20} weight="duotone" /> {isRTL ? section.titleAr : section.titleEn}</h2>
                <ul className={`space-y-2 text-sm leading-relaxed ${isDark ? "text-gray-300" : "text-gray-700"}`}>
                  {(isRTL ? section.itemsAr : section.itemsEn).map((item) => (
                    <li key={item} className="flex items-start gap-2"><span className="text-[#C8A762] mt-0.5">•</span><span>{item}</span></li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <section className={`${card} mb-6`}>
          <h2 className={heading}><BookOpen size={20} weight="duotone" /> {isRTL ? "من مؤلفاته" : "Selected works (in Arabic)"}</h2>
          <ul className={`grid gap-2 sm:grid-cols-2 text-sm ${isDark ? "text-gray-300" : "text-gray-700"}`} dir="rtl">
            {WORKS_AR.map((w) => (
              <li key={w} className="flex items-start gap-2"><span className="text-[#C8A762] mt-0.5">•</span><span>{w}</span></li>
            ))}
          </ul>
          <p className={`text-xs mt-4 ${muted}`}>
            {isRTL ? "مصدر هذه البيانات موقعه الشخصي." : "Source: his own website."}
          </p>
        </section>

        <section className={card}>
          <h2 className={heading}><Newspaper size={20} weight="duotone" /> {isRTL ? "أحدث مقالاته في المدونة" : "His latest articles on the blog"}</h2>
          {articles && articles.length > 0 ? (
            <ul className="divide-y divide-gray-200 dark:divide-white/10">
              {articles.map((a) => (
                <li key={a.slug} className="py-3">
                  <Link href={`/blog/${a.slug}`} className="group block">
                    <span className={`block text-sm font-bold leading-snug group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition ${isDark ? "text-gray-300" : "text-gray-800"}`}>
                      {isRTL ? a.title : a.titleEn}
                    </span>
                    <span className={`block text-xs mt-1 ${muted}`}>{a.tag}{a.date ? ` · ${a.date}` : ""}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`text-sm ${muted}`}>{isRTL ? "تجد مقالاته في المدونة القانونية." : "His articles are in the legal blog."}</p>
          )}
          <Link
            href="/blog"
            className={`mt-5 inline-flex items-center gap-2 text-sm font-bold underline-offset-4 hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
          >
            {isRTL
              ? total && articles && total > articles.length ? "كل المقالات في المدونة القانونية" : "المدونة القانونية"
              : "The legal blog"}
            <ArrowLeft size={14} className={isRTL ? "rotate-180" : ""} />
          </Link>
        </section>
      </main>

      <Footer />
    </div>
  );
}
