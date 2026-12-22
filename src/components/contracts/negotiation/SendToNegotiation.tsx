"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowsLeftRight } from "@phosphor-icons/react";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import type { ContractReview } from "@/components/contracts/contractReviewRun";
import { DealForm } from "@/components/contracts/negotiation/NegotiationForms";
import { negotiationsApi } from "@/components/contracts/negotiation/negotiationApi";
import { useNegotiationShown } from "@/hooks/useNegotiationShown";
import { NEGOTIATION_LENGTHS, NEGOTIATION_PAGE, sheetFromReview } from "@/lib/contracts/negotiation";

/** Whom the review was made for, where the screen still knows it. */
export interface ReviewParties { party: string; other: string; contract_type: string }

/** «أرسل البنود الحرجة إلى مفاوض العقود» (owner v10): the review's critical and high clauses with what he decided on them, without another upload or another charge. */
export default function SendToNegotiation({ review, edits, parties, isDark }: { review: ContractReview; edits: ReadonlyArray<string | null | undefined>; parties?: ReviewParties; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const router = useRouter();
  const shown = useNegotiationShown();
  const [open, setOpen] = useState(false);
  const sheet = sheetFromReview({}, review as unknown as Record<string, unknown>, edits);
  if (!shown || sheet.issues.length === 0) return null;
  const known = (field: keyof ReviewParties) => (parties?.[field] ?? "").trim().slice(0, NEGOTIATION_LENGTHS[field]);
  return (
    <section className={`${ui.card} space-y-3 print:hidden`}>
      <button type="button" aria-expanded={open} className={ui.primary} onClick={() => setOpen((v) => !v)}>
        <ArrowsLeftRight size={15} aria-hidden="true" /> أرسل البنود الحرجة إلى مفاوض العقود
      </button>
      <p className={ui.muted}>
        تنتقل البنود الحرجة والمرتفعة ({sheet.issues.length.toLocaleString("ar-SA")}) بنصوصها وما اعتمدته من تعديلات، دون رفع جديد ولا نقاط. ما تجاهلته لا ينتقل، وما خالف قاعدة آمرة ينتقل ولا يُقايض عليه.
      </p>
      {open && (
        <DealForm
          start={{ party: known("party"), other: known("other"), contract_type: known("contract_type"), mandate: "" }} submit="افتح المفاوضة" onCancel={() => setOpen(false)} isDark={isDark}
          onSave={async (deal) => {
            const made = await negotiationsApi<{ id: string }>("POST", null, { sheet: { ...sheet, ...deal } });
            if (!made.ok) return made.error;
            router.push(`${NEGOTIATION_PAGE}?c=${made.body.id}`);
            return null;
          }}
        />
      )}
    </section>
  );
}
