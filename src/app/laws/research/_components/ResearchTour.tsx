"use client";

/**
 * «جولة في الواجهة» (owner file 11 item 2, V3 phase A3): the guidance that used
 * to sit inside the answer («المصادر — اضغط مصدراً…») moves into a closable
 * four-card spotlight tour. The prototype's cards 3–4 described listening and
 * attachments, which are not built (phases C/D/F); these four describe what
 * the page does today. «إغلاق وعدم الإظهار» is remembered in this browser
 * (try/catch: a blocked storage only means the tour may show again).
 * l26 (owner 4 Dec: the tour covered the question box again after a close):
 * EVERY close is remembered — the X, the backdrop, Escape and «تم» too — so
 * it opens by itself once; «جولة في الواجهة» still opens it on request.
 * l27 (owner 6 Dec §٥.١, screenshot 01: the gold frame in one place, the card
 * in another): the frame and the card follow the target as drawn — measured
 * again when the target, the page or the card change size, on scroll and on
 * resize — and the card is placed from its real size (researchTourPlacement.ts:
 * under the target, else above, always on screen, right-aligned in RTL). The
 * target is the newest answer, not the first one on the page.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { X } from "@phosphor-icons/react";
import { placeTourCard } from "./researchTourPlacement";

export const TOUR_HIDDEN_KEY = "nzamy_research_tour_hidden_v1";

export const TOUR_STEPS = [
  {
    target: "sources",
    title: "مصادر الإجابة وحالة سريانها",
    desc: "كل رقم في الإجابة وكل مصدر تحتها يفتح النص الرسمي وحالة سريانه في لوحة جانبية دون مغادرة إجابتك، ومنها تسأل عنه أو تحفظه في مسودة التجميع.",
  },
  {
    target: "answer",
    title: "ظلّل أي عبارة لتسأل عنها",
    desc: "ظلّل جملة من الإجابة ليظهر شريط «اسأل عن الجزئية» و«الدفوع المضادة»، فيكتب السؤال في خانة البحث لتراجعه قبل الإرسال.",
  },
  {
    target: "actions",
    title: "النسخ وملف Word والصائغ",
    desc: "انسخ الإجابة صافية بلا أرقام المصادر، أو صدّرها ملف Word، أو أرسلها إلى الصائغ القانوني إن كان متاحاً لحسابك.",
  },
  {
    target: "composer",
    title: "نطاق البحث وسؤالك",
    desc: "اختر نطاق البحث: المكتبة كلها أو الأنظمة أو المبادئ، ثم اكتب سؤالك. تتابع مراحل البحث حيّة أثناء العمل، وتنطوي في «خطوات البحث» عند وصول الجواب.",
  },
] as const;

export function readTourHidden(): boolean {
  try {
    return window.localStorage.getItem(TOUR_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function writeTourHidden(): void {
  try {
    window.localStorage.setItem(TOUR_HIDDEN_KEY, "1");
  } catch {
    /* storage blocked: the tour may show again next time */
  }
}

/** The target as drawn now, and whether its text runs right to left. */
type Box = { top: number; left: number; width: number; height: number; rtl: boolean } | null;
type Size = { width: number; height: number };

const sameBox = (a: Box, b: Box) =>
  a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height && a.rtl === b.rtl);
const sameSize = (a: Size | null, b: Size | null) => a === b || (!!a && !!b && a.width === b.width && a.height === b.height);

/** After a step change the page may still move (a smooth scroll, a late layout): watched this long, frame by frame. */
const SETTLE_MS = 700;

