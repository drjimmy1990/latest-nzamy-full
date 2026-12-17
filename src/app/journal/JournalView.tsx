"use client";

/**
 * JournalView — the /journal page body (owner Q190–Q195, batch l13; the
 * approved look of the library/journal delivery of 30 Nov, batch l21):
 * a picture header from the newest issue's banner, «خط النفاذ» (when each
 * rule takes effect), «أبرز العدد» (three large items), the rest as picture
 * cards with a date stamp, a filter by library section, the issue's cover
 * and share card, and the monthly issues.
 *
 * The mock-up (journal/mockup/journal_mockup.html) switched visitor /
 * subscriber with a button for display only. Here the SERVER decides: it
 * renders ONLY what the server sent, and a visitor's entries carry the
 * title, the date and the picture and nothing else (shapeEntryForViewer) —
 * the impact, the effective date, the badge, the section and the links never
 * reach his browser, so neither the ruler nor the section filter can show.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { Newspaper, FilePdf } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useRiyadhToday } from "@/hooks/useRiyadhToday";
import JournalTabs from "@/components/journal/JournalTabs";
import JournalNewsletterButton from "@/components/journal/JournalNewsletterButton";
import {
  JOURNAL_BADGES,
  VISITOR_LOCK_NOTE_AR,
  dateAr,
  dayStampAr,
  daysLeftAr,
  issuePaths,
  periodLabelAr,
  sectionLabel,
  storedLibraryLinks,
  toArabicCount,
  type JournalViewer,
  type PublicJournalEntry,
} from "@/lib/journal/journal";

export interface JournalIssueView {
  id: string;
  period_month: string;
  title: string;
  coverPath: string | null;
  bannerPath: string | null;
  socialPath: string | null;
  openToRegistered: boolean;
}

interface Props {
  state: "ok" | "disabled" | "error";
  viewer: JournalViewer;
  entries: PublicJournalEntry[];
  issues: JournalIssueView[];
  latest?: JournalIssueView | null;
  featuredIds?: string[];
  signedIn: boolean;
  /** An admin looking at the page while the switch is off (or as a visitor). */
  preview?: "off" | "as_visitor" | null;
}

