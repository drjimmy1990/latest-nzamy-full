"use client";

import { negotiationShown } from "@/components/contracts/negotiation/negotiationView";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { useUser } from "@/hooks/useUser";

/**
 * May this account be shown «مفاوض العقود»? null while the account is not known. While it is the super admin's
 * alone the answer needs no request; opening it (NEGOTIATION_OPEN) needs tool-status asked here too (useToolUsable).
 */
export function useNegotiationShown(): boolean | null {
  const user = useUser();
  const { showAll, simulatesConsultant } = useAdminToolsView();
  if (user.loading) return null;
  return !simulatesConsultant && user.practiceKind !== "consultant" && negotiationShown({ userType: user.userType, staffRole: user.staffRole, adminShowAll: showAll });
}
