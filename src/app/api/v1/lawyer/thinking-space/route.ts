import { NextResponse, NextRequest } from "next/server";
import { officePlanRefusal } from "@/lib/auth/assertOfficePlan";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { checkThinkingSpace, redactSpace } from "@/lib/services/thinkingSpace";
import { FirmLookupError, resolveOwnFirm, sharedNow } from "./_firm";
import { readCaseTitles, spaceCaseIds } from "./_spaceCases";

/**
 * /api/v1/lawyer/thinking-space — the caller's OWN «مساحة التفكير الحر»
 * (ENH-15, owner q٦٢), backed by public.thinking_spaces (20261227_10).
 *
 * Every read and write runs on the caller's RLS client; the table's RLS is
 * owner-only, so this route can only ever touch his own row. Colleagues read
 * a shared space through ./shared, never here.
 *
 * GET   → { data: null | { cards, links, updatedAt, sharedWithFirm (as it is
 *           NOW: shared, with the firm he is in today — sharedNow),
 *           unavailableCaseCardIds, caseTitles }, canShare }. caseTitles are
 *           read with HIS client: a case he can no longer open has no title
 *           and is listed in unavailableCaseCardIds («القضية لم تعد متاحة»).
 * PUT   { cards, links, baseUpdatedAt } → { success, updatedAt }. The shape is
 *           checked first (checkThinkingSpace — case cards keep their id
 *           only). A full replace with a version check on `updated_at`, as
 *           the case board: null = "I saw no space" (insert; one created
 *           meanwhile is a 409), a string = "I saw this version".
 * PATCH { sharedWithFirm } → { success, sharedWithFirm, updatedAt }. Sharing
 *           needs a firm (403 without one); unsharing never does. Creates an
 *           empty space when there is none yet. Returns the new version: the
 *           next PUT sends it, so sharing is never a false conflict.
 */

const BAD_REQUEST = { error: "تعذّر حفظ المساحة. أعد تحميل الصفحة وحاول مرة أخرى." };
/** the table's own checks (23514): over a database limit — say so, never "retry". */
const TOO_BIG = { error: "امتلأت المساحة: اختصر نصوص بعض البطاقات أو احذف بعضها ثم تُحفظ.", code: "space_too_big" };
const NO_FIRM = "المشاركة متاحة لحسابات مكاتب المحاماة فقط.";