/** Short name for a ruler stop: the title up to «الصادر …», at most six words. */
function shortTitle(t: string): string {
  const head = t.split(/ الصادر| \(م|، المعتمدة|، و/)[0];
  return head.length > 46 ? `${head.split(" ").slice(0, 6).join(" ")}…` : head;
}

export default function JournalView({ state, viewer, entries, issues, latest = null, featuredIds = [], signedIn, preview = null }: Props) {
  const { isDark } = useTheme();
  const today = useRiyadhToday();
  const [section, setSection] = useState<string>("");
  const [flash, setFlash] = useState<string | null>(null);

  // The delivery's palette: paper #F6F7F5 / ink #0C0F12, cards white / #161B22.
  const tone = (dark: string, light: string) => (isDark ? dark : light);
  const c = {
    bg: tone("bg-[#0C0F12]", "bg-[#F6F7F5]"),
    card: tone("bg-[#161B22] border-[#2a333b]", "bg-white border-[#dfe5e0]"),
    fg: tone("text-[#eef1ef]", "text-[#14201b]"),
    mut: tone("text-[#9dada6]", "text-[#56665f]"),
    line: tone("border-[#2a333b]", "border-[#dfe5e0]"),
    gold: tone("text-[#d9bd80]", "text-[#7D5F1C]"),
  };
  const heading = { fontFamily: "var(--font-heading)" } as const;
  const mono = { fontFamily: "var(--font-mono)" } as const;

  const subscriber = viewer === "subscriber";
  const anyFull = entries.some((e) => e.impactLines !== undefined);
  const sections = useMemo(() => {
    const seen: string[] = [];
    for (const e of entries) if (e.sectionCode && !seen.includes(e.sectionCode)) seen.push(e.sectionCode);
    return seen;
  }, [entries]);
  const shown = section ? entries.filter((e) => e.sectionCode === section) : entries;
  const featured = shown.filter((e) => featuredIds.includes(e.id)).sort((a, b) => featuredIds.indexOf(a.id) - featuredIds.indexOf(b.id));
  const rest = shown.filter((e) => !featuredIds.includes(e.id));
  const ruler = entries
    .filter((e) => e.effectiveOn)
    .sort((a, b) => (a.effectiveOn ?? "").localeCompare(b.effectiveOn ?? ""));

  function go(id: string) {
    setSection("");
    requestAnimationFrame(() => {
      document.getElementById(`j-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlash(id);
      setTimeout(() => setFlash(null), 1800);
    });
  }

  function details(it: PublicJournalEntry, previewLines: number) {
    // A visitor's item has no impactLines key at all: the lock note, nothing else.
    if (it.impactLines === undefined) {
      return <p className={`mt-2 rounded-xl border border-dashed border-[#C8A762] px-3 py-2 text-[13px] ${c.mut}`}>{VISITOR_LOCK_NOTE_AR}</p>;
    }
    const links = storedLibraryLinks(it.libraryLinks);
    const laws = links.filter((l) => !l.article);
    const arts = links.filter((l) => l.article);
    const head = it.impactLines.slice(0, previewLines);
    const more = it.impactLines.slice(previewLines);
    return (
      <>
        <p className={`text-[12.5px] ${c.mut}`}>
          {it.badge && JOURNAL_BADGES[it.badge] && (
            <span className="me-1.5 inline-block rounded border border-[#C8A762] bg-[#0B3D2E] px-2 text-[11.5px] font-bold text-[#f0dcab]">
              {JOURNAL_BADGES[it.badge]}
            </span>
          )}
          {it.issuingBody}
          {it.sectionCode ? ` · ${sectionLabel(it.sectionCode)}` : ""}
        </p>
        {it.effectiveOn && <p className={`text-[12.5px] ${c.mut}`}>تاريخ النفاذ: {dateAr(it.effectiveOn)}</p>}
        {head.length > 0 && (
          <ul className="my-2 list-disc ps-5 text-sm marker:text-[#C8A762]">
            {head.map((l, i) => (
              <li key={i} className="mb-1">{l}</li>
            ))}
          </ul>
        )}
        <details className="mt-1">
          <summary className={`cursor-pointer text-[13.5px] font-bold ${c.gold}`}>{previewLines ? "بقية الأثر والروابط" : "الأثر العملي والروابط"}</summary>
          {more.length > 0 && (
            <ul className="my-2 list-disc ps-5 text-sm marker:text-[#C8A762]">
              {more.map((l, i) => (
                <li key={i} className="mb-1">{l}</li>
              ))}
            </ul>
          )}
          <div className={`mt-2 flex flex-col gap-2 border-t pt-2 text-[13.5px] ${c.line}`}>
            {laws.map((l) => (
              <Link key={l.url} href={l.url} className="block rounded-lg bg-[#0B3D2E] px-3 py-1.5 font-bold text-white hover:bg-[#0F5A43]">
                على نظامي: {l.label}
              </Link>
            ))}
            {arts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {arts.map((l) => (
                  <Link key={l.url} href={l.url} className={`rounded-full border border-[#C8A762] px-3 text-[12.5px] ${c.gold}`}>
                    {l.label}
                  </Link>
                ))}
              </div>
            )}
            {it.sourceUrl && (
              <a href={it.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className={`underline ${c.gold}`}>
                المصدر الرسمي
              </a>
            )}
          </div>
        </details>
      </>
    );
  }

  const ring = (id: string) => (flash === id ? "outline outline-[3px] outline-offset-[3px] outline-[#C8A762]" : "");

  return (
    <main dir="rtl" className={`min-h-screen pb-20 ${c.bg} ${c.fg}`}>
      {/* ── header ── */}
      {state === "ok" && latest?.bannerPath ? (
        <header className="relative flex min-h-[420px] items-end overflow-hidden bg-[#0B3D2E] pt-24 text-[#F6F7F5] md:min-h-[540px]">
          {/* eslint-disable-next-line @next/next/no-img-element -- a hosted /journal/ banner */}
          <img src={latest.bannerPath} alt="" className="absolute inset-0 h-full w-full object-cover object-left" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#06150f]/95 via-[#06150f]/40 to-transparent" aria-hidden />
          <div className="relative z-[1] mx-auto w-full max-w-[1040px] px-4 py-9">
            <h1 className="max-w-[11em] text-4xl font-black md:text-6xl" style={heading}>مجلة نظامي التشريعية</h1>
            <p className="mt-2 text-sm text-[#e4cf9c] md:text-base">
              عدد {periodLabelAr(latest.period_month)} · {toArabicCount(entries.length)} من الأخبار التشريعية
            </p>
          </div>
        </header>
      ) : (
        <header className="mx-auto max-w-[1040px] px-4 pt-28">
          <div className="flex items-center gap-3">
            <Newspaper size={28} weight="duotone" className="text-[#C8A762]" />
            <h1 className="text-3xl font-black" style={heading}>المجلة التشريعية</h1>
          </div>
          <p className={`mt-2 text-sm leading-relaxed ${c.mut}`}>
            أحدث الأخبار التشريعية في المملكة، يراجعها فريق المنصة قبل نشرها، وعدد شهري يصدر أول كل شهر ميلادي.
          </p>
        </header>
      )}

      <div className="mx-auto max-w-[1040px] space-y-8 px-4 pt-6">
        {preview && (
          <div role="status" className="rounded-2xl border border-dashed border-[#C8A762] p-4 text-sm">
            {preview === "off"
              ? "معاينة للمسؤول: المجلة مطفأة، فلا يرى هذه الصفحة غيرك، ويرى الزوار «قيد التفعيل». تظهر هنا الأخبار والأعداد المعتمدة فقط."
              : "معاينة للمسؤول: هذه الصفحة كما يراها زائر غير مسجّل."}{" "}
            <Link href={preview === "as_visitor" ? "/journal" : "/journal?view=visitor"} className="font-bold underline">
              {preview === "as_visitor" ? "العودة إلى عرض المشترك" : "اعرضها كما يراها الزائر"}
            </Link>
          </div>
        )}

        <JournalTabs active="issue" />

        {state === "disabled" && (
          <div className={`rounded-2xl border p-5 ${c.card}`} role="status">
            <p className="font-bold">المجلة التشريعية قيد التفعيل.</p>
            <p className={`mt-1 text-sm ${c.mut}`}>ستُفتح قريباً.</p>
          </div>
        )}

        {state === "error" && (
          <div className={`rounded-2xl border p-5 ${c.card}`} role="alert">
            <p className="font-bold">تعذّر عرض المجلة الآن.</p>
            <p className={`mt-1 text-sm ${c.mut}`}>حاول بعد قليل.</p>
          </div>
        )}

        {state === "ok" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {!subscriber ? (
                <p className={`text-sm ${c.mut}`}>
                  {anyFull ? "العدد مفتوح كاملاً للحسابات المسجّلة لفترة محدودة. " : ""}
                  يرى المشتركون في مكتبة نظامي مع كل خبر شارته وتاريخ نفاذه وأثره وروابطه إلى المكتبة.{" "}
                  {signedIn ? (
                    <Link href="/laws/subscribe" className="font-bold underline">اشترك في المكتبة</Link>
                  ) : (
                    <Link href="/login?from=/journal" className="font-bold underline">سجّل الدخول</Link>
                  )}
                </p>
              ) : (
                <span />
              )}
              <JournalNewsletterButton />
            </div>

            {/* top-24: under the site's fixed bar (it ends at about 82px), which covered half of this one.
                ── section filter (only the sections that have news; never for a visitor: no section reaches him) ── */}
            {sections.length > 1 && (
              <nav aria-label="القسم" className={`sticky top-24 z-[5] -mx-4 flex flex-wrap gap-2 border-b px-4 py-2 ${c.card}`}>
                {["", ...sections].map((s) => (
                  <button
                    key={s || "all"}
                    type="button"
                    aria-pressed={section === s}
                    onClick={() => setSection(s)}
                    className={`rounded-full border px-3.5 py-0.5 text-[13px] ${
                      section === s ? "border-[#C8A762] bg-[#0B3D2E] text-[#F6F7F5]" : `${c.line} ${c.fg}`
                    }`}
                  >
                    {s ? sectionLabel(s) : "الكل"}
                  </button>
                ))}
              </nav>
            )}

            {entries.length === 0 && <p className={`text-sm ${c.mut}`}>لا توجد أخبار منشورة بعد.</p>}

            {/* ── «خط النفاذ»: only items whose effective date the server sent ── */}
            {ruler.length > 0 && (
              <section aria-label="خط النفاذ">
                <h2 className="text-2xl font-extrabold" style={heading}>
                  خط النفاذ
                  <small className={`block text-[13px] font-normal ${c.mut}`}>متى يبدأ كل حكم؟ اضغط التاريخ للانتقال إلى خبره.</small>
                </h2>
                <div className="mt-3 overflow-x-auto rounded-2xl border border-[#C8A762] bg-[#0B3D2E] text-[#F6F7F5]">
                  <div className="flex min-w-max px-3.5 pb-3.5 pt-4">
                    {ruler.map((it) => {
                      const st = dayStampAr(it.effectiveOn!);
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => go(it.id)}
                          className="relative flex w-[132px] flex-col gap-0.5 border-t-2 border-[#C8A762] px-3 pb-0.5 pt-3.5 text-right leading-relaxed hover:bg-[#0F5A43]"
                        >
                          <span aria-hidden className="absolute -top-2 right-3 h-3 w-3 rotate-45 bg-[#C8A762]" />
                          <b className="text-[19px] text-[#e9d199]" style={mono}>{st ? `${st.day} ${st.month}` : it.effectiveOn}</b>
                          <span className="text-[11.5px]">
                            {st?.year}
                            {today ? ` · ${daysLeftAr(it.effectiveOn, today)}` : ""}
                          </span>
                          <em className="text-[12px] not-italic opacity-90">{shortTitle(it.title)}</em>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* ── «أبرز العدد» ── */}
            {featured.length > 0 && (
              <section aria-label="أبرز العدد" className="space-y-4">
                <h2 className="text-2xl font-extrabold" style={heading}>أبرز العدد</h2>
                {featured.map((it, i) => (
                  <article
                    key={it.id}
                    id={`j-${it.id}`}
                    className={`grid scroll-mt-20 overflow-hidden rounded-[20px] border md:grid-cols-[1.15fr_1fr] ${c.card} ${ring(it.id)}`}
                  >
                    <div className={`relative aspect-video md:aspect-auto md:min-h-[260px] ${i % 2 ? "md:order-2" : ""}`}>
                      {it.imagePath && (
                        // eslint-disable-next-line @next/next/no-img-element -- a hosted /journal/ picture
                        <img src={it.imagePath} alt="" className="absolute inset-0 h-full w-full object-cover" />
                      )}
                    </div>
                    <div className="min-w-0 break-words p-5">
                      <h3 className="text-xl font-extrabold leading-relaxed" style={heading}>{it.title}</h3>
                      <p className={`my-1 text-[12.5px] ${c.mut}`}>تاريخ الخبر: {dateAr(it.publishedOn)}</p>
                      {details(it, 2)}
                    </div>
                  </article>
                ))}
              </section>
            )}

            {/* ── «بقية العدد» ── */}
            {rest.length > 0 && (
              <section aria-label={featured.length ? "بقية العدد" : "الأخبار"} className="space-y-3">
                <h2 className="text-2xl font-extrabold" style={heading}>{featured.length ? "بقية العدد" : "الأخبار"}</h2>
                <div className="grid items-start gap-3.5 md:grid-cols-2">
                  {rest.map((it) => {
                    const eff = it.effectiveOn ?? null;
                    const st = dayStampAr(eff ?? it.publishedOn);
                    return (
                      <article key={it.id} id={`j-${it.id}`} className={`flex min-w-0 scroll-mt-20 flex-col overflow-hidden rounded-2xl border ${c.card} ${ring(it.id)}`}>
                        <div className="relative aspect-video bg-[#0B3D2E]">
                          {it.imagePath && (
                            // eslint-disable-next-line @next/next/no-img-element -- a hosted /journal/ picture
                            <img src={it.imagePath} alt="" loading="lazy" className="block h-full w-full object-cover" />
                          )}
                          {st && (
                            <div className="absolute bottom-3 right-3 flex min-w-[78px] flex-col items-center rounded-[10px] border border-[#C8A762] bg-[#0B3D2E] px-2 py-1.5 text-[11.5px] leading-snug text-[#F6F7F5]">
                              <span>{eff ? "النفاذ" : "النشر"}</span>
                              <b className="text-2xl text-[#e9d199]" style={mono}>{st.day}</b>
                              <span>{st.month}</span>
                              <span style={mono}>{st.year}</span>
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 break-words p-5">
                          <h3 className="text-[16.5px] font-bold leading-relaxed" style={heading}>{it.title}</h3>
                          <p className={`my-1 text-[12.5px] ${c.mut}`}>تاريخ الخبر: {dateAr(it.publishedOn)}</p>
                          {details(it, 0)}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ── the newest issue's artwork ── */}
            {latest && (latest.coverPath || latest.socialPath) && (
              <section aria-label="أغلفة العدد" className="space-y-3">
                <h2 className="text-2xl font-extrabold" style={heading}>
                  أغلفة العدد
                  <small className={`block text-[13px] font-normal ${c.mut}`}>غلاف العدد وبطاقة المشاركة.</small>
                </h2>
                <div className="grid items-start gap-4 sm:grid-cols-2 md:grid-cols-3">
                  {latest.coverPath && (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element -- a hosted /journal/ cover */}
                      <img src={latest.coverPath} alt="غلاف العدد" loading="lazy" className={`block w-full rounded-xl border ${c.line}`} />
                      <figcaption className={`text-[12.5px] ${c.mut}`}>غلاف العدد</figcaption>
                    </figure>
                  )}
                  {latest.socialPath && (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element -- a hosted /journal/ share card */}
                      <img src={latest.socialPath} alt="بطاقة المشاركة" loading="lazy" className={`block w-full rounded-xl border ${c.line}`} />
                      <figcaption className={`text-[12.5px] ${c.mut}`}>
                        بطاقة المشاركة —{" "}
                        <a href={latest.socialPath} download className="underline">تنزيل</a>
                      </figcaption>
                    </figure>
                  )}
                </div>
              </section>
            )}

            {/* ── the monthly issues ── */}
            <section aria-label="الأعداد الشهرية" className="space-y-3">
              <h2 className="text-2xl font-extrabold" style={heading}>الأعداد الشهرية</h2>
              {issues.length === 0 && <p className={`text-sm ${c.mut}`}>لم يصدر عدد بعد.</p>}
              {issues.map((iss) => {
                const paths = issuePaths(iss.id);
                return (
                  <div key={iss.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${c.card}`}>
                    <div className="flex items-center gap-3">
                      {iss.coverPath && (
                        // eslint-disable-next-line @next/next/no-img-element -- a hosted /journal/ cover
                        <img src={iss.coverPath} alt="" loading="lazy" width={44} height={62} className={`h-[62px] w-[44px] rounded border object-cover ${c.line}`} />
                      )}
                      <div>
                        <p className="font-bold">{iss.title}</p>
                        <p className={`text-sm ${c.mut}`}>{periodLabelAr(iss.period_month)}</p>
                      </div>
                    </div>
                    <div className="flex gap-3 text-sm">
                      <a href={paths.page} className="font-bold underline">قراءة العدد</a>
                      <a href={paths.pdf} className="inline-flex items-center gap-1 underline">
                        <FilePdf size={16} /> PDF
                      </a>
                    </div>
                  </div>
                );
              })}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
