import type { NextRequest } from "next/server";
import { inviteMember, listMembers } from "@/lib/entityMembers/publicEntityMembersServer";

/** The contract, the rules and who may call: src/lib/entityMembers/publicEntityMembersServer.ts. */
export const dynamic = "force-dynamic";

export async function GET() {
  return listMembers("government");
}

export async function POST(request: NextRequest) {
  return inviteMember("government", request);
}
