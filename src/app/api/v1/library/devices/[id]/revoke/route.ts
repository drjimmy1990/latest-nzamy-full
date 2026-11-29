import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isAuthUnavailable, authUnavailableResponse, frozenAccountResponse } from "@/lib/auth/apiAuth";
import { isUuidString } from "@/lib/library/deviceLimit";
import { ACCOUNT_DEVICE_SWITCH_AR, selfRemoveAnswer } from "@/lib/devices/accountDevice";
import {
  accountDeviceLimitOn,
  currentDeviceHash,
  readLibraryDevices,
  revokeLibraryDevice,
  selfRemoveAccountDevice,
} from "@/lib/library/deviceLimitServer";

/**
 * POST /api/v1/library/devices/[id]/revoke — «تسجيل خروج هذا الجهاز» (owner
 * ٤٢٧). Revokes one of the signed-in user's OWN devices; the id of another
 * user's device revokes nothing (library_device_revoke matches user and id).
 *
 * This is how the owner's «سجّل الخروج من أحد أجهزته المصرحة» works from a
 * refused third device: it frees a slot without holding the other device
 * (an owner question in the B1 report). The user is always the session's,
 * never the body's.
 *
 * Batch l19 (owner ٢٣٣): while the ACCOUNT device limit is on, a user cannot
 * remove his own devices (403 device_switch_admin_only): «لفتح جهاز جديد أو
 * تبديله يُرجى التواصل مع … إدارة نظامي». The admin reset is the way.
 *
 * Batch l20 (owner ٢٥٣, L20-05) replaces that refusal: while the limit is on
 * for this user (the public switch, or a listed test account), the removal
 * goes through public.account_device_self_remove (20261215_60) —
 *   200 { revoked: 1, counted, nextAllowedAt }   removed (counted) or an idle
 *                                                device released (not counted)
 *   429 device_swap_window          one per 30 days / two per 90 days used —
 *                                   the date of the next one + «تواصل مع الدعم»
 *   403 device_swap_from_own_device the request does not come from one of the
 *                                   account's confirmed devices (a refused
 *                                   browser cannot evict the owner's phone)
 *   404                             not one of his confirmed devices
 * Before 20261215_60 runs it keeps the l19 403 device_switch_admin_only.
 * Off for this user (or an exempt admin / staff account): the free removal
 * of owner ٤٢٧, as before.
 */
export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (isAuthUnavailable(user, error)) return authUnavailableResponse();
    if (!user) return NextResponse.json({ error: "يرجى تسجيل الدخول" }, { status: 401, headers: NO_STORE });
    // D6: a frozen account (a pending deletion) writes nothing.
    const frozen = frozenAccountResponse(user);
    if (frozen) return frozen;
    const { id } = await context.params;
    if (!isUuidString(id)) return NextResponse.json({ error: "معرّف الجهاز غير صالح." }, { status: 400, headers: NO_STORE });

    if (await accountDeviceLimitOn(user.id)) {
      // l20 (owner ٢٥٣): the bounded self-service removal.
      const swap = await selfRemoveAccountDevice(user.id, id, await currentDeviceHash());
      if (!swap.ok) {
        if (swap.missing) {
          // 20261215_60 not run yet: the l19 rule (the administration switches devices).
          return NextResponse.json(
            { error: ACCOUNT_DEVICE_SWITCH_AR, code: "device_switch_admin_only" },
            { status: 403, headers: NO_STORE },
          );
        }
        return NextResponse.json({ error: "تعذّر إزالة الجهاز الآن. حاول مرة أخرى بعد قليل." }, { status: 500, headers: NO_STORE });
      }
      const answer = selfRemoveAnswer(swap.row);
      if (answer !== "fallback") return NextResponse.json(answer.body, { status: answer.status, headers: NO_STORE });
      // disabled (the switch changed since it was read) / exempt: the free removal below.
    }

    // 'self' when the user signs this very device out, 'other_device' otherwise.
    let reason: "self" | "other_device" = "other_device";
    const hash = await currentDeviceHash();
    if (hash) {
      const read = await readLibraryDevices(user.id);
      if (read.ok && read.rows.some((r) => r.id === id && r.device_hash === hash)) reason = "self";
    }

    const result = await revokeLibraryDevice(user.id, { deviceId: id }, reason, user.id);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.missing ? "هذه الميزة غير مفعّلة بعد." : "تعذّر تسجيل خروج الجهاز." },
        { status: result.missing ? 503 : 500, headers: NO_STORE },
      );
    }
    if (result.count === 0) return NextResponse.json({ error: "الجهاز غير موجود." }, { status: 404, headers: NO_STORE });
    return NextResponse.json({ revoked: result.count }, { headers: NO_STORE });
  } catch (err) {
    console.error("[library devices revoke] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500, headers: NO_STORE });
  }
}
