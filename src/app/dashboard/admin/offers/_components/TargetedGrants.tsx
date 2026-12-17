"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Gift, MagnifyingGlass, Pause, Play, SpinnerGap, X } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { staffMaySee } from "@/lib/auth/adminNavAccess";
import { baseAccountTypeLabelAr } from "@/lib/admin/accountTypeConvert";
import { latinSignedIntegerInput } from "@/lib/forms/latinDigits";
import {
  MANAGEMENT_TAG_AR,
  TARGETED_ACCOUNTS_MAX,
  TARGETED_GIFT_LABELS_AR,
  TARGET_STATE_LABELS_AR,
  grantActionFor,
  type TargetedGiftKind,
} from "@/lib/offers/targetedOffers";
import type { AdminTargetedOffer } from "@/lib/offers/targetedOffersServer";
import { grantablePlans } from "@/lib/payments/couponGrantRules";
import { SERVICES_SCOPE, couponProducts, productPickerEnabled } from "@/lib/payments/couponProducts";
import { BILLING_LABEL_AR } from "@/lib/pricing/priceBook";
import { apiErrorText } from "@/lib/services/apiErrorText";
import { toArabicDigits } from "@/lib/services/arabicCount";

/**
 * «منح لحسابات محددة» (owner v9 OWN16-04, 16 Dec 2026) — in the offers centre
 * (choose one or several accounts) and on an account's own page (`account`).
 * The management gives days, points, a free plan, a personal discount or a
 * special offer; the account sees «منحة من الإدارة» once when it signs in and
 * takes it from there or from «العروض».
 *   GET / POST /api/v1/admin/offers/targeted ; PATCH /api/v1/admin/offers/[id]
 * On the account's page, days and points may also be added at once, through
 * the direct grant routes that already existed. Every choice shown follows the
 * permission its route asks for; the server decides either way.
 * After review (17 Dec 2026): the form carries one request id from the moment
 * it opens (a repeated submit returns the first grant), and when the outcome
 * is not known (no answer, or a server error) the lists are reloaded and the
 * button waits for them before another try.
 */

interface Account {
  id: string;
  name: string;
  type?: string;
}

const card = "rounded-2xl border border-white/[0.06] bg-zinc-900/60";
const input = "mt-1 w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500";
const label = "block text-[12px] font-bold text-zinc-300";
const small = "rounded-lg border border-white/10 px-3 py-1.5 text-[12px] text-zinc-200 hover:bg-white/5 disabled:opacity-50";

const PLANS = grantablePlans();
const PRODUCTS = [...couponProducts, { id: SERVICES_SCOPE, labelAr: "الخدمات الفردية" }];
const KINDS: readonly TargetedGiftKind[] = ["library_days", "points", "discount", "plan", "none"];

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("ar-SA-u-ca-gregory-nu-arab", { timeZone: "Asia/Riyadh", day: "numeric", month: "long", year: "numeric" }) : "—";

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: unknown }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
    return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}
const errorOf = (r: { status: number; body: unknown }, fallback: string) => (r.status === 0 ? "تعذّر الاتصال. تحقّق من الشبكة ثم أعد المحاولة." : apiErrorText(r.status, r.body, fallback));
const CHECK_LIST_AR = "راجع القائمة أدناه قبل إعادة المحاولة.";
/** No answer, or a server error: the grant may have been made. */
const unsureText = (r: { status: number; body: unknown }) => {
  if (r.status === 0) return `انقطع الاتصال قبل وصول الرد، فلا يُعرف هل نُفّذت المنحة. ${CHECK_LIST_AR}`;
  const said = apiErrorText(r.status, r.body, "تعذّر التأكد من نتيجة الطلب.");
  return said.includes("راجع القائمة أدناه") ? said : `${said} ${CHECK_LIST_AR}`;
};

