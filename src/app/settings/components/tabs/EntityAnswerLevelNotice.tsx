"use client";

import Link from "next/link";
import { CheckCircle, Info, WarningCircle } from "@phosphor-icons/react";
import { useAnswerLevel } from "@/hooks/useAnswerLevel";
import { entityLevelNotice, isVerifiableEntity } from "@/lib/ai/entityAnswerLevel";

const TONE = {
  verified: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  practical: "border-gray-200 bg-zinc-50 text-zinc-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300",
  unreadable: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
} as const;
const ICON = { verified: CheckCircle, practical: Info, unreadable: WarningCircle } as const;

/**
 * OWN16-23 (release 30) on the entity's data page: is the professional AI level on for
 * its people, and how to ask for it. The team sets it; nothing here can.
 */
export default function EntityAnswerLevelNotice({ userType }: { userType: string | null | undefined }) {
  const reply = useAnswerLevel(isVerifiableEntity(userType));
  const notice = reply ? entityLevelNotice(userType, reply.entity) : null;
  if (!notice) return null;
  const Icon = ICON[notice.state];
  return (
    <section aria-label="مستوى أدوات الذكاء القانوني" className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${TONE[notice.state]}`}>
      <Icon size={20} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="font-bold">{notice.title}</p>
        <p className="mt-1 leading-7">{notice.body}</p>
        {notice.href && (
          <Link href={notice.href} className="mt-2 inline-block font-bold underline">
            {notice.hrefLabel}
          </Link>
        )}
      </div>
    </section>
  );
}
