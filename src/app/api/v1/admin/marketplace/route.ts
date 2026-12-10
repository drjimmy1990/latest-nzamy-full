import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { readAccountKinds, kindFor } from "@/lib/admin/accountKindServer";
import { accountTypeLabelAr } from "@/lib/admin/accountTypeConvert";

export async function GET(request: NextRequest) {
  // 1. Auth check
  // l16 (C35): the staff-role gate (least privilege, staffRoles.ts), not admin-only.
  const adminCheck = await requireStaff("read");
  if (!adminCheck.ok) return adminCheck.response;

  const adminClient = await createServiceClient();

  try {
    // 2. Fetch tables in parallel to avoid complex/flaky joins. N05-E2 (owner
    // package 13 Nov): only the columns the mapping below reads.
    const [listingsRes, profilesRes, offersRes, workspacesRes] = await Promise.all([
      adminClient.from("marketplace_listings").select("id, owner_id, owner_type, title, status, created_at").order("created_at", { ascending: false }),
      adminClient.from("profiles").select("id, display_name"),
      adminClient.from("marketplace_offers").select("id, listing_id, offeror_id, amount, commission_pct, status"),
      adminClient.from("marketplace_workspaces").select("listing_id, offer_id, status, completed_at")
    ]);

    if (listingsRes.error) throw listingsRes.error;
    if (profilesRes.error) throw profilesRes.error;
    if (offersRes.error) throw offersRes.error;
    if (workspacesRes.error) throw workspacesRes.error;

    const listings = listingsRes.data || [];
    const profiles = profilesRes.data || [];
    const offers = offersRes.data || [];
    const workspaces = workspacesRes.data || [];

    // 3. Create helper maps for in-memory resolution
    const profileMap = new Map(profiles.map((p: any) => [p.id, p]));
    const offerMap = new Map(offers.map((o: any) => [o.id, o]));
    const workspaceMap = new Map(workspaces.map((w: any) => [w.listing_id, w]));

    // l24 (owner item ١٤): a listing owned by a 'lawyer' names the practice
    // kind — «مستشار قانوني» or «محامٍ مرخّص» — never «محامي» for both.
    const lawyerKinds = await readAccountKinds(
      adminClient,
      listings.filter((l: any) => l.owner_type === "lawyer").map((l: any) => ({ id: l.owner_id, user_type: "lawyer" })),
    );

    // Group offers by listing
    const offersByListing = new Map();
    offers.forEach((o: any) => {
      if (!offersByListing.has(o.listing_id)) {
        offersByListing.set(o.listing_id, []);
      }
      offersByListing.get(o.listing_id).push(o);
    });

    // F-16 (audit 2026-12-10): the stored commission_pct is used as it is (a
    // 0% offer stays 0); a missing or non-numeric value gives no commission.
    const commissionOf = (amount: number, pct: unknown): number | null => {
      const p = Number(pct);
      if (pct === null || pct === undefined || !Number.isFinite(p) || !Number.isFinite(amount)) return null;
      return Math.round(amount * p) / 100;
    };

    // 4. Map results to requested schema
    const requests = listings.map((listing: any) => {
      const ownerProfile = profileMap.get(listing.owner_id);
      const client = ownerProfile ? ownerProfile.display_name : "عميل غير معروف";

      const workspace = workspaceMap.get(listing.id);
      const listingOffers = offersByListing.get(listing.id) || [];
      const acceptedOffer = listingOffers.find((o: any) => o.status === "accepted");

      let provider = null;
      let amount = null;
      let commission: number | null = null;
      let status = listing.status;
      let completedAt: string | null = null;

      if (workspace) {
        status = workspace.status;
        completedAt = typeof workspace.completed_at === "string" ? workspace.completed_at : null;
        const offer = offerMap.get(workspace.offer_id);
        if (offer) {
          amount = Number(offer.amount);
          commission = commissionOf(amount, offer.commission_pct);
          const offerorProfile = profileMap.get(offer.offeror_id);
          provider = offerorProfile ? offerorProfile.display_name : null;
        }
      } else if (acceptedOffer) {
        amount = Number(acceptedOffer.amount);
        commission = commissionOf(amount, acceptedOffer.commission_pct);
        const offerorProfile = profileMap.get(acceptedOffer.offeror_id);
        provider = offerorProfile ? offerorProfile.display_name : null;
      }

      const date = listing.created_at
        ? new Date(listing.created_at).toISOString().split("T")[0]
        : "";

      return {
        id: listing.id,
        client,
        clientType: listing.owner_type,
        clientTypeLabel: accountTypeLabelAr(listing.owner_type, kindFor(lawyerKinds, listing.owner_id)),
        service: listing.title,
        provider,
        amount,
        commission,
        status,
        date,
        // F-16: when the deal was completed (the workspace's completed_at),
        // for «عمولات الشهر»; null for a deal not completed.
        completedAt
      };
    });

    return NextResponse.json({ requests });

  } catch (err: any) {
    console.error("[admin/marketplace] GET error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب طلبات السوق" },
      { status: 500 }
    );
  }
}