export function ResearchTour({ open, onClose, isDark }: { open: boolean; onClose: () => void; isDark: boolean }) {
  const [idx, setIdx] = useState(0);
  const [box, setBox] = useState<Box>(null);
  const [cardSize, setCardSize] = useState<Size | null>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const step = TOUR_STEPS[idx];

  useEffect(() => { if (open) setIdx(0); }, [open]);

  // l27 (owner 6 Dec §٥.١): the LAST match — the newest answer, its sources and
  // its actions — not the first (oldest) one on the page.
  const findTarget = useCallback((): HTMLElement | null => {
    const all = document.querySelectorAll<HTMLElement>(`[data-research="${step.target}"]`);
    return all.length > 0 ? all[all.length - 1] : null;
  }, [step.target]);

  // Everything read as drawn at this moment: the target, the card and the screen.
  const measure = useCallback(() => {
    const card = cardRef.current?.getBoundingClientRect();
    const nextCard = card ? { width: card.width, height: card.height } : null;
    setCardSize((prev) => (sameSize(prev, nextCard) ? prev : nextCard));
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
    setViewport((prev) => (prev.width === vw && prev.height === vh ? prev : { width: vw, height: vh }));
    const el = findTarget();
    const r = el?.getBoundingClientRect();
    const next: Box = el && r && (r.width > 0 || r.height > 0)
      ? { top: r.top, left: r.left, width: r.width, height: r.height, rtl: getComputedStyle(el).direction !== "ltr" }
      : null;
    setBox((prev) => (sameBox(prev, next) ? prev : next));
  }, [findTarget]);

  // One measure per frame at most, however many events arrive.
  const schedule = useCallback(() => {
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      measure();
    });
  }, [measure]);

  useLayoutEffect(() => {
    if (!open) return;
    findTarget()?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    measure();
    // Size changes of the target, the page and the card itself; the target is
    // looked up again on every change (a new answer replaces the newest one).
    let watched: HTMLElement | null = null;
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => schedule());
    const watchTarget = () => {
      const el = findTarget();
      if (el === watched) return;
      if (watched) ro?.unobserve(watched);
      if (el) ro?.observe(el);
      watched = el;
    };
    ro?.observe(document.documentElement);
    if (cardRef.current) ro?.observe(cardRef.current);
    watchTarget();
    const onChange = () => {
      watchTarget();
      schedule();
    };
    window.addEventListener("resize", onChange);
    window.addEventListener("scroll", onChange, true);
    // A layout that moves the target without resizing anything (a bar loading
    // above it, the smooth scroll ending): followed frame by frame for a moment.
    const until = performance.now() + SETTLE_MS;
    let settle = 0;
    const follow = () => {
      watchTarget();
      measure();
      if (performance.now() < until) settle = window.requestAnimationFrame(follow);
    };
    settle = window.requestAnimationFrame(follow);
    return () => {
      ro?.disconnect();
      window.cancelAnimationFrame(settle);
      window.cancelAnimationFrame(frame.current);
      frame.current = 0;
      window.removeEventListener("resize", onChange);
      window.removeEventListener("scroll", onChange, true);
    };
  }, [open, step.target, findTarget, measure, schedule]);

  const close = useCallback(() => {
    writeTourHidden();
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open) return null;

  const cardW = 340;
  const pad = 6;
  // No target on the page (no answer yet): the card in the middle of the screen.
  let cardStyle: CSSProperties = { top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: `min(${cardW}px, calc(100vw - 24px))` };
  if (box) {
    // Anchored to the target from the card's real size (researchTourPlacement.ts);
    // hidden for the one frame before the card is measured, never shown astray.
    const place = cardSize && viewport.width > 0 ? placeTourCard(box, cardSize, viewport, box.rtl) : null;
    cardStyle = place
      ? { top: place.top, left: place.left, width: `min(${cardW}px, calc(100vw - 24px))` }
      : { top: 0, left: 0, width: `min(${cardW}px, calc(100vw - 24px))`, visibility: "hidden" };
  }
  const last = idx === TOUR_STEPS.length - 1;
  const btn = "transition-transform motion-safe:active:scale-[0.97]";

  return (
    <div className="fixed inset-0 z-[90]" dir="rtl">
      <div className="absolute inset-0 bg-black/25" onClick={close} aria-hidden="true" />
      {box && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-2xl transition-all duration-300"
          style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2, boxShadow: "0 0 0 2px #C8A762, 0 0 0 9999px rgba(0,0,0,0.18)" }}
        />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="research-tour-title"
        className={`absolute space-y-2.5 rounded-2xl border p-4 shadow-2xl ${isDark ? "border-[#C8A762]/45 bg-[#11171a] text-zinc-100" : "border-[#C8A762]/50 bg-white text-slate-800"}`}
        style={cardStyle}
      >
        <div className="flex items-center justify-between">
          <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ background: "rgba(200,167,98,0.14)", color: "#C8A762" }}>
            خطوة {["١", "٢", "٣", "٤"][idx]} من ٤
          </span>
          <button type="button" onClick={close} aria-label="إغلاق الجولة" className={`rounded-lg border p-1 ${btn} ${isDark ? "border-white/10" : "border-slate-200"}`}>
            <X size={12} />
          </button>
        </div>
        <h4 id="research-tour-title" className="text-[14px] font-bold">{step.title}</h4>
        <p className={`text-[12.5px] leading-relaxed ${isDark ? "text-zinc-300" : "text-slate-600"}`}>{step.desc}</p>
        <div className="flex items-center justify-between pt-1">
          <button type="button" onClick={close} className={`text-[12px] hover:underline ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
            إغلاق وعدم الإظهار
          </button>
          <div className="flex items-center gap-1.5">
            {idx > 0 && (
              <button type="button" onClick={() => setIdx((i) => i - 1)} className={`rounded-xl border px-3 py-1.5 text-[12px] font-semibold ${btn} ${isDark ? "border-white/10" : "border-slate-200"}`}>
                السابق
              </button>
            )}
            <button
              type="button"
              onClick={() => (last ? close() : setIdx((i) => i + 1))}
              className={`rounded-xl px-3.5 py-1.5 text-[12px] font-bold text-white ${btn}`}
              style={{ background: "#0B3D2E" }}
            >
              {last ? "تم" : "التالي"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
