"use client";

/**
 * «مقاعد المكتبة» — the named library seats of a firm, company, government
 * body or association (release 30, track B; owner v9, 16 Dec 2026: decision
 * 3, file 08, OWN16-15). One screen for the four dashboards:
 *   - every seat: its holder by name (or «غير مسند»), its end date, its state,
 *     the replacements left; assign / replace / withdraw;
 *   - the rules, stated on the screen (one holder per seat, one seat per
 *     person, no shared accounts, two replacements per period);
 *   - buy more: the count only — the price shown here is the server's rate
 *     (`seatRate`: 1,990 a seat for a firm on a running bundle, else the public
 *     ladder from the held positions; owner v10, 19 Dec 2026), and no price at
 *     all when it could not be read; the checkout prices it again on the
 *     server.
 *   - renew (release 33; owner v10, R30 Q9): an extra seat that is due shows its
 *     own price, as the checkout will charge it, and «تجديد».
 * Every decision is the server's (/api/v1/library-seats → 20270119_60).
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  LIBRARY_SEAT_BUNDLE_FIRM_AR,
  LIBRARY_SEAT_ENTITY_NOTICE_AR,
  LIBRARY_SEAT_LADDER_AR,
  LIBRARY_SEAT_ONLINE_MAX_POSITION,
  LIBRARY_SEAT_RULES_AR,
  librarySeatAboveMaxAr,
  librarySeatsCheckoutHref,
  librarySeatsQuote,
  type LibrarySeatRate,
} from "@/lib/pricing/librarySeats";
import { formatSarAmount } from "@/lib/pricing/priceBook";

type SeatRow = {
  id: string;
  slot: number;
  position: number;
  source: "bundle" | "extra" | string;
  starts_at: string;
  ends_at: string;
  holder_user_id: string | null;
  holder_name: string | null;
  holder_active: boolean | null;
  replacements_used: number;
  state: "active" | "upcoming" | "ended" | "closed" | string;
  /** Paid in gateway TEST mode: held by a test account only (review, release 30). */
  test?: boolean;
};
type Member = { user_id: string; name: string | null; eligible: boolean };
type Overview = { entity_kind: string; entity_id: string; held: number; seats: SeatRow[]; members: Member[] };

/** An extra seat due for renewal and its price (null: not known, ask us); from the server. */
type Renewal = { seatId: string; priceSar: number | null; closesOn: string };

type Load =
  | { kind: "loading" }
  | { kind: "error"; message: string; forbidden?: boolean }
  | { kind: "ready"; overview: Overview; canBuy: boolean; rate: LibrarySeatRate | null; renewals: Renewal[] | null };

const CARD = "rounded-2xl border border-zinc-200 bg-white p-5 text-zinc-900 shadow-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 sm:p-6";
const MUTED = "text-sm text-zinc-600 dark:text-zinc-400";
const PRIMARY = "inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#0E4D3A] disabled:opacity-60 dark:bg-[#C8A762] dark:text-zinc-900 dark:hover:bg-[#d6b877]";
const SECONDARY = "inline-flex items-center justify-center rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 transition-colors hover:border-zinc-400 disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-200 dark:hover:border-zinc-500";
const FAILED_AR = "تعذّر تحميل مقاعد المكتبة، حاول مرة أخرى بعد قليل";
const LIBRARY_SEATS_PRICE_FAILED_AR = "تعذّر حساب سعر المقاعد الإضافية الآن، حاول مرة أخرى بعد قليل";
/** The server's rate; anything else is «not read»: no price is shown. */
const rateOf = (v: unknown): LibrarySeatRate | null => (v === "firm_bundle" || v === "ladder" ? v : null);

const LIBRARY_SEATS_RENEWALS_FAILED_AR = "تعذّر الآن معرفة المقاعد التي يحين تجديدها، حدّث الصفحة بعد قليل";

