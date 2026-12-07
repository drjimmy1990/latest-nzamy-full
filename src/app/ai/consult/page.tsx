"use client";

/**
 * /ai/consult — the old «المستشار الذكي» address (owner item ١٧, package of
 * 1 Dec 2026, batch l24): «المفروض أي شيء زي كدا يتشال». It is in no menu any
 * more and never answers itself: src/proxy.ts sends every request on with a
 * temporary redirect (302) before this page renders — since l28 (owner ٩), one
 * target: every account and the visitor → /ai/assistant, «المستشار القانوني
 * الذكي» (legacyConsultTarget), directly, with no hop through the old quick
 * question address and its 308. That page opens the chat for the lawyer, the law
 * firm and the admin, and the quick question for everyone else (_mode.ts).
 * This page is only the fallback for a request the proxy could not place (the
 * account's row could not be read, or a demo build): it sends the account the
 * same way from the browser (legacyConsultTarget, navigation.deadRoutes.ts).
 * The chat mock that used to live here showed canned replies behind the beta
 * gate; it is gone (git history keeps it). diagnosticQuestions.ts stays: the
 * consultation questionnaire (components/consultation) reads it.
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/hooks/useUser";
import { legacyConsultTarget } from "@/constants/navigation.deadRoutes";

export default function LegacyConsultRedirect() {
  const router = useRouter();
  const { userType, isLoggedIn, loading } = useUser();

  useEffect(() => {
    if (loading) return;
    router.replace(legacyConsultTarget(isLoggedIn ? userType : null));
  }, [loading, isLoggedIn, userType, router]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4" dir="rtl" role="status" aria-live="polite">
      <p className="text-sm text-slate-500 dark:text-gray-400">جارٍ نقلك إلى الأداة المناسبة لحسابك…</p>
    </div>
  );
}
