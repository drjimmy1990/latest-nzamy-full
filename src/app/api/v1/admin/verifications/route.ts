import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson } from "@/lib/api/dbError";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import type { VerificationStatus } from "@/types/database";
import { toPracticeKind } from "@/lib/auth/practiceKind";
import { isOwnLicencePath } from "@/lib/storagePathOwnership";
import { registryMatchesByUser, type RegistryMatch } from "@/lib/registry/registryMatch";
import { readSignupViews } from "@/lib/lawyerSignup/adminViewServer";
import {
  buildLawyerDocs,
  hasProfileLicencePath,
  licencePhotoOnFile,
  readLicencePhotoUsers,
} from "@/lib/lawyerSignup/licencePhoto";
import {
  sumVerificationCounts,
  VERIFICATION_COUNT_KEYS,
  VERIFICATION_TABLES,
  type HeadCount,
  type VerificationCounts,
} from "./verificationCounts";

/**
 * GET /api/v1/admin/verifications — List verification requests
 * Query params:
 *   - status ('pending' | 'verified' | 'rejected' | 'suspended' | 'all', default: 'all')
 *   - search (search by name or ID)
 *   - type ('lawyer' | 'firm' | 'notary' | 'arbitrator' | 'bailiff')
 *   - limit (default: 50)
 *   - offset (default: 0)
 *   - user (l19 review, pay S1): one account's rows only — its lawyer / provider
 *     row by user_id, its firm by owner_user_id (the renewed-licence bell)
 *
 * Requires: a staff role that may read (requireStaff("read"), l16 C34)
 *
 * Each lawyer row also carries (owner answer ٢١٩):
 *   - licenceImageUrl — a 10-minute signed link to the licence image the lawyer
 *     uploaded (POST /api/v1/lawyer/licence-image), or null when there is none
 *     or signing failed;
 *   - practiceKind — 'advocate' | 'consultant';
 *   - licencePhotoOnFile (l27, q٦٧/q٦٨) — the profile upload or a sign-up
 *     photo is stored (true / false; null when that could not be read). The
 *     «رخصة محاماة» badge needs it with the number.
 * Firm and provider rows carry licenceImageUrl: null.
 *
 * `counts` (audit 2026-12-10, F-19): the queue's real totals across the three
 * tables — total and per status (pending / verified / rejected), from head
 * counts, not from the rows returned (at most `limit` per table). null when
 * any count could not be read. `total` stays the number of rows returned.
 */
