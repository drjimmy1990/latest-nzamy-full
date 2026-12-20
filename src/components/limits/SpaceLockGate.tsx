"use client";

/**
 * SpaceLockGate — owner v10 (19 Dec 2026), R30 Q17: a firm's member without a
 * plan of his own adds nothing to his personal space («تتبع باقته الشخصية»). He
 * is told before he fills the form, with the ways out: the office's page, or a
 * plan of his own (src/lib/nav/workSpace.ts, spaceLockNote).
 *
 *   SpaceLockGate   stands in for the whole form.
 *   SpaceLockLine   one line inside a form part of which stays open.
 *   SpaceLockNotice the same line above something he keeps and no longer changes.
 *   SpaceLockChip   🔒 on the button that opens the form.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { LockKey, X } from "@phosphor-icons/react";
import { OfficeLockChip, officeLockAudienceOf } from "@/components/limits/OfficeLockChip";
import { useSpaceLock, type SpaceLock } from "@/hooks/useSpaceLock";
import { useUser } from "@/hooks/useUser";
import { useWorkSpace } from "@/hooks/useWorkSpace";
import type { SpaceRecord, WorkSpace } from "@/lib/nav/workSpace";

export default function SpaceLockGate({ space: given, what, isDark, onClose, children }: {
  /** Absent = the space of the dashboard this page belongs to (useWorkSpace). */
  space?: WorkSpace;
  what: SpaceRecord;
  isDark: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { space } = useWorkSpace(given);
  const lock = useSpaceLock(space);
  if (lock.state === "open") return <>{children}</>;
  const { text, links } = lock.note(what);
  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog" aria-modal="true" aria-label={lock.state === "loading" ? "جارٍ التحقق من باقتك" : "هذه الإضافة غير متاحة في باقتك"} dir="rtl"
        className={`w-full max-w-md rounded-3xl p-6 shadow-2xl ${isDark ? "bg-zinc-900 border border-white/[0.08]" : "bg-white border border-slate-200"}`}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <LockKey size={22} weight="duotone" aria-hidden="true" className="text-[#C8A762]" />
          <button type="button" autoFocus onClick={onClose} aria-label="إغلاق" className={`flex h-7 w-7 items-center justify-center rounded-full ${isDark ? "bg-white/[0.07] text-zinc-400 hover:text-white" : "bg-zinc-100 text-zinc-500 hover:text-black"}`}>
            <X size={16} />
          </button>
        </div>
        {lock.state === "loading" ? (
          <p role="status" className={`text-[13px] ${isDark ? "text-zinc-400" : "text-slate-600"}`}>جارٍ التحقق من باقتك…</p>
        ) : (
          <>
            <p className={`text-[14px] leading-7 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{text}</p>
            {links.length > 0 && (
              <div className="mt-5 flex flex-col gap-2">
                {links.map((l, i) => (
                  <Link key={l.href} href={l.href} onClick={onClose}
                    className={`rounded-xl px-4 py-2.5 text-center text-[13px] font-bold transition-colors ${
                      i === 0
                        ? "bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328]"
                        : isDark ? "border border-white/10 text-zinc-300 hover:bg-white/5" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}>
                    {l.label}
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}

/** `children`: what this form still adds. Nothing while the space is open or being read. */
export function SpaceLockLine({ lock, what, isDark, children }: { lock: SpaceLock; what: SpaceRecord; isDark: boolean; children?: ReactNode }) {
  if (lock.state !== "locked") return null;
  const { text, links } = lock.note(what);
  return (
    <p className={`text-[11px] leading-5 ${isDark ? "text-zinc-400" : "text-slate-600"}`}>
      {text}{children ? <> {children}</> : null}
      {links.map((l) => <span key={l.href}>{" "}<Link href={l.href} className="font-bold underline">{l.label}</Link></span>)}
    </p>
  );
}

/** SpaceLockLine for the page's own space, with nothing in its place while that space is open. */
export function SpaceLockNotice({ what, isDark, children }: { what: SpaceRecord; isDark: boolean; children?: ReactNode }) {
  const { space } = useWorkSpace();
  const lock = useSpaceLock(space);
  if (lock.state !== "locked") return null;
  return (
    <div role="note" className={`mb-3 rounded-xl border px-3 py-2 ${isDark ? "border-amber-500/20 bg-amber-500/10" : "border-amber-200 bg-amber-50"}`}>
      <SpaceLockLine lock={lock} what={what} isDark={isDark}>{children}</SpaceLockLine>
    </div>
  );
}

export function SpaceLockChip({ space }: { space: WorkSpace }) {
  const user = useUser();
  if (useSpaceLock(space).state !== "locked") return null;
  return <OfficeLockChip plan={officeLockAudienceOf(user.userType, space === "firm" ? "firm" : "lawyer")} />;
}
