"use client";

import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { invitationFor } from "@/lib/ai/lawyerInvitation";

/**
 * Owner v3 (09 item 3), v9 (OWN16-09): the line that closes a practical answer —
 * an invitation to a licensed Nezamy lawyer — and «اطلب الخدمة», a link to the
 * existing client request form with the service pre-selected, or the contact
 * page for an account that form is closed to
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
  /** The page's theme; left out where the page styles by the `dark:` class (the floating window). */
  isDark?: boolean;
}) {
  const user = useUser();
  const invitation = invitationFor({ tool, question, runId, userType: user.userType });
  const box =
    isDark === undefined
      ? "border-[#0B3D2E]/15 bg-[#0B3D2E]/[0.04] dark:border-[#C8A762]/20 dark:bg-[#C8A762]/[0.06]"
      : isDark
        ? "border-[#C8A762]/20 bg-[#C8A762]/[0.06]"
        : "border-[#0B3D2E]/15 bg-[#0B3D2E]/[0.04]";
  const text = isDark === undefined ? "text-zinc-800 dark:text-zinc-200" : isDark ? "text-zinc-200" : "text-zinc-800";
  return (
    <div role="note" dir="rtl" className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${box}`}>
      <p className={`text-[13px] font-semibold leading-relaxed ${text}`}>{invitation.line}</p>
      <Link
        href={invitation.href}
        className="inline-flex items-center rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-white shadow-sm"
      >
        {invitation.buttonLabel}
      </Link>
    </div>
  );
}
