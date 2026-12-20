"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatHalalas } from "@/lib/payments/catalog";
import { ADMIN_REFUND_HREF, type FounderAdminSummary } from "@/lib/membership/founderAdmin";
import { FOUNDER_PLAN_CAMPAIGNS, FOUNDER_PLAN_CAMPAIGN_IDS, type FounderPlanCampaignId, type FounderPlanSeats } from "@/lib/membership/founderCampaigns";
import { BANK_NOTE_MAX, BANK_REFERENCE_MAX, BANK_REFERENCE_MIN } from "@/lib/membership/founderBankRenewal";
import { founderPlanPauseAction, founderPlanStateAr, MANUAL_NOTE_MAX, MANUAL_NOTE_MIN, type FounderPlanMemberDto, type FounderPlanRefundDto } from "@/lib/membership/founderPlansAdmin";

/**
 * Release 30 (owner v9, 16 Dec 2026, file 10): the three founder plans' seats,
 * each on its own — the lawyer's from the page's summary, the client's and the
 * company's from GET /api/v1/admin/founder/plans — with the pause, the seats
 * and the dates of the last two, their founders, the orders waiting for a
 * refund, the renewal that arrived by bank transfer (owner v10, 19 Dec 2026)
 * and the super admin's written exception. Every right is checked again by the
 * routes; here it only hides a button.
 */

const PLANS_URL = "/api/v1/admin/founder/plans";
const MANUAL_URL = "/api/v1/admin/founder/plans/manual";
const RENEWAL_URL = "/api/v1/admin/founder/plans/renewal";
const NO_RENEWAL = { seatId: "", amountSar: "", reference: "", transferDate: "", note: "", confirmAmount: false };
const card = "rounded-2xl border border-white/[0.06] bg-zinc-900/60";
const th = "p-3 text-right text-[11px] font-bold text-zinc-400";
const td = "p-3 text-[12px] text-zinc-200";
const field = "rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-[12px] text-white outline-none focus-visible:border-[#C8A762]";
const button = "rounded-lg border border-white/10 px-3 py-2 text-[12px] text-zinc-200 hover:bg-white/5 disabled:opacity-50";

interface PlansReply {
  migrationMissing: boolean;
  message?: string;
  seats?: Record<FounderPlanCampaignId, FounderPlanSeats>;
  members?: FounderPlanMemberDto[];
  refundOrders?: FounderPlanRefundDto[];
  canManage: boolean;
  superAdmin: boolean;
}

const day = (iso: string | null) => {
  const d = new Date(iso ?? "");
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", dateStyle: "medium" });
};

async function call(url: string, method = "GET", payload?: unknown): Promise<{ ok: boolean; body: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      method,
      ...(payload === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
    });
    return { ok: res.ok, body: (await res.json().catch(() => null)) as Record<string, unknown> | null };
  } catch {
    return { ok: false, body: { error: "تعذّر الاتصال بالخادم." } };
  }
}

function Numbers({ rows }: { rows: ReadonlyArray<readonly [string, number]> }) {
  return (
    <dl className="mt-3 space-y-1.5 text-[12px]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-3">
          <dt className="text-zinc-400">{label}</dt>
          <dd className="font-bold text-white">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Seats and dates of one campaign; drawn again (by key) when the saved values change. */
function CampaignForm({ seats, busy, onSave }: { seats: FounderPlanSeats; busy: boolean; onSave: (patch: Record<string, unknown>) => void }) {
  const [capacity, setCapacity] = useState(String(seats.capacity));
  const [startsOn, setStartsOn] = useState(seats.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(seats.endsOn ?? "");
  const name = FOUNDER_PLAN_CAMPAIGNS[seats.campaignId].statusAr;
  const patch: Record<string, unknown> = {};
  if (/^\d+$/.test(capacity.trim()) && Number(capacity) !== seats.capacity) patch.capacity = Number(capacity);
  if (startsOn && startsOn !== seats.startsOn) patch.startsOn = startsOn;
  if (endsOn && endsOn !== seats.endsOn) patch.endsOn = endsOn;
  return (
    <form
      className="mt-4 space-y-2 border-t border-white/[0.06] pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(patch);
      }}
    >
      <label className="flex items-center justify-between gap-2 text-[12px] text-zinc-300">
        عدد المقاعد
        <input aria-label={`عدد مقاعد ${name}`} inputMode="numeric" dir="ltr" value={capacity} onChange={(e) => setCapacity(e.target.value)} className={`${field} w-32`} />
      </label>
      <label className="flex items-center justify-between gap-2 text-[12px] text-zinc-300">
        أول يوم بيع
        <input aria-label={`أول يوم بيع ${name}`} type="date" dir="ltr" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} className={`${field} w-40`} />
      </label>
      <label className="flex items-center justify-between gap-2 text-[12px] text-zinc-300">
        آخر يوم بيع
        <input aria-label={`آخر يوم بيع ${name}`} type="date" dir="ltr" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} className={`${field} w-40`} />
      </label>
      <button type="submit" disabled={busy || Object.keys(patch).length === 0} className={`${button} w-full`}>
        {busy ? "جارٍ الحفظ…" : "حفظ المقاعد والتواريخ"}
      </button>
    </form>
  );
}

