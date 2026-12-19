"use client";

/**
 * useWorkSpace — the space a form on this page works in (workSpace.ts; owner
 * v10, 19 Dec 2026, R30 Q17).
 *
 *   space       "firm" under /dashboard/firm, else "personal". Given by a form
 *               that knows better than the address: the quick add, or the form
 *               of a contract that already belongs to one of the two.
 *   twoSpaces   the session is a firm member with an account of his own.
 *   spaceScope  what to spread into the request body: `{}` when the server's
 *               own rule stands (the firm's own account).
 */
import { usePathname } from "next/navigation";
import { useUser } from "@/hooks/useUser";
import { entityScopeFor, workSpaceOfPath, worksInTwoSpaces, type WorkSpace } from "@/lib/nav/workSpace";

export function useWorkSpace(given?: WorkSpace): {
  space: WorkSpace;
  twoSpaces: boolean;
  spaceScope: { entityScope?: WorkSpace };
} {
  const pathname = usePathname();
  const user = useUser();
  const space = given ?? workSpaceOfPath(pathname);
  const entityScope = entityScopeFor(space, user.userType);
  return { space, twoSpaces: worksInTwoSpaces(user), spaceScope: entityScope ? { entityScope } : {} };
}
