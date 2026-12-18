import { CheckCircle, Question, Warning } from "@phosphor-icons/react";
import type { ActivityLabel } from "@/lib/admin/activityLabel";

const TONE = {
  normal: "bg-emerald-500/10 text-emerald-500",
  suspicious: "bg-red-500/10 text-red-400",
  insufficient: "bg-zinc-500/10 text-zinc-400",
  unavailable: "bg-zinc-500/10 text-zinc-400",
} as const;

/** «طبيعي» / «مشبوه» and, next to it, why (owner v9 OWN15-02). The rule is src/lib/admin/activityLabel.ts. */
export function ActivityBadge({ label }: { label: ActivityLabel }) {
  const Icon = label.level === "normal" ? CheckCircle : label.level === "suspicious" ? Warning : Question;
  return (
    <div>
      <span className={`inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE[label.level]}`}>
        <Icon size={12} weight="fill" aria-hidden />
        {label.labelAr}
      </span>
      {label.reasons.length ? (
        <ul className="mt-1 list-disc space-y-0.5 ps-4 text-[11px] leading-5 text-zinc-400">
          {label.reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