export async function GET(request: NextRequest) {
  // ── Staff gate (l16 C34): every staff role may read; writes keep their own action ──
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;

  // ── Parse query params ─────────────────────────────────────────────────────
  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status") ?? "all";
  const search = searchParams.get("search");
  const type = searchParams.get("type");
  const limit = parseInt(searchParams.get("limit") ?? "50", 10);
  const offset = parseInt(searchParams.get("offset") ?? "0", 10);
  const rawUser = searchParams.get("user");
  const onlyUser = rawUser && /^[0-9a-f-]{36}$/i.test(rawUser) ? rawUser : null;

  // Use service client to bypass RLS for admin operations
  const adminClient = await createServiceClient();

  // ── Fetch lawyer verifications ─────────────────────────────────────────────
  let lawyerQuery = adminClient
    .from("lawyer_profiles")
    .select("*, profiles!inner(id, display_name, display_name_en, email, phone, user_type, created_at)", { count: "exact" })
    .range(offset, offset + limit - 1)
    .order("created_at", { ascending: false });

  if (status !== "all") {
    lawyerQuery = lawyerQuery.eq("verification_status", status as VerificationStatus);
  }
  if (onlyUser) lawyerQuery = lawyerQuery.eq("user_id", onlyUser);

  const { data: lawyerData, error: lawyerError } = await lawyerQuery;

  if (lawyerError) {
    return dbErrorJson("admin/verifications GET", lawyerError);
  }

  // ── Licence images (owner answer ٢١٩) ────────────────────────────────────
  // licence_image_path and practice_kind (20261019_20) come off the `*` above
  // — service role only for the path. They are deliberately NOT named in the
  // select: before that migration runs, naming them fails this whole queue
  // with 42703, while `*` simply leaves them out (→ null / 'advocate').
  const lawyerRows = (lawyerData ?? []) as Record<string, unknown>[];
  const licenceImageUrls = await Promise.all(
    lawyerRows.map((lp) => signLicenceImage(adminClient, lp.licence_image_path, lp.user_id)),
  );

  // ── Registry match (launch batch R2/R3/R5, 20261122_40) ──────────────────
  // What the lawyers' register says about the licence on each file, computed
  // by the database now (never stored from the signup form). Before that
  // migration runs the RPC is missing: the queue then simply has no line.
  const registryMatches = await readRegistryMatches(
    adminClient,
    lawyerRows.map((lp) => lp.user_id).filter((id): id is string => typeof id === "string"),
  );

  // ── Signup verification (owner ٢٠–٢١, 20261124_70) ────────────────────────
  // The licence photo from the signup (private bucket lawyer-licences, signed
  // for 5 minutes), the AI pre-check, the registry-mobile code status, the
  // e-mail code, «رقمي تغيّر» and the decision with its reasons. Never fails
  // the queue: before the migration runs the map is empty.
  const signupViews = await readSignupViews(
    adminClient,
    lawyerRows.map((lp) => lp.user_id).filter((id): id is string => typeof id === "string"),
  );

  // ── Licence photo on file (owner q٦٧ + q٦٨, l27) ───────────────────────────
  // The profile path above, else any sign-up photo (lawyer_licence_images) —
  // read for the lawyers without a profile path only. null = that table
  // could not be read: the row then says neither «complete» nor «no photo».
  const signupPhotoUsers = await readLicencePhotoUsers(
    adminClient,
    lawyerRows
      .filter((lp) => !hasProfileLicencePath(lp.licence_image_path))
      .map((lp) => lp.user_id)
      .filter((id): id is string => typeof id === "string"),
  );

  // ── Fetch provider verifications ───────────────────────────────────────────
  let providerQuery = adminClient
    .from("provider_profiles")
    .select("*, profiles!inner(id, display_name, display_name_en, email, phone, user_type, created_at)", { count: "exact" })
    .range(offset, offset + limit - 1)
    .order("created_at", { ascending: false });

  if (status !== "all") {
    providerQuery = providerQuery.eq("verification_status", status as VerificationStatus);
  }
  if (onlyUser) providerQuery = providerQuery.eq("user_id", onlyUser);

  const { data: providerData, error: providerError } = await providerQuery;

  if (providerError) {
    return dbErrorJson("admin/verifications GET", providerError);
  }

  // ── Fetch firm verifications ───────────────────────────────────────────────
  let firmQuery = adminClient
    .from("firm_profiles")
    .select("*, profiles:owner_user_id(id, display_name, display_name_en, email, phone, user_type, created_at)", { count: "exact" })
    .range(offset, offset + limit - 1)
    .order("created_at", { ascending: false });

  if (status !== "all") {
    firmQuery = firmQuery.eq("verification_status", status as VerificationStatus);
  }
  if (onlyUser) firmQuery = firmQuery.eq("owner_user_id", onlyUser);

  const { data: firmData, error: firmError } = await firmQuery;

  if (firmError) {
    return dbErrorJson("admin/verifications GET", firmError);
  }

  // ── Transform & merge results ──────────────────────────────────────────────
  type ProfileJoin = {
    id: string;
    display_name: string;
    display_name_en: string;
    email: string | null;
    phone: string | null;
    user_type: string;
    created_at: string;
  };

  const verifications = [
    // Lawyer profiles
    ...lawyerRows.map((lp, i) => {
      const p = lp.profiles as unknown as ProfileJoin;
      const licencePhoto = licencePhotoOnFile(lp.licence_image_path, signupPhotoUsers === null ? null : signupPhotoUsers.has(p.id));
      return {
        id: `PV-L-${(p.id as string).slice(0, 6)}`,
        user_id: p.id,
        name: p.display_name || p.display_name_en,
        type: "lawyer" as const,
        date: formatRelativeDate(lp.created_at as string),
        docs: buildLawyerDocs(lp, licencePhoto),
        aiScore: computeAiScore(lp),
        status: lp.verification_status as string,
        license_number: lp.license_number as string | null,
        email: p.email,
        phone: p.phone,
        licenceImageUrl: licenceImageUrls[i],
        practiceKind: toPracticeKind(lp.practice_kind),
        registryMatch: registryMatches.get(p.id) ?? null,
        signupVerification: signupViews.get(p.id) ?? null,
        // l26: a licence image path on the profile (the later upload) — the
        // sign-up line's «لا توجد صورة ترخيص» must not contradict it. The path,
        // not licenceImageUrl: that one is also null when signing failed.
        profileLicenceOnFile: typeof lp.licence_image_path === "string" && lp.licence_image_path !== "",
        // l27 (q٦٧): the profile upload or a sign-up photo is stored; null =
        // unread. «اعتماد» is disabled on false only (the PATCH refuses too).
        licencePhotoOnFile: licencePhoto,
        // l19 review (pay S1): the date the admin may correct on this screen
        license_expiry: (lp.license_expiry as string | null) ?? null,
      };
    }),
    // Provider profiles (notary, arbitrator, bailiff)
    ...(providerData ?? []).map((pp: Record<string, unknown>) => {
      const p = pp.profiles as unknown as ProfileJoin;
      return {
        id: `PV-P-${(p.id as string).slice(0, 6)}`,
        user_id: p.id,
        name: p.display_name || p.display_name_en,
        type: (pp.sub_role as string) as "notary" | "arbitrator" | "bailiff",
        date: formatRelativeDate(pp.created_at as string),
        docs: buildProviderDocs(pp),
        aiScore: computeAiScore(pp),
        status: pp.verification_status as string,
        license_number: pp.license_number as string | null,
        email: p.email,
        phone: p.phone,
        licenceImageUrl: null,
      };
    }),
    // Firm profiles
    ...(firmData ?? []).map((fp: Record<string, unknown>) => {
      const p = fp.profiles as unknown as ProfileJoin;
      return {
        id: `PV-F-${(fp.id as string).slice(0, 6)}`,
        user_id: fp.owner_user_id as string,
        name: (fp.name_ar as string) || (fp.name_en as string),
        type: "firm" as const,
        date: formatRelativeDate(fp.created_at as string),
        docs: buildFirmDocs(fp),
        aiScore: computeAiScore(fp),
        status: fp.verification_status as string,
        license_number: fp.license_number as string | null,
        email: p?.email ?? null,
        phone: p?.phone ?? null,
        licenceImageUrl: null,
        // l19 review (pay S1): the date the admin may correct on this screen
        license_expiry: (fp.license_expiry as string | null) ?? null,
      };
    }),
  ];

  // ── Apply search filter ────────────────────────────────────────────────────
  let result = verifications;
  if (search) {
    result = result.filter(
      (v) => v.name.includes(search) || v.id.includes(search),
    );
  }
  if (type) {
    result = result.filter((v) => v.type === type);
  }

  // Sort by date (newest first — already sorted per-table, now merge-sort)
  result.sort((a, b) => b.id.localeCompare(a.id));

  const counts = await readVerificationCounts(adminClient);

  return NextResponse.json({ verifications: result, total: result.length, counts });
}

