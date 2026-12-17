import { requireStaff } from "@/lib/access-control";
import { isUuid } from "@/lib/admin/viewAsCore";
import {
  ENTITY_LEVEL_ANSWER,
  ENTITY_LEVEL_DONE_AR,
  ENTITY_LEVEL_NOT_READY,
  ENTITY_LEVEL_OWNER_NOTICE_AR,
  parseEntityLevelBody,
} from "@/lib/ai/entityAnswerLevel";
import { noStore } from "@/lib/auth/staffMfaRoute";
import { recordNotification } from "@/lib/notify";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * /api/v1/admin/users/[id]/full-answers — OWN16-23 (owner v9, 16 Dec 2026): the team
 * verifies that a company, a government body or an association has a legal
 * department, a lawyer or an adviser, and its people get the professional AI level.
 *
 *   GET   the entity this account owns and its mark (`entity` null: it owns none)
 *   POST  { on, reason }
 *
 * Whoever may decide a verification (verifications.decide), never for his own entity.
 * public.entity_full_answers_set() (20270119_55) checks the actor again and writes
 * the audit row with the reason in the same transaction.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
const missingFunction = (code: string | undefined) => code === "PGRST202" || code === "42883";

export async function GET(_request: Request, { params }: Params) {
  const gate = await requireStaff("verifications.decide");
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (!isUuid(id)) return noStore({ error: "حساب غير صالح" }, 400);
  const db = await createServiceClient();
  const { data, error } = await db.rpc("entity_full_answers_state", { p_owner: id });
  if (error) {
    if (missingFunction(error.code)) return noStore({ entity: null, ready: false });
    console.error("[admin/users/full-answers] reading the entity failed:", error.code);
    return noStore({ error: "تعذّر قراءة حالة الإدارة القانونية الآن." }, 503);
  }
  return noStore({ entity: data ?? null, ready: true });
}

export async function POST(request: Request, { params }: Params) {
  const gate = await requireStaff("verifications.decide");
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (!isUuid(id)) return noStore({ error: "حساب غير صالح" }, 400);
  const input = parseEntityLevelBody(await request.json().catch(() => null));
  if (!input) return noStore({ error: ENTITY_LEVEL_ANSWER.invalid.error }, 400);

  const db = await createServiceClient();
  const { data, error } = await db.rpc("entity_full_answers_set", {
    p_actor: gate.userId,
    p_owner: id,
    p_on: input.on,
    p_reason: input.reason,
  });
  if (error) {
    if (missingFunction(error.code)) return noStore(ENTITY_LEVEL_NOT_READY, 503);
    console.error("[admin/users/full-answers] the change failed:", error.code);
    return noStore({ error: "تعذّر الحفظ الآن. لم يتغيّر شيء." }, 503);
  }
  const state = input.on ? "on" : "off";
  if (data === "ok") {
    await recordNotification({ userId: id, ...ENTITY_LEVEL_OWNER_NOTICE_AR[state], href: "/settings?tab=entity" });
  }
  if (data === "ok" || data === "unchanged") return noStore({ ok: true, message: ENTITY_LEVEL_DONE_AR[state] });
  const answer = ENTITY_LEVEL_ANSWER[String(data)];
  return noStore({ error: answer?.error ?? "تعذّر الحفظ. لم يتغيّر شيء." }, answer?.status ?? 500);
}
