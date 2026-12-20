import { officePlanRefusal, officeRefusalUnlessMarketCase, officeScopeRefusal, privateRowRefusal } from "@/lib/auth/assertOfficePlan";
import { NextResponse, NextRequest } from "next/server";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { resolveCaseFileFirmId } from "@/app/api/v1/cases/[id]/notes/_resolveFirmVisibility";
import { CASE_MAP_STORES, caseMapSideFor } from "@/lib/services/caseMapSide";
import { refuseConsultationWrite } from "@/lib/firm/consultationGuard";

/**
 * /api/v1/lawyer/case-graph/[caseId] — Phase 1, step 4 (خطة_البناء_الكاملة §5).
 *
 * Backed by `public.case_graphs` (migration 20260903_phase1_case_tables.sql):
 * one row per case, primary-keyed on `case_request_id`. Before this table,
 * the old canvas (CaseGraphView, deleted in l27) held its nodes/edges in
 * `useState` only — its own toolbar chip said so outright:
 * «غير محفوظة … أي تعديل يزول عند مغادرة الصفحة أو الانتقال لتبويب آخر».
 *
 * l27 (owner 6 Dec 2026, section ٦): a company account («corporate», the
 * company case file /dashboard/business/cases/[id]) reads and saves the
 * company's OWN map of its case — public.business_case_graphs (20261228_10),
 * beside the lawyer's case_graphs row of the same case, never that row. The
 * store comes from the caller's account type (caseMapSideFor); RLS
 * (business_case_map_open) decides every company row.
 *
 * `caseId` here is a `service_requests.id` — cases have not moved off that
 * table in Phase 1 (see the migration's own note on why: `public.cases` has
 * zero writers across the whole repo). Ownership of the graph is NOT the same
 * as ownership of the case: `can_access_case_row` (owner or active firm
 * member) governs the graph row, independent of whatever the case row's own
 * access rules are — a graph is a workspace artifact, not case data.
 */

interface CaseGraphRow {
  case_request_id: string;
  nodes: unknown;
  edges: unknown;
  viewport: unknown;
  updated_at: string;
}

const GRAPH_SELECT = "case_request_id, nodes, edges, viewport, updated_at";

/**
 * GET — returns `{ data: null }` for a case with no saved graph yet (a real,
 * common state — not an error), or `{ data: { nodes, edges, viewport,
 * updatedAt } }`.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ caseId: string }> },
) {
  try {
    // "corporate" is the ONLY user_type routeAccess.ts lets into
    // /dashboard/business, and that dashboard's case file mounts this same
    // map — on the company's own store (l27), never the lawyer's row.
    const auth = await assertCaseWorker(["corporate"]);
    if (!auth.ok) return auth.response;
    const { supabase } = auth;
    const store = CASE_MAP_STORES[caseMapSideFor(auth.userType)];
    const { caseId } = await context.params;

    if (!caseId) {
      return NextResponse.json({ error: "caseId required" }, { status: 400 });
    }

    const { data, error } = await supabase
      .from(store.graph)
      .select(GRAPH_SELECT)
      .eq("case_request_id", caseId)
      .maybeSingle();

    if (error) {
      console.error("[case-graph GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json({ data: null });
    }

    const row = data as CaseGraphRow;
    return NextResponse.json({
      data: {
        nodes: row.nodes,
        edges: row.edges,
        viewport: row.viewport,
        updatedAt: row.updated_at,
      },
    });
  } catch (err) {
    console.error("[case-graph GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * PUT — full replace of this case's saved graph (autosaved by the client on a
 * debounce, not per-keystroke). Body: `{ nodes, edges, viewport }`.
 *
 * `upsert` on the primary key: the first save for a case INSERTs (governed by
 * "case graph insertable by owner" — the saving user becomes `owner_user_id`
 * of record), every save after that UPDATEs (governed by "…updatable by owner
 * or firm", so any active firm colleague can keep saving the same row).
 * `nodes`/`edges`/`viewport` are stored as the client sends them — this route
 * does not validate node/edge shape beyond "is an array/object", because the
 * canvas is exactly as free-form as the lawyer's own diagram, not a
 * structured record with rules to enforce.
 *
 * CODE-F24 — a version check (compare-and-set) on `updated_at`. The client
 * sends `baseUpdatedAt`, the version it last read or wrote:
 * - `null`   → it saw no saved board: INSERT; a row that appeared meanwhile
 *              (23505) is a 409, not an overwrite;
 * - a string → UPDATE only if the row is still at that version; otherwise
 *              409 «graph_conflict», and the board asks the lawyer;
 * - absent   → a page still running the old script: the old unconditional
 *              upsert, so a deploy does not break an open tab.
 * The UPDATE no longer rewrites `owner_user_id`/`firm_id` (the old upsert
 * made whichever colleague saved last the row's owner of record), and
 * `updated_at` comes from the column default / trigger, read back with
 * `.select` and returned as `updatedAt` — the client's next base.
 */