/**
 * Head counts per table: all rows, then one per status. Never throws and never
 * fails the queue: any error → null, and the tab reads «—».
 */
async function readVerificationCounts(
  adminClient: Awaited<ReturnType<typeof createServiceClient>>,
): Promise<VerificationCounts | null> {
  try {
    const byKey: Partial<Record<(typeof VERIFICATION_COUNT_KEYS)[number], HeadCount[]>> = {};
    await Promise.all(
      VERIFICATION_COUNT_KEYS.map(async (key) => {
        byKey[key] = await Promise.all(
          VERIFICATION_TABLES.map(async (table) => {
            let q = adminClient.from(table).select("*", { count: "exact", head: true });
            if (key !== "total") q = q.eq("verification_status", key);
            const { count, error } = await q;
            return { count, error };
          }),
        );
      }),
    );
    return sumVerificationCounts(byKey);
  } catch (err) {
    console.error("[admin/verifications GET] counts threw:", err instanceof Error ? err.message : err);
    return null;
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * A 10-minute signed link to a lawyer's licence image in the private
 * `documents` bucket, or null — no path, an object that is gone, or any
 * signing error. Never throws: one bad row must not 500 the whole queue.
 *
 * Only a key in that lawyer's own `licences/<user_id>/` folder is signed —
 * the shape POST /api/v1/lawyer/licence-image writes. Sessions cannot write
 * the column (20261019_20, checked again by 20261026_66); this keeps a column
 * that ever became writable from making an admin's browser open another
 * user's file through the service role.
 */
async function signLicenceImage(
  adminClient: Awaited<ReturnType<typeof createServiceClient>>,
  path: unknown,
  lawyerUserId: unknown,
): Promise<string | null> {
  if (typeof path !== "string" || path === "") return null;
  if (!isOwnLicencePath(path, lawyerUserId)) {
    console.error("[admin/verifications GET] licence_image_path outside licences/<that lawyer>/ — not signed:", lawyerUserId);
    return null;
  }
  try {
    const { data, error } = await adminClient.storage
      .from("documents")
      .createSignedUrl(path, 600);
    if (error || !data?.signedUrl) {
      console.error("[admin/verifications GET] licence image signing failed:", error?.message);
      return null;
    }
    return data.signedUrl;
  } catch (err) {
    console.error("[admin/verifications GET] licence image signing threw:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Never throws and never fails the queue: no RPC / an error → an empty map. */
async function readRegistryMatches(
  adminClient: Awaited<ReturnType<typeof createServiceClient>>,
  userIds: string[],
): Promise<Map<string, RegistryMatch>> {
  if (userIds.length === 0) return new Map();
  try {
    const { data, error } = await adminClient.rpc("lawyer_registry_admin_matches", { p_user_ids: userIds });
    if (error) {
      console.error("[admin/verifications GET] registry match unavailable:", error.code);
      return new Map();
    }
    return registryMatchesByUser(data);
  } catch (err) {
    console.error("[admin/verifications GET] registry match threw:", err instanceof Error ? err.message : err);
    return new Map();
  }
}

function formatRelativeDate(isoDate: string): string {
  const now = Date.now();
  const then = new Date(isoDate).getTime();
  const diffMs = now - then;
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);

  if (diffHours < 1) return "منذ أقل من ساعة";
  if (diffHours === 1) return "منذ ساعة";
  if (diffHours === 2) return "منذ ساعتين";
  if (diffHours < 24) return `منذ ${diffHours} ساعات`;
  if (diffDays === 1) return "منذ يوم";
  if (diffDays === 2) return "منذ يومين";
  if (diffDays < 7) return `منذ ${diffDays} أيام`;
  if (diffDays < 14) return "منذ أسبوع";
  return `منذ ${Math.floor(diffDays / 7)} أسابيع`;
}

// buildLawyerDocs: src/lib/lawyerSignup/licencePhoto.ts (l27, q٦٨ — the
// licence badge now depends on the photo too).

function buildProviderDocs(pp: Record<string, unknown>): string[] {
  const docs: string[] = [];
  if (pp.license_number) docs.push("تصريح وزاري");
  docs.push("بطاقة هوية");
  return docs;
}

function buildFirmDocs(fp: Record<string, unknown>): string[] {
  const docs: string[] = [];
  if (fp.license_number) docs.push("سجل تجاري");
  docs.push("ترخيص شركة مهنية");
  if (fp.branches && Array.isArray(fp.branches) && (fp.branches as unknown[]).length > 0) {
    docs.push("بيانات الفروع");
  }
  docs.push("بيانات الشركاء");
  return docs;
}

/**
 * Simple heuristic AI score based on profile completeness.
 * In production this would call a real ML model.
 */
function computeAiScore(record: Record<string, unknown>): number {
  let score = 50; // Base score
  if (record.license_number) score += 20;
  if (record.license_expiry) score += 10;

  // Lawyer-specific
  if (record.bio_ar || record.bio_en) score += 5;
  if (record.specialties && Array.isArray(record.specialties) && (record.specialties as string[]).length > 0) score += 5;
  if ((record.years_experience as number) > 3) score += 5;

  // Provider-specific
  if (record.service_areas && Array.isArray(record.service_areas) && (record.service_areas as string[]).length > 0) score += 5;

  // Firm-specific
  if (record.name_ar) score += 5;

  return Math.min(score, 100);
}
