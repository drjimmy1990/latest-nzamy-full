import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertRole } from "@/lib/auth/assertRole";
import { createServiceClient } from "@/lib/supabase/server";
import { escapeLikePattern } from "@/lib/services/likePattern";
import { saudiMobileOrNull } from "@/lib/services/saudiMobile";
import { recordNotification } from "@/lib/notify";
import { limitRefusal, limitRefusalBody } from "@/lib/api/dbErrorCore";
import { rateLimit } from "@/lib/rateLimit";
import {
  PUBLIC_ENTITY,
  ROLE_REQUIRED_AR,
  decidePublicEntityMemberPatch,
  parseInviteContact,
  publicEntityMemberDto,
  publicEntityRoleLabel,
  usersFull,
  type InviteContact,
  type PublicEntityKind,
  type PublicEntityMemberProfile,
  type PublicEntityMemberRow,
  type PublicEntityUsers,
} from "./publicEntityMembers";

/**
 * publicEntityMembersServer.ts — the one implementation behind
 * /api/v1/government/members and /api/v1/ngo/members (B 5.7, owner v10,
 * 19 Dec 2026). The rules follow /api/v1/business/members; read its header for
 * why the names need the service client.
 *
 * GET    200 { data: PublicEntityMember[], users: { used, cap } | null, ready }
 *            ready = false: 20270122_52 has not run, nobody can be invited yet
 *        404 no body on this account · 500 a read failed
 * POST   { contact: e-mail or Saudi mobile, role }
 *        201 a new invitation · 200 a removed or suspended member invited again
 *        400 · 403 government_seats_full (with a link) · 404 no body / no account
 *        409 already on the list · 429 · 503 not ready · 500
 * PATCH  { role?, status? }
 *        200 · 400 · 403 · 404 · 409 an answer only the person can give · 500
 *
 * Only the OWNER of the body (owner_user_id) reads or writes here. His
 * ownership is read with his own session, under RLS, before the service client
 * is made; that client reads the members' names, finds the one account the
 * owner typed, and asks for the number of users. Every member row is written
 * with the owner's session, so RLS and the two triggers of the table decide.
 *
 * The accounts that can be invited are persons: `individual` and `lawyer`. An
 * unknown contact, an account of another type and an unconfirmed mobile get the
 * same 404.
 */

const INVITABLE_ACCOUNT_TYPES = ["individual", "lawyer"] as const;
const INVITE_LIMIT = { limit: 20, windowMs: 60 * 60_000 };
const COLUMNS = "id, user_id, role, status, metadata, accepted_at, created_at, updated_at";

const AR = {
  loadFailed: "تعذّر تحميل الفريق.",
  addFailed: "تعذّر إرسال الدعوة. حاول مرة أخرى.",
  patchFailed: "تعذّر تعديل العضوية.",
  noEntity: "لا توجد جهة مرتبطة بهذا الحساب.",
  ownerOnly: "إدارة الأعضاء متاحة لمالك الحساب فقط.",
  accountNotFound:
    "لا يوجد حساب فرد أو محامٍ بهذا البريد أو الجوال المؤكَّد على المنصّة. اطلب من العضو أن ينشئ حسابه ويؤكّد جواله ثم أعد الدعوة.",
  ownAccount: "هذا بريد حسابك أو جواله. ادعُ أشخاصًا آخرين.",
  alreadyMember: "هذا الشخص عضو في الفريق مسبقًا أو لديه دعوة بانتظار ردّه.",
  tooMany: "أرسلت دعوات كثيرة خلال ساعة. حاول لاحقًا.",
  notReady: "دعوة الأعضاء غير مفعّلة بعد.",
  memberNotFound: "العضو غير موجود.",
  cannotEditOwner: "لا يمكن تعديل عضوية مالك الحساب.",
  notAcceptedYet: "لا يمكن تفعيل العضوية قبل أن يقبل المدعوّ الدعوة بنفسه.",
  removedNeedsInvite: "أُزيل هذا العضو من الفريق. أرسل له دعوة جديدة، ويعود بعد أن يقبلها بنفسه.",
} as const;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

type DbError = { message?: string; code?: string; details?: string | null };
const log = (kind: PublicEntityKind, what: string, e: DbError | null | undefined) =>
  console.error(`[${kind}/members] ${what}:`, e?.message, e?.code);

type OwnEntity = { ok: false } | { ok: true; entity: { id: string; name: string | null } | null };

/** The body this account owns, under RLS. */
async function readOwnEntity(supabase: SupabaseClient, kind: PublicEntityKind, userId: string): Promise<OwnEntity> {
  const shape = PUBLIC_ENTITY[kind];
  const { data, error } = await supabase
    .from(shape.profileTable)
    .select(`id, ${shape.nameColumn}`)
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    log(kind, "entity read failed", error);
    return { ok: false };
  }
  const row = data as unknown as Record<string, unknown> | null;
  if (!row) return { ok: true, entity: null };
  const name = row[shape.nameColumn];
  return { ok: true, entity: { id: String(row.id), name: typeof name === "string" && name.trim() ? name.trim() : null } };
}

