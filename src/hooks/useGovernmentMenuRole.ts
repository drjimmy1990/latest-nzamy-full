"use client";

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
  const read = readGovernmentIdentity(createClient(), userId).finally(() => {
    identityReads.delete(userId);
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

export function useGovernmentMenuIdentity(session: GovernmentMenuSession) {
  const userId = session.userId;
  const enabled = isSupabaseMode && !session.loading && session.userType === "government" && !!userId;
  const [identity, setIdentity] = useState<{ userId: string; memberRole: string | null; isOwner: boolean } | null>(null);

  useEffect(() => {
    if (!enabled || !userId) return;
    let live = true;
    void readIdentityOnce(userId).then((read) => {
      if (live) setIdentity(read.status === "found" ? { userId, memberRole: read.memberRole, isOwner: read.isOwner === true } : null);
    });
    return () => { live = false; };
  }, [enabled, userId]);

  const known = enabled && identity !== null && identity.userId === userId ? identity : null;
  const role = governmentMenuRole({ declaredRole: session.governmentRole, identity: known });
  return { role, isOwner: known?.isOwner === true };
}

export function useGovernmentMenuRole(session: GovernmentMenuSession): GovernmentRole | undefined {
  return useGovernmentMenuIdentity(session).role;
}