export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ caseId: string }> },
) {
  try {
    // "corporate": the company case file mounts this same map — on the
    // company's own store (l27, 20261228_10), never the lawyer's row.
    const auth = await assertCaseWorker(["corporate"]);
    if (!auth.ok) return auth.response;
    // Owner ق٢٦-٤ / ق٢٦-٥: «cases» is «إدارة المكتب» — refused on the free side.
    // L20-06 (owner ٢٤٩): free for a market case assigned to him.
    const officeLocked = await officeRefusalUnlessMarketCase(
      await officePlanRefusal(auth.supabase, "cases", auth.userType),
      auth.supabase, auth.user.id, [(await context.params).caseId]);
    if (officeLocked) return officeLocked;
    const { user, supabase } = auth;
    const side = caseMapSideFor(auth.userType);
    const store = CASE_MAP_STORES[side];
    const { caseId } = await context.params;
    const readOnly = await refuseConsultationWrite(supabase, user.id, caseId);
    if (readOnly) return readOnly;

    if (!caseId) {
      return NextResponse.json({ error: "caseId required" }, { status: 400 });
    }

    const body = await request.json();
    const { nodes, edges, viewport, baseUpdatedAt } = body as {
      nodes?: unknown;
      edges?: unknown;
      viewport?: unknown;
      baseUpdatedAt?: unknown;
    };

    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return NextResponse.json({ error: "nodes and edges must both be arrays" }, { status: 400 });
    }
    if (baseUpdatedAt !== undefined && baseUpdatedAt !== null && typeof baseUpdatedAt !== "string") {
      return NextResponse.json({ error: "baseUpdatedAt must be a string or null" }, { status: 400 });
    }
    // an array is an object too; the viewport is a plain object (and the company table checks it)
    const vp = viewport && typeof viewport === "object" && !Array.isArray(viewport) ? viewport : {};
    const conflict = () => NextResponse.json(
      { error: "تغيّرت اللوحة المحفوظة منذ آخر قراءة لها — من زميل أو من نافذة أخرى.", code: "graph_conflict" },
      { status: 409 },
    );

    if (typeof baseUpdatedAt === "string") {
      // R30 Q17 (owner v10, 19 Dec 2026): the saved map of his private case follows his own plan.
      const closed = await privateRowRefusal(supabase, { id: user.id, userType: auth.userType }, "cases", { firmId: null, caseId });
      if (closed) return closed;
      const { data: updated, error: updateError } = await supabase
        .from(store.graph)
        .update({ nodes, edges, viewport: vp, updated_by: user.id })
        .eq("case_request_id", caseId)
        .eq("updated_at", baseUpdatedAt)
        .select("updated_at");
      if (updateError) {
        console.error("[case-graph PUT] update failed:", updateError.message, updateError.code);
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      if (!updated || updated.length === 0) {
        // No row at that version: moved on (conflict), or not visible to this
        // user at all (gone / no access) — say which.
        const { data: exists } = await supabase
          .from(store.graph)
          .select("case_request_id")
          .eq("case_request_id", caseId)
          .maybeSingle();
        if (!exists) return NextResponse.json({ error: "لا توجد لوحة محفوظة لهذه القضية يمكنك تعديلها." }, { status: 404 });
        return conflict();
      }
      return NextResponse.json({ success: true, updatedAt: (updated[0] as { updated_at: string }).updated_at });
    }

    if (side === "company") {
      // l27: the company's own map — no firm, no owner of record, and no old
      // unconditional write (this map never had one: its page always sends
      // the version it read). RLS (business_case_map_open) decides the row.
      if (baseUpdatedAt !== null) {
        return NextResponse.json({ error: "تعذّر حفظ الخريطة. أعد تحميل الصفحة وحاول مرة أخرى." }, { status: 400 });
      }
      const { data: inserted, error: insertError } = await supabase
        .from(store.graph)
        .insert({ case_request_id: caseId, nodes, edges, viewport: vp, created_by: user.id, updated_by: user.id })
        .select("updated_at")
        .single();
      if (insertError) {
        if (insertError.code === "23505") return conflict();
        console.error("[case-graph PUT] company insert failed:", insertError.message, insertError.code);
        if (insertError.code === "42501") {
          return NextResponse.json({ error: "القضية غير موجودة أو لا تملك الوصول إلى خريطتها." }, { status: 404 });
        }
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      return NextResponse.json({ success: true, updatedAt: (inserted as { updated_at: string }).updated_at });
    }

    // The map carries the CASE's firm, like its hearings and tasks: the map of
    // a private case is its owner's alone (owner v10, 19 Dec 2026, R30 Q17).
    // Read before the write; a failed read refuses it, no firm is guessed.
    const { data: kase, error: caseError } = await supabase
      .from("service_requests").select("firm_id").eq("id", caseId).maybeSingle();
    if (caseError) {
      console.error("[case-graph PUT] case firm lookup failed:", caseError.message, caseError.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    const rowFirm = await resolveCaseFileFirmId(supabase, user.id, (kase as { firm_id?: string | null } | null)?.firm_id ?? null);
    if ("error" in rowFirm) return NextResponse.json({ error: rowFirm.error }, { status: rowFirm.status });
    // owner v10 (19 Dec 2026), R30 Q17: on a private case or card, his own plan; on the office's, the office's.
    const closed = await officeScopeRefusal(supabase, { id: user.id, userType: auth.userType }, "cases", rowFirm.firmId, caseId);
    if (closed) return closed;

    const row = {
      case_request_id: caseId,
      owner_user_id: user.id,
      firm_id: rowFirm.firmId,
      nodes,
      edges,
      viewport: vp,
      updated_by: user.id,
    };

    if (baseUpdatedAt === null) {
      const { data: inserted, error: insertError } = await supabase
        .from(store.graph)
        .insert(row)
        .select("updated_at")
        .single();
      if (insertError) {
        if (insertError.code === "23505") return conflict();
        console.error("[case-graph PUT] insert failed:", insertError.message, insertError.code);
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      return NextResponse.json({ success: true, updatedAt: (inserted as { updated_at: string }).updated_at });
    }

    // Legacy (no baseUpdatedAt): the pre-CODE-F24 unconditional write.
    const { error } = await supabase
      .from(store.graph)
      .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "case_request_id" });

    if (error) {
      console.error("[case-graph PUT] upsert failed:", error.message, error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[case-graph PUT] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