type UsersRead = { state: "ready"; users: PublicEntityUsers } | { state: "missing" } | { state: "failed" };

async function readUsers(service: SupabaseClient, kind: PublicEntityKind, entityId: string): Promise<UsersRead> {
  const { data, error } = await service.rpc("public_entity_member_status", { p_kind: kind, p_entity: entityId });
  if (error) {
    if (error.code === "42883" || error.code === "PGRST202") return { state: "missing" };
    log(kind, "users read failed", error);
    return { state: "failed" };
  }
  const { used, cap } = (data ?? {}) as { used?: unknown; cap?: unknown };
  if (typeof used !== "number" || !(cap === null || typeof cap === "number")) return { state: "failed" };
  return { state: "ready", users: { used, cap } };
}

/** The one personal account that carries this exact e-mail or this exact confirmed mobile; null = none, or none eligible. */
async function findAccount(
  service: SupabaseClient,
  contact: Extract<InviteContact, { ok: true }>,
): Promise<{ data: (PublicEntityMemberProfile & { user_type: string }) | null; error: DbError | null }> {
  const base = service.from("profiles").select("id, display_name, email, phone, user_type").in("user_type", [...INVITABLE_ACCOUNT_TYPES]);
  const { data, error } = await (contact.by === "phone"
    ? base.eq("phone", contact.value).not("phone_verified_at", "is", null)
    : base.ilike("email", escapeLikePattern(contact.value))
  ).limit(2);
  if (error) return { data: null, error };
  return { data: data?.length === 1 ? (data[0] as PublicEntityMemberProfile & { user_type: string }) : null, error: null };
}

export async function listMembers(kind: PublicEntityKind): Promise<NextResponse> {
  try {
    const auth = await assertRole([kind]);
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const shape = PUBLIC_ENTITY[kind];

    const own = await readOwnEntity(supabase, kind, user.id);
    if (!own.ok) return fail(AR.loadFailed, 500);
    if (!own.entity) return fail(AR.noEntity, 404);

    const { data: rows, error } = await supabase
      .from(shape.table)
      .select(COLUMNS)
      .eq(shape.fk, own.entity.id)
      .neq("user_id", user.id)
      .order("created_at", { ascending: true });
    if (error) {
      log(kind, "members read failed", error);
      return fail(AR.loadFailed, 500);
    }
    const members = (rows ?? []) as PublicEntityMemberRow[];

    const service = await createServiceClient();
    const [users, names] = await Promise.all([
      readUsers(service, kind, own.entity.id),
      members.length > 0
        ? service.from("profiles").select("id, display_name, email, phone").in("id", members.map((m) => m.user_id))
        : Promise.resolve({ data: [], error: null }),
    ]);
    // The list itself was read: a missing name is shown as missing.
    if (names.error) log(kind, "names read failed", names.error);
    const byId = new Map(((names.data ?? []) as PublicEntityMemberProfile[]).map((p) => [p.id, p]));

    const rank = (s: string) => (s === "active" ? 0 : s === "invited" ? 1 : s === "suspended" ? 2 : 3);
    const data = members
      .map((m) => publicEntityMemberDto(m, byId.get(m.user_id)))
      .sort((a, b) => rank(a.status) - rank(b.status));
    return NextResponse.json({
      data,
      total: data.length,
      users: users.state === "ready" ? users.users : null,
      ready: users.state !== "missing",
    });
  } catch (err) {
    console.error(`[${kind}/members GET] Unexpected error:`, err);
    return fail(AR.loadFailed, 500);
  }
}

