import { NextResponse } from "next/server";
import { loadSignupPhoneOtpSetting } from "@/lib/phoneOtp/phoneGateServer";
import { readSignupOptions } from "@/lib/auth/signupOptions";

/**
 * GET /api/v1/auth/signup-options → { lawyerEmailOptional: boolean }
 * (L-36 / QA13-01, release 18). true only while the WhatsApp sign-up switch is
 * on: /register/provider then lets the lawyer card leave the e-mail empty. Any
 * failure answers false. Public, no-store, nothing about any account
 * (src/lib/auth/signupOptions.ts).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await readSignupOptions(loadSignupPhoneOtpSetting), { headers: { "Cache-Control": "no-store" } });
}
