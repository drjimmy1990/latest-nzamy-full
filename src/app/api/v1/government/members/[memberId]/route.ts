import type { NextRequest } from "next/server";
import { patchMember } from "@/lib/entityMembers/publicEntityMembersServer";

/** The contract, the rules and who may call: src/lib/entityMembers/publicEntityMembersServer.ts. */
export async function PATCH(request: NextRequest, context: { params: Promise<{ memberId: string }> }) {
  return patchMember("government", request, context.params);
}
