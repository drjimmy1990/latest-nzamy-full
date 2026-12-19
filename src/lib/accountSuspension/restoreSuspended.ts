/**
 * restoreSuspended.ts — release 32 (owner v10, 19 Dec 2026): what «فك الإيقاف وتوثيق
 * الجوال معًا» still has to do once public.team_control_change() has verified the
 * mobile and cleared GoTrue's ban. A suspension also lives in app_metadata (the copy
 * every page and API reads), in the freeze of the subscriptions and in the waiting
 * appeals; the same steps, in the same order, as the ordinary «رفع الإيقاف»
 * (PATCH /api/v1/admin/users/[id], status "active").
 *
 * The access first: while it is closed nothing else runs and nobody is told the
 * account is back. Takes the service client; the library devices and the e-mail are
 * passed in, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { closeAppealsWith, liftSuspensionWith, thawEntitlementsWith } from "./suspensionServer.ts";

/** A part that did not finish although the account is open again. */
export type RestorePart = "freeze" | "devices" | "appeals" | "notice";

export interface RestoreDeps {
  /** Resets the library devices (a suspension the device limit caused); true when done. */
  resetDevices: () => Promise<boolean>;
  /** The «رُفع الإيقاف» e-mail; `sent` is the only answer that told the account. */
  sendNotice: (extended: boolean) => Promise<string>;
}

export type RestoreResult =
  | { ok: false; error: string; after: Record<string, unknown>; notDone: RestorePart[] }
  | { ok: true; after: Record<string, unknown>; notDone: RestorePart[] };

/** The mobile is verified and the suspension is not lifted: the reviewer is told both. */
export const RESTORE_ACCESS_FAILED_AR =
  "وُثّق الجوال، لكن تعذّر فك الإيقاف: الحساب ما زال موقوفًا. أكمل من زر «رفع الإيقاف» في صفحة الحساب.";

/** The ban could not be read, so nothing was changed. */
export const RESTORE_BAN_UNKNOWN_AR = "تعذّر التأكد من خلو الحساب من حظر دائم، فلم يتغير شيء. أعد المحاولة بعد قليل.";

const PART_FAILED_AR: Readonly<Record<RestorePart, string>> = Object.freeze({
  freeze: "تعذّرت إعادة أيام الإيقاف إلى الاشتراكات المجمّدة",
  devices: "تعذّرت إعادة ضبط أجهزة المكتبة",
  appeals: "تعذّر إغلاق الاعتراض القائم",
  notice: "لم يصل إشعار بالبريد إلى صاحب الحساب",
});

/** What the reviewer reads after the restore: what was done, then every part that was not. */
export function restoreDoneAr(notDone: readonly RestorePart[]): string {
  if (notDone.length === 0) {
    return "فُكّ الإيقاف ووُثّق الجوال، وأُعيدت مدة الإيقاف إلى ما كان مجمّدًا، وأُبلغ صاحب الحساب.";
  }
  return `فُكّ الإيقاف ووُثّق الجوال، ${notDone.map((p) => `و${PART_FAILED_AR[p]}`).join("، ")}. راجع صفحة الحساب.`;
}

export async function finishRestoreWith(
  admin: SupabaseClient,
  args: { userId: string; actorId: string; nowIso: string },
  deps: RestoreDeps,
): Promise<RestoreResult> {
  const after: Record<string, unknown> = {};
  const notDone: RestorePart[] = [];

  const lifted = await liftSuspensionWith(admin, args).catch((err: unknown) => ({
    ok: false as const,
    status: 500 as const,
    error: err instanceof Error ? err.message : "error",
  }));
  if (!lifted.ok) return { ok: false, error: lifted.error, after: { banned: "unchanged", error: lifted.error }, notDone };
  after.banned = false;

  const thaw = await thawEntitlementsWith(admin, { userId: args.userId, actorId: args.actorId });
  after.freeze = thaw.state;
  let extended = false;
  if (thaw.state === "lifted") {
    after.extended_days = thaw.extendedDays;
    after.extended = thaw.extended;
    extended = Object.values(thaw.extended ?? {}).some((n) => n > 0);
    if (thaw.reason === "device_limit") {
      const reset = await deps.resetDevices().catch(() => false);
      after.devices_reset = reset;
      if (!reset) notDone.push("devices");
    }
  } else if (thaw.state !== "not_frozen") {
    notDone.push("freeze");
  }

  const closed = await closeAppealsWith(admin, { userId: args.userId, status: "lifted", actorId: args.actorId, nowIso: args.nowIso });
  after.appeals_closed = closed ?? "failed";
  if (closed === null) notDone.push("appeals");

  after.email = await deps.sendNotice(extended).catch(() => "failed");
  if (after.email !== "sent") notDone.push("notice");
  return { ok: true, after, notDone };
}
