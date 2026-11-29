"use client";

/**
 * AccountFactsPanel — LIVE-29-01 part 2 + LIVE-29-02 (batch l20): the facts
 * an admin must see before granting anything, on /dashboard/admin/entitlements
 * (the result rows and the member card) and /dashboard/admin/users (the list
 * rows and the account page):
 *   - «✅ جوال مؤكّد» / «⏳ جوال غير مؤكّد»;
 *   - created, last sign-in, the current library subscription;
 *   - a warning when the mobile is held by other accounts;
 *   - (variant "card") ONE balance formula: wallet + library-question credits
 *     × 5 = what the library gate counts, and whether the gate is on.
 * The words live in src/lib/admin/accountFacts.ts. `facts` null (20261215_71
 * not run, a failed read) → only «—», never a guess.
 */
import {
  adminDateAr,
  balanceBreakdown,
  gateLineAr,
  libraryLineAr,
  phoneBadgeAr,
  phoneSharedWarningAr,
  pointsAr,
  arNum,
  type AccountFacts,
} from "@/lib/admin/accountFacts";
import { LIBRARY_PLAN_LABEL_AR } from "@/lib/libraryAccessAdmin";

const planLabel = (ref: string) => LIBRARY_PLAN_LABEL_AR[ref] ?? ref;

export function PhoneBadge({ phone, facts }: { phone: string | null | undefined; facts: AccountFacts | null | undefined }) {
  const badge = phoneBadgeAr(phone, facts);
  if (!badge) return null;
  return (
    <span
      className={`inline-block rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${
        badge.confirmed
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
          : "border-amber-500/30 bg-amber-500/10 text-amber-400"
      }`}
    >
      {badge.label}
    </span>
  );
}

export function AccountFactsPanel({
  phone,
  facts,
  variant = "row",
}: {
  phone: string | null | undefined;
  facts: AccountFacts | null | undefined;
  variant?: "row" | "card";
}) {
  const warning = phoneSharedWarningAr(facts);
  const b = facts ? balanceBreakdown(facts) : null;
  return (
    <div className="mt-1 space-y-1 text-[11px] text-zinc-500">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <PhoneBadge phone={phone} facts={facts} />
        <span>أُنشئ: {adminDateAr(facts?.createdAt)}</span>
        <span>آخر دخول: {facts ? (facts.lastSignInAt ? adminDateAr(facts.lastSignInAt) : "لم يدخل بعد") : "—"}</span>
      </div>
      <p>المكتبة: {libraryLineAr(facts, planLabel)}</p>
      {warning && (
        <p role="note" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 font-semibold text-amber-400">
          {warning}
        </p>
      )}
      {variant === "card" && b && (
        <div className="mt-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[12px] text-zinc-400">
          <p>
            نقاط المحفظة: <b className="text-emerald-500">{arNum(b.wallet)}</b>
            <span className="mx-2">·</span>
            أسئلة المكتبة المتبقية: <b className="text-emerald-500">{arNum(b.credits)}</b> (= {pointsAr(b.creditPoints)})
          </p>
          <p className="mt-1">{gateLineAr(b)}</p>
        </div>
      )}
    </div>
  );
}
