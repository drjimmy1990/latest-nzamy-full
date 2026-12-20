"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight, Crown, Scroll, Check, Copy, FolderSimple,
  TextT, NotePencil, Bookmark, Trash, CheckCircle, Warning, Lock,
  BookmarkSimple, FolderSimplePlus, MagnifyingGlass, Gavel, BookOpen, Stack, Scales, Printer
} from "@phosphor-icons/react";
import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { PrintWatermark } from "@/app/laws/components/PrintWatermark";
import { LibraryAI, CommunityQuestionModal } from "@/app/laws/[slug]/_ai-components";
import { MD } from "@/app/laws/[slug]/_article-components";
import { decreePreambleForDisplay, hasBlockMarkup, pageSnippet } from "@/lib/library/decreeDisplay";
import { getLawMeta } from "@/app/laws/law-metadata-map";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import LibraryDeviceLimitPage from "@/components/library/LibraryDeviceLimitNotice";
import { readerRefusalFrom, type ReaderRefusal } from "@/lib/library/readerRefusal";
import { useTheme } from "@/components/ThemeProvider";
import { DEMO_ORDERS, type DemoOrder } from "../../demo-data-access";
import { isSupabaseMode } from "@/lib/services/api";
import { ISSUER_MAP, orderTypeStyle, orderTypeLabelEn } from "../../components/ListItems";
import { useDraftCart } from "@/hooks/useDraftCart";
import { SmartFolder } from "../../components/SmartFolders";
import { DraftDrawer } from "@/components/laws/DraftDrawer";
import SidebarPanel, { DecreeMetaRows } from "./_sidebar";
import { decreeSideFields } from "../../decreeSideFields";
import FolderSelectionModal from "@/components/laws/FolderSelectionModal";
import { ResearchWorkspace } from "@/components/ResearchWorkspace";
import { apiSlug } from '@/utils/apiSlug';
import { HighlightProvider, Hl, SearchLegendBar, useScrollToFirstMark } from "@/components/search/MultiColorHighlight";
import { readerArrival, withoutSearchQuery } from "@/lib/search/readerArrival";
import { logLibraryExport } from "@/lib/library/exportLogClient";
import { OfficialMetaLockedRow } from "../../components/OfficialMetaLockedRow";
import { orderCopyPrefix, orderHeaderLine, orderMetaShown } from "../../orderMetaLabels";

function getSelectedTextWithin(containerId: string): string {
  if (typeof window === "undefined") return "";
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return "";
  const selectedText = selection.toString().trim();
  if (!selectedText) return "";
  const container = document.getElementById(containerId);
  if (!container) return "";
  const range = selection.getRangeAt(0);
  if (container.contains(range.commonAncestorContainer)) {
    return selectedText;
  }
  return "";
}

function stripMd(s: string): string {
  return s
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g,   "$1");
}

function formatBold(text: string): string {
  if (!text) return "";
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
  
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>");
}

/**
 * Owner note ٠٦: a page of the decree as React text — the source's «**…**» /
 * «__…__» bold runs as <strong>, every run through <Hl> so the search is
 * coloured (formatBold's markup, without dangerouslySetInnerHTML). A match
 * that crosses a bold boundary is coloured on each side separately.
 */
function BoldHl({ text }: { text: string | null | undefined }) {
  const src = String(text ?? "");
  const parts: Array<{ text: string; bold: boolean }> = [];
  const re = /\*\*([^*]+)\*\*|__([^_]+)__/g;
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) parts.push({ text: src.slice(last, m.index), bold: false });
    parts.push({ text: m[1] ?? m[2] ?? "", bold: true });
    last = m.index + m[0].length;
  }
  if (last < src.length) parts.push({ text: src.slice(last), bold: false });
  return (
    <>
      {parts.map((part, i) =>
        part.bold ? <strong key={i}><Hl text={part.text} /></strong> : <Hl key={i} text={part.text} />,
      )}
    </>
  );
}

/** Lives inside the HighlightProvider: arriving with ?q=, scroll to the first match once. */
function ScrollToFirstMark({ enabled, deps }: { enabled: boolean; deps: readonly unknown[] }) {
  useScrollToFirstMark(enabled, deps);
  return null;
}

const FOLDER_COLORS = [
  { id: "emerald", hex: "#10b981" },
  { id: "sky",     hex: "#0ea5e9" },
  { id: "amber",   hex: "#f59e0b" },
  { id: "rose",    hex: "#f43f5e" },
  { id: "violet",  hex: "#8b5cf6" },
  { id: "slate",   hex: "#64748b" },
  { id: "orange",  hex: "#f97316" },
  { id: "teal",    hex: "#14b8a6" },
];

