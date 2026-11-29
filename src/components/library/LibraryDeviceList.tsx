"use client";

import { useState } from "react";
import { DeviceMobile, Desktop, SignOut, SpinnerGap } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { deviceLastSeenAr } from "@/lib/library/readerRefusal";
import {
  ACCOUNT_DEVICE_SELF_SWAP_CONFIRM_AR,
  ACCOUNT_DEVICE_SELF_SWAP_RULE_AR,
  deviceSwapWindowAr,
  type SelfSwapState,
} from "@/lib/devices/accountDevice";

export interface LibraryDeviceRow {
  id: string;
  label: string;
  lastSeen: string | null;
  current?: boolean;
  /** Owner ٢٣٣ (20261209_40): the slot the device holds. */
  kind?: "mobile" | "desktop" | null;
  /** l20 (owner ٢٥٣): unseen for 60 days — its place is free, removing it is not counted. */
  idle?: boolean;
}

/**
 * The list of a user's authorised library devices (owner ٤٢٧), each with
 * «تسجيل خروج هذا الجهاز». Used by the device-limit refusal in the readers and
 * by «أجهزتي» in the settings. The revoke goes through
 * POST /api/v1/library/devices/[id]/revoke — the user is the session's.
 */
export default function LibraryDeviceList({
  devices,
  onRevoked,
  revokeLabel = "تسجيل خروج هذا الجهاز",
  readOnly = false,
  selfSwap = null,
}: {
  devices: LibraryDeviceRow[];
  onRevoked: (id: string) => void;
  /** Batch l19 (owner ٢٣٣): while the account limit is on, no removal button (switching goes through the administration). */
  readOnly?: boolean;
  /**
   * l20 (owner ٢٥٣): the account limit is on and the self-service removal
   * exists — «إزالة الجهاز» with a confirmation (it is counted: once per 30
   * days, at most twice per 90 days), disabled while the allowance is used
   * (an idle device can always be removed, uncounted).
   */
  selfSwap?: SelfSwapState | null;
  /** The button's wording; «مكتبتي» (/laws/my) says «إنهاء الجلسة». */
  revokeLabel?: string;
}) {
  const { isDark } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = Date.now();

  async function revoke(id: string, counted: boolean) {
    if (counted && typeof window !== "undefined" && !window.confirm(ACCOUNT_DEVICE_SELF_SWAP_CONFIRM_AR)) return;
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/library/devices/${encodeURIComponent(id)}/revoke`, {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null);
        const msg = body && typeof body === "object" ? (body as { error?: unknown }).error : null;
        setError(typeof msg === "string" ? msg : selfSwap ? "تعذّر إزالة الجهاز." : "تعذّر تسجيل خروج الجهاز.");
        return;
      }
      onRevoked(id);
    } catch {
      setError("تعذّر الاتصال. حاول مرة أخرى.");
    } finally {
      setBusy(null);
    }
  }

  const swapUsed = selfSwap !== null && !selfSwap.allowed;

  if (devices.length === 0) {
    return <p className={`text-xs ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>لا توجد أجهزة مصرّحة حالياً.</p>;
  }

  return (
    <div className="space-y-2" dir="rtl">
      {devices.map((d) => {
        const phone = d.kind ? d.kind === "mobile" : d.label.startsWith("جوال") || d.label.startsWith("جهاز لوحي");
        const Icon = phone ? DeviceMobile : Desktop;
        const seen = deviceLastSeenAr(d.lastSeen, now);
        // l20 (owner ٢٥٣): a counted removal is held while the allowance is used; an idle device never is.
        const counted = selfSwap !== null && d.idle !== true;
        const held = counted && swapUsed;
        return (
          <div
            key={d.id}
            className={`flex items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-start ${
              isDark ? "border-white/[0.08] bg-white/[0.03]" : "border-zinc-200 bg-white"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Icon size={20} className={isDark ? "text-zinc-300" : "text-zinc-600"} />
              <div className="min-w-0">
                <p className={`truncate text-[13px] font-bold ${isDark ? "text-white" : "text-zinc-800"}`}>
                  {d.label}
                  {d.current && (
                    <span className={`ms-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${isDark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700"}`}>
                      هذا الجهاز
                    </span>
                  )}
                </p>
                {seen && (
                  <p className={`text-[11px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                    آخر استخدام: {seen}
                    {d.idle && " — غير مستخدم منذ ٦٠ يوماً، ومكانه متاح لجهاز جديد"}
                  </p>
                )}
              </div>
            </div>
            {!readOnly && (
            <button
              type="button"
              onClick={() => revoke(d.id, counted)}
              disabled={busy !== null || held}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition disabled:opacity-50 ${
                isDark
                  ? "border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                  : "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
              }`}
            >
              {busy === d.id ? <SpinnerGap size={13} className="animate-spin" /> : <SignOut size={13} />}
              {selfSwap ? "إزالة الجهاز" : revokeLabel}
            </button>
            )}
          </div>
        );
      })}
      {selfSwap && (
        <p className={`text-[11px] leading-5 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
          {swapUsed ? deviceSwapWindowAr(selfSwap.nextAllowedAt) : ACCOUNT_DEVICE_SELF_SWAP_RULE_AR}
        </p>
      )}
      {error && <p className={`text-xs ${isDark ? "text-red-300" : "text-red-600"}`}>{error}</p>}
    </div>
  );
}
