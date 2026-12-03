import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { PROMPTS_COPY, checkPromptAdd, promptAddArgs, promptAddReply, promptsOverviewWith } from "@/lib/ai/aiPromptsAdmin";
import { SAYEGH_V2_TOOL } from "@/lib/ai/sayeghV2Platform";

/**
 * /api/v1/admin/ai-prompts — «نصوص المراحل» of الصائغ القانوني (owner س١٢,
 * batch l23; src/lib/ai/aiPromptsAdmin.ts). The super_admin alone:
 * requireStaff("settings.write") — the existing super-admin-only action — AND
 * the role itself must be super_admin, so a later widening of settings.write
 * never opens the stage texts to another role.
 *
 * GET   ?tool=sayegh-v2 — each stage's versions (with their texts: this screen
 *       edits them), which stages are ready, the tool's mode and the lawyers'
 *       switch. Never cached.
 * POST  { tool?, stage, body, note?, model?, activate? } — the next version
 *       (ai_prompt_add, 20261223_50: one transaction, «activate» retires the
 *       previous active text); audited without the text.
 *
 * The texts are never logged; a failure logs its error code only.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const notSuperAdmin = () => NextResponse.json({ error: PROMPTS_COPY.superAdminOnly, code: "forbidden_for_role" }, { status: 403, headers: NO_STORE });

export async function GET(request: NextRequest) {
  const gate = await requireStaff("settings.write");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return notSuperAdmin();
  try {
    const tool = request.nextUrl.searchParams.get("tool") ?? SAYEGH_V2_TOOL;
    const reply = await promptsOverviewWith(await createServiceClient(), tool);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: PROMPTS_COPY.unavailable }, { status: 503, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  const gate = await requireStaff("settings.write");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return notSuperAdmin();
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: PROMPTS_COPY.body }, { status: 400, headers: NO_STORE });
  }
  const checked = checkPromptAdd(raw);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400, headers: NO_STORE });
  try {
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("ai_prompt_add", promptAddArgs(checked.value, gate.userId));
    const reply = promptAddReply(checked.value, data, error);
    if (reply.audit) {
      await logAdminAction({ actorId: gate.userId, action: reply.audit.action, targetType: "ai_prompt", targetId: reply.audit.targetId, metadata: reply.audit.metadata });
    }
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: PROMPTS_COPY.unavailable }, { status: 503, headers: NO_STORE });
  }
}
