import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { memoUsageLines, parseMemoUsageRows, type MemoPerson } from "@/lib/membership/freeMemo";

/**
 * GET /api/v1/admin/memo-usage — «استهلاك المذكرات» (owner v4.5 file 03 §5,
 * TC-13; batch l21 «memo»). One table of every memo credit and use per user:
 * the LAWYER30 free memo, the founder's six works and single (paid) drafter
 * works, by the team (service_requests) or by the drafter (ai_runs). Rows:
 * public.admin_free_memo_usage (20261220_20, service role); this route adds
 * the name, licence number, phone and e-mail.
 *
 * Gate: requireStaff("orders.manage") — the screen shows phones and e-mails
 * («users.read» does not exist in staffRoles.ts on this base; orders.manage
 * is held by super_admin and operations, and partner_ops when the partner
 * builder adds it with orders.manage). Read only; never cached.
 */

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };
const MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202"]);
const CHUNK = 150;

export async function GET() {
  const gate = await requireStaff("orders.manage");
  if (!gate.ok) return gate.response;

  try {
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("admin_free_memo_usage", { p_limit: 1000 });
    if (error) {
      if (MISSING.has(error.code ?? "")) {
        return NextResponse.json({ migrationMissing: true, lines: [] }, { headers: NO_STORE });
      }
      console.error("[admin/memo-usage] rows failed:", error.code);
      return NextResponse.json({ error: "تعذّر تحميل استهلاك المذكرات." }, { status: 503, headers: NO_STORE });
    }
    const rows = parseMemoUsageRows(data);
    if (!rows) return NextResponse.json({ error: "تعذّر تحميل استهلاك المذكرات." }, { status: 503, headers: NO_STORE });

    const ids = [...new Set(rows.map((r) => r.user_id))];
    const people = new Map<string, MemoPerson>();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
      const [profiles, lawyers, seats] = await Promise.all([
        admin.from("profiles").select("id, display_name, email, phone").in("id", slice),
        admin.from("lawyer_profiles").select("user_id, license_number").in("user_id", slice),
        admin.from("founder_seats").select("user_id").in("user_id", slice).eq("campaign_id", "founder-2026").eq("status", "active"),
      ]);
      if (profiles.error) {
        console.error("[admin/memo-usage] profiles failed:", profiles.error.code);
        return NextResponse.json({ error: "تعذّر تحميل بيانات المحامين." }, { status: 503, headers: NO_STORE });
      }
      const licence = new Map<string, string | null>();
      for (const l of (lawyers.data ?? []) as Array<{ user_id: string; license_number: string | null }>) licence.set(l.user_id, l.license_number);
      const founders = new Set(((seats.data ?? []) as Array<{ user_id: string }>).map((s) => s.user_id));
      for (const p of (profiles.data ?? []) as Array<{ id: string; display_name: string | null; email: string | null; phone: string | null }>) {
        people.set(p.id, {
          name: p.display_name || null,
          email: p.email ?? null,
          phone: p.phone ?? null,
          licence: licence.get(p.id) ?? null,
          isFounder: founders.has(p.id),
        });
      }
    }

    return NextResponse.json({ lines: memoUsageLines(rows, people) }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "تعذّر تحميل استهلاك المذكرات." }, { status: 503, headers: NO_STORE });
  }
}
