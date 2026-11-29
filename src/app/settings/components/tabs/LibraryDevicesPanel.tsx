"use client";

import { useCallback, useEffect, useState } from "react";
import LibraryDeviceList, { type LibraryDeviceRow } from "@/components/library/LibraryDeviceList";
import { isSupabaseMode } from "@/lib/services/api";
import { selfSwapStateFrom, type SelfSwapState } from "@/lib/devices/accountDevice";
import { SectionTitle } from "./_shared";

interface DevicesAnswer {
  enabled: boolean;
  limit: number;
  devices: LibraryDeviceRow[];
  available: boolean;
  /** l20 (owner ٢٥٣): the self-service removal allowance while the limit is on (null before 20261215_60). */
  selfSwap: SelfSwapState | null;
}

/**
 * «أجهزتي» in Settings → الأمان (owner ٤٢٧): the devices this account opened
 * the subscriber library on, with «تسجيل خروج هذا الجهاز» on each.
 * GET /api/v1/library/devices. Hidden before 20261108_20 runs (available
 * false) and in demo mode.
 */
export function LibraryDevicesPanel() {
  const [data, setData] = useState<DevicesAnswer | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/library/devices", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        setFailed(true);
        return;
      }
      const body = (await res.json()) as DevicesAnswer & { selfSwap?: unknown };
      const swap = body.selfSwap && typeof body.selfSwap === "object" ? (body.selfSwap as unknown as Record<string, unknown>) : null;
      setData({
        ...body,
        selfSwap: swap ? selfSwapStateFrom({ used_30: swap.used30, used_90: swap.used90, next_allowed_at: swap.nextAllowedAt }) : null,
      });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (isSupabaseMode) void load();
  }, [load]);

  if (!isSupabaseMode) return null;
  if (data && !data.available) return null;

  return (
    <div>
      <SectionTitle>أجهزتي</SectionTitle>
      <div className="rounded-2xl border border-gray-200 dark:border-white/[0.08] p-4 space-y-3">
        <p className="text-xs leading-6 text-gray-600 dark:text-gray-300">
          {/* Batch l19 (owner ٢٣٣): enabled = the whole account's 1 phone + 1 computer.
              l20 (owner ٢٥٣): the holder removes a device himself within the allowance (the rule is under the list). */}
          {data?.enabled
            ? data.selfSwap
              ? "حسابك مفعّل على جوال واحد وحاسوب واحد في المنصة كلها. لتبديل جهاز أزل القديم من هنا، ثم ادخل من الجهاز الجديد."
              : "حسابك مفعّل على جوال واحد وحاسوب واحد في المنصة كلها. لتبديل جهاز أو إزالته تواصل مع إدارة نظامي."
            : "الأجهزة التي فتحت عليها المكتبة القانونية بحسابك. تسجيل الخروج من المنصة يحرّر مكان الجهاز تلقائياً."}
        </p>
        {failed && <p className="text-xs text-red-600 dark:text-red-300">تعذّر تحميل أجهزتك.</p>}
        {!data && !failed && <p className="text-xs text-gray-500 dark:text-gray-400">جارٍ التحميل…</p>}
        {data && (
          <LibraryDeviceList
            devices={data.devices}
            readOnly={data.enabled && !data.selfSwap}
            selfSwap={data.enabled ? data.selfSwap : null}
            onRevoked={(id) => {
              setData((d) => (d ? { ...d, devices: d.devices.filter((x) => x.id !== id) } : d));
              // the allowance moved: read it again
              if (data.enabled) void load();
            }}
          />
        )}
      </div>
    </div>
  );
}
