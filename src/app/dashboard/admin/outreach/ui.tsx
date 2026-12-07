"use client";

/**
 * Small shared pieces of the outreach page. The admin console is always dark
 * (admin/layout.tsx forces it), so the classes follow the founder and
 * test-batches pages: zinc cards, white headings, zinc-400 muted copy, the
 * green/gold accent. Never the gray-50/100/200 tokens: globals.css turns them
 * into dark surfaces.
 */
import { useState } from "react";
import { Eye, EyeSlash, SpinnerGap } from "@phosphor-icons/react";
import { maskPhone } from "@/lib/outreach/contactImport";

export const card = "rounded-2xl border border-white/[0.06] bg-zinc-900/60";
export const inputCls =
  "w-full rounded-lg border border-white/10 bg-zinc-950/60 px-3 py-2 text-[12px] text-white outline-none placeholder:text-zinc-500 focus:border-[#C8A762]/60";
export const labelCls = "mb-1 block text-[11px] font-bold text-zinc-400";
export const th = "p-2.5 text-right text-[11px] font-bold text-zinc-400 whitespace-nowrap";
export const td = "p-2.5 text-[12px] text-zinc-300 align-top";
export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-[#C8A762] hover:bg-[#0e4a38] disabled:cursor-not-allowed disabled:opacity-50";
export const btnGhost =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[12px] text-zinc-300 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50";
export const btnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-700 px-4 py-2 text-[12px] font-bold text-white hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50";

export function Notice({ tone, children }: { tone: "ok" | "error" | "warn" | "info"; children: React.ReactNode }) {
  const cls =
    tone === "ok"
      ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
      : tone === "error"
        ? "border-red-500/20 bg-red-500/10 text-red-300"
        : tone === "warn"
          ? "border-amber-500/20 bg-amber-500/10 text-amber-300"
          : "border-white/10 bg-white/[0.03] text-zinc-300";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-[12px] leading-6 ${cls}`}>
      {children}
    </div>
  );
}

export function Loading({ label = "جارٍ التحميل…" }: { label?: string }) {
  return (
    <p className="flex items-center gap-2 text-[12px] text-zinc-400">
      <SpinnerGap size={16} className="animate-spin text-[#C8A762]" /> {label}
    </p>
  );
}

/** A phone, masked by default (+9665•••••123), with an eye to show it. */
export function PhoneCell({ phone }: { phone: string | null | undefined }) {
  const [shown, setShown] = useState(false);
  if (!phone) return <span className="text-zinc-500">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span dir="ltr" className="font-mono text-[12px] text-zinc-200">
        {shown ? phone : maskPhone(phone)}
      </span>
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? "إخفاء الرقم" : "إظهار الرقم"}
        title={shown ? "إخفاء الرقم" : "إظهار الرقم"}
        className="rounded p-0.5 text-zinc-500 hover:text-zinc-200"
      >
        {shown ? <EyeSlash size={13} /> : <Eye size={13} />}
      </button>
    </span>
  );
}

const BADGE_TONE: Record<string, string> = {
  green: "bg-emerald-500/15 text-emerald-300",
  gold: "bg-[#C8A762]/15 text-[#E2C98F]",
  red: "bg-rose-500/15 text-rose-300",
  amber: "bg-amber-500/15 text-amber-300",
  blue: "bg-sky-500/15 text-sky-300",
  zinc: "bg-white/[0.06] text-zinc-300",
};

export function Badge({ tone = "zinc", children }: { tone?: keyof typeof BADGE_TONE; children: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold ${BADGE_TONE[tone]}`}>{children}</span>;
}

export const MESSAGE_TONE: Record<string, keyof typeof BADGE_TONE> = {
  queued: "zinc",
  sending: "blue",
  sent: "gold",
  delivered: "green",
  read: "green",
  failed: "red",
  skipped: "amber",
};

export const CAMPAIGN_TONE: Record<string, keyof typeof BADGE_TONE> = {
  ready: "zinc",
  sending: "blue",
  paused: "amber",
  done: "green",
  cancelled: "red",
};

export function ProgressBar({ pct, tone = "gold" }: { pct: number; tone?: "gold" | "green" }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full transition-all ${tone === "green" ? "bg-emerald-500" : "bg-[#C8A762]"}`} style={{ width: `${p}%` }} />
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "red" | "green" | "gold" }) {
  const color = tone === "red" ? "text-rose-300" : tone === "green" ? "text-emerald-300" : tone === "gold" ? "text-[#E2C98F]" : "text-white";
  return (
    <div className="rounded-xl border border-white/[0.06] bg-zinc-950/40 p-3">
      <p className="text-[11px] text-zinc-400">{label}</p>
      <p className={`mt-1 text-lg font-bold ${color}`}>{value}</p>
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="mb-3">
      <h2 className="text-[14px] font-bold text-white">{children}</h2>
      {hint ? <p className="mt-1 text-[12px] leading-6 text-zinc-400">{hint}</p> : null}
    </div>
  );
}
