import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { PROMPTS_COPY, checkPromptStatus, promptStatusReply } from "@/lib/ai/aiPromptsAdmin";

/**
 * PATCH /api/v1/admin/ai-prompts/<id> — { status: "active" | "retired" } (owner
 * س١٢, batch l23). «active» retires the stage's previous active text in the same
 * SQL transaction (ai_prompt_set_status, 20261223_50). The super_admin alone
 * (settings.write AND role super_admin); audited without the text.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("settings.write");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") {
    return NextResponse.json({ error: PROMPTS_COPY.superAdminOnly, code: "forbidden_for_role" }, { status: 403, headers: NO_STORE });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: PROMPTS_COPY.status }, { status: 400, headers: NO_STORE });
  }
  const { id } = await params;
  const checked = checkPromptStatus(id, raw);
  if (!checked.ok) return NextResponse.json(checked.reply.body, { status: checked.reply.status, headers: NO_STORE });
  try {
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("ai_prompt_set_status", { p_id: id, p_status: checked.status });
    const reply = promptStatusReply(checked.status, data, error);
    if (reply.audit) {
      await logAdminAction({ actorId: gate.userId, action: reply.audit.action, targetType: "ai_prompt", targetId: reply.audit.targetId, metadata: reply.audit.metadata });
    }
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: PROMPTS_COPY.unavailable }, { status: 503, headers: NO_STORE });
  }
}
