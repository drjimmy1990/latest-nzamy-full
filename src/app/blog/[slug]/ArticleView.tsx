"use client";

import { createContext, memo, useContext, useEffect, useMemo, useState } from "react";
import {
  Clock, Eye, Share, BookmarkSimple, ArrowRight,
  Newspaper, ChatCircle, SealCheck, Scales,
  FacebookLogo, XLogo, WhatsappLogo, ArrowLeft,
  Info, Lightbulb, Warning, WarningOctagon,
} from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useTheme } from "@/components/ThemeProvider";
import Link from "next/link";
import Image from "next/image";
import { markdownBoldToSafeHtml } from "@/utils/sanitize";
import type { PlatformBlogArticle } from "@/constants/platformContent";
import { classifyBlockquote, CALLOUT_CLASSES, type CalloutKind } from "./_callouts";
import { blogCategorySlug } from "../_categories";
import { altAnchor, findToc, listItemSpacing, nextActiveTocId, proseRunEnd, slugify, type Toc, type TocItem } from "./_article-md";

// ─── Markdown renderer (lightweight + callouts) ──────────────────────────────
// Which blockquote is a note, a warning or a quoted statute — and its colours
// (owner Q132–134: notes royal green/emerald, warnings amber/red, statutes in
// a «السند النظامي» card) — live in ./_callouts.ts.
const CALLOUT_ICONS: Record<CalloutKind, typeof Info> = {
  important: Info,
  note: Info,
  tip: Lightbulb,
  warning: Warning,
  critical: WarningOctagon,
  legal: Scales,
};

// ─── TOC: active section (N1.6, owner §38) ───────────────────────────────────
// Hover, click and the section being read light up gold #C8A762 in both
// themes. The active id comes from an IntersectionObserver in ArticleView (no
// scroll listener, no layout reads) and reaches the inline (mobile) TOC
// through this context, so a change re-renders the two TOC lists only — the
// memoised article body is not rebuilt.
const ActiveTocContext = createContext<{ activeId: string | null; select: (id: string) => void }>({
  activeId: null,
  select: () => {},
});

const TOC_GOLD = "text-[#C8A762]";

function tocLinkClass(active: boolean, isDark: boolean): string {
  if (active) return `${TOC_GOLD} font-bold`;
  return `hover:text-[#C8A762] ${isDark ? "text-gray-300" : "text-gray-700"}`;
}

