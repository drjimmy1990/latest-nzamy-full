"use client";

import { useState } from "react";
import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { useTheme } from "@/components/ThemeProvider";
import PlansStep, { PlansChoiceContinue } from "@/components/pricing/PlansStep";
import PlanRequestCard from "@/components/pricing/PlanRequestCard";
import { MemberPlanBlock } from "@/components/pricing/MemberPlanBlock";
import { EntityPlans } from "@/components/pricing/EntityPlans";
import { useMemberPlan } from "@/components/pricing/useMemberPlan";
import { useLibrarySeatSale } from "@/components/pricing/useLibrarySeatSale";
import { HELD_FOR_LICENCE_AR, memberCardMark, type MemberView, type SeatSaleState } from "@/components/pricing/memberPlans";
import { parseCouponPreview } from "@/lib/payments/checkoutView";
import { useLibraryAccountLocked } from "@/lib/library/useLibraryFullAccess";
import { entityPlansKind } from "@/lib/pricing/entityPlans";
import { choiceFromEntry, choiceName, isCodeOnly, nextForChoice, NO_PLANS_CHOICE, type PlansCategory, type PlansChoice } from "@/lib/pricing/plansStep";

function Preview({ choice, code, ar }: { choice: PlansChoice; code: string; ar: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function preview() {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/v1/coupons/validate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, itemId: choice.option?.itemId, billing: choice.option?.billing }),
      });
      const data = await res.json();
      const quote = res.ok && parseCouponPreview(data);
      if (quote) {
        const amount = (quote.total / 100).toFixed(2);
        setMessage(ar ? "الإجمالي بعد الخصم والضريبة " + amount + " ر.س" : "Total after discount and tax SAR " + amount);
      } else if (typeof data?.error === "string") setMessage(data.error);
      else throw new Error();
    } catch {
      setMessage(ar ? "تعذّرت المعاينة. حاول مرة أخرى." : "Preview unavailable. Try again.");
    } finally { setBusy(false); }
  }
  return <section className="my-4 rounded-xl border p-4">
    <button type="button" className="font-bold text-royal dark:text-gold" disabled={busy} onClick={preview}>
      {busy ? "…" : ar ? "معاينة الخصم دون استهلاك الكود" : "Preview without redeeming"}
    </button>
    <p role="status">{message}</p>
  </section>;
}

function Compare({ category, ar, view, seatSale }: { category: PlansCategory; ar: boolean; view: MemberView; seatSale: SeatSaleState }) {
  const lock = useLibraryAccountLocked(true);
  const [entry] = useState(() => choiceFromEntry(category, {
    next: null, billing: null, plan: !["provider", "ngo", "government"].includes(category) || typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("plan"),
  }));
  const [picked, setChoice] = useState<PlansChoice>(entry ?? NO_PLANS_CHOICE);
  const choice = lock.locked && (picked.card === "library" || picked.card === "bundle") ? NO_PLANS_CHOICE : picked;
  const name = choiceName(category, choice, ar ? "ar" : "en");
  const href = nextForChoice(category, choice);
  const code = href && new URLSearchParams(href.split("?")[1]).get("coupon");
  // Release 30 review L6: what /pricing refuses before the click (a plan held for the licence,
  // seats checkout cannot sell yet) is refused here too, with the same reason (memberCardMark).
  const blocked = choice.option ? memberCardMark(choice.option.itemId, view, seatSale) : {};
  return <>
    <PlansStep libraryLocked={lock.locked} category={category} choice={choice} onChoice={setChoice} entryChoice={entry} isAr={ar} signedIn />
    {code && choice.option && <Preview key={JSON.stringify(choice)} choice={choice} code={code} ar={ar} />}
    {href && name && (blocked.unavailableLabel
      ? <p role="status" className="rounded-xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-600 dark:bg-white/5 dark:text-gray-300">{blocked.unavailableLabel}{blocked.memberNote && blocked.unavailableLabel === HELD_FOR_LICENCE_AR ? ` — ${blocked.memberNote}` : ""}</p>
      : category === "provider" && choice.card
      ? <PlanRequestCard key={choice.card} plan={{ id: choice.card, name }} canRequestNow />
      : <PlansChoiceContinue href={href} name={name} codeOnly={isCodeOnly(choice)} isAr={ar} />)}
  </>;
}

export default function PlansPage() {
  const { userId, userType, loading, isLoggedIn, practiceKind, firmMembership } = useUser();
  const { lang } = useTheme();
  const ar = lang === "ar";
  // Release 30 (owner v9, 16 Dec 2026, OWN16-12): «باقتك الحالية» first — the
  // same read and words as /pricing, so the two screens never disagree.
  const memberView = useMemberPlan();

  const category = userType === "lawyer" ? (practiceKind === "consultant" ? (firmMembership ? null : "consultant") : "lawyer")
    : userType === "firm" || userType === "individual" || userType === "provider" || userType === "ngo" || userType === "government" ? userType : null;
  const seatSale = useLibrarySeatSale(category === "firm");
  // Owner v10 (19 Dec 2026, live note 8): a company, a small establishment and an admin.
  const entity = entityPlansKind(userType);
  return <main dir={ar ? "rtl" : "ltr"} className="mx-auto max-w-3xl space-y-6 px-5 py-12 text-ink dark:text-white">
    <Link href="/pricing" className="text-royal dark:text-gold">{ar ? "جميع الأسعار" : "Pricing"}</Link>
    <h1 className="text-2xl font-bold">{ar ? "قارن باقات حسابك" : "Compare plans for your account"}</h1>
    {loading ? "…" : !isLoggedIn ? <Link href="/login?next=/plans">{ar ? "سجّل الدخول للمقارنة" : "Sign in to compare"}</Link>
      : category ? <><MemberPlanBlock view={memberView} isAr={ar} /><Compare key={userId + category} category={category} ar={ar} view={memberView} seatSale={seatSale} /></>
      : entity ? <EntityPlans kind={entity} isAr={ar} view={memberView} />
      : <Link href="/pricing">{ar ? "اعرض خيارات حسابك في صفحة الأسعار" : "View pricing for this account"}</Link>}
  </main>;
}