const DIGITS = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)]);
const dateAr = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t)
    ? new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-arab", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(new Date(t))
    : "—";
};
const STATE_AR: Record<string, string> = { active: "سارٍ", upcoming: "يبدأ لاحقاً", ended: "انتهت مدته", closed: "مغلق" };
const SOURCE_AR: Record<string, string> = { bundle: "من الباقة", extra: "مقعد إضافي" };

export default function LibrarySeatsManager({ backHref }: { backHref: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [count, setCount] = useState(1);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/library-seats", { cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as { overview?: Overview; canBuy?: boolean; seatRate?: unknown; renewals?: Renewal[] | null; error?: string };
      if (res.ok && body.overview) setLoad({ kind: "ready", overview: body.overview, canBuy: body.canBuy !== false, rate: rateOf(body.seatRate), renewals: body.renewals ?? null });
      else setLoad({ kind: "error", message: body.error ?? FAILED_AR, forbidden: res.status === 403 });
    } catch {
      setLoad({ kind: "error", message: FAILED_AR });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function change(seatId: string, action: "assign" | "withdraw") {
    const holderUserId = choice[seatId];
    if (action === "assign" && !holderUserId) {
      setNotice({ tone: "error", text: "اختر العضو الذي يحمل المقعد أولاً" });
      return;
    }
    setBusy(seatId);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/library-seats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "assign" ? { action, seatId, holderUserId } : { action, seatId }),
      });
      const body = (await res.json().catch(() => ({}))) as { overview?: Overview; canBuy?: boolean; seatRate?: unknown; renewals?: Renewal[] | null; error?: string };
      if (!res.ok) {
        setNotice({ tone: "error", text: body.error ?? FAILED_AR });
      } else {
        setNotice({ tone: "ok", text: action === "assign" ? "تم إسناد المقعد" : "تم سحب المقعد، وأُغلق وصول صاحبه" });
        if (body.overview) setLoad({ kind: "ready", overview: body.overview, canBuy: body.canBuy !== false, rate: rateOf(body.seatRate), renewals: body.renewals ?? null });
        else await refresh();
      }
    } catch {
      setNotice({ tone: "error", text: FAILED_AR });
    } finally {
      setBusy(null);
    }
  }

  if (load.kind === "loading") {
    return (
      <div className={CARD} role="status" aria-live="polite">
        <p className={MUTED}>جارٍ تحميل مقاعد المكتبة…</p>
      </div>
    );
  }
  if (load.kind === "error") {
    return (
      <div className={CARD} role="alert">
        <h1 className="text-lg font-bold">مقاعد المكتبة</h1>
        <p className={`mt-2 ${MUTED}`}>{load.message}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {load.forbidden ? null : (
            <button type="button" className={SECONDARY} onClick={() => { setLoad({ kind: "loading" }); void refresh(); }}>
              إعادة المحاولة
            </button>
          )}
          <Link href={backHref} className={SECONDARY}>العودة إلى لوحة التحكم</Link>
        </div>
      </div>
    );
  }

  const { overview, canBuy, rate, renewals } = load;
  const eligible = overview.members.filter((m) => m.eligible);
  const quote = librarySeatsQuote(overview.held, count, rate ?? "ladder");
  const aboveMaxAr = librarySeatAboveMaxAr(rate ?? "ladder");
  const maxMore = Math.max(0, LIBRARY_SEAT_ONLINE_MAX_POSITION - overview.held);

  return (
    <div className="space-y-5">
      <section className={CARD} aria-labelledby="seats-title">
        <h1 id="seats-title" className="text-xl font-bold">مقاعد المكتبة</h1>
        <p className={`mt-1 ${MUTED}`}>كل مقعد يفتح المكتبة القانونية لصاحبه باسمه وحده، طوال مدة المقعد.</p>
        {overview.entity_kind !== "firm" ? (
          <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
            {LIBRARY_SEAT_ENTITY_NOTICE_AR}
          </p>
        ) : null}
        <h2 className="mt-5 text-sm font-bold">ضوابط المقاعد</h2>
        <ul className="mt-2 space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
          {LIBRARY_SEAT_RULES_AR.map((rule) => (
            <li key={rule} className="flex items-start gap-2">
              <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C8A762]" />
              <span>{rule}</span>
            </li>
          ))}
        </ul>
      </section>

      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={notice.tone === "error"
            ? "rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
            : "rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"}
        >
          {notice.text}
        </p>
      ) : null}

      <section className={CARD} aria-labelledby="seats-list">
        <h2 id="seats-list" className="text-base font-bold">المقاعد ({ar(overview.seats.length)})</h2>
        {overview.seats.length === 0 ? (
          <p className={`mt-3 ${MUTED}`}>لا توجد مقاعد مكتبة لهذه الجهة بعد. اشترِ مقعداً من الأسفل، ثم اربطه بصاحبه.</p>
        ) : (
          <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">
            {overview.seats.map((seat) => {
              const open = seat.state === "active" || seat.state === "upcoming";
              const left = Math.max(0, 2 - (seat.replacements_used ?? 0));
              const label = `المقعد رقم ${ar(seat.position)}`;
              const due = renewals?.find((r) => r.seatId === seat.id);
              return (
                <li key={seat.id} className="py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-bold">
                      {label} <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">— {SOURCE_AR[seat.source] ?? ""}</span>
                    </p>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {seat.test ? (
                        <span className="rounded-full border border-amber-300 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-700 dark:text-amber-300">
                          تجريبي
                        </span>
                      ) : null}
                      <span className="rounded-full border border-zinc-300 px-2.5 py-0.5 text-xs font-semibold text-zinc-700 dark:border-zinc-600 dark:text-zinc-300">
                        {STATE_AR[seat.state] ?? seat.state}
                      </span>
                    </span>
                  </div>
                  <p className="mt-1 text-sm">
                    صاحب المقعد:{" "}
                    {seat.holder_user_id ? (
                      <span className="font-semibold">
                        {seat.holder_name ?? "الاسم غير متاح"}
                        {seat.holder_active === false ? " (لا يفتح المكتبة: لم يعد مؤهلاً أو غادر الجهة)" : ""}
                      </span>
                    ) : (
                      <span className="font-semibold text-amber-700 dark:text-amber-300">غير مسند</span>
                    )}
                  </p>
                  <p className={`mt-1 ${MUTED}`}>
                    من {dateAr(seat.starts_at)} حتى {dateAr(seat.ends_at)} · تغيير صاحبه المتبقي: {ar(left)}
                  </p>
                  {open ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor={`holder-${seat.id}`}>{`العضو الذي يحمل ${label}`}</label>
                      <select
                        id={`holder-${seat.id}`}
                        className="min-w-0 max-w-full flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 sm:flex-none"
                        value={choice[seat.id] ?? ""}
                        onChange={(e) => setChoice((c) => ({ ...c, [seat.id]: e.target.value }))}
                        disabled={busy !== null || eligible.length === 0}
                      >
                        <option value="">{eligible.length ? "اختر عضواً مؤهلاً" : "لا يوجد عضو مؤهل بعد"}</option>
                        {eligible
                          .filter((m) => m.user_id !== seat.holder_user_id)
                          .map((m) => (
                            <option key={m.user_id} value={m.user_id}>{m.name ?? "الاسم غير متاح"}</option>
                          ))}
                      </select>
                      <button type="button" className={PRIMARY} disabled={busy !== null} onClick={() => void change(seat.id, "assign")}>
                        {busy === seat.id ? "جارٍ الحفظ…" : seat.holder_user_id ? "استبدال" : "إسناد"}
                      </button>
                      {seat.holder_user_id ? (
                        <button type="button" className={SECONDARY} disabled={busy !== null} onClick={() => void change(seat.id, "withdraw")}>
                          سحب المقعد
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {due ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-zinc-300 px-3 py-2 dark:border-zinc-600">
                      {due.priceSar !== null ? (
                        <>
                          <p className="text-sm">
                            تجديد سنة: <span className="font-bold text-[#0B3D2E] dark:text-[#C8A762]">{formatSarAmount(due.priceSar, "ar")} ر.س قبل الضريبة</span>، متاح حتى {dateAr(due.closesOn)}
                          </p>
                          <Link href={librarySeatsCheckoutHref(1, seat.id)} className={PRIMARY} aria-label={`تجديد ${label}`}>تجديد</Link>
                        </>
                      ) : (
                        <p className="text-sm">حان تجديد هذا المقعد، وتعذّر تحديد السعر الذي اشتُري به. تواصل معنا لتجديده.</p>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {renewals === null && overview.seats.length > 0 ? <p className={`mt-3 ${MUTED}`} role="status">{LIBRARY_SEATS_RENEWALS_FAILED_AR}</p> : null}
        {overview.seats.length > 0 && eligible.length === 0 ? (
          <p className={`mt-3 ${MUTED}`}>لا يظهر هنا إلا عضو نشط قَبِل دعوة الجهة ويحق له المقعد. ادعُ أعضاء الإدارة القانونية من <Link href={`/dashboard/${overview.entity_kind}/team`} className="font-semibold underline underline-offset-2">صفحة الفريق</Link>.</p>
        ) : null}
      </section>

      <section className={CARD} aria-labelledby="seats-buy">
        <h2 id="seats-buy" className="text-base font-bold">شراء مقاعد إضافية</h2>
        <p className={`mt-1 ${MUTED}`}>
          {rate === "ladder" ? "المقعد سنوي، وسعره بحسب ترتيبه في الجهة. الأسعار قبل ضريبة القيمة المضافة." : "المقعد سنوي. الأسعار قبل ضريبة القيمة المضافة."}
        </p>
        <ul className="mt-3 space-y-1 text-sm text-zinc-700 dark:text-zinc-300">
          {(rate === "firm_bundle" ? [LIBRARY_SEAT_BUNDLE_FIRM_AR] : rate === "ladder" ? LIBRARY_SEAT_LADDER_AR : []).map((line) => <li key={line}>{line}</li>)}
        </ul>
        {!canBuy ? (
          <p className="mt-4 text-sm font-semibold">يشتري المقاعد الإضافية حساب المكتب نفسه، ثم تُسند من هذه الصفحة.</p>
        ) : rate === null ? (
          <div className="mt-4 flex flex-wrap items-center gap-3" role="alert">
            <p className="text-sm font-semibold">{LIBRARY_SEATS_PRICE_FAILED_AR}</p>
            <button type="button" className={SECONDARY} onClick={() => { setLoad({ kind: "loading" }); void refresh(); }}>
              إعادة المحاولة
            </button>
          </div>
        ) : maxMore === 0 ? (
          <p className="mt-4 text-sm font-semibold">{aboveMaxAr}</p>
        ) : (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="seat-count" className="block text-sm font-semibold">عدد المقاعد</label>
              <input
                id="seat-count"
                type="number"
                inputMode="numeric"
                min={1}
                max={maxMore}
                value={count}
                onChange={(e) => setCount(Math.trunc(Number(e.target.value) || 0))}
                className="mt-1 w-24 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
            {quote.ok ? (
              <>
                <p className="text-sm">
                  المقاعد من رقم {ar(quote.firstPosition)} إلى {ar(quote.lastPosition)}:{" "}
                  <span className="font-bold text-[#0B3D2E] dark:text-[#C8A762]">{formatSarAmount(quote.totalSar, "ar")} ر.س</span> قبل الضريبة
                </p>
                <Link href={librarySeatsCheckoutHref(count)} className={PRIMARY}>متابعة الشراء</Link>
              </>
            ) : (
              <p className="text-sm font-semibold" role="alert">
                {quote.reason === "above_online_max" ? aboveMaxAr : `اختر عدداً من ١ إلى ${ar(maxMore)}`}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
