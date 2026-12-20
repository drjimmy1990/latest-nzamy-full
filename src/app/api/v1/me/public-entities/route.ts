import { NextResponse, type NextRequest } from "next/server";
import { assertRole } from "@/lib/auth/assertRole";
import { recordNotification } from "@/lib/notify";
import { PUBLIC_ENTITY, PUBLIC_ENTITY_KINDS, isPublicEntityKind, publicEntityRoleLabel } from "@/lib/entityMembers/publicEntityMembers";

/**
 * /api/v1/me/public-entities — the government bodies and associations this
 * person is a member of, active or suspended, and his own way out (B 5.7, owner v10,
 * 19 Dec 2026), as /api/v1/me/firm/leave is for an office.
 *
 * GET  200 { data: { kind, entityId, name, roleLabel, suspended }[] } · 500 a read failed
 * POST { kind, entityId } → 200 · 400 · 403 the account's owner · 404 no
 *      membership · 503 20270122_52 has not run · 500
 *
 * Both run with his own session. public.leave_public_entity sets his own row to
 * `removed`; a library seat the body gave him stops with it (20270119_60). The
 * owner of the body is told.
 */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOAD_FAILED = "تعذّرت قراءة عضوياتك في الجهات والجمعيات.";
const LEAVE_FAILED = "تعذّر إنهاء العضوية. حاول مرة أخرى.";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The embedded profile of a member row, as an object or a one-item list. */
function embedded(value: unknown): Record<string, unknown> {
  const one = Array.isArray(value) ? value[0] : value;
  return (one ?? {}) as Record<string, unknown>;
}

export async function GET() {
  try {
    const auth = await assertRole();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;

    const reads = await Promise.all(
      PUBLIC_ENTITY_KINDS.map((kind) => {
        const shape = PUBLIC_ENTITY[kind];
        return supabase
          .from(shape.table)
          .select(`${shape.fk}, role, status, ${shape.profileTable}(${shape.nameColumn}, owner_user_id)`)
          .eq("user_id", user.id)
          .in("status", ["active", "suspended"]);
      }),
    );
    const data: { kind: string; entityId: string; name: string | null; roleLabel: string; suspended: boolean }[] = [];
    for (const [i, { data: rows, error }] of reads.entries()) {
      const kind = PUBLIC_ENTITY_KINDS[i];
      const shape = PUBLIC_ENTITY[kind];
      if (error) {
        console.error("[me/public-entities GET]", shape.table, error.message, error.code);
        return fail(LOAD_FAILED, 500);
      }
      for (const row of (rows ?? []) as unknown as Record<string, unknown>[]) {
        const entity = embedded(row[shape.profileTable]);
        if (entity.owner_user_id === user.id) continue;
        const name = entity[shape.nameColumn];
        data.push({
          kind,
          entityId: String(row[shape.fk]),
          name: typeof name === "string" && name.trim() ? name.trim() : null,
          roleLabel: publicEntityRoleLabel(kind, String(row.role)),
          suspended: row.status === "suspended",
        });
      }
    }
    return NextResponse.json({ data, total: data.length });
  } catch (err) {
    console.error("[me/public-entities GET] Unexpected error:", err);
    return fail(LOAD_FAILED, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await assertRole();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;

    const { kind, entityId } = ((await request.json().catch(() => null)) ?? {}) as { kind?: unknown; entityId?: unknown };
    if (!isPublicEntityKind(kind) || typeof entityId !== "string" || !UUID.test(entityId)) return fail("حدّد العضوية التي تنهيها.", 400);
    const shape = PUBLIC_ENTITY[kind];

    // Read while he is still a member: afterwards RLS no longer shows him the row.
    const [entity, me] = await Promise.all([
      supabase.from(shape.profileTable).select("owner_user_id").eq("id", entityId).maybeSingle(),
      supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    ]);

    const { error } = await supabase.rpc("leave_public_entity", { p_kind: kind, p_entity: entityId });
    if (error) {
      if (error.code === "42501") return fail("مالك الحساب لا يغادر فريقه.", 403);
      if (error.code === "P0002") return fail("لست عضوًا في هذا الفريق.", 404);
      if (error.code === "42883" || error.code === "PGRST202") return fail("إنهاء العضوية من هنا غير مفعّل بعد.", 503);
      console.error("[me/public-entities POST] rpc failed:", error.message, error.code);
      return fail(LEAVE_FAILED, 500);
    }

    const owner = (entity.data as { owner_user_id?: string } | null)?.owner_user_id;
    if (owner) {
      await recordNotification({
        userId: owner,
        title: "غادر عضو الفريق",
        body: `أنهى «${(me.data as { display_name?: string | null } | null)?.display_name ?? "أحد الأعضاء"}» عضويته في فريقكم.`,
        href: `/dashboard/${kind}/team`,
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[me/public-entities POST] Unexpected error:", err);
    return fail(LEAVE_FAILED, 500);
  }
}
