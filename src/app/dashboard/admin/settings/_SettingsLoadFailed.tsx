"use client";

import { SETTINGS_LOAD_FAILED_AR } from "./_settingsRead";

/**
 * F-14 (audit 2026-12-10): what a settings card shows when the stored values
 * could not be read — the reason, and a retry. Its Save stays disabled
 * (canSaveSettings) until a read succeeds.
 */
export function SettingsLoadFailed({ onRetry, isDark = true }: { onRetry: () => void; isDark?: boolean }) {
  return (
    <div
      role="alert"
      className={`my-3 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-xs font-bold ${
        isDark ? "border-rose-500/30 bg-rose-500/10 text-rose-300" : "border-rose-200 bg-rose-50 text-rose-700"
      }`}
    >
      <span>{SETTINGS_LOAD_FAILED_AR}</span>
      <button
        type="button"
        onClick={onRetry}
        className={`rounded-lg border px-3 py-1 ${isDark ? "border-rose-400/40" : "border-rose-300"}`}
      >
        إعادة المحاولة
      </button>
    </div>
  );
}
