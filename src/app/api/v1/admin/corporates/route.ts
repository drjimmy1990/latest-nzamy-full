import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { readCompanyStandings } from "@/lib/admin/companyStandingsServer";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { staffCan } from "@/lib/auth/staffRoles";
import { createServiceClient } from "@/lib/supabase/server";
import { monthlyEquivalent } from "@/lib/payments/planRowPrice";

export async function GET(request: NextRequest) {
  // 1. Auth check
  // l16 (C35): the staff-role gate (least privilege, staffRoles.ts), not admin-only.
  const adminCheck = await requireStaff("read");
  if (!adminCheck.ok) return adminCheck.response;

  const adminClient = await createServiceClient();

  try {
    // 2. Fetch business profiles and active subscriptions
    const [companiesRes, subsRes] = await Promise.all([
      adminClient.from("business_profiles").select("*"),
      adminClient.from("subscriptions").select(`
        user_id,
        billing_cycle,
        status,
        tier,
        subscription_plans ( * )
      `).eq("status", "active")
    ]);

    if (companiesRes.error) throw companiesRes.error;
    if (subsRes.error) throw subsRes.error;

    const companiesData = companiesRes.data || [];
    const subsData = subsRes.data || [];

    // Owner v10 (19 Dec 2026): the same permissions as the two cards on the account page.
    const standings = await readCompanyStandings(adminClient, companiesData, {
      level: staffCan(adminCheck.access, "verifications.decide"),
      seats: staffCan(adminCheck.access, "payments.read") && staffCan(adminCheck.access, "library.admin"),
    });

    // 3. Map companies to the requested schema
    const companies = companiesData.map((company: any, i: number) => {
      const activeSub = subsData.find((s: any) => s.user_id === company.owner_user_id);
      
      let mrr = 0;
      if (activeSub) {
        const planDetails: any = activeSub.subscription_plans;
        if (planDetails) {
          mrr = monthlyEquivalent(planDetails, activeSub.billing_cycle);
        }
      }

      const metadata = company.metadata || {};
      const features = metadata.features || {};

      return {
        id: company.id,
        ownerUserId: company.owner_user_id,
        ...standings[i],
        name: company.company_name_ar || company.company_name_en,
        // Owner v9 (OWN16-06): a company with no subscription is not shown on a plan it never had.
        plan: activeSub?.tier || company.plan_id || "بلا باقة",
        mrr: Math.round(mrr * 100) / 100, // round to 2 decimal places
        features: {
          hasSecondment: features.hasSecondment || false,
          hasLitigation: features.hasLitigation || false,
          hasMarketplace: features.hasMarketplace || false,
          hasGovernance: features.hasGovernance || false
        }
      };
    });

    return NextResponse.json({
      companies
    });

  } catch (err: any) {
    console.error("[admin/corporates] GET error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب الشركات" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  // 1. Staff gate (owner ٢١٠): the features a company may use are an entitlement.
  const gate = await requireStaff("entitlements.grant");
  if (!gate.ok) return gate.response;

  const adminClient = await createServiceClient();

  try {
    const body = await request.json();
    const { id, features } = body;

    if (!id) {
      return NextResponse.json(
        { error: "معرف الشركة مطلوب" },
        { status: 400 }
      );
    }

    // 2. Fetch the current metadata
    const { data: company, error: fetchError } = await adminClient
      .from("business_profiles")
      .select("metadata")
      .eq("id", id)
      .single();

    if (fetchError || !company) {
      return NextResponse.json(
        { error: "الشركة غير موجودة" },
        { status: 404 }
      );
    }

    // 3. Merge the new feature flags into metadata.features
    const currentMetadata = company.metadata || {};
    const currentFeatures = currentMetadata.features || {};
    const updatedFeatures = {
      ...currentFeatures,
      ...features
    };
    const updatedMetadata = {
      ...currentMetadata,
      features: updatedFeatures
    };

    // 4. Save/update company profile's metadata column
    const { error: updateError } = await adminClient
      .from("business_profiles")
      .update({ metadata: updatedMetadata })
      .eq("id", id);

    if (updateError) throw updateError;

    await logAdminAction({
      actorId: gate.userId,
      action: "corporate_features_updated",
      targetType: "business_profile",
      targetId: String(id),
      before: { features: currentFeatures },
      after: { features: updatedFeatures },
    });

    return NextResponse.json({
      success: true,
      message: "تم تحديث صلاحيات الشركة بنجاح"
    });

  } catch (err: any) {
    console.error("[admin/corporates] PATCH error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء تحديث صلاحيات الشركة" },
      { status: 500 }
    );
  }
}