export default function FounderPlansPanel({ lawyer, lawyerState }: { lawyer: FounderAdminSummary | null; lawyerState: string }) {
  const [data, setData] = useState<PlansReply | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [grant, setGrant] = useState<{ campaign: FounderPlanCampaignId; account: string; note: string }>({ campaign: "client-founder-2026", account: "", note: "" });
  const [renewal, setRenewal] = useState(NO_RENEWAL);

  const apply = useCallback(({ ok, body }: { ok: boolean; body: Record<string, unknown> | null }) => {
    if (ok && body) setData(body as unknown as PlansReply);
    setFailed(ok ? null : String(body?.error ?? "تعذّر تحميل مقاعد الباقتين."));
  }, []);
  useEffect(() => {
    let live = true;
    void call(PLANS_URL).then((r) => { if (live) apply(r); });
    return () => { live = false; };
  }, [apply]);

  async function run(label: string, url: string, method: string, payload: unknown, onRefused?: (body: Record<string, unknown> | null) => void): Promise<boolean> {
    setBusy(label);
    setNotice(null);
    const { ok, body } = await call(url, method, payload);
    setNotice({ ok, msg: String(body?.message ?? body?.error ?? (ok ? "تم الحفظ." : "تعذّر الحفظ.")) });
    setBusy(null);
    if (ok) apply(await call(PLANS_URL));
    else onRefused?.(body);
    return ok;
  }

  function togglePause(s: FounderPlanSeats) {
    const action = founderPlanPauseAction(s.campaignId, s.state);
    if (!window.confirm(action.confirmAr)) return;
    void run(s.campaignId, PLANS_URL, "PATCH", { campaign: s.campaignId, salePaused: action.salePaused });
  }

  async function submitGrant(e: React.FormEvent) {
    e.preventDefault();
    const name = FOUNDER_PLAN_CAMPAIGNS[grant.campaign].statusAr;
    if (!window.confirm(`تفعيل باقة «${name}» سنة كاملة للحساب ${grant.account.trim()} بلا دفع؟ يُحتسب مقعد ويُسجَّل السبب باسمك.`)) return;
    if (await run("grant", MANUAL_URL, "POST", grant)) setGrant((g) => ({ ...g, account: "", note: "" }));
  }

  async function submitRenewal(e: React.FormEvent) {
    e.preventDefault();
    const who = members.find((m) => m.seatId === renewal.seatId);
    const unusual = renewal.confirmAmount ? "المبلغ يزيد على سعر التجديد السنوي وسيُسجَّل أنك أكّدته. " : "";
    if (!window.confirm(`${unusual}تسجيل تجديد سنة كاملة لحساب ${who?.name ?? who?.email ?? "المؤسس"} بتحويل قدره ${renewal.amountSar.trim()} ر.س ومرجعه ${renewal.reference.trim()}؟ يصدر به إيصال باسم الحساب ولا يُحذف بعد تسجيله.`)) return;
    // an amount above the price comes back once with the price in the notice; the next press confirms it
    const asked = (body: Record<string, unknown> | null) => { if (body?.confirmAmount === true) setRenewal((r) => ({ ...r, confirmAmount: true })); };
    if (await run("renewal", RENEWAL_URL, "POST", renewal, asked)) setRenewal(NO_RENEWAL);
  }

  function revoke(m: FounderPlanMemberDto) {
    const note = window.prompt(`سبب سحب صفة المؤسس من ${m.name ?? m.email ?? "الحساب"} (من ${MANUAL_NOTE_MIN} إلى ${MANUAL_NOTE_MAX} حرف):`);
    if (note !== null) void run(m.seatId, MANUAL_URL, "DELETE", { seatId: m.seatId, note });
  }

  const seats = data?.seats ?? null;
  const members = data?.members ?? [];
  const refunds = data?.refundOrders ?? [];

  return (
    <section aria-labelledby="founder-plans-title" className="space-y-4">
      <h2 id="founder-plans-title" className="text-[14px] font-bold text-white">مقاعد الباقات المؤسسة الثلاث</h2>
      {notice ? (
        <p role="status" className={`rounded-xl border px-4 py-3 text-[12px] ${notice.ok ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300" : "border-red-500/20 bg-red-500/10 text-red-300"}`}>
          {notice.msg}
        </p>
      ) : null}
      {failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-[12px] text-red-300">
          <span>{failed}</span>
          <button type="button" onClick={() => void call(PLANS_URL).then(apply)} className={button}>إعادة المحاولة</button>
        </div>
      ) : null}
      {data?.migrationMissing ? (
        <p className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-300">{data.message}</p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div className={`${card} p-5`}>
          <h3 className="text-[13px] font-bold text-white">المحامي المؤسس</h3>
          <p className="mt-1 text-[12px] text-zinc-400">{lawyerState}</p>
          {lawyer ? (
            <Numbers rows={[["عدد المقاعد", lawyer.capacity], ["مفعّلة", lawyer.active], ["مدفوعة بانتظار التوثيق", lawyer.pending], ["محجوزة الآن", lawyer.reserved], ["المتبقية", lawyer.seatsLeft], ["تجريبية لا تُحتسب", lawyer.testSeats]]} />
          ) : null}
          <p className="mt-4 text-[11px] leading-relaxed text-zinc-400">إيقاف بيعها وعدد مقاعدها وأعضاؤها في الأقسام التالية من هذه الصفحة.</p>
        </div>

        {FOUNDER_PLAN_CAMPAIGN_IDS.map((id) => {
          const s = seats?.[id];
          return (
            <div key={id} className={`${card} p-5`}>
              <h3 className="text-[13px] font-bold text-white">{FOUNDER_PLAN_CAMPAIGNS[id].statusAr}</h3>
              {s ? (
                <>
                  <p className="mt-1 text-[12px] text-zinc-400">
                    {founderPlanStateAr(s.state)} · حتى نهاية يوم {day(s.endsOn)}
                  </p>
                  <Numbers rows={[["عدد المقاعد", s.capacity], ["مفعّلة", s.active], ["منها ممنوحة يدويًا", s.manual], ["انتهت صفتها (مقعدها لا يعود للبيع)", s.lapsed], ["محجوزة الآن", s.reserved], ["المتبقية", s.seatsLeft], ["تجريبية لا تُحتسب", s.testSeats]]} />
                  {data?.canManage ? (
                    <>
                      {s.state !== "closed" ? (
                        <button type="button" onClick={() => togglePause(s)} disabled={busy !== null} className={`${button} mt-4 w-full font-bold`}>
                          {founderPlanPauseAction(id, s.state).labelAr}
                        </button>
                      ) : null}
                      <CampaignForm
                        key={`${s.capacity}-${s.startsOn}-${s.endsOn}`}
                        seats={s}
                        busy={busy !== null}
                        onSave={(patch) => void run(id, PLANS_URL, "PATCH", { campaign: id, ...patch, ...(s.state === "closed" ? { salePaused: true } : {}) })}
                      />
                    </>
                  ) : null}
                </>
              ) : (
                <p className="mt-3 text-[12px] text-zinc-400">{data || failed ? "—" : "جارٍ التحميل…"}</p>
              )}
            </div>
          );
        })}
      </div>

      {refunds.length > 0 ? (
        <div className={`${card} p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-bold text-white">باقات مؤسسة مدفوعة بانتظار استرداد ({refunds.length})</h3>
            <Link href={ADMIN_REFUND_HREF} className="text-[12px] text-[#C8A762] hover:underline">صفحة المدفوعات والاسترداد</Link>
          </div>
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {refunds.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12px] text-zinc-200">
                <span className="min-w-0 break-words">
                  <span className="font-bold text-white">{o.name ?? o.email ?? "—"}</span> · {FOUNDER_PLAN_CAMPAIGNS[o.campaignId].statusAr} · {o.reasonAr}
                  {o.live === false ? <span className="ms-2 text-amber-300">عملية تجريبية</span> : null}
                </span>
                <span className="whitespace-nowrap">{formatHalalas(o.totalHalalas)} · <span dir="ltr">{o.receiptNumber ?? o.id}</span></span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {seats ? (
        <div className={`${card} overflow-hidden`}>
          <h3 className="p-5 pb-3 text-[13px] font-bold text-white">العملاء المؤسسون والشركات المؤسسة ({members.length})</h3>
          {members.length === 0 ? (
            <p className="px-5 pb-5 text-[12px] text-zinc-400">لا يوجد مؤسسون في الباقتين بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px]">
                <thead>
                  <tr className="border-b border-white/[0.06]">
                    {["الحساب", "الباقة", "الحالة", "التفعيل", "نهاية السنة", "الإجراء"].map((h) => <th key={h} className={th}>{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {members.map((m) => (
                    <tr key={m.seatId}>
                      <td className={td}>
                        <p className="font-bold text-white">{m.name ?? "—"}</p>
                        <p className="text-[11px] text-zinc-400" dir="ltr">{m.email ?? "—"}</p>
                      </td>
                      <td className={td}>{FOUNDER_PLAN_CAMPAIGNS[m.campaignId].statusAr}{m.manual ? " · ممنوحة يدويًا" : ""}</td>
                      <td className={td}>{m.status === "active" ? "سارية" : "انتهت"}</td>
                      <td className={td}>{day(m.activatedAt)}</td>
                      <td className={td}>{day(m.endsAt)}</td>
                      <td className={td}>
                        {data?.superAdmin && m.manual && m.status === "active" ? (
                          <button type="button" onClick={() => revoke(m)} disabled={busy !== null} className={button}>سحب الصفة الممنوحة</button>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {seats && data?.superAdmin && members.some((m) => m.status === "active") ? (
        <form onSubmit={(e) => void submitRenewal(e)} className={`${card} space-y-3 p-5`}>
          <h3 className="text-[13px] font-bold text-white">تسجيل تجديد بتحويل بنكي (للمشرف العام وحده)</h3>
          <p className="text-[12px] leading-relaxed text-zinc-400">
            بعد وصول المبلغ إلى حساب المنصة. تُضاف سنة من نهاية السنة الحالية (أو من يوم التسجيل إن كانت قد انتهت) وتستمر صفة المؤسس، ويصدر إيصال بالمبلغ ويُسجَّل الإجراء باسمك. يُقبل التحويل من ٦٠ يوماً قبل نهاية السنة حتى آخر مهلة التجديد، وبما لا يقل عن سعر الباقة السنوي شاملاً الضريبة، وما زاد عليه يُطلب تأكيده. سجّله قبل انتهاء المهلة، ولا تُصدر له سند قبض منفصلاً حتى لا يُحتسب مرتين.
          </p>
          <p className="text-[12px] font-bold leading-relaxed text-amber-300">
            هذا النموذج للتحويل البنكي وحده. التجديد المدفوع برابط دفع لا يُسجَّل هنا، لأن مبلغه يُحتسب عندئذ مرتين.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-[12px] text-zinc-300">
              المؤسس
              <select required value={renewal.seatId} onChange={(e) => setRenewal((r) => ({ ...r, seatId: e.target.value, confirmAmount: false }))} className={`${field} mt-1 w-full`}>
                <option value="">اختر المؤسس</option>
                {members.filter((m) => m.status === "active").map((m) => (
                  <option key={m.seatId} value={m.seatId}>{m.name ?? m.email ?? m.seatId} · {FOUNDER_PLAN_CAMPAIGNS[m.campaignId].statusAr} · حتى {day(m.endsAt)}</option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-zinc-300">
              المبلغ المحوّل شاملاً الضريبة (ر.س)
              <input required dir="ltr" inputMode="decimal" value={renewal.amountSar} onChange={(e) => setRenewal((r) => ({ ...r, amountSar: e.target.value, confirmAmount: false }))} className={`${field} mt-1 w-full`} />
            </label>
            <label className="text-[12px] text-zinc-300">
              الرقم المرجعي للتحويل
              <input required dir="ltr" minLength={BANK_REFERENCE_MIN} maxLength={BANK_REFERENCE_MAX} value={renewal.reference} onChange={(e) => setRenewal((r) => ({ ...r, reference: e.target.value }))} className={`${field} mt-1 w-full`} />
            </label>
            <label className="text-[12px] text-zinc-300">
              تاريخ التحويل
              <input required type="date" dir="ltr" value={renewal.transferDate} onChange={(e) => setRenewal((r) => ({ ...r, transferDate: e.target.value }))} className={`${field} mt-1 w-full`} />
            </label>
          </div>
          <label className="block text-[12px] text-zinc-300">
            ملاحظة (اختيارية)
            <input maxLength={BANK_NOTE_MAX} value={renewal.note} onChange={(e) => setRenewal((r) => ({ ...r, note: e.target.value }))} className={`${field} mt-1 w-full`} />
          </label>
          <button type="submit" disabled={busy !== null} className="rounded-lg bg-[#C8A762] px-4 py-2 text-[12px] font-bold text-[#0B3D2E] disabled:opacity-50">
            {busy === "renewal" ? "جارٍ التسجيل…" : renewal.confirmAmount ? "تأكيد المبلغ والتسجيل" : "تسجيل التجديد"}
          </button>
        </form>
      ) : null}

      {seats && data?.superAdmin ? (
        <form onSubmit={(e) => void submitGrant(e)} className={`${card} space-y-3 p-5`}>
          <h3 className="text-[13px] font-bold text-white">استثناء طارئ: تفعيل بلا دفع (للمشرف العام وحده)</h3>
          <p className="text-[12px] leading-relaxed text-zinc-400">يأخذ مقعدًا من مقاعد الباقة ولا يتجاوز عددها، ويُسجَّل السبب باسمك في سجل الإجراءات.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-[12px] text-zinc-300">
              الباقة
              <select value={grant.campaign} onChange={(e) => setGrant((g) => ({ ...g, campaign: e.target.value as FounderPlanCampaignId }))} className={`${field} mt-1 w-full`}>
                {FOUNDER_PLAN_CAMPAIGN_IDS.map((id) => <option key={id} value={id}>{FOUNDER_PLAN_CAMPAIGNS[id].statusAr}</option>)}
              </select>
            </label>
            <label className="text-[12px] text-zinc-300">
              بريد الحساب أو معرّفه
              <input required dir="ltr" value={grant.account} onChange={(e) => setGrant((g) => ({ ...g, account: e.target.value }))} className={`${field} mt-1 w-full`} />
            </label>
          </div>
          <label className="block text-[12px] text-zinc-300">
            السبب ({MANUAL_NOTE_MIN}–{MANUAL_NOTE_MAX} حرف)
            <textarea required minLength={MANUAL_NOTE_MIN} maxLength={MANUAL_NOTE_MAX} rows={2} value={grant.note} onChange={(e) => setGrant((g) => ({ ...g, note: e.target.value }))} className={`${field} mt-1 w-full`} />
          </label>
          <button type="submit" disabled={busy !== null} className="rounded-lg bg-[#C8A762] px-4 py-2 text-[12px] font-bold text-[#0B3D2E] disabled:opacity-50">
            {busy === "grant" ? "جارٍ التفعيل…" : "تفعيل بلا دفع"}
          </button>
        </form>
      ) : null}
    </section>
  );
}