export default function TargetedGrants({ account, onGranted }: { account?: Account; onGranted?: () => void }) {
  const { staffRole, staffAccess } = useUser();
  const canOffer = staffMaySee(staffAccess, "settings.write");
  const superAdmin = staffRole === "super_admin";
  const fixedId = account?.id;

  const [data, setData] = useState<{ missing: boolean; offers: AdminTargetedOffer[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (): Promise<boolean> => {
    const r = await call(`/api/v1/admin/offers/targeted${fixedId ? `?user=${encodeURIComponent(fixedId)}` : ""}`);
    const body = r.body as { missing?: unknown; offers?: unknown } | null;
    if (!r.ok || !Array.isArray(body?.offers)) {
      setLoadError(errorOf(r, "تعذّر تحميل منح الحسابات الآن."));
      return false;
    }
    setLoadError(null);
    setData({ missing: body.missing === true, offers: body.offers as AdminTargetedOffer[] });
    return true;
  }, [fixedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const switchTo = async (o: AdminTargetedOffer, status: "active" | "paused") => {
    setBusy(true);
    setMsg(null);
    const r = await call(`/api/v1/admin/offers/${encodeURIComponent(o.id)}`, { method: "PATCH", body: JSON.stringify({ status }) });
    setMsg(r.ok ? { ok: true, text: status === "paused" ? "أُوقفت المنحة ولم تعد ظاهرة لمن لم يستلمها." : "أُعيد تفعيل المنحة." } : { ok: false, text: errorOf(r, "تعذّر تغيير حالة المنحة.") });
    setBusy(false);
    await load();
  };

  const kinds = KINDS.filter((k) => {
    // a free plan is a management code: the coupon engine lets the super admin alone write it
    if (k === "plan") return canOffer && superAdmin;
    return (canOffer || (!!account && (k === "library_days" || k === "points"))) && staffMaySee(staffAccess, grantActionFor(k));
  });

  return (
    <section className={card} aria-label="منح لحسابات محددة">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] p-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[14px] font-bold text-white">
            <Gift size={18} weight="duotone" className="text-[#C8A762]" aria-hidden />
            {account ? "منح وعروض لهذا الحساب" : "منح لحسابات محددة"}
          </h2>
          <p className="mt-1 text-[12px] leading-6 text-zinc-400">
            تظهر لصاحب الحساب وحده باسم «{MANAGEMENT_TAG_AR}» في نافذة عند دخوله، وتبقى في «العروض» حتى يستلمها أو تنتهي مدتها.
          </p>
        </div>
        {kinds.length > 0 ? (
          <button type="button" aria-expanded={open} onClick={() => { setOpen((v) => !v); setMsg(null); }} className="rounded-lg bg-[#C8A762] px-4 py-2 text-[13px] font-bold text-[#0B3D2E]">
            {open ? "إغلاق النموذج" : "منحة جديدة"}
          </button>
        ) : null}
      </div>

      {msg ? (
        <p role={msg.ok ? "status" : "alert"} className={`px-5 pt-4 text-[13px] ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>
          {msg.text}
        </p>
      ) : null}

      {open ? (
        <GrantForm
          account={account}
          kinds={kinds}
          canOffer={canOffer}
          superAdmin={superAdmin}
          onDone={(text) => {
            setMsg({ ok: true, text });
            setOpen(false);
            void load();
            onGranted?.();
          }}
          onUnsure={() => {
            // the account's history (below on its page) and this list, read again
            onGranted?.();
            return load();
          }}
        />
      ) : null}

      <div className="p-5">
        {loadError ? (
          <p role="alert" className="text-[13px] text-red-400">{loadError} <button type="button" onClick={() => void load()} className="underline">إعادة المحاولة</button></p>
        ) : !data ? (
          <p role="status" className="text-[13px] text-zinc-400">جارٍ التحميل…</p>
        ) : data.missing ? (
          <p className="text-[13px] text-zinc-400">منح الحسابات غير مفعّلة بعد — تحتاج تحديثاً في قاعدة البيانات.</p>
        ) : data.offers.length === 0 ? (
          <p className="text-[13px] text-zinc-400">{account ? "لم تُمنح لهذا الحساب عروض من الإدارة بعد." : "لا توجد منح لحسابات محددة بعد."}</p>
        ) : (
          <ul className="space-y-3">
            {data.offers.map((o) => (
              <li key={o.id} className="rounded-xl border border-white/[0.06] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="inline-block rounded-full bg-[#C8A762]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#C8A762]">{MANAGEMENT_TAG_AR}</span>
                    <p className="mt-1 break-words text-[13px] font-bold text-white">{o.title}</p>
                    {o.giftLineAr ? <p className="mt-0.5 text-[12px] font-bold text-[#C8A762]">{o.giftLineAr}</p> : null}
                    <p className="mt-1 break-words text-[12px] leading-6 text-zinc-400">
                      السبب: {o.reason}
                      <br />
                      منحها {o.grantedByName ?? "مسؤول سابق"} في {day(o.createdAt)} · آخر يوم {day(o.endsAt)}
                    </p>
                  </div>
                  {canOffer && o.accounts.some((a) => a.state === "waiting" || a.state === "stopped") ? (
                    o.status === "active" ? (
                      <button type="button" disabled={busy} onClick={() => void switchTo(o, "paused")} className={`${small} flex items-center gap-1`}><Pause size={12} aria-hidden /> إيقاف</button>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => void switchTo(o, "active")} className={`${small} flex items-center gap-1`}><Play size={12} aria-hidden /> إعادة تفعيل</button>
                    )
                  ) : null}
                </div>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {o.accounts.map((a) => (
                    <li key={a.userId} className="rounded-lg bg-white/[0.04] px-2.5 py-1 text-[12px] text-zinc-300">
                      {account ? null : <><Link href={`/dashboard/admin/users/${encodeURIComponent(a.userId)}`} className="underline decoration-dotted underline-offset-4">{a.name}</Link>{" · "}</>}
                      <span className={a.state === "claimed" ? "text-emerald-400" : "text-zinc-400"}>
                        {TARGET_STATE_LABELS_AR[a.state]}
                        {a.claimedAt ? ` في ${day(a.claimedAt)}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {!account && data && data.offers.length > 0 ? <p className="mt-3 text-[11px] text-zinc-500">تُعرض أحدث المنح هنا، وسجل كل حساب كامل في صفحته.</p> : null}
      </div>
    </section>
  );
}

function GrantForm({
  account,
  kinds,
  canOffer,
  superAdmin,
  onDone,
  onUnsure,
}: {
  account?: Account;
  kinds: readonly TargetedGiftKind[];
  canOffer: boolean;
  superAdmin: boolean;
  onDone: (message: string) => void;
  /** Reload what shows the outcome; true once it is read. */
  onUnsure: () => Promise<boolean>;
}) {
  // one id for this opening of the form: the same request sent twice is one grant
  const [requestId] = useState(() => crypto.randomUUID());
  // the last outcome is not known: no new try until the lists are read again
  const [unsure, setUnsure] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>(account ? [account] : []);
  const [kind, setKind] = useState<TargetedGiftKind>(kinds[0]);
  const [direct, setDirect] = useState(!canOffer);
  const [amount, setAmount] = useState("");
  const [planId, setPlanId] = useState("");
  const [planBilling, setPlanBilling] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const [title, setTitle] = useState("هدية من إدارة نظامي");
  const [text, setText] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaHref, setCtaHref] = useState("/");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mayBeDirect = !!account && (kind === "library_days" || kind === "points");
  const isDirect = mayBeDirect && (direct || !canOffer);
  const plan = PLANS.find((p) => p.id === planId);
  const needsItems = kind === "discount" && productPickerEnabled;

  const submit = async () => {
    setError(null);
    if (accounts.length === 0) return setError("اختر حسابًا واحدًا على الأقل.");
    const n = Number(amount);
    if ((kind === "library_days" || kind === "points" || kind === "discount") && (!amount.trim() || !Number.isInteger(n) || n === 0)) {
      return setError("اكتب العدد المطلوب بأرقام صحيحة.");
    }
    if (reason.trim().length < 3) return setError("اكتب سبب المنحة (٣ أحرف على الأقل).");
    if (needsItems && items.length === 0) return setError("اختر منتجًا واحدًا على الأقل يصلح له الخصم.");
    setBusy(true);
    const r = isDirect
      ? kind === "library_days"
        ? await call("/api/v1/admin/entitlements/grant", { method: "POST", body: JSON.stringify({ userId: accounts[0].id, action: "library", durationDays: n, reason: reason.trim() }) })
        : await call("/api/v1/admin/credits", { method: "POST", body: JSON.stringify({ user_id: accounts[0].id, amount: n, description: reason.trim() }) })
      : await call("/api/v1/admin/offers/targeted", {
          method: "POST",
          body: JSON.stringify({
            requestId,
            userIds: accounts.map((a) => a.id),
            title,
            body: text,
            reason,
            endsAt,
            ctaLabel,
            ctaHref,
            gift:
              kind === "library_days" || kind === "points"
                ? { kind, amount: n }
                : kind === "plan"
                  ? { kind, planId, planBilling }
                  : kind === "discount"
                    ? { kind, percent: n, ...(needsItems ? { allowedItems: items } : {}) }
                    : { kind },
          }),
        });
    if (!r.ok && (r.status === 0 || r.status >= 500)) {
      setUnsure(true);
      setError(unsureText(r));
      if (await onUnsure()) setUnsure(false);
      setBusy(false);
      return;
    }
    setBusy(false);
    if (!r.ok) return setError(errorOf(r, "تعذّر تنفيذ المنحة — راجع البيانات ثم أعد المحاولة."));
    const done = r.body as { repeat?: unknown; message?: unknown } | null;
    if (done?.repeat === true && typeof done.message === "string") return onDone(done.message);
    onDone(isDirect ? "تمت الإضافة إلى الحساب وسُجّل السبب." : "أُنشئت المنحة. تظهر لصاحب الحساب عند دخوله.");
  };

  const recheck = async () => {
    setBusy(true);
    if (await onUnsure()) setUnsure(false);
    setBusy(false);
  };

  return (
    <form
      className="space-y-4 border-b border-white/[0.06] p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {account ? null : <AccountPicker chosen={accounts} onChange={setAccounts} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>
          ما تمنحه
          <select className={input} value={kind} onChange={(e) => { setKind(e.target.value as TargetedGiftKind); setAmount(""); }}>
            {kinds.map((k) => <option key={k} value={k}>{TARGETED_GIFT_LABELS_AR[k]}</option>)}
          </select>
        </label>
        {kind === "library_days" || kind === "points" || kind === "discount" ? (
          <label className={label}>
            {kind === "library_days" ? "عدد الأيام" : kind === "points" ? (isDirect ? "عدد النقاط (بالسالب للخصم)" : "عدد النقاط") : superAdmin ? "نسبة الخصم ٪ (حتى ١٠٠)" : "نسبة الخصم ٪ (حتى ٢٥)"}
            <input className={input} dir="ltr" inputMode={isDirect && kind === "points" ? "text" : "numeric"} value={amount} onChange={(e) => setAmount(latinSignedIntegerInput(e.target.value))} />
          </label>
        ) : null}
        {kind === "plan" ? (
          <>
            <label className={label}>
              الباقة
              <select className={input} value={planId} onChange={(e) => { setPlanId(e.target.value); setPlanBilling(PLANS.find((p) => p.id === e.target.value)?.billings[0] ?? ""); }}>
                <option value="">اختر الباقة</option>
                {PLANS.map((p) => <option key={p.id} value={p.id}>{p.labelAr}</option>)}
              </select>
            </label>
            {plan ? (
              <label className={label}>
                مدتها
                <select className={input} value={planBilling} onChange={(e) => setPlanBilling(e.target.value)}>
                  {plan.billings.map((b) => <option key={b} value={b}>{BILLING_LABEL_AR[b]}</option>)}
                </select>
              </label>
            ) : null}
          </>
        ) : null}
        {kind === "none" ? (
          <>
            <label className={label}>نص الزر<input className={input} maxLength={40} value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} /></label>
            <label className={label}>رابط الزر داخل الموقع<input className={input} dir="ltr" value={ctaHref} onChange={(e) => setCtaHref(e.target.value)} /></label>
          </>
        ) : null}
      </div>

      {needsItems ? (
        <fieldset>
          <legend className={label}>يصلح لـ</legend>
          <div className="mt-2 grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-white/10 p-3 sm:grid-cols-2">
            {PRODUCTS.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-[12px] text-zinc-300">
                <input type="checkbox" checked={items.includes(p.id)} onChange={(e) => setItems((v) => (e.target.checked ? [...v, p.id] : v.filter((id) => id !== p.id)))} />
                {p.labelAr}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {mayBeDirect && canOffer ? (
        <fieldset className="space-y-1 text-[12px] text-zinc-300">
          <legend className={`${label} mb-1`}>كيف تصل</legend>
          <label className="flex items-center gap-2"><input type="radio" name="delivery" checked={!direct} onChange={() => setDirect(false)} /> منحة يستلمها صاحب الحساب من نافذة عند دخوله</label>
          <label className="flex items-center gap-2"><input type="radio" name="delivery" checked={direct} onChange={() => setDirect(true)} /> تُضاف إلى الحساب فورًا</label>
        </fieldset>
      ) : null}

      {isDirect ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>عنوان المنحة (يراه صاحب الحساب)<input className={input} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className={label}>آخر يوم للاستلام<input type="date" className={input} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
          <label className={`${label} sm:col-span-2`}>رسالة قصيرة (اختياري، يراها صاحب الحساب)<textarea className={input} rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
        </div>
      )}
      <label className={label}>
        السبب (يُحفظ في سجل الإدارة ولا يراه صاحب الحساب)
        <input className={input} maxLength={400} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {kind === "plan" || kind === "discount" ? (
        <p className="text-[12px] leading-6 text-zinc-400">يُنشأ كود خاص بهذه الحسابات وحدها، يُستخدم مرة واحدة لكل حساب، ولا يعمل مع أي حساب آخر. لا تُلغى به باقة مدفوعة سارية.</p>
      ) : null}
      {error ? <p role="alert" className="text-[13px] text-red-400">{error}</p> : null}
      {unsure && !busy ? (
        <button type="button" onClick={() => void recheck()} className={small}>
          إعادة تحميل القائمة
        </button>
      ) : null}
      <button type="submit" disabled={busy || unsure} className="inline-flex items-center gap-2 rounded-lg bg-[#C8A762] px-5 py-2 text-[13px] font-bold text-[#0B3D2E] disabled:opacity-50">
        {busy ? <SpinnerGap size={14} className="animate-spin" aria-hidden /> : null}
        {isDirect ? "تنفيذ الآن" : "إرسال المنحة"}
      </button>
    </form>
  );
}

/** Search the platform's accounts (the users list's own search) and choose up to TARGETED_ACCOUNTS_MAX. */
function AccountPicker({ chosen, onChange }: { chosen: Account[]; onChange: (next: Account[]) => void }) {
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<Account[] | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  const search = async () => {
    if (term.trim().length < 2) return;
    setState("busy");
    const r = await call(`/api/v1/admin/users?limit=8&search=${encodeURIComponent(term.trim())}`);
    const rows = (r.body as { data?: unknown } | null)?.data;
    if (!r.ok || !Array.isArray(rows)) return setState("failed");
    setFound(
      (rows as Array<{ id: string; display_name: string | null; user_type: string }>)
        .filter((u) => u.user_type !== "admin")
        .map((u) => ({ id: u.id, name: u.display_name?.trim() || "بدون اسم", type: baseAccountTypeLabelAr(u.user_type) })),
    );
    setState("idle");
  };

  return (
    <div>
      <label className={label} htmlFor="grant-search">الحسابات (حتى {toArabicDigits(TARGETED_ACCOUNTS_MAX)})</label>
      <div className="mt-1 flex gap-2">
        <input
          id="grant-search"
          className={`${input} mt-0`}
          placeholder="الاسم أو البريد أو الجوال"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault(); // Enter searches here; it must not send the grant
            void search();
          }}
        />
        <button type="button" onClick={() => void search()} disabled={state === "busy"} className={`${small} flex items-center gap-1`}><MagnifyingGlass size={14} aria-hidden /> بحث</button>
      </div>
      <p role={state === "failed" ? "alert" : "status"} className={`mt-1 text-[12px] ${state === "failed" ? "text-red-400" : "text-zinc-400"}`}>
        {state === "busy" ? "جارٍ البحث…" : state === "failed" ? "تعذّر البحث الآن. أعد المحاولة." : found?.length === 0 ? "لا يوجد حساب مطابق." : ""}
      </p>
      {found?.length ? (
        <ul className="mt-1 divide-y divide-white/[0.06] rounded-xl border border-white/10">
          {found.map((a) => {
            const picked = chosen.some((c) => c.id === a.id);
            return (
              <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] text-zinc-200">
                <span className="min-w-0 truncate">{a.name} <span className="text-[11px] text-zinc-500">{a.type}</span></span>
                <button type="button" disabled={picked || chosen.length >= TARGETED_ACCOUNTS_MAX} onClick={() => onChange([...chosen, a])} aria-label={`اختيار ${a.name}`} className={small}>{picked ? "مختار" : "اختيار"}</button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {chosen.length ? (
        <ul aria-label="الحسابات المختارة" className="mt-2 flex flex-wrap gap-2">
          {chosen.map((a) => (
            <li key={a.id} className="flex items-center gap-1 rounded-full bg-[#C8A762]/15 px-3 py-1 text-[12px] font-bold text-[#C8A762]">
              {a.name}
              <button type="button" onClick={() => onChange(chosen.filter((c) => c.id !== a.id))} aria-label={`إزالة ${a.name}`} className="rounded p-0.5 hover:bg-white/10"><X size={12} aria-hidden /></button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
