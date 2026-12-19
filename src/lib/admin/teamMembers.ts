/**
 * teamMembers.ts — release 32 (owner v10, 19 Dec 2026): the platform's own team as
 * public.team_controls links it, for /dashboard/admin/team. The three lawyers of the
 * team are `user_type = lawyer`, so the admins' list could never return them.
 *
 * Names only: no mobile, no licence number and no address is read here. Whether a
 * member has enrolled the authenticator app is told to the super admin alone; an
 * unread answer is null («unknown»), never «not enrolled».
 *
 * Takes the service client. Relative imports, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasVerifiedFactor } from "../auth/staffMfa.ts";
import { PLACEHOLDER_NAME_AR, members } from "./teamControl.ts";

export type TeamMemberKey = keyof typeof members;

export interface LinkedTeamMember {
  id: string;
  member: TeamMemberKey;
  name: string;
  /** A lawyer of the team («محامٍ في فريق الإدارة»); false: an admin account. */
  lawyer: boolean;
  enabled: boolean;
  /** null: not read (or the reader is not the super admin). */
  authenticator: boolean | null;
}

/** A name a person typed is kept; an empty one or the sign-up placeholder is the member's name. */
export function teamMemberName(member: TeamMemberKey, displayName: unknown): string {
  const typed = typeof displayName === "string" ? displayName.trim() : "";
  return typed && typed !== PLACEHOLDER_NAME_AR ? typed : members[member];
}

/** The linked members in the order of the team's list, or null when they could not be read. */
export async function readTeamMembersWith(admin: SupabaseClient, withAuthenticator: boolean): Promise<LinkedTeamMember[] | null> {
  try {
    const linked = await admin.from("team_controls").select("user_id,member,enabled");
    if (linked.error) {
      console.error("[admin/team-members] reading the links failed:", linked.error.code);
      return null;
    }
    const rows = ((linked.data ?? []) as Array<{ user_id: string; member: string; enabled: boolean }>).filter((r) =>
      Object.hasOwn(members, r.member),
    );
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.user_id);
    const profiles = await admin.from("profiles").select("id,user_type,display_name").in("id", ids);
    if (profiles.error) {
      console.error("[admin/team-members] reading the names failed:", profiles.error.code);
      return null;
    }
    const byId = new Map(((profiles.data ?? []) as Array<{ id: string; user_type: string | null; display_name: string | null }>).map((p) => [p.id, p]));
    const enrolled = new Map<string, boolean | null>();
    if (withAuthenticator) {
      await Promise.all(
        ids.map(async (id) => {
          const { data, error } = await admin.auth.admin.getUserById(id);
          if (error || !data?.user) console.error("[admin/team-members] reading a sign-in record failed:", error?.message);
          enrolled.set(id, error || !data?.user ? null : hasVerifiedFactor(data.user));
        }),
      );
    }
    const order = Object.keys(members);
    return rows
      .map((r) => {
        const member = r.member as TeamMemberKey;
        const profile = byId.get(r.user_id);
        return {
          id: r.user_id,
          member,
          name: teamMemberName(member, profile?.display_name),
          lawyer: profile?.user_type === "lawyer",
          enabled: r.enabled === true,
          authenticator: enrolled.get(r.user_id) ?? null,
        };
      })
      .sort((a, b) => order.indexOf(a.member) - order.indexOf(b.member));
  } catch (err) {
    console.error("[admin/team-members] threw:", err instanceof Error ? err.name : "error");
    return null;
  }
}

/** «لم يُربط حسابه بعد: …», or null when the five are linked. */
export function notLinkedAr(rows: ReadonlyArray<Pick<LinkedTeamMember, "member">>): string | null {
  const left = (Object.keys(members) as TeamMemberKey[]).filter((m) => !rows.some((r) => r.member === m)).map((m) => members[m]);
  if (left.length === 0) return null;
  return `${left.length === 1 ? "لم يُربط حسابه بعد" : "لم تُربط حساباتهم بعد"}: ${left.join("، ")}.`;
}
