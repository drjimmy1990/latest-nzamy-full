import Link from "next/link";
import type { SpaceOption } from "@/lib/nav/companySpace";

/** Rule ح١٧ (owner v9): the company's dashboard and the member's own space, side by side. Nothing when there is no second space. */
export default function CompanySpaceSwitch({ options, isDark, onNavigate }: { options: SpaceOption[]; isDark: boolean; onNavigate?: () => void }) {
  if (options.length === 0) return null;
  return (
    <nav aria-label="التنقل بين الشركة والمساحة الشخصية" className="px-3 pt-3">
      <div className={`grid grid-cols-2 gap-1 rounded-xl border p-1 ${isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-slate-50"}`}>
        {options.map((o) => (
          <Link
            key={o.href}
            href={o.href}
            onClick={onNavigate}
            aria-current={o.current ? "true" : undefined}
            className={`rounded-lg px-2 py-1.5 text-center text-[11px] font-bold transition-colors ${
              o.current
                ? isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-[#0B3D2E] text-white"
                : isDark ? "text-zinc-400 hover:text-zinc-200" : "text-slate-600 hover:text-slate-800"
            }`}
          >
            {o.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
