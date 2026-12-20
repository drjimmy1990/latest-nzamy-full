/**
 * publicEntityMembersService.ts — typed client for /api/v1/{government,ngo}/members
 * and /api/v1/me/public-entities (B 5.7, owner v10, 19 Dec 2026). Mirrors
 * businessMembersService.ts: a failed read is never an empty list, and a write
 * throws with the route's Arabic sentence.
 */

"use client";

import { apiGet, apiMutate, isSupabaseMode } from "@/lib/services/api";
import { listOk, listFailed, listFromApi, type ListRead } from "@/lib/services/listRead";
import type { PublicEntityKind, PublicEntityMember, PublicEntityUsers } from "@/lib/entityMembers/publicEntityMembers";

export type { PublicEntityKind, PublicEntityMember, PublicEntityUsers };

export interface PublicEntityTeamRead {
  list: ListRead<PublicEntityMember>;
  users: PublicEntityUsers | null;
  /** False until the invitations are switched on in the database. */
  ready: boolean;
}

export interface MyPublicEntity {
  kind: PublicEntityKind;
  entityId: string;
  /** null also for a suspended member: the body's profile is closed to him. */
  name: string | null;
  roleLabel: string;
  suspended: boolean;
}

const DEMO_AR = "إدارة الفريق غير متاحة في وضع العرض التجريبي";
const MINE = "/api/v1/me/public-entities";
const base = (kind: PublicEntityKind) => `/api/v1/${kind}/members`;

export async function getPublicEntityTeam(kind: PublicEntityKind): Promise<PublicEntityTeamRead> {
  if (!isSupabaseMode) return { list: listOk([]), users: null, ready: false };
  try {
    const body = await apiGet<{ data: PublicEntityMember[]; users?: PublicEntityUsers | null; ready?: boolean }>(base(kind));
    return { list: listFromApi(body), users: body?.users ?? null, ready: body?.ready === true };
  } catch (error) {
    console.error("[publicEntityMembersService] team read failed:", error);
    return { list: listFailed<PublicEntityMember>(), users: null, ready: false };
  }
}

export async function invitePublicEntityMember(kind: PublicEntityKind, input: { contact: string; role: string }): Promise<void> {
  if (!isSupabaseMode) throw new Error(DEMO_AR);
  await apiMutate(base(kind), "POST", input);
}

export async function updatePublicEntityMember(
  kind: PublicEntityKind,
  memberId: string,
  patch: { role?: string; status?: "active" | "suspended" | "removed" },
): Promise<void> {
  if (!isSupabaseMode) throw new Error(DEMO_AR);
  await apiMutate(`${base(kind)}/${encodeURIComponent(memberId)}`, "PATCH", patch);
}

export async function getMyPublicEntities(): Promise<ListRead<MyPublicEntity>> {
  if (!isSupabaseMode) return listOk([]);
  try {
    return listFromApi(await apiGet<{ data: MyPublicEntity[] }>(MINE));
  } catch (error) {
    console.error("[publicEntityMembersService] memberships read failed:", error);
    return listFailed<MyPublicEntity>();
  }
}

export async function leavePublicEntity(kind: PublicEntityKind, entityId: string): Promise<void> {
  if (!isSupabaseMode) throw new Error(DEMO_AR);
  await apiMutate(MINE, "POST", { kind, entityId });
}
