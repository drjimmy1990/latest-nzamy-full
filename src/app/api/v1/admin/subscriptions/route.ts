import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { STAFF_ONLY_AR, subscriptionChangeGrants } from "@/lib/auth/staffDecision";
import { staffCan } from "@/lib/auth/staffRoles";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { pickPlanRow } from "@/lib/payments/pickPlanRow";
import { founderSubscriptionRefusal } from "@/lib/membership/founderBankRenewal";
import { accountKindFields, readAccountKinds } from "@/lib/admin/accountKindServer";

/**
 * GET /api/v1/admin/subscriptions — List all subscriptions with user info
 *
 * Query params:
 *   - tier    (filter by subscription tier)
 *   - status  (filter by subscription status)
 *   - page    (default 1)
 *   - limit   (default 20)
 *
 * Requires: a staff role that may read (requireStaff("read"), l16 C34)
 */
export async function GET(request: NextRequest) {
  // ── Staff gate (l16 C34): every staff role may read; writes keep their own action ──
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;

  // ── Parse query params ─────────────────────────────────────────────────────
  const { searchParams } = new URL(request.url);
  const tier = searchParams.get("tier");
  const status = searchParams.get("status");
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10)));
  const offset = (page - 1) * limit;

  const adminClient = await createServiceClient();

  try {
    let query = adminClient
      .from("subscriptions")
      .select(
        `
        *,
        profiles!inner (
          id,
          display_name,
          display_name_en,
          email,
          avatar_url,
          user_type
        ),
        subscription_plans (
          id,
          name_ar,
          name_en,
          tier,
          price_monthly,
          price_yearly
        )
      `,
        { count: "exact" },
      )
      .order("created_at", { ascending: false });

    if (tier) {
      query = query.eq("tier", tier);
    }

    if (status) {
      query = query.eq("status", status);
    }

    query = query.range(offset, offset + limit - 1);

    const { data, error, count } = await query;

    if (error) {
      return dbErrorJson("admin/subscriptions GET", error);
    }

    // l24 (owner item ١٤): the subscriber's profile also carries account_kind /
    // account_type_label («مستشار قانوني» / «محامٍ مرخّص» / …).
    const subs = (data ?? []) as Array<Record<string, unknown>>;
    const holder = (r: Record<string, unknown>) =>
      (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as Record<string, unknown> | null | undefined;
    const kinds = await readAccountKinds(
      adminClient,
      subs.map((r) => ({ id: holder(r)?.id, user_type: holder(r)?.user_type })),
    );
    const withLabels = subs.map((r) => {
      const p = holder(r);
      return p ? { ...r, profiles: { ...p, ...accountKindFields(kinds, p.id, p.user_type) } } : r;
    });

    return NextResponse.json({
      data: withLabels,
      total: count ?? 0,
      page,
      limit,
    });
  } catch (err) {
    console.error("[admin/subscriptions] GET error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب الاشتراكات" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/v1/admin/subscriptions — Admin assigns a subscription to a user
 *
 * Body: {
 *   user_id: string,
 *   plan_id: string,
 *   tier: 'free' | 'ai' | 'pro' | 'corp' | 'max',
 *   billing_cycle: 'monthly' | 'yearly' | 'custom',
 *   period_months: number
 * }
 *
 * - Refuses a client / company founder (owner v10, 19 Dec 2026, R30 Q2): his
 *   renewal is recorded on «حملة المؤسس», with the transfer behind it
 * - Cancels any existing active subscription for the user
 * - Creates a new subscription record
 * - CRITICAL: Updates user auth metadata tier
 *
 * Requires: a staff role with subscriptions.write (owner ٢١٠)
 */
export async function POST(request: NextRequest) {
  // ── Staff gate ─────────────────────────────────────────────────────────────
  const gate = await requireStaff("subscriptions.write");
  if (!gate.ok) return gate.response;

  // ── Parse body ─────────────────────────────────────────────────────────────
  let body: {
    user_id: string;
    plan_id: string;
    tier: string;
    billing_cycle: string;
    period_months: number;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "بيانات غير صالحة" },
      { status: 400 },
    );
  }
  const { user_id, tier, billing_cycle, period_months } = body;
  let { plan_id } = body;

  // ── Validate required fields ───────────────────────────────────────────────
  if (!user_id || !tier || !billing_cycle || !period_months) {
    return NextResponse.json(
      { error: "الحقول التالية مطلوبة: user_id, tier, billing_cycle, period_months" },
      { status: 400 },
    );
  }

  const validTiers = ["free", "shield", "ai", "pro", "corp", "max", "enterprise"];
  if (!validTiers.includes(tier)) {
    return NextResponse.json(
      { error: `الباقة غير صالحة. القيم المسموحة: ${validTiers.join(", ")}` },
      { status: 400 },
    );
  }

  // v9 OWN16-02: a plan given without a payment is a free grant.
  if (subscriptionChangeGrants(null, { tier, plan_id }) && !staffCan(gate.access, "entitlements.grant")) {
    return NextResponse.json({ error: STAFF_ONLY_AR }, { status: 403 });
  }

  const adminClient = await createServiceClient();

  // before anything is cancelled: a founder's paid year is never replaced from here
  const founder = await founderSubscriptionRefusal(adminClient, user_id);
  if (founder) return NextResponse.json({ error: founder.error }, { status: founder.status });

  // Resolve plan_id if not provided
  if (!plan_id) {
    const { data: profile } = await adminClient
      .from("profiles")
      .select("user_type")
      .eq("id", user_id)
      .single();
    
    if (profile) {
      const audience = profile.user_type;
      // Several rows can match (the plans sold online sit next to the older
      // catalog rows): pickPlanRow prefers a sold plan, else the lowest id.
      const { data: plans } = await adminClient
        .from("subscription_plans")
        .select("id")
        .eq("tier", tier)
        .eq("audience", audience)
        .order("id");
      const planPick = pickPlanRow(plans);
      if (planPick) {
        plan_id = planPick;
      } else {
        // Find any plan that matches this tier in the database
        const { data: fallbackPlans } = await adminClient
          .from("subscription_plans")
          .select("id")
          .eq("tier", tier)
          .order("id");
        const fallbackPick = pickPlanRow(fallbackPlans);

        if (fallbackPick) {
          plan_id = fallbackPick;
        } else {
          return NextResponse.json(
            { error: `باقة الاشتراك من الفئة ${tier} غير متوفرة في النظام لجمهور ${audience}` },
            { status: 400 }
          );
        }
      }
    } else {
      plan_id = `lawyer-${tier}`;
    }
  } else {
    // Verify provided plan_id exists in the database
    const { data: existingPlan } = await adminClient
      .from("subscription_plans")
      .select("id")
      .eq("id", plan_id)
      .maybeSingle();
    
    if (!existingPlan) {
      return NextResponse.json(
        { error: `معرف الخطة ${plan_id} غير صالح أو غير موجود في النظام` },
        { status: 400 }
      );
    }
  }

  try {
    // ── Verify user exists ─────────────────────────────────────────────────
    const { data: targetUser, error: userError } = await adminClient
      .from("profiles")
      .select("id")
      .eq("id", user_id)
      .single();

    if (userError || !targetUser) {
      return NextResponse.json(
        { error: "المستخدم غير موجود" },
        { status: 404 },
      );
    }

    // ── Cancel existing active subscriptions ───────────────────────────────
    await adminClient
      .from("subscriptions")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", user_id)
      .eq("status", "active");

    // ── Calculate period dates ─────────────────────────────────────────────
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + period_months);

    // ── Create new subscription ────────────────────────────────────────────
    const { data: subscription, error: subError } = await adminClient
      .from("subscriptions")
      .insert({
        user_id,
        plan_id,
        tier,
        billing_cycle,
        status: "active",
        started_at: now.toISOString(),
        current_period_start: now.toISOString(),
        current_period_end: periodEnd.toISOString(),
        auto_renew: false,
        metadata: {
          assigned_by: gate.userId,
          assigned_at: now.toISOString(),
          method: "admin_assignment",
        },
      })
      .select("*")
      .single();

    if (subError) {
      return dbErrorJson("admin/subscriptions POST", subError);
    }

    // ── CRITICAL: Update auth metadata tier ────────────────────────────────
    const { error: metaError } = await adminClient.auth.admin.updateUserById(
      user_id,
      { user_metadata: { tier } },
    );

    if (metaError) {
      console.error("[admin/subscriptions] Failed to update auth metadata:", metaError);
      // Subscription was created but metadata failed — log but don't rollback
    }

    await logAdminAction({
      actorId: gate.userId,
      action: "subscription_assigned",
      targetType: "subscription",
      targetId: subscription?.id != null ? String(subscription.id) : null,
      after: { user_id, plan_id, tier, billing_cycle, period_months },
      metadata: { user_id },
    });

    return NextResponse.json({
      success: true,
      message: "تم تعيين الاشتراك بنجاح",
      data: subscription,
    });
  } catch (err) {
    console.error("[admin/subscriptions] POST error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء تعيين الاشتراك" },
      { status: 500 },
    );
  }
}