export async function inviteMember(kind: PublicEntityKind, request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await assertRole([kind]);
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const shape = PUBLIC_ENTITY[kind];

    const body = ((await request.json().catch(() => null)) ?? {}) as { contact?: unknown; role?: unknown };
    const contact = parseInviteContact(body.contact);
    if (!contact.ok) return fail(contact.error, 400);
    const role = decidePublicEntityMemberPatch(kind, { role: body.role ?? null });
    if (!role.ok) return fail(ROLE_REQUIRED_AR, 400);

    const own = await readOwnEntity(supabase, kind, user.id);
    if (!own.ok) return fail(AR.addFailed, 500);
    if (!own.entity) return fail(AR.noEntity, 404);

    const mine = contact.by === "email" ? user.email?.toLowerCase() : saudiMobileOrNull(user.phone);
    if (mine === contact.value.toLowerCase()) return fail(AR.ownAccount, 409);

    if (!rateLimit(`public-entity-invite:${user.id}`, INVITE_LIMIT).ok) return fail(AR.tooMany, 429);

    const service = await createServiceClient();
    const users = await readUsers(service, kind, own.entity.id);
    if (users.state === "missing") return fail(AR.notReady, 503);
    if (users.state === "failed") return fail(AR.addFailed, 500);
    if (usersFull(users.users)) {
      // Before the look-up: a full plan gets one answer, whoever was typed. The
      // trigger still decides the last free place.
      const full = limitRefusal({ message: "government_seats_full" });
      if (full) return NextResponse.json(limitRefusalBody(full), { status: full.status });
    }

    const account = await findAccount(service, contact);
    if (account.error) {
      log(kind, "account look-up failed", account.error);
      return fail(AR.addFailed, 500);
    }
    if (!account.data) return fail(AR.accountNotFound, 404);

    // An invitation: only the person's own answer makes it a membership.
    const invitation = { role: role.patch.role, status: "invited", accepted_at: null, metadata: { invited_by: contact.by } };
    let created = true;
    let { data, error } = await supabase
      .from(shape.table)
      .insert({ [shape.fk]: own.entity.id, user_id: account.data.id, ...invitation })
      .select(COLUMNS)
      .maybeSingle();

    if (error?.code === "23505") {
      // One row a person: a removed or suspended member is invited again in place.
      ({ data, error } = await supabase
        .from(shape.table)
        .update(invitation)
        .eq(shape.fk, own.entity.id)
        .eq("user_id", account.data.id)
        .in("status", ["removed", "suspended"])
        .select(COLUMNS)
        .maybeSingle());
      if (!error && !data) return fail(AR.alreadyMember, 409);
      created = false;
    }
    if (error || !data) {
      const full = limitRefusal(error);
      if (full) return NextResponse.json(limitRefusalBody(full), { status: full.status });
      if (error?.code === "42501") return fail(AR.ownerOnly, 403);
      log(kind, "invitation write failed", error);
      return fail(AR.addFailed, 500);
    }

    const row = data as PublicEntityMemberRow;
    await recordNotification({
      userId: account.data.id,
      title: `دعوة للانضمام إلى فريق ${shape.nameAr}`,
      body: `دعتك «${own.entity.name ?? shape.nameAr}» للانضمام إلى فريقها بصفة «${publicEntityRoleLabel(kind, row.role)}». يمكنك قبول الدعوة أو رفضها من لوحتك.`,
      href: account.data.user_type === "lawyer" ? "/dashboard/lawyer" : "/dashboard/client",
    });

    return NextResponse.json({ data: publicEntityMemberDto(row, account.data) }, { status: created ? 201 : 200 });
  } catch (err) {
    console.error(`[${kind}/members POST] Unexpected error:`, err);
    return fail(AR.addFailed, 500);
  }
}

export async function patchMember(
  kind: PublicEntityKind,
  request: NextRequest,
  params: Promise<{ memberId: string }>,
): Promise<NextResponse> {
  try {
    const auth = await assertRole([kind]);
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const { memberId } = await params;
    const shape = PUBLIC_ENTITY[kind];

    const decision = decidePublicEntityMemberPatch(kind, ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    if (!decision.ok) return fail(decision.error, 400);

    const own = await readOwnEntity(supabase, kind, user.id);
    if (!own.ok) return fail(AR.patchFailed, 500);
    if (!own.entity) return fail(AR.noEntity, 404);

    const { data: found, error: readError } = await supabase
      .from(shape.table)
      .select(COLUMNS)
      .eq("id", memberId)
      .eq(shape.fk, own.entity.id)
      .maybeSingle();
    if (readError) {
      if (readError.code === "22P02") return fail(AR.memberNotFound, 404);
      log(kind, "member read failed", readError);
      return fail(AR.patchFailed, 500);
    }
    const existing = found as PublicEntityMemberRow | null;
    if (!existing) return fail(AR.memberNotFound, 404);
    if (existing.user_id === user.id) return fail(AR.cannotEditOwner, 403);

    const { status } = decision.patch;
    if (existing.status === "removed" && status !== undefined && status !== "removed") return fail(AR.removedNeedsInvite, 409);
    if (status === "active" && !existing.accepted_at) return fail(AR.notAcceptedYet, 409);

    const { data, error } = await supabase
      .from(shape.table)
      .update(decision.patch)
      .eq("id", memberId)
      .eq(shape.fk, own.entity.id)
      .select(COLUMNS)
      .maybeSingle();
    if (error || !data) {
      const full = limitRefusal(error);
      if (full) return NextResponse.json(limitRefusalBody(full), { status: full.status });
      if (error?.code === "42501") return fail(AR.ownerOnly, 403);
      log(kind, "member write failed", error);
      return fail(AR.patchFailed, 500);
    }

    const row = data as PublicEntityMemberRow;
    const service = await createServiceClient();
    const { data: profile, error: nameError } = await service
      .from("profiles")
      .select("id, display_name, email, phone")
      .eq("id", row.user_id)
      .maybeSingle();
    if (nameError) log(kind, "name read failed", nameError);
    return NextResponse.json({ data: publicEntityMemberDto(row, (profile as PublicEntityMemberProfile | null) ?? undefined) });
  } catch (err) {
    console.error(`[${kind}/members PATCH] Unexpected error:`, err);
    return fail(AR.patchFailed, 500);
  }
}
