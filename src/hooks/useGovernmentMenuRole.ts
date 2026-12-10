"use client";

/**
 * useGovernmentMenuRole — profile review 2026-12-10, item E-10, the menus.
 *
 * The session's governmentRole is the role written at signup in
 * user_metadata, which the account holder can change. The government home's
 * chip already names the account's own role read under RLS (his
 * government_profiles row, else his active government_members row:
 * readGovernmentIdentity); the sidebar and the floating menu now build with
 * the same role (governmentMenuRole). Until that read answers, and when it
 * fails, the menus keep the role the session carries.
 *
 * Only a government session is read: for every other account no request is
 * made and the session's own value comes back. One read per signed-in user is
 * shared by every menu on the page; a failed read is not kept, so the next
 * mount asks again. The session store itself is untouched.
 */

import { useEffect, useState } from "react";
import type { GovernmentRole } from "@/hooks/useUser";
import { governmentMenuRole } from "@/hooks/governmentRole";
import { readGovernmentIdentity, type GovernmentIdentityRead } from "@/hooks/userSession";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseMode } from "@/lib/runtimeMode";

const identityReads = new Map<string, Promise<GovernmentIdentityRead>>();

function readIdentityOnce(userId: string): Promise<GovernmentIdentityRead> {
  const pending = identityReads.get(userId);
  if (pending) return pending;
  const read = readGovernmentIdentity(createClient(), userId).then((answer) => {
    if (answer.status !== "found") identityReads.delete(userId);
    return answer;
  });
  identityReads.set(userId, read);
  return read;
}

export interface GovernmentMenuSession {
  loading?: boolean;
  userType?: string | null;
  userId?: string;
  governmentRole?: GovernmentRole;
}

/** The government role the menus build with (the session's own value for every other account). */
export function useGovernmentMenuRole(session: GovernmentMenuSession): GovernmentRole | undefined {
  const userId = session.userId;
  const enabled = isSupabaseMode && !session.loading && session.userType === "government" && !!userId;
  const [identity, setIdentity] = useState<{ userId: string; memberRole: string | null } | null>(null);

  useEffect(() => {
    if (!enabled || !userId) return;
    let live = true;
    void readIdentityOnce(userId).then((read) => {
      if (live && read.status === "found") setIdentity({ userId, memberRole: read.memberRole });
    });
    return () => { live = false; };
  }, [enabled, userId]);

  const known = enabled && identity !== null && identity.userId === userId ? identity : null;
  return governmentMenuRole({ declaredRole: session.governmentRole, identity: known });
}
