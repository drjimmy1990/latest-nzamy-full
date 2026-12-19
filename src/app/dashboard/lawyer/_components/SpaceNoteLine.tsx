"use client";

/**
 * SpaceNoteLine — the one line «إضافة قضية» and the booking form show a firm
 * member: who sees this record, and where to open one in the other space (owner
 * v10, 19 Dec 2026, R30 Q17; the words are in src/lib/nav/workSpace.ts).
 * Nothing for anyone who works in one space only.
 */
import Link from "next/link";
import { Info } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { spaceNote, worksInTwoSpaces, type WorkSpace } from "@/lib/nav/workSpace";

export default function SpaceNoteLine({ space, what = "case", isDark, onNavigate }: {
  space: WorkSpace;
  what?: "case" | "consultation";
  isDark: boolean;
  onNavigate: () => void;
}) {
  const user = useUser();
  if (!worksInTwoSpaces(user)) return null;
  const note = spaceNote(space, { userType: user.userType, role: user.firmMembership?.role }, what);
  return (
    <p className={`flex items-start gap-1.5 rounded-xl border px-3 py-2 text-[12px] leading-relaxed ${
      isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-300" : "border-zinc-200 bg-zinc-50 text-zinc-700"
    }`}>
      <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>
        {note.text}
        {note.link && (
          <>
            {" "}
            <Link
              href={note.link.href}
              onClick={onNavigate}
              className={`font-bold underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
            >
              {note.link.label}
            </Link>
          </>
        )}
      </span>
    </p>
  );
}