export default function OrderReaderPage() {
  const { isDark, isRTL } = useTheme();
  const params = useParams();
  const router = useRouter();
  const slug = params?.slug as string;

  const [order, setOrder] = useState<DemoOrder | null>(null);
  // Owner ٤٢٧: the third device — the refusal with the authorised devices.
  const [deviceRefusal, setDeviceRefusal] = useState<Extract<ReaderRefusal, { kind: "device" }> | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<"normal" | "large" | "xlarge">("normal");
  const [showCommunity, setShowCommunity] = useState(false);
  const [isReadingMode, setIsReadingMode] = useState(false);
  const lawMeta = getLawMeta(slug);

  // Owner note ٠٦: the search a link brought here (?q=) and the reader's own
  // «ابحث داخل المستند» box. Both only COLOUR the text; no page is hidden.
  const [urlQuery, setUrlQuery] = useState("");
  const [localQuery, setLocalQuery] = useState("");
  useEffect(() => {
    if (typeof window === "undefined") return;
    setUrlQuery(readerArrival(window.location.search, "").query);
    setLocalQuery("");
  }, [slug]);
  const highlightQuery = localQuery.trim() ? localQuery : urlQuery;
  const clearHighlight = () => {
    setLocalQuery("");
    setUrlQuery("");
    if (typeof window !== "undefined") {
      const { pathname, search, hash } = window.location;
      window.history.replaceState(window.history.state, "", withoutSearchQuery(`${pathname}${search}${hash}`));
    }
  };
  
  // Notes states
  const [noteText, setNoteText] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);

  const [showFolderModal, setShowFolderModal] = useState(false);

  // Draft Cart
  const { cart, setCart } = useDraftCart();
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);
  const [showCart, setShowCart] = useState(false);

  const clearAll = () => setCart([]);
  const removeArticle = (id: string) => setCart(prev => prev.filter(e => e.articleId !== id));

  const [copiedDraft, setCopiedDraft] = useState(false);
  const handleCopyDraft = async () => {
    if (cart.length === 0) return;
    const base = (name: string) => name.replace(/\s*ولوائحه التنفيذية.*/, "").trim();
    const plainParts = cart.map(e => {
      const parts: string[] = [];
      if (e.isArticleAdded) {
        const bn = base(e.lawName);
        parts.push(`${e.articleNum} من (${bn}):\n"${e.articleText}"`);
        if (e.execReg) parts.push(`${e.execReg.ref} من اللائحة التنفيذية ل (${bn}):\n"${e.execReg.text}"`);
      }
      return parts.join("\n\n");
    }).filter(Boolean).join("\n\n" + "═".repeat(40) + "\n\n");
    const htmlParts = cart.map(e => {
      const parts: string[] = [];
      if (e.isArticleAdded) {
        const bn = base(e.lawName);
        parts.push(`<b>${e.articleNum} من (${bn}):</b><br>“${e.articleText.replace(/\n/g, "<br>")}”`);
        if (e.execReg) parts.push(`<b>${e.execReg.ref} من اللائحة التنفيذية ل (${bn}):</b><br>“${e.execReg.text.replace(/\n/g, "<br>")}”`);
      }
      return parts.join("<br><br>");
    }).filter(Boolean).join(`<br><br>${"═".repeat(40)}<br><br>`);
    try {
      const full = `<html><body><p dir="rtl" style="font-family:'Arial';font-size:14pt;line-height:1.8">${htmlParts}</p></body></html>`;
      await navigator.clipboard.write([
        new ClipboardItem({ "text/html": new Blob([full], { type: "text/html" }), "text/plain": new Blob([plainParts], { type: "text/plain" }) }),
      ]);
    } catch { navigator.clipboard.writeText(plainParts); }
    logLibraryExport("copy", { source: "draft", items: cart.length, chars: plainParts.length });
    setCopiedDraft(true); setTimeout(() => setCopiedDraft(false), 2000);
  };

  const muted  = isDark ? "text-zinc-500" : "text-slate-400";
  const border = isDark ? "border-white/[0.07]" : "border-slate-200";
  const card   = `rounded-2xl border ${isDark ? "bg-zinc-900" : "bg-white shadow-sm"}`;

  // File 03 L12: while the decree loads, a skeleton — never «لم يتم العثور» first.
  const [orderLoading, setOrderLoading] = useState(true);

  // ── Load order data (API-backed with demo fallback) ──
  useEffect(() => {
    if (!slug) return;
    async function loadOrder() {
      // Try API first
      try {
        const res = await fetch(`/api/library/decrees/${apiSlug(slug)}`);
        if (res.ok) {
          const data = await res.json();
          setOrder(data as DemoOrder);
          trackSession(data);
          return;
        }
        // Owner ٤٢٧: a 403 device_limit is the device refusal (never the demo fallback).
        if (res.status === 403) {
          const refusal = readerRefusalFrom(403, await res.json().catch(() => null), Date.now());
          if (refusal?.kind === "device") {
            setDeviceRefusal(refusal);
            return;
          }
        }
      } catch (e) {
        console.warn('[OrderReader] API fetch failed, using demo fallback:', e);
      }
      // Fallback to demo data — demo mode ONLY. In supabase/production mode the
      // decrees API is authoritative; never render fabricated demo decree content
      // (a missing/404 slug must show not-found, not a dummy order).
      if (isSupabaseMode) return;
      const found = DEMO_ORDERS.find(o => o.id === slug);
      if (found) {
        setOrder(found);
        trackSession(found);
      }
    }

    function trackSession(found: DemoOrder) {
      // Load sticky note
      const savedNote = localStorage.getItem(`sticky_note_text_order-${slug}`);
      if (savedNote) setNoteText(savedNote);

      // Track this order/circular in recent sessions
      try {
        const raw = localStorage.getItem("nzamy_recent_sessions");
        const sessions = raw ? JSON.parse(raw) : [];
        const filtered = sessions.filter((s: any) => !(s.slug === slug && s.type === "order"));
        filtered.unshift({
          slug,
          title: found.title,
          titleEn: found.title,
          catId: found.cat,
          type: "order"
        });
        localStorage.setItem("nzamy_recent_sessions", JSON.stringify(filtered.slice(0, 10)));
      } catch (e) {
        console.error(e);
      }
    }

    setOrderLoading(true);
    loadOrder().finally(() => setOrderLoading(false));
  }, [slug]);

  const [activeArtId, setActiveArtId] = useState<string>("");
  const isScrolling = useRef(false);

  // Listen to open folder modal from mobile trigger stacked FAB
  useEffect(() => {
    const handleOpenFolder = () => setShowFolderModal(true);
    window.addEventListener("nzamy-open-folder-modal", handleOpenFolder);
    return () => window.removeEventListener("nzamy-open-folder-modal", handleOpenFolder);
  }, []);

  // Intersection Observer: update activeArtId on scroll
  useEffect(() => {
    if (!order || !order.articles || order.articles.length === 0) return;
    const ids = order.articles.map((_, idx) => `order-${order.id}-art-${idx}`);
    const observers = ids.map(id => {
      const el = document.getElementById(id);
      if (!el) return null;
      const obs = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting && !isScrolling.current) {
            setActiveArtId(id);
          }
        },
        { rootMargin: "-20% 0px -60% 0px", threshold: 0 }
      );
      obs.observe(el);
      return obs;
    });
    return () => observers.forEach(o => o?.disconnect());
  }, [order]);



  // ── Save note ──
  const handleSaveNote = () => {
    if (order) {
      localStorage.setItem(`sticky_note_text_order-${order.id}`, noteText);
      setNoteSaved(true);
      setTimeout(() => setNoteSaved(false), 2000);
    }
  };

  const handleClearNote = () => {
    if (order) {
      localStorage.removeItem(`sticky_note_text_order-${order.id}`);
      setNoteText("");
    }
  };

  // HTML clipboard conversion functions
  const md2html = (s: string) => s
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/__([^_]+)__/g,   "<b>$1</b>")
    .replace(/\n/g, "<br>");

  async function copyRich(html: string, plain: string) {
    try {
      const full = `<html><body><p dir="rtl" style="font-family:'Arial';font-size:14pt;line-height:1.8">${html}</p></body></html>`;
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html":  new Blob([full],  { type: "text/html"  }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
    } catch {
      navigator.clipboard.writeText(plain);
    }
    logLibraryExport("copy", { chars: plain.length });
  }

  const handleCopyArt = (art: string, idx: number, itemUniqueId: string) => {
    if (!order) return;
    const selectedText = getSelectedTextWithin(itemUniqueId);
    let textBlock = "";
    
    if (selectedText) {
      textBlock = selectedText;
    } else {
      textBlock = art;
    }
    
    // Was a 3-way ternary whose final branch labelled EVERYTHING else a
    // "تعميم". The decree taxonomy now has 21 instrument types, so that branch
    // would have mislabelled 265 supreme orders, 118 sets of rules, 64 royal
    // orders and 34 ministerial decisions as circulars — a false legal
    // characterisation on the clipboard, which is worse than a blank one.
    const docTypeLabel = isRTL
      ? orderTypeStyle(order.type).label
      : orderTypeLabelEn(order.type);
                         
    // Owner ٤٢٤ / ٣٨٠: a visitor's number is blank — the prefix then has no
    // «رقم (…)» (never «رقم ()»).
    const prefixPlain = orderCopyPrefix(idx + 1, docTypeLabel, order.ref, isRTL);
      
    const prefixHtml = `<b>${prefixPlain}</b>`;
      
    const plain = `${prefixPlain}\n“${stripMd(textBlock)}”`;
    const html  = `${prefixHtml}<br>“${md2html(textBlock)}”`;
    
    copyRich(html, plain);
    setCopiedId(itemUniqueId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // ── Add to Draft Cart ──
  const handleAddToDraft = (text: string, index: number) => {
    if (!order) return;
    const itemUniqueId = `order-${order.id}-art-${index}`;
    
    setCart(prev => {
      const exists = prev.find(item => item.articleId === itemUniqueId);
      if (exists) return prev;
      return [
        ...prev,
        {
          articleId: itemUniqueId,
          articleNum: `${isRTL ? "الصفحة" : "Page"} ${index + 1}`,
          articleTitle: order.title,
          articleText: text,
          // A visitor's number is blank (owner ٤٢٤): the title names the item then.
          lawName: orderMetaShown(order.ref) ? order.ref : order.title,
          lawSlug: `orders/${order.id}`,
          isArticleAdded: true,
          isExecRegAdded: false,
          principles: [],
          precedents: [],
        }
      ];
    });
    setCopiedDraftId(itemUniqueId);
    setTimeout(() => setCopiedDraftId(null), 2000);
  };

  // ── Current Document Meta for folder auto-add ──
  const currentDoc = useMemo(() => {
    if (!order) return null;
    return {
      slug: order.id,
      title: order.title,
      titleEn: order.title,
      catId: order.cat,
      type: "order" as const
    };
  }, [order]);

  // File 03 L9-a (lib07): the preamble without the موجز (the summary box's)
  // and with the identity card as rows; the rest is drawn by MD, never as raw text.
  const preambleView = useMemo(() => decreePreambleForDisplay(order?.preamble), [order?.preamble]);
  // Owner 1–2 Dec, item ٩: that card is no longer printed in the preamble; the
  // fields «تفاصيل المستند» lacked (published, in force, articles, status, last
  // update) join it there instead, once (decreeSideFields).
  const sideFields = useMemo(() => decreeSideFields(preambleView.card), [preambleView.card]);

  if (deviceRefusal) return <LibraryDeviceLimitPage refusal={deviceRefusal} />;

  if (!order && orderLoading) {
    return (
      <div
        role="status"
        aria-label={isRTL ? "جارٍ تحميل المستند" : "Loading the document"}
        className={`min-h-screen px-4 pt-32 pb-24 ${isDark ? "bg-[#0c0f12]" : "bg-gray-50"}`}
      >
        <div className="max-w-3xl mx-auto space-y-4 animate-pulse" aria-hidden="true">
          <div className={`h-7 w-2/3 rounded-lg ${isDark ? "bg-zinc-800" : "bg-slate-200"}`} />
          <div className={`h-4 w-1/3 rounded ${isDark ? "bg-zinc-800" : "bg-slate-200"}`} />
          <div className={`h-24 rounded-2xl ${isDark ? "bg-zinc-900" : "bg-white border border-slate-200"}`} />
          {[0, 1, 2].map((i) => (
            <div key={i} className={`h-20 rounded-2xl ${isDark ? "bg-zinc-900" : "bg-white border border-slate-200"}`} />
          ))}
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center ${isDark ? "bg-[#0c0f12] text-white" : "bg-gray-50 text-gray-900"}`}>
        <Warning size={40} className="text-amber-500 mb-4" />
        <p className="text-sm font-bold">{isRTL ? "لم يتم العثور على المستند المطلوب." : "Document not found."}</p>
        <Link href="/laws" className="mt-4 px-4 py-2 bg-[#0B3D2E] text-white rounded-xl text-xs font-bold">
          {isRTL ? "العودة للمكتبة" : "Back to Library"}
        </Link>
      </div>
    );
  }

  // Owner answer ١٨٣: pages at or past the API's unlockedCount carry no text
  // (a demo order has none, so every page is open).
  const unlockedCount = typeof order.unlockedCount === "number" ? order.unlockedCount : (order.articles?.length ?? 0);
  const isPageLocked = (idx: number) => idx >= unlockedCount;

  // ── Custom colors based on issuer ──
  const isRoyal = order.type === "royal";
  const themeClass = isRoyal
    ? isDark ? "border-[#C8A762]/30 text-[#C8A762]" : "border-[#C8A762] text-[#C8A762]"
    : isDark ? "border-emerald-500/20 text-emerald-400" : "border-emerald-200 text-[#0B3D2E]";

  const fontSizeClass = 
    fontSize === "large" ? "text-[16px] leading-[2.1]" : 
    fontSize === "xlarge" ? "text-[18px] leading-[2.3]" : 
    "text-[14px] leading-[1.8]";

  const issuerLabel = ISSUER_MAP[order.issuer]?.[isRTL ? "ar" : "en"] || order.issuer;

  return (
    <div className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12]" : "bg-gray-50"} font-sans`} dir={isRTL ? "rtl" : "ltr"}>
      <Navbar />

      <div className="flex-1 max-w-[1200px] w-full mx-auto px-4 pt-32 pb-24">
        <HighlightProvider query={highlightQuery}>
        <ScrollToFirstMark enabled={Boolean(urlQuery) && !localQuery.trim()} deps={[order.id]} />
        
        <div className="h-6" />

        {/* ── Order/Circular header banner ── */}
        <div className={`${card} ${border} p-4 mb-5`}>
          <div className={`flex items-center gap-2 text-[11px] mb-3 print:hidden ${muted}`}>
            <Link href="/laws" className="hover:underline">{isRTL ? "المكتبة القانونية" : "Legal Library"}</Link>
            <ArrowRight size={10} className={isRTL ? "rotate-180" : ""} />
            <span className={isDark ? "text-zinc-300" : "text-zinc-700"}>{issuerLabel}</span>
          </div>
          <div className="flex flex-wrap items-start gap-3 justify-between">
            <div>
              <h1 className={`text-xl font-black mb-0.5 ${isDark ? "text-white" : "text-zinc-900"}`}><Hl text={order.title} /></h1>
              {/* Owner ٤٢٤ / ٣٨٠: the number and date are a subscriber's; a
                  visitor sees the «للمشتركين» row, never a lone «•». */}
              {orderHeaderLine(order.ref, order.date) ? (
                <p className={`text-[12px] ${muted}`}>
                  {orderHeaderLine(order.ref, order.date)}
                </p>
              ) : order.officialMetaLocked ? (
                <OfficialMetaLockedRow isDark={isDark} onUnlock={() => router.push("/laws/subscribe")} textSize="text-[11px]" />
              ) : null}
            </div>
            <div className="flex gap-2 print:hidden">
              <button
                onClick={() => window.print()}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                  isDark ? "border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:bg-white/5" : "border-slate-200 text-slate-500 hover:text-slate-700 hover:bg-slate-50"
                }`}
                title={isRTL ? "طباعة القرار" : "Print Order"}
              >
                <Printer size={11} />
                <span>{isRTL ? "طباعة" : "Print"}</span>
              </button>
              <button
                onClick={handleCopyDraft}
                disabled={cart.length === 0}
                title={cart.length === 0 ? (isRTL ? "أضف مواد للمسودة أولاً" : "Add articles to the draft first") : (isRTL ? "نسخ محتوى المسودة" : "Copy draft content")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                  cart.length === 0
                    ? isDark ? "border-white/[0.04] text-zinc-700 cursor-not-allowed" : "border-slate-100 text-slate-300 cursor-not-allowed"
                    : isDark ? "border-white/[0.07] text-zinc-400 hover:text-zinc-200" : "border-slate-200 text-slate-500 hover:text-slate-700"
                }`}>
                {copiedDraft ? <><Check size={11} className="text-emerald-500" /> {isRTL ? "تم" : "Copied"}</> : <><Copy size={11} /> {isRTL ? "نسخ المسودة" : "Copy Draft"}</>}
                {cart.length > 0 && <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-amber-50 text-amber-700"}`}>{cart.length}</span>}
              </button>
              <button onClick={() => setShowCart(true)} className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-[#0B3D2E] text-white hover:opacity-90 transition">
                <Stack size={11} /> {isRTL ? "المسودة" : "Draft"}
              </button>
            </div>
          </div>
        </div>

        {/* ── شريط وضع القراءة وحجم الخط والعودة ── */}
        <div className={`relative z-45 flex flex-wrap items-center justify-between gap-4 mb-3 print:hidden ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
          <Link
            href="/laws"
            className={`inline-flex items-center gap-2 text-xs font-bold transition-all ${
              isDark ? "text-gray-400 hover:text-white" : "text-gray-600 hover:text-[#0B3D2E]"
            }`}
          >
            <ArrowRight size={14} className={isRTL ? "" : "rotate-180"} />
            {isRTL ? "العودة إلى المكتبة القانونية" : "Back to Legal Library"}
          </Link>

          <div className="flex items-center gap-4">
            <button
              onClick={() => setIsReadingMode(!isReadingMode)}
              className={`cursor-pointer flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                isReadingMode
                  ? isDark
                    ? "bg-[#C8A762] text-[#0B3D2E] border-[#C8A762]"
                    : "bg-amber-100 text-amber-800 border-amber-300 shadow-sm"
                  : isDark
                  ? "border-white/[0.07] text-zinc-400 hover:text-zinc-200"
                  : "border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <BookOpen size={13} weight={isReadingMode ? "fill" : "regular"} />
              <span>{isRTL ? (isReadingMode ? "الوضع العادي" : "وضع القراءة") : (isReadingMode ? "Standard Mode" : "Reading Mode")}</span>
            </button>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-medium">{isRTL ? "حجم الخط:" : "Font:"}</span>
              {(["normal", "large", "xlarge"] as const).map((size) => (
                <button
                  key={size}
                  onClick={() => setFontSize(size)}
                  className={`text-[10px] px-2 py-0.5 rounded-lg border transition font-semibold ${
                    fontSize === size
                      ? isDark ? "border-[#C8A762]/40 text-[#C8A762] bg-[#C8A762]/10" : "border-amber-400 text-amber-700 bg-amber-50"
                      : isDark ? "border-white/[0.06] hover:border-white/[0.12]" : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {size === "normal" ? (isRTL ? "عادي" : "A") : size === "large" ? (isRTL ? "كبير" : "A+") : (isRTL ? "ضخم" : "A++")}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`grid grid-cols-1 lg:grid-cols-12 gap-6 items-start ${isReadingMode ? "justify-center" : ""}`}>
          
          {/* RIGHT COLUMN: Identity Panel AND Index Panel */}
          {!isReadingMode && (
            <aside className="hidden lg:block lg:col-span-3 sticky top-6 z-40 space-y-3 print:hidden">
              <SidebarPanel
                isDark={isDark}
                isRTL={isRTL}
                order={order}
                issuerLabel={issuerLabel}
                fontSize={fontSize}
                setFontSize={setFontSize}
                noteText={noteText}
                setNoteText={setNoteText}
                noteSaved={noteSaved}
                handleSaveNote={handleSaveNote}
                handleClearNote={handleClearNote}
                setShowFolderModal={setShowFolderModal}
                extraFields={sideFields}
              />

              {/* Clauses Index Panel */}
              {order.articles && order.articles.length > 1 && (
                <div className={`${card} p-3`}>
                  <h3 className="text-xs font-black text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 border-b pb-2 border-black/5 dark:border-white/5 mb-2.5">
                    <Stack size={14} className="text-[#C8A762]" weight="fill" />
                    <span>{isRTL ? "صفحات المستند" : "Document Pages"}</span>
                  </h3>
                  
                  {/* Scrollable list of clauses */}
                  <div className="space-y-0.5 max-h-[50vh] overflow-y-auto">
                    {order.articles.map((art, idx) => {
                      const itemUniqueId = `order-${order.id}-art-${idx}`;
                      const label = isRTL ? `الصفحة ${idx + 1}` : `Page ${idx + 1}`;
                      const snippet = isPageLocked(idx)
                        ? (isRTL ? "للمشتركين" : "Subscribers")
                        : pageSnippet(art, 45);
                      return (
                        <button
                          key={idx}
                          onClick={() => {
                            isScrolling.current = true;
                            setActiveArtId(itemUniqueId);
                            document.getElementById(itemUniqueId)?.scrollIntoView({ behavior: "smooth", block: "center" });
                            setTimeout(() => { isScrolling.current = false; }, 1000);
                          }}
                          className={`w-full flex flex-col items-start gap-0.5 px-2 py-1.5 rounded-lg text-[11px] transition text-right ${
                            activeArtId === itemUniqueId
                              ? isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"
                              : isDark ? "text-zinc-400 hover:text-zinc-200" : "text-slate-600 hover:text-slate-800"
                          }`}
                        >
                          <span className="font-bold">{label}</span>
                          <span className="text-[9px] line-clamp-1 opacity-70">{snippet}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
          )}

          {/* CENTER COLUMN: Document Content Reading Area */}
          <div className={`nzamy-reader-container col-span-12 min-w-0 space-y-6 ${isReadingMode ? "max-w-3xl mx-auto w-full" : "lg:col-span-6"}`}>

            {/* Owner item ٩: «تفاصيل المستند» where the side card is not shown
                (a phone, or reading mode) — folded, the same rows as the card. */}
            <details
              data-testid="decree-details-folded"
              className={`${isReadingMode ? "" : "lg:hidden"} rounded-2xl border p-4 text-xs print:hidden ${
                isDark ? "bg-[#161b22]/40 border-white/[0.06]" : "bg-white border-gray-200 shadow-sm"
              }`}
            >
              <summary className={`cursor-pointer text-xs font-black ${isDark ? "text-zinc-300" : "text-gray-700"}`}>
                {isRTL ? "تفاصيل المستند" : "Document Meta"}
              </summary>
              <div className="mt-3 space-y-3">
                <DecreeMetaRows isDark={isDark} isRTL={isRTL} order={order} issuerLabel={issuerLabel} extraFields={sideFields} />
              </div>
            </details>

            {/* Owner note ٠٦: search inside this document — colours every
                match (one colour per term) without hiding any page. */}
            <div className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border transition print:hidden ${isDark ? "bg-zinc-800/60 border-white/[0.06]" : "bg-white border-slate-200 shadow-sm"}`}>
              <MagnifyingGlass size={16} className={muted} />
              <input
                type="search"
                value={localQuery}
                onChange={e => setLocalQuery(e.target.value)}
                maxLength={300}
                placeholder={isRTL ? 'ابحث داخل هذا المستند… مثال: "عزل الوكيل" + 1436' : "Search inside this document…"}
                aria-label={isRTL ? "البحث داخل هذا المستند" : "Search inside this document"}
                dir={isRTL ? "rtl" : "ltr"}
                className="flex-1 bg-transparent text-xs outline-none"
              />
            </div>
            <SearchLegendBar onClear={clearHighlight} className="sticky top-32 z-30 shadow-sm print:hidden" />
            
            {/* Header Card */}
            <div className={`p-6 md:p-8 rounded-[2rem] border shadow-sm ${
              isRoyal
                ? isDark ? "bg-[#161b22]/40 border-[#C8A762]/30" : "bg-white border-[#C8A762]/40"
                : isDark ? "bg-[#161b22]/40 border-white/[0.06]" : "bg-white border-gray-200"
            }`}>

              {/* Summary — owner ٢٦٣: the source's summary, else the short
                  موجز; no empty box when the decree has neither. */}
              {(order.summary || order.summary_brief) && (
              <div className={`p-4 rounded-2xl mb-6 text-xs leading-relaxed ${
                isDark ? "bg-white/[0.02]" : "bg-slate-50"
              } border border-dashed ${isDark ? "border-white/10" : "border-gray-200"} whitespace-pre-wrap`}>
                <span className="font-bold text-[#C8A762]">{isRTL ? "موجز المستند:\n" : "Document Summary:\n"}</span>
                {highlightQuery.trim() ? (
                  <span className={isDark ? "text-gray-300" : "text-gray-600"}><BoldHl text={order.summary || order.summary_brief || ""} /></span>
                ) : (
                <span className={isDark ? "text-gray-300" : "text-gray-600"} dangerouslySetInnerHTML={{ __html: formatBold(order.summary || order.summary_brief || "") }}></span>
                )}
              </div>
              )}

              {/* Preamble — subscribers only (owner answer ٢٢١): for everyone
                  else the API sends no text and preambleLocked, and the
                  reader shows this card. */}
              {order.preambleLocked ? (
                <div className="mb-8 print:hidden">
                  <h3 className={`text-xs font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                    {isRTL ? "الديباجة التمهيدية" : "Preamble"}
                  </h3>
                  <div className={`p-5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                    isDark ? "bg-[#0c0f12]/50 border-white/5" : "bg-slate-50/50 border-slate-100"
                  }`}>
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-400">
                      <Lock size={14} weight="fill" />
                      <span>{isRTL ? "الديباجة متاحة للمشتركين" : "The preamble is available to subscribers"}</span>
                    </div>
                    <Link
                      href="/laws/subscribe"
                      className="text-xs font-bold px-3 py-1.5 rounded-xl bg-[#C8A762] text-white hover:bg-[#b8964f] transition-colors"
                    >
                      {isRTL ? "اشترك" : "Subscribe"}
                    </Link>
                  </div>
                </div>
              ) : preambleView.text && (
                // Owner item ٩: the preamble starts with its own text — the
                // «بطاقة التعريف» table is not printed here any more; its
                // fields are in «تفاصيل المستند» (sideFields).
                <div className="mb-8 print:hidden">
                  <h3 className={`text-xs font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                    {isRTL ? "الديباجة التمهيدية" : "Preamble"}
                  </h3>
                  <div className={`p-5 rounded-2xl border space-y-4 ${
                    isDark ? "bg-[#0c0f12]/50 border-white/5 text-zinc-300" : "bg-slate-50/50 border-slate-100 text-gray-700"
                  }`}>
                    <MD text={preambleView.text} isDark={isDark} isRTL={isRTL} fontClass="text-xs leading-loose" />
                  </div>
                </div>
              )}

              {/* Clauses/Articles */}
              <div className="space-y-4">
                <h3 className={`text-xs font-black uppercase tracking-wider mb-2 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                  {isRTL ? "صفحات القرار والتعميم" : "Document Pages"}
                </h3>
                {order.articles && order.articles.length > 0 ? (
                  order.articles.map((art, idx) => {
                    const itemUniqueId = `order-${order.id}-art-${idx}`;
                    const isAdded = cart.some(item => item.articleId === itemUniqueId);
                    if (isPageLocked(idx)) {
                      // Owner answer ١٨٣: the API sends no text past the free
                      // pages, so a locked page is its number and a lock card.
                      return (
                        <div key={idx} id={itemUniqueId} className={`nzamy-reader-block p-5 rounded-2xl border ${
                          isDark ? "bg-[#0c0f12]/30 border-white/5 text-zinc-400" : "bg-white border-slate-100 text-slate-500 shadow-sm"
                        }`}>
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                            isRoyal ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          }`}>
                            {isRTL ? `الصفحة ${idx + 1}` : `Page ${idx + 1}`}
                          </span>
                          <div className="mt-3 flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-400">
                            <Lock size={14} weight="fill" />
                            {/* Owner Q101 (l12): the free pages are an admin setting (0 by
                                default), so the notice names no fixed number of pages. */}
                            <span>{isRTL ? "نص هذه الصفحة متاح لمشتركي باقة المكتبة القانونية." : "This page is for library plan subscribers."}</span>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={idx} id={itemUniqueId} className={`nzamy-reader-block p-5 rounded-2xl border transition-all ${
                        isDark 
                          ? "bg-[#0c0f12]/30 border-white/5 hover:border-white/10 text-zinc-300" 
                          : "bg-white border-slate-100 hover:border-slate-200 text-gray-700 shadow-sm"
                      } ${activeArtId === itemUniqueId ? (isDark ? "border-[#C8A762]/50" : "border-amber-400") : ""}`}>
                        <div className="flex items-start justify-between gap-4 mb-2">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                            isRoyal ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          }`}>
                            {isRTL ? `الصفحة ${idx + 1}` : `Page ${idx + 1}`}
                          </span>
                          
                          {/* Actions */}
                          <div className="flex items-center gap-1 print:hidden">
                            <button
                              onClick={() => handleCopyArt(art, idx, itemUniqueId)}
                              className={`p-1.5 rounded-lg transition-all ${isDark ? "hover:bg-white/5 text-gray-500 hover:text-white" : "hover:bg-slate-100 text-slate-400 hover:text-gray-800"}`}
                              title={isRTL ? "نسخ النص" : "Copy text"}
                            >
                              {copiedId === itemUniqueId ? (
                                <Check size={14} className="text-emerald-500" />
                              ) : (
                                <Copy size={14} />
                              )}
                            </button>
                            <button
                              onClick={() => handleAddToDraft(art, idx)}
                              className={`p-1.5 rounded-lg transition-all ${isDark ? "hover:bg-white/5 text-gray-500 hover:text-white" : "hover:bg-slate-100 text-slate-400 hover:text-gray-800"}`}
                              title={isRTL ? "إضافة للمسودة" : "Add to draft"}
                            >
                              {copiedDraftId === itemUniqueId ? (
                                <CheckCircle size={14} className="text-emerald-500" />
                              ) : isAdded ? (
                                <CheckCircle size={14} weight="fill" className="text-emerald-600" />
                              ) : (
                                <BookmarkSimple size={14} />
                              )}
                            </button>
                          </div>
                        </div>
                        {/* File 03 L9-a: a page with headings, folds or tables is drawn by MD;
                            any other page stays the plain text it was. */}
                        {hasBlockMarkup(art) ? (
                          <MD text={art} isDark={isDark} isRTL={isRTL} fontClass={fontSizeClass} />
                        ) : (
                          <p className={`${fontSizeClass} whitespace-pre-wrap font-sans`}><BoldHl text={art} /></p>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className={`p-5 rounded-2xl border ${fontSizeClass} leading-relaxed ${
                    isDark ? "bg-[#0c0f12]/30 border-white/5 text-zinc-300" : "bg-white border-slate-100 text-gray-700 shadow-sm"
                  }`}>
                    {/* Owner Q96 (l12): a موجز is drawn only when the API sends one
                        (reviewed); with none, an honest line — never an empty box. */}
                    {order.summary?.trim()
                      ? <Hl text={order.summary} />
                      : <span className={isDark ? "text-zinc-400" : "text-slate-500"}>{isRTL ? "لا تتوفر صفحات لهذا المستند بعد." : "No pages are available for this document yet."}</span>}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* LEFT COLUMN: AI Assistant & Tools */}
          {!isReadingMode && (
            <aside className="hidden lg:block lg:col-span-3 sticky top-6 z-40 space-y-3 print:hidden">
              <button
                onClick={() => setShowCommunity(true)}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl border text-[11px] font-semibold transition ${
                  isDark ? "border-indigo-500/30 text-indigo-300 bg-indigo-900/10 hover:bg-indigo-900/20" : "border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-indigo-100"
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                {isRTL ? "اسأل في المجتمع القانوني" : "Ask Legal Community"}
              </button>
              
              <LibraryAI isDark={isDark} isRTL={isRTL} />

              <ResearchWorkspace isDark={isDark} pageId={`order-${order.id}`} isRTL={isRTL} />

              {/* Related Documents Card */}
              {((lawMeta.related_systems && lawMeta.related_systems.length > 0) || 
                (lawMeta.related_principles && lawMeta.related_principles.length > 0)) && (
                <div className={`p-4 rounded-2xl border ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"} space-y-3.5`}>
                  <h3 className="text-xs font-black text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 border-b pb-2 border-black/5 dark:border-white/5">
                    <Stack size={14} className="text-[#C8A762]" weight="fill" />
                    <span>{isRTL ? "وثائق وأنظمة ذات صلة" : "Related Documents"}</span>
                  </h3>
                  
                  {/* Related Systems */}
                  {lawMeta.related_systems && lawMeta.related_systems.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-[10px] font-black text-amber-600 dark:text-amber-500/90 uppercase tracking-wider">
                        {isRTL ? "الأنظمة واللوائح المرتبطة:" : "Related Laws & Regs:"}
                      </h4>
                      <div className="flex flex-col gap-1.5">
                        {lawMeta.related_systems.map((doc, idx) => (
                          <Link
                            key={idx}
                            href={`/laws/${doc.slug}`}
                            className={`flex items-start gap-1.5 px-2 py-1.5 rounded-xl border text-[11px] font-semibold transition ${
                              isDark ? "border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.05] text-zinc-300 hover:text-white" : "border-slate-100 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-[#0B3D2E]"
                            }`}
                          >
                            <span>{doc.title}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Related Principles */}
                  {lawMeta.related_principles && lawMeta.related_principles.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-[10px] font-black text-purple-600 dark:text-purple-400/90 uppercase tracking-wider">
                        {isRTL ? "المبادئ القضائية المرتبطة:" : "Related Judicial Principles:"}
                      </h4>
                      <div className="flex flex-col gap-1.5">
                        {lawMeta.related_principles.map((doc, idx) => (
                          <Link
                            key={idx}
                            href={`/precedents/${doc.slug}`}
                            className={`flex items-start gap-1.5 px-2 py-1.5 rounded-xl border text-[11px] font-semibold transition ${
                              isDark ? "border-white/[0.05] bg-white/[0.02] hover:bg-white/[0.05] text-zinc-300 hover:text-white" : "border-slate-100 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-[#0B3D2E]"
                            }`}
                          >
                            <span>{doc.title}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </aside>
          )}
        </div>

        </HighlightProvider>
      </div>

      {/* ── Folder Selection Modal ── */}
      {currentDoc && (
        <FolderSelectionModal
          isOpen={showFolderModal}
          onClose={() => setShowFolderModal(false)}
          currentDoc={currentDoc}
        />
      )}

      {/* ── Community Question Modal ── */}
      <AnimatePresence>
        {showCommunity && (
          <CommunityQuestionModal
            isDark={isDark}
            isRTL={isRTL}
            lawName={order.title}
            onClose={() => setShowCommunity(false)}
          />
        )}
      </AnimatePresence>



      <Footer />
      
      {showCart && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowCart(false)}
            className="fixed inset-0 z-[10000] bg-black/40 backdrop-blur-[2px]"
          />
          <DraftDrawer
            cart={cart}
            onRemoveArticle={removeArticle}
            onClearAll={clearAll}
            onClose={() => setShowCart(false)}
            isDark={isDark}
            isRTL={isRTL}
          />
        </>
      )}

      {/* Item 94: a failed cart save is shown once, by the global
          FloatingButtons (the cart is one shared store, useDraftCart). */}
      <PrintWatermark isRTL={isRTL} />
    </div>
  );
}