function InlineTocList({ items, isDark }: { items: TocItem[]; isDark: boolean }) {
  const { activeId, select } = useContext(ActiveTocContext);
  return (
    <ul className="mb-6 space-y-1.5">
      {items.map((t, j) => (
        <li key={j} className="flex items-start gap-2">
          <span className="text-[#C8A762] mt-0.5">•</span>
          <a
            href={`#${t.href}`}
            onClick={() => select(t.href)}
            aria-current={activeId === t.href ? "location" : undefined}
            className={`text-sm leading-snug transition ${tocLinkClass(activeId === t.href, isDark)}`}
          >
            {t.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * The element an IntersectionObserver should watch for a TOC id: the heading.
 * Some TOC links point at the empty diacritic-free anchor span emitted right
 * before a heading (pushAltAnchor); its sibling is the heading itself.
 */
function tocTarget(id: string): Element | null {
  const el = document.getElementById(id);
  if (el && el.tagName === "SPAN" && el.nextElementSibling) return el.nextElementSibling;
  return el;
}

const RenderContent = memo(function RenderContent({ md, isDark, toc }: { md: string; isDark: boolean; toc: Toc | null }) {
  const lines = md.trim().split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  /** Emit an empty anchor carrying the heading's diacritic-free id, when it differs. */
  const pushAltAnchor = (text: string, id: string) => {
    const alt = altAnchor(text, id);
    if (alt) out.push(<span key={key++} id={alt} className="block scroll-mt-24" aria-hidden="true" />);
  };

  while (i < lines.length) {
    // The TOC block, rendered as one unit and hidden on desktop — the sidebar
    // carries it there. Mobile keeps it inline, where it has always been.
    if (toc && i === toc.start) {
      out.push(
        <div key={key++} className="lg:hidden">
          <h2 className={`text-lg font-bold mt-8 mb-3 ${isDark ? "text-white" : "text-gray-900"}`}>
            {lines[toc.start].replace(/^##\s+/, "")}
          </h2>
          <InlineTocList items={toc.items} isDark={isDark} />
        </div>,
      );
      i = toc.end;
      continue;
    }

    const line = lines[i];

    // Callouts: GitHub alerts, emoji-led notes/warnings and verbatim statute
    // quotes (./_callouts.ts). Any other quote falls through to the plain
    // blockquote branch below, untouched.
    if (/^>(\s|\[!)/.test(line)) {
      const quoteLines: string[] = [];
      let j = i;
      while (j < lines.length && /^>\s?/.test(lines[j])) {
        quoteLines.push(lines[j].replace(/^>\s?/, ""));
        j++;
      }
      // The sentence that introduces the quote decides «السند النظامي» vs «نص مقتبس».
      let prev = i - 1;
      while (prev >= 0 && lines[prev].trim() === "") prev--;
      const callout = classifyBlockquote(quoteLines, prev >= 0 ? lines[prev] : "");
      if (callout) {
        i = j;
        const Icon = CALLOUT_ICONS[callout.kind];
        const body = callout.body.map((b) => b.replace(/\r$/, "")).filter((b) => b.trim() !== "");
        if (callout.kind === "legal" && callout.label) {
          // The statute's words, verbatim — not italic, one block.
          out.push(
            <figure key={key++} className={`rounded-xl border ps-4 pe-3 py-3 my-4 text-sm leading-relaxed ${CALLOUT_CLASSES.legal}`}>
              <figcaption className={`font-bold mb-1.5 flex items-center gap-1.5 ${isDark ? "text-[#C8A762]" : "text-royal"}`}>
                <Scales size={15} weight="fill" /> {callout.label}
              </figcaption>
              <blockquote dangerouslySetInnerHTML={{ __html: body.map((b) => markdownBoldToSafeHtml(b)).join("<br>") }} />
            </figure>,
          );
        } else if (!callout.label) {
          // A block that names its own heading (⚖️ «مرجعية المقال»).
          out.push(
            <div key={key++} className={`rounded-xl border ps-4 pe-3 py-3 my-3 text-sm leading-relaxed flex items-start gap-2 ${CALLOUT_CLASSES[callout.kind]}`}>
              <Icon size={15} weight="fill" className="mt-0.5 shrink-0 text-[#C8A762]" />
              <div>
                {body.map((b, k) => (
                  <p key={k} className="mb-1" dangerouslySetInnerHTML={{ __html: markdownBoldToSafeHtml(b) }} />
                ))}
              </div>
            </div>,
          );
        } else {
          out.push(
            <div key={key++} className={`rounded-xl border ps-4 pe-3 py-3 my-3 text-sm leading-relaxed ${CALLOUT_CLASSES[callout.kind]}`}>
              <p className="font-bold mb-1 flex items-center gap-1.5"><Icon size={14} weight="fill" /> {callout.label}</p>
              {body.map((b, k) => (
                <p key={k} className="mb-1" dangerouslySetInnerHTML={{ __html: markdownBoldToSafeHtml(b) }} />
              ))}
            </div>,
          );
        }
        continue;
      }
    }

    // Horizontal rule
    if (/^-{3,}$/.test(line.trim())) { out.push(<hr key={key++} className={`my-6 border-t ${isDark ? "border-white/10" : "border-gray-200"}`} />); i++; continue; }

    // Headings — with id for anchor navigation. The body's own «# » title is
    // an <h2>: the page has one <h1>, the article's title in the header card.
    if (line.startsWith("# ") && !line.startsWith("## ")) {
      const text = line.slice(2);
      const id = slugify(text);
      pushAltAnchor(text, id);
      out.push(<h2 key={key++} id={id} className={`text-xl font-bold mt-10 mb-4 scroll-mt-24 ${isDark ? "text-white" : "text-gray-900"}`} dangerouslySetInnerHTML={{ __html: markdownBoldToSafeHtml(text) }} />);
      i++; continue;
    }
    if (line.startsWith("## ")) {
      const text = line.slice(3);
      const id = slugify(text);
      pushAltAnchor(text, id);
      out.push(<h2 key={key++} id={id} className={`text-lg font-bold mt-8 mb-3 scroll-mt-24 ${isDark ? "text-white" : "text-gray-900"}`} dangerouslySetInnerHTML={{ __html: markdownBoldToSafeHtml(text) }} />);
      i++; continue;
    }
    if (line.startsWith("### ")) {
      const text = line.slice(4);
      const id = slugify(text);
      // text-gray-100 is a dark *surface* token in dark mode (globals.css remaps
      // --color-gray-100 to #1c2128), so it rendered near-black on the near-black
      // article card. h1/h2 already use text-white — match them.
      out.push(<h3 key={key++} id={id} className={`text-base font-bold mt-6 mb-2 scroll-mt-24 ${isDark ? "text-white" : "text-gray-800"}`} dangerouslySetInnerHTML={{ __html: markdownBoldToSafeHtml(text) }} />);
      i++; continue;
    }

    // Numbered lists
    if (line.match(/^\d+\. /)) { out.push(<p key={key++} className={`ms-4 ${listItemSpacing(lines, i)} text-sm ${isDark ? "text-gray-300" : "text-gray-700"}`} dangerouslySetInnerHTML={{ __html: markdownBoldToSafeHtml(line) }} />); i++; continue; }

    // Bullet lists (- or *), including indented sub-levels. The corpus nests
    // statutory citations two levels deep ("    *   **المادة (429):** …"); those
    // lines must not fall through to the paragraph branch, which would print the
    // raw "*" marker with no indent.
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      const depth = Math.min(2, Math.floor(bullet[1].length / 2));
      const marker = ["•", "◦", "▪"][depth];
      const indent = ["ms-4", "ms-9", "ms-14"][depth];
      out.push(<p key={key++} className={`${indent} ${listItemSpacing(lines, i)} text-sm ${isDark ? "text-gray-300" : "text-gray-700"}`} dangerouslySetInnerHTML={{ __html: `${marker} ` + markdownBoldToSafeHtml(bullet[2]) }} />);
      i++; continue;
    }

    // Blockquotes (not GFM alerts — those are caught above). Consecutive "> "
    // lines are one quote: statutory texts run over several lines wrapped in a
    // single *…* italic pair, so rendering line-by-line left an unpaired "*"
    // printed literally at the start and end of the quote.
    if (line.startsWith("> ")) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        body.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      let text = body.join("\n").trim();
      // Drop the wrapping italic markers — the blockquote is already italic.
      if (text.startsWith("*") && text.endsWith("*") && !text.startsWith("**") && !text.endsWith("**")) {
        text = text.slice(1, -1);
      }
      const html = text.split("\n").map((l) => markdownBoldToSafeHtml(l)).join("<br>");
      out.push(<blockquote key={key++} className={`border-s-4 border-[#C8A762] ps-4 my-3 text-sm italic ${isDark ? "text-gray-300" : "text-gray-600"}`} dangerouslySetInnerHTML={{ __html: html }} />);
      continue;
    }

    // Empty lines separate blocks and render nothing (N1.7): a <br/> per blank
    // line stacked on the paragraph margin and left large uneven gaps. The
    // blocks carry their own margins — paragraphs mb-4, headings mt-*/mb-*,
    // the last item of a list mb-4 — and `---` still renders its <hr>.
    if (line.trim() === "") { i++; continue; }

    // Default paragraph. Lines written one under the other with no blank line
    // are one block (a «**س:**» question over its «**ج:**» answer, hard-wrapped
    // prose): one <p>, a <br> between its lines, so they do not get the gap
    // that separates paragraphs (./_article-md.ts proseRunEnd).
    const end = proseRunEnd(lines, i, toc?.start);
    const html = lines.slice(i, end).map((l) => markdownBoldToSafeHtml(l)).join("<br>");
    out.push(<p key={key++} className={`text-sm leading-relaxed mb-4 ${isDark ? "text-gray-300" : "text-gray-700"}`} dangerouslySetInnerHTML={{ __html: html }} />);
    i = end;
  }

  return <div className={`prose prose-sm max-w-none ${isDark ? "prose-invert" : ""}`}>{out}</div>;
});

/** First letter of a name, past an «أ.»/«د.»/«م.» title (charAt(2) printed a space or a dot). */
function initialOf(name: string): string {
  return name.replace(/^(?:أ\.|د\.|م\.)\s*/, "").trim().charAt(0) || "ن";
}

function formatDate(iso?: string | null, en = false): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(en ? "en-US" : "ar-SA", { year: "numeric", month: "short", day: "numeric" });
}

// ─── Component ─────────────────────────────────────────────────────────────────
export default function ArticleView({
  article,
  related,
}: {
  article: PlatformBlogArticle;
  related: PlatformBlogArticle[];
}) {
  const { isRTL, isDark } = useTheme();
  const [saved, setSaved] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // N1.6 — hooks stay above the `mounted` early return.
  const toc = useMemo(() => findToc(article.content), [article.content]);
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const activeToc = useMemo(() => ({ activeId: activeTocId, select: setActiveTocId }), [activeTocId]);

  // Scroll-spy: an IntersectionObserver on each TOC heading. The band starts
  // under the fixed 96px nav and ends at 40% of the viewport, so the heading
  // being read — not one about to scroll in — is the active one.
  useEffect(() => {
    if (!mounted || !toc || typeof IntersectionObserver === "undefined") return;
    const order = toc.items.map((t) => t.href);
    const idOf = new Map<Element, string>();
    for (const id of order) {
      const el = tocTarget(id);
      if (el && !idOf.has(el)) idOf.set(el, id);
    }
    if (idOf.size === 0) return;
    const visible = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = idOf.get(entry.target);
          if (!id) continue;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        setActiveTocId((prev) => nextActiveTocId(order, visible, prev));
      },
      { rootMargin: "-96px 0px -60% 0px", threshold: 0 },
    );
    idOf.forEach((_, el) => io.observe(el));
    return () => io.disconnect();
  }, [mounted, toc]);

  // Owner 18 Nov, item 4.1: no `if (!mounted) return null` any more — the
  // article (title, H1, body) is rendered on the server, so the first HTML
  // holds it for a visitor and a crawler alike (it was an empty shell). The
  // render reads nothing from the browser: the theme starts at the
  // provider's fixed default, and the share links use the canonical URL.

  const muted = isDark ? "text-gray-400" : "text-gray-500";
  const card = `rounded-2xl border p-6 ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`;
  const authorName = isRTL ? article.author.name : article.author.nameEn;
  // The breadcrumb's category links to its page, when it has one.
  const categorySlug = blogCategorySlug(article.category);
  // The author's own title from the row (author_credentials), or nothing —
  // never a made-up «محامٍ متخصص في …» for a consultant.
  const authorTitle = ((isRTL ? article.author.credentials : article.author.credentialsEn || article.author.credentials) || "").trim();
  // Owner ٢٦٠: a writer with a profile on this site (author.slug) links to
  // it — an address of this site, same tab; never the row's stored address
  // or an outside site. His profile is not a Saudi practising licence, so
  // the seal (kept for a row's own credentials) is not printed beside it.
  const profileHref = article.author.slug ? `/team/${article.author.slug}` : null;
  const showSeal = Boolean(authorTitle) && !profileHref;
  // «راجعه»: only a reviewer's own name (the page filtered out the team's
  // label and markup — src/constants/authors.ts reviewerDisplayName).
  const reviewerName = (article.reviewer || "").trim();
  const authorNameNode = profileHref ? (
    <Link href={profileHref} className="hover:underline underline-offset-4">{authorName}</Link>
  ) : (
    authorName
  );

  // Booking stays on the platform. This went to the author's external URL
  // (target=_blank) or to /contact; /book/consultation is the booking flow.
  // The label does not promise THIS author — the team assigns the lawyer
  // (owner §38: «اطلب استشارة قانونية عبر منصة نظامي» + the packages page).
  const AuthorCtaLink = () => (
    <div className="flex flex-wrap items-center gap-3">
      <Link href="/book/consultation" className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3D2E] text-white text-sm font-bold rounded-xl hover:bg-[#0a3328] transition">
        {isRTL ? "اطلب استشارة قانونية عبر منصة نظامي" : "Request a legal consultation through Nezamy"} <ArrowLeft size={14} className={isRTL ? "rotate-180" : ""} />
      </Link>
      <Link href="/services/consultations" className={`text-sm font-bold underline-offset-4 hover:underline transition ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
        {isRTL ? "استعرض باقات الاستشارات" : "Browse consultation packages"}
      </Link>
    </div>
  );

  return (
    <div className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12] text-white" : "bg-gray-50 text-gray-900"}`} dir={isRTL ? "rtl" : "ltr"}>
      <Navbar />

      {/* pt-32 clears the fixed z-50 Navbar — same convention as /laws. */}
      <div className="flex-1 max-w-5xl mx-auto w-full px-4 pt-32 pb-10">
        {/* Breadcrumb */}
        <div className={`flex items-center gap-2 text-xs mb-6 ${muted}`}>
          <Link href="/blog" className="hover:text-[#0B3D2E] dark:hover:text-[#C8A762] transition">{isRTL ? "المدونة" : "Blog"}</Link>
          <ArrowRight size={10} className={isRTL ? "rotate-180" : ""} />
          {categorySlug ? (
            <Link href={`/blog/category/${categorySlug}`} className="hover:text-[#0B3D2E] dark:hover:text-[#C8A762] transition">{isRTL ? article.tag : article.tagEn}</Link>
          ) : (
            <span>{isRTL ? article.tag : article.tagEn}</span>
          )}
          <ArrowRight size={10} className={isRTL ? "rotate-180" : ""} />
          <span className="truncate">{isRTL ? article.title.slice(0, 30) : article.titleEn.slice(0, 30)}...</span>
        </div>

        <div className="flex gap-8 items-start">
          {/* ── Article ── */}
          <article className="flex-1 min-w-0">
            {/* Header card */}
            <div className={`${card} mb-6 relative overflow-hidden`}>
              <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#0B3D2E] via-[#C8A762] to-[#0B3D2E] z-10" />
              {article.cover ? (
                <div className="relative w-full h-56 -mx-6 -mt-6 mb-4">
                  <Image
                    src={article.cover}
                    alt={isRTL ? article.title : article.titleEn}
                    fill
                    sizes="(max-width: 1024px) 100vw, 768px"
                    className="object-cover"
                    priority
                  />
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white"}`}>{isRTL ? article.tag : article.tagEn}</span>
                <span className={`text-xs ${muted}`}>{isRTL ? article.date : article.dateEn}</span>
                <span className={`flex items-center gap-1 text-xs ${muted}`}><Clock size={11} />{isRTL ? article.readTime : article.readTimeEn} {isRTL ? "قراءة" : "read"}</span>
                <span className={`flex items-center gap-1 text-xs ${muted}`}><Eye size={11} />{article.views.toLocaleString(isRTL ? "ar-SA" : "en-US")}</span>
              </div>
              <h1 className={`text-2xl font-black leading-snug mb-4 ${isDark ? "text-white" : "text-gray-900"}`}>
                {isRTL ? article.title : article.titleEn}
              </h1>

              {/* Author — plain text. N1.5 (owner §38): the name linked to
                  the author's own site in a new tab; consultations are asked
                  through the platform, never routed to the writer. */}
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0B3D2E] flex items-center justify-center text-white text-base font-bold">{initialOf(authorName)}</div>
                <div>
                  <p className={`text-sm font-bold flex items-center gap-1.5 ${isDark ? "text-zinc-200" : "text-gray-800"}`}>
                    {authorNameNode} {showSeal ? <SealCheck size={14} color="#C8A762" weight="fill" /> : null}
                  </p>
                  {authorTitle && <p className={`text-xs ${muted}`}>{authorTitle}</p>}
                  {reviewerName && (
                    <p className={`text-xs mt-0.5 ${muted}`}>{isRTL ? "راجعه:" : "Reviewed by:"} {reviewerName}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Content */}
            <div className={`${card} mb-6`}>
              <ActiveTocContext.Provider value={activeToc}>
                <RenderContent md={article.content} isDark={isDark} toc={toc} />
              </ActiveTocContext.Provider>
            </div>

            {/* Share + Save */}
            {/* The like counter used to read `article.likes` — there is no
                `likes` column on the articles table, so it always rendered a
                fabricated "0 إعجاب" that a click bumped to "1" locally and
                lost on refresh. Removed rather than shown fake, matching the
                author rating/review-count fix above. */}
            <div className={`${card} mb-6`}>
              <div className="flex flex-wrap items-center gap-3">
                <button onClick={() => setSaved(v => !v)} className={`flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-medium transition ${saved ? "bg-amber-400/10 text-amber-600 dark:text-amber-400 border-amber-400/30" : isDark ? "border-[#2d3748] text-gray-300 hover:bg-white/5" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                  <BookmarkSimple size={16} weight={saved ? "fill" : "regular"} />
                  {isRTL ? (saved ? "محفوظ" : "حفظ") : (saved ? "Saved" : "Save")}
                </button>
                <div className={`flex items-center gap-2 ms-auto ${muted}`}>
                  <span className="text-xs">{isRTL ? "شارك:" : "Share:"}</span>
                  {(() => {
                    const shareTitle = isRTL ? article.title : article.titleEn;
                    // The canonical URL, not window.location: the same on the server and the client.
                    const shareUrl = article.canonical_url || `https://nezamy.sa/blog/${article.slug}`;
                    const targets = [
                      { name: isRTL ? "مشاركة عبر واتساب" : "Share on WhatsApp", Icon: WhatsappLogo, color: "#25d366", href: `https://wa.me/?text=${encodeURIComponent(`${shareTitle} ${shareUrl}`)}` },
                      { name: isRTL ? "مشاركة عبر منصة إكس" : "Share on X", Icon: XLogo, color: isDark ? "#e7e9ea" : "#0f1419", href: `https://x.com/intent/post?text=${encodeURIComponent(shareTitle)}&url=${encodeURIComponent(shareUrl)}` },
                      { name: isRTL ? "مشاركة عبر فيسبوك" : "Share on Facebook", Icon: FacebookLogo, color: "#1877f2", href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}` },
                    ];
                    return targets.map(({ name, Icon, color, href }, i) => (
                      <a
                        key={i}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={name}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal dark:focus-visible:ring-gold ${isDark ? "hover:bg-white/10" : "hover:bg-gray-100"}`}
                      >
                        <Icon size={17} color={color} weight="fill" />
                      </a>
                    ));
                  })()}
                </div>
              </div>
            </div>

            {/* Author CTA */}
            <div className={`rounded-2xl border p-6 flex flex-col sm:flex-row gap-5 items-start ${isDark ? "bg-[#0B3D2E]/15 border-[#0B3D2E]/30" : "bg-[#0B3D2E]/5 border-[#0B3D2E]/20"}`}>
              <div className="w-14 h-14 rounded-2xl bg-[#0B3D2E] flex items-center justify-center text-white text-xl font-bold flex-shrink-0">
                {initialOf(authorName)}
              </div>
              <div className="flex-1">
                {/* The seal only beside an author whose row carries credentials —
                    it was printed for every byline, the team fallback included. */}
                <p className={`font-bold mb-1 flex items-center gap-1.5 ${isDark ? "text-white" : "text-gray-900"}`}>
                  {authorNameNode} {showSeal ? <SealCheck size={15} color="#C8A762" weight="fill" /> : null}
                </p>
                {authorTitle && <p className={`text-sm mb-3 ${muted}`}>{authorTitle}</p>}
                <div className={authorTitle ? "" : "mt-2"}>
                  <AuthorCtaLink />
                </div>
              </div>
            </div>
          </article>

          {/* ── Sidebar ── */}
          {/* top-24 (96px), not top-6: the site nav is `fixed` and 82px tall, so a
              24px offset parked the card's header underneath it while scrolling.
              Same 6rem the headings use for scroll-mt. max-h keeps the column
              inside the viewport on short laptop screens instead of clipping the
              related-articles card off the bottom. */}
          <aside className="hidden lg:flex flex-col gap-5 w-64 shrink-0 sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto">
            {/* Table of contents — the article's own list, lifted out of the body.
                Overflow is handled by the <aside>, so a long TOC scrolls the whole
                column rather than nesting a second scrollbar inside this card. */}
            {toc && (
              <div className={`rounded-2xl border p-5 ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`}>
                <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${muted}`}>{isRTL ? "جدول المحتويات" : "Contents"}</p>
                <nav className="space-y-2">
                  {toc.items.map((t, i) => {
                    const active = activeTocId === t.href;
                    return (
                      <a
                        key={i}
                        href={`#${t.href}`}
                        onClick={() => setActiveTocId(t.href)}
                        aria-current={active ? "location" : undefined}
                        className="flex items-start gap-2 group"
                      >
                        <span className="text-[#C8A762] text-xs mt-px flex-shrink-0">•</span>
                        <span className={`text-xs leading-snug transition ${active ? `${TOC_GOLD} font-bold` : `group-hover:text-[#C8A762] ${isDark ? "text-gray-300" : "text-gray-700"}`}`}>{t.text}</span>
                      </a>
                    );
                  })}
                </nav>
              </div>
            )}

            {/* Related */}
            <div className={`rounded-2xl border p-5 ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`}>
              <p className={`text-xs font-bold uppercase tracking-wider mb-3 ${muted}`}>{isRTL ? "مقالات ذات صلة" : "Related Articles"}</p>
              <div className="space-y-3">
                {related.map((r, i) => (
                  <Link key={i} href={`/blog/${r.slug}`} className="flex items-start gap-3 group">
                    <div className="relative w-8 h-8 rounded-lg bg-[#0B3D2E]/10 flex items-center justify-center flex-shrink-0 mt-0.5 overflow-hidden">
                      {r.cover ? (
                        <Image src={r.cover} alt={isRTL ? r.title : r.titleEn} fill sizes="32px" className="object-cover" />
                      ) : (
                        <Newspaper size={14} color="#0B3D2E" weight="duotone" />
                      )}
                    </div>
                    <div>
                      <p className={`text-xs font-medium leading-snug group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition ${isDark ? "text-gray-300" : "text-gray-700"}`}>{isRTL ? r.title : r.titleEn}</p>
                      <p className={`text-xs mt-0.5 ${muted}`}>{isRTL ? r.readTime : r.readTimeEn} {isRTL ? "قراءة" : "read"}</p>
                    </div>
                  </Link>
                ))}
                {related.length === 0 && (
                  <p className={`text-xs ${muted}`}>{isRTL ? "لا توجد مقالات ذات صلة." : "No related articles."}</p>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>

      <Footer />
    </div>
  );
}

export { formatDate };