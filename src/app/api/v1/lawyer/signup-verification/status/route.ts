import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, signupGate } from "@/lib/lawyerSignup/routeGate";
import { internalTeamBanner, pendingBanner, unreadableBanner } from "@/lib/lawyerSignup/pendingBanner";
import { readInternalTeam } from "@/lib/auth/aiToolLicence";
import { readLicencePhotoOnFile } from "@/lib/lawyerSignup/licencePhoto";
import { toPracticeKind } from "@/lib/auth/practiceKind";
import { readLibraryTrialCampaign } from "@/lib/campaigns/libraryTrialCampaignServer";

/**
 * GET /api/v1/lawyer/signup-verification/status — the dashboard strip while
 * the signed-in lawyer's licence is not verified (batch l24 «licence», owner
 * item ١٣ §2). READ-ONLY: it reads what is stored and never runs the decision,
 * the registry check or an approval (the verify page's GET does that), so a
 * dashboard visit changes nothing.
 *
 * Answers { banner: PendingBanner | null }. B-08 (owner package 12-11): a
 * failed profile or decision read answers the «unreadable» strip
 * («تعذّر التحقق من حالة التوثيق الآن» + «أعد المحاولة»), never a guess —
 * before, a failed decision read counted as «no row» and, with a photo on
 * file, fell through to «بقيت خطوة». «No row» (nothing recorded yet) stays
 * decision: null. A failed photo read (null) still narrows nothing.
 */
export const dynamic = "force-dynamic";

const NONE = () => NextResponse.json({ banner: null }, { headers: NO_STORE });
const UNREADABLE = () => NextResponse.json({ banner: unreadableBanner() }, { headers: NO_STORE });

export async function GET(request: NextRequest) {
  const gate = await signupGate(request, "status", { perUser: 120, perIp: 240, windowMs: 10 * 60_000 });
  if (!gate.ok) return gate.response;
  const { svc, user } = gate;
  try {
    const { data: lp, error: lpError } = await svc
      .from("lawyer_profiles")
      .select("verification_status, practice_kind")
      .eq("user_id", user.id)
      .maybeSingle();
    if (lpError) return UNREADABLE();
    if (!lp) return NONE();
    const profile = lp as { verification_status?: unknown; practice_kind?: unknown };
    const verificationStatus = typeof profile.verification_status === "string" ? profile.verification_status : "pending";
    if (verificationStatus === "verified") return NONE();
    // owner v10 (19 Dec 2026): an enabled lawyer of the internal team, never a suspended licence
    if (verificationStatus !== "suspended" && (await readInternalTeam(svc, user.id))) {
      return NextResponse.json({ banner: internalTeamBanner() }, { headers: NO_STORE });
    }
    const practiceKind = toPracticeKind(profile.practice_kind);

    const { data: row, error: rowError } = await svc
      .from("lawyer_signup_verifications")
      .select("decision")
      .eq("user_id", user.id)
      .maybeSingle();
    // B-08: no row → no decision recorded yet (null); a failed read (any error —
    // the table is live since 20261124_70) → «unreadable», never «no row».
    const decisionReadFailed = Boolean(rowError);
    const recorded = (row as { decision?: unknown } | null)?.decision;
    const decision = typeof recorded === "string" ? recorded : null;

    // L-20: the same «photo on file» as the payment gate and the admin queue —
    // the profile upload or a sign-up photo; null (unread) narrows nothing.
    const licenceUploaded = await readLicencePhotoOnFile(svc, user.id);

    const lawyer30Open =
      practiceKind === "advocate" ? (await readLibraryTrialCampaign(new Date()))?.state === "live" : false;

    return NextResponse.json(
      { banner: pendingBanner({ verificationStatus, practiceKind, decision, decisionReadFailed, licenceUploaded, lawyer30Open }) },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[lawyer/signup-verification status]", err instanceof Error ? err.message : err);
    return UNREADABLE();
  }
}
