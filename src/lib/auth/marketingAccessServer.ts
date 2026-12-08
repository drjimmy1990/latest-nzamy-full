/**
 * marketingAccessServer.ts — the I/O half of owner 2026-12-08 decision 4 (the
 * sign-in rules of a «تسويق» account). The rule is ./marketingAccess.ts.
 *
 * Two callers:
 *   - requireStaff (src/lib/access-control.ts) — every admin API, only after
 *     the role decision allowed a marketing account (the other roles never
 *     reach this file: no extra read for them);
 *   - GET /api/v1/auth/marketing-access — what the console guard shows.
 *
 * What it reads:
 *   - the phone: public.phone_otp_gate (phoneOtpGated), the very answer
 *     /verify-phone and /api/v1/auth/phone-otp/* act on. 20270102_10 holds a
 *     marketing account there until its mobile is confirmed. Before that
 *     migration runs the gate says «staff» and the phone is not asked (an item
 *     the code flow would refuse to clear is never shown). The function
 *     missing altogether: not asked either. Any other failure: unavailable
 *     (a 503, never a pass and never a refusal).
 *   - the device: accountDeviceOutcome with { force: true } on this request's
 *     device cookie (the proxy's cookie), so the limit applies to marketing
 *     whatever the public switch says; a minted or renewed id is set on the
 *     response. Fails open like every device check (an explicit refusal
 *     only). A Bearer call without the cookie (no cookie jar) is not checked,
 *     as enforceLibraryDevice.
 *   - two-step sign-in: the facts requireAdmin (or the MFA caller read) has
 *     already taken from GoTrue — nothing is read again.
 */
import "server-only";
import { cookies, headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/server";
import { phoneOtpGated, PhoneOtpUnavailable } from "@/lib/phoneOtp/service";
import { accountDeviceOutcome } from "@/lib/devices/accountDeviceGate";
import { ACCOUNT_DEVICE_COOKIE, accountDeviceCookieOptions, isAccountDeviceId } from "@/lib/devices/accountDevice";
import { marketingAccessDecision, type MarketingAccessDecision } from "@/lib/auth/marketingAccess";
import type { Aal } from "@/lib/auth/staffMfa";

const LOG = "[marketing-access]";

async function readPhoneGated(userId: string): Promise<boolean | null> {
  try {
    return await phoneOtpGated(await createServiceClient(), userId);
  } catch (err) {
    if (err instanceof PhoneOtpUnavailable) return false; // 20261205_10 not run: no code flow to send him to
    console.error(`${LOG} phone_otp_gate read failed:`, err instanceof Error ? err.message : err);
    return null;
  }
}

async function readDevice(userId: string): Promise<"ok" | "refused"> {
  try {
    const jar = await cookies();
    const hdrs = await headers();
    const raw = jar.get(ACCOUNT_DEVICE_COOKIE)?.value ?? null;
    const bearer = (hdrs.get("authorization") ?? "").trim().toLowerCase().startsWith("bearer ");
    if (bearer && !isAccountDeviceId(raw)) return "ok"; // no cookie jar: a minted id would be lost
    const outcome = await accountDeviceOutcome(
      {
        userId,
        deviceId: isAccountDeviceId(raw) ? raw : null,
        userAgent: hdrs.get("user-agent"),
        chUaMobile: hdrs.get("sec-ch-ua-mobile"),
      },
      fetch,
      { force: true },
    );
    if (outcome.kind === "refuse") return "refused";
    if (outcome.setDeviceId) {
      try {
        jar.set(ACCOUNT_DEVICE_COOKIE, outcome.setDeviceId, accountDeviceCookieOptions(process.env.NODE_ENV === "production"));
      } catch {
        // not a route handler (cannot set a cookie here): asked again next time
      }
    }
    return "ok";
  } catch (err) {
    console.error(`${LOG} device check threw:`, err instanceof Error ? err.name : "error");
    return "ok";
  }
}

/** The decision for a MARKETING account (the caller has read the role). Never throws. */
export async function marketingAccessGate(
  userId: string,
  mfa: { enrolled: boolean; aal: Aal },
): Promise<MarketingAccessDecision> {
  const [phoneGated, device] = await Promise.all([readPhoneGated(userId), readDevice(userId)]);
  return marketingAccessDecision({ enrolled: mfa.enrolled, aal: mfa.aal, phoneGated, device });
}