export async function GET() {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { supabase, user } = auth;

    const [rowRes, firm] = await Promise.all([
      supabase
        .from("thinking_spaces")
        .select("cards, links, updated_at, shared_with_firm, firm_id")
        .eq("owner_user_id", user.id)
        .maybeSingle(),
      resolveOwnFirm(supabase, user.id),
    ]);
    if (rowRes.error) {
      console.error("[thinking-space GET] query failed:", rowRes.error.message, rowRes.error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    const canShare = firm !== null;
    if (!rowRes.data) return NextResponse.json({ data: null, canShare });

    const row = rowRes.data as { cards: unknown; links: unknown; updated_at: string; shared_with_firm: boolean; firm_id: string | null };
    const checked = checkThinkingSpace({ cards: row.cards, links: row.links });
    if (!checked.ok) {
      console.error("[thinking-space GET] a stored space fails its own check:", checked.error);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    const titles = await readCaseTitles(supabase, spaceCaseIds(checked.value));
    if (titles === null) return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    const view = redactSpace(checked.value, new Set(titles.keys()), "owner");
    return NextResponse.json({
      data: {
        cards: view.cards,
        links: view.links,
        updatedAt: row.updated_at,
        sharedWithFirm: sharedNow(row, firm),
        unavailableCaseCardIds: view.unavailableCaseCardIds,
        caseTitles: Object.fromEntries(titles),
      },
      canShare,
    });
  } catch (err) {
    if (err instanceof FirmLookupError) {
      console.error("[thinking-space GET] firm lookup failed:", err.message);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    console.error("[thinking-space GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    // The office map page is «إدارة المكتب» (ق٢٦-٤): refused on the free side, as its case board.
    const officeLocked = await officePlanRefusal(supabase, "cases", auth.userType);
    if (officeLocked) return officeLocked;

    const body = (await request.json().catch(() => null)) as { cards?: unknown; links?: unknown; baseUpdatedAt?: unknown } | null;
    if (!body || typeof body !== "object") return NextResponse.json(BAD_REQUEST, { status: 400 });
    const { baseUpdatedAt } = body;
    if (baseUpdatedAt !== null && typeof baseUpdatedAt !== "string") return NextResponse.json(BAD_REQUEST, { status: 400 });
    const checked = checkThinkingSpace(body);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const { cards, links } = checked.value;

    const conflict = () => NextResponse.json(
      { error: "تغيّرت المساحة المحفوظة منذ آخر قراءة لها — من نافذة أخرى.", code: "space_conflict" },
      { status: 409 },
    );

    if (typeof baseUpdatedAt === "string") {
      const { data: updated, error } = await supabase
        .from("thinking_spaces")
        .update({ cards, links, updated_by: user.id })
        .eq("owner_user_id", user.id)
        .eq("updated_at", baseUpdatedAt)
        .select("updated_at");
      if (error) {
        console.error("[thinking-space PUT] update failed:", error.message, error.code);
        if (error.code === "23514") return NextResponse.json(TOO_BIG, { status: 400 });
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      if (!updated || updated.length === 0) {
        const { data: exists } = await supabase
          .from("thinking_spaces")
          .select("owner_user_id")
          .eq("owner_user_id", user.id)
          .maybeSingle();
        if (!exists) return NextResponse.json({ error: "لا توجد مساحة محفوظة بعد." }, { status: 404 });
        return conflict();
      }
      return NextResponse.json({ success: true, updatedAt: (updated[0] as { updated_at: string }).updated_at });
    }

    const { data: inserted, error: insertError } = await supabase
      .from("thinking_spaces")
      .insert({ owner_user_id: user.id, cards, links, updated_by: user.id })
      .select("updated_at")
      .single();
    if (insertError) {
      if (insertError.code === "23505") return conflict();
      console.error("[thinking-space PUT] insert failed:", insertError.message, insertError.code);
      if (insertError.code === "23514") return NextResponse.json(TOO_BIG, { status: 400 });
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    return NextResponse.json({ success: true, updatedAt: (inserted as { updated_at: string }).updated_at });
  } catch (err) {
    console.error("[thinking-space PUT] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const officeLocked = await officePlanRefusal(supabase, "cases", auth.userType);
    if (officeLocked) return officeLocked;

    const body = (await request.json().catch(() => null)) as { sharedWithFirm?: unknown } | null;
    if (!body || typeof body.sharedWithFirm !== "boolean") return NextResponse.json(BAD_REQUEST, { status: 400 });
    const sharedWithFirm = body.sharedWithFirm;

    // Sharing goes to the caller's own firm; unsharing keeps firm_id as it is.
    let patch: { shared_with_firm: boolean; firm_id?: string; updated_by: string } = { shared_with_firm: false, updated_by: user.id };
    if (sharedWithFirm) {
      const firm = await resolveOwnFirm(supabase, user.id);
      if (!firm) return NextResponse.json({ error: NO_FIRM }, { status: 403 });
      patch = { shared_with_firm: true, firm_id: firm.firmId, updated_by: user.id };
    }

    const write = async () => {
      const upd = await supabase.from("thinking_spaces").update(patch).eq("owner_user_id", user.id).select("updated_at, shared_with_firm");
      if (upd.error || (upd.data && upd.data.length > 0)) return upd;
      // no space yet: create it empty with this setting (a race with another tab is a 23505 → update again)
      const ins = await supabase
        .from("thinking_spaces")
        .insert({ owner_user_id: user.id, ...patch })
        .select("updated_at, shared_with_firm");
      if (ins.error?.code === "23505") {
        return supabase.from("thinking_spaces").update(patch).eq("owner_user_id", user.id).select("updated_at, shared_with_firm");
      }
      return ins;
    };
    const res = await write();
    if (res.error) {
      console.error("[thinking-space PATCH] write failed:", res.error.message, res.error.code);
      // the share guard (42501): the firm no longer counts him in
      if (res.error.code === "42501") return NextResponse.json({ error: NO_FIRM }, { status: 403 });
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    const row = ((res.data ?? []) as Array<{ updated_at: string; shared_with_firm: boolean }>)[0];
    if (!row) return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    return NextResponse.json({ success: true, sharedWithFirm: row.shared_with_firm, updatedAt: row.updated_at });
  } catch (err) {
    if (err instanceof FirmLookupError) {
      console.error("[thinking-space PATCH] firm lookup failed:", err.message);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    console.error("[thinking-space PATCH] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
