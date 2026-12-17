import { NextResponse } from "next/server";
import { answerPresentationFor } from "@/lib/ai/answerPresentation";
import type { AnswerLevelReply } from "@/lib/ai/entityAnswerLevel";
import { readEntityFullAnswers } from "@/lib/ai/entityFullAnswersServer";
import { assertRole } from "@/lib/auth/assertRole";

/**
 * GET /api/v1/me/answer-level — OWN16-23: the CALLER's own AI level, and whether it
 * comes from an entity the team verified. For the words on the screens only: every AI
 * route reads the level again itself (presentationForViewer).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await assertRole();
  if (!auth.ok) return auth.response;
  const mark = await readEntityFullAnswers(auth.user.id);
  const reply: AnswerLevelReply = {
    level: answerPresentationFor(auth.userType) === "full" || (!!auth.userType && mark === true) ? "full" : "practical",
    entity: mark === undefined ? null : mark === null ? "unreadable" : mark,
  };
  return NextResponse.json(reply, { headers: { "Cache-Control": "private, no-store" } });
}
