"use client";

import Link from "next/link";
import { invitationFor } from "@/lib/ai/lawyerInvitation";

/**
 * Owner v3 (09 item 3): the line that closes an individual's practical answer —
 * an invitation to a Nezamy lawyer that fits his case — and «اطلب الخدمة», a
 * link to the existing client request form with the service pre-selected
 * (src/lib/ai/lawyerInvitation.ts). The link carries the run id only; the form
 * asks before attaching anything of his.
 */
export default function PracticalInvitation({
  tool,
  question,
  runId,
  isDark,
}: {
  tool: string;
  question?: string | null;
  runId?: string | null;
  isDark: boolean;
}) {
  const invitation = invitationFor({ tool, question, runId });
  return (
    <div
      role="note"
      dir="rtl"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
        isDark ? "border-[#C8A762]/20 bg-[#C8A762]/[0.06]" : "border-[#0B3D2E]/15 bg-[#0B3D2E]/[0.04]"
      }`}
    >
      <p className={`text-[13px] font-semibold leading-relaxed ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{invitation.line}</p>
      <Link
        href={invitation.href}
        className="inline-flex items-center rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-white shadow-sm"
      >
        {invitation.buttonLabel}
      </Link>
    </div>
  );
}
