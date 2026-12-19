/**
 * _resolveFirmVisibility.ts — kept separate from _shared.ts (which pulls in
 * `@/lib/supabase/server` for `hydrateAuthorNames`) on purpose: that import
 * only resolves through Next's bundler alias, so a module that carries it
 * cannot be loaded by `node --test` directly. This file has no such import,
 * so `resolveFirmVisibilityFirmId` — the one piece of this route pair with
 * real branching logic worth a unit test — stays independently testable.
 * See `_resolveFirmVisibility.test.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A-33: a membership or case read that FAILED is said as a failure (status
 * 500), never as «لست عضوًا» — the route maps `status` and keeps 400 for the
 * real refusals.
 */
export const FIRM_CHECK_FAILED_AR = "تعذّر التحقق من عضويتك في المكتب الآن — لم يُحفظ شيء. أعد المحاولة.";
export type FirmRefusal = { error: string; status?: 500 };

/** Owner v10 (19 Dec 2026), R30 Q17: the office is told nothing of a case, or a card, that is not its own. */
export const PRIVATE_CASE_NOTE_AR = "هذه القضية ليست من قضايا المكتب، فلا تُشارك ملاحظتها معه. اجعل الملاحظة خاصة بك.";
export const PRIVATE_CARD_NOTE_AR = "بطاقة هذا الموكّل ليست من بطاقات المكتب، فلا تُشارك ملاحظتها معه. اجعل الملاحظة خاصة بك.";

/**
 * The firm the caller OWNS (null: he owns none). The firm account has one
 * space: a platform client's case sent to it carries no firm_id and is the
 * office's all the same (public.firm_account_case, 20270121_30).
 */
export async function readOwnFirmId(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ firmId: string | null } | { error: string; status: 500 }> {
  const { data, error } = await supabase.from("firm_profiles").select("id").eq("owner_user_id", userId).limit(1).maybeSingle();
  if (error) {
    console.error("[case rows] firm_profiles lookup failed:", error.message, error.code);
    return { error: FIRM_CHECK_FAILED_AR, status: 500 };
  }
  return { firmId: (data as { id?: string } | null)?.id ?? null };
}

/**
 * Resolves the `firm_id` a `visibility: "firm"` note should carry.
 *
 * A note's firm scope must match the CASE's own firm
 * (`service_requests.firm_id`), not just any firm the caller happens to be
 * active in right now: a lawyer active in two firms (A and B) who writes a
 * "firm" note on a case that belongs to firm A must not have it silently
 * filed under firm B because an unordered `firm_members` lookup picked B
 * first — that would leak the note to firm B's colleagues (who have no
 * relationship to this case) while hiding it from firm A's colleagues (who
 * should see it). So: when the case itself has a firm, the caller must be an
 * ACTIVE member of THAT firm — never a different one. A case with no firm is
 * nobody's but its people's, so a note on it is not shared with an office
 * (owner v10, 19 Dec 2026, R30 Q17; it used to take the writer's own firm) —
 * unless the caller is the firm account, whose cases are the office's.
 *
 * A case that cannot be confirmed right now — the lookup errored, or RLS hid
 * the row — must ALSO refuse rather than fall back to the unfiltered pick:
 * "unreadable" and "genuinely solo" are different facts and must not collapse
 * to the same branch. This matters for PATCH in particular — "case notes
 * updatable by author" has no `service_requests` check of its own (unlike the
 * insert policy), so a lawyer whose firm-A membership was later suspended can
 * still PATCH their own old note; if the case has since become unreadable to
 * them, guessing a firm here would be the same cross-firm leak the caller
 * lookup was built to prevent, just reached from the update side instead of
 * the insert side.
 */
export async function resolveFirmVisibilityFirmId(
  supabase: SupabaseClient,
  userId: string,
  caseId: string,
): Promise<{ firmId: string } | FirmRefusal> {
  const { data: caseRow, error: caseError } = await supabase
    .from("service_requests")
    .select("firm_id")
    .eq("id", caseId)
    .maybeSingle();

  if (caseError || !caseRow) {
    if (caseError) {
      console.error("[cases/notes] service_requests firm lookup failed:", caseError.message, caseError.code);
      return { error: "لا يمكن مشاركة الملاحظة مع المكتب — تعذّر التحقق من القضية.", status: 500 };
    }
    return { error: "لا يمكن مشاركة الملاحظة مع المكتب — تعذّر التحقق من القضية." };
  }

  const caseFirmId = (caseRow as { firm_id: string | null }).firm_id;
  if (!caseFirmId) {
    const own = await readOwnFirmId(supabase, userId);
    if ("error" in own) return own;
    return own.firmId ? { firmId: own.firmId } : { error: PRIVATE_CASE_NOTE_AR };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("firm_members")
    .select("firm_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .eq("firm_id", caseFirmId)
    .limit(1)
    .maybeSingle();
  if (membershipError) {
    console.error("[cases/notes] firm_members lookup failed:", membershipError.message, membershipError.code);
    return { error: FIRM_CHECK_FAILED_AR, status: 500 };
  }

  if (!membership?.firm_id) {
    return { error: "لا يمكن مشاركة الملاحظة مع المكتب لأنك لست عضوًا نشطًا في مكتب هذه القضية." };
  }
  return { firmId: membership.firm_id };
}

/**
 * Resolves the `firm_id` a `visibility: "case_team"` note carries (owner
 * decision ١٦٩, migration 20261017_41).
 *
 * A case team exists only on a FIRM case: it is the case's lead and filer plus
 * the `case_team_members` rows, each only while an active member of the
 * case's own firm (`public.case_team_user_ids`). So, stricter than the `firm`
 * scope above, there is no solo fallback: the case must carry a firm, and the
 * caller must be an active member of THAT firm. RLS (`case_note_scope_ok`)
 * enforces the same rule; this only turns the refusal into screen copy.
 */
export async function resolveCaseTeamFirmId(
  supabase: SupabaseClient,
  userId: string,
  caseId: string,
): Promise<{ firmId: string } | FirmRefusal> {
  const { data: caseRow, error: caseError } = await supabase
    .from("service_requests")
    .select("firm_id")
    .eq("id", caseId)
    .maybeSingle();

  if (caseError || !caseRow) {
    if (caseError) {
      console.error("[cases/notes] service_requests firm lookup failed:", caseError.message, caseError.code);
      return { error: "لا يمكن مشاركة الملاحظة مع فريق القضية — تعذّر التحقق من القضية.", status: 500 };
    }
    return { error: "لا يمكن مشاركة الملاحظة مع فريق القضية — تعذّر التحقق من القضية." };
  }

  const caseFirmId = (caseRow as { firm_id: string | null }).firm_id;
  if (!caseFirmId) {
    return { error: "هذه القضية ليست ضمن مكتب، فلا فريق لها. اجعل الملاحظة خاصة بك." };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("firm_members")
    .select("firm_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .eq("firm_id", caseFirmId)
    .limit(1)
    .maybeSingle();
  if (membershipError) {
    console.error("[cases/notes] firm_members lookup failed:", membershipError.message, membershipError.code);
    return { error: FIRM_CHECK_FAILED_AR, status: 500 };
  }
  if (!membership?.firm_id) {
    return { error: "لا يمكن مشاركة الملاحظة مع فريق القضية لأنك لست عضوًا نشطًا في مكتب هذه القضية." };
  }
  return { firmId: membership.firm_id };
}

/**
 * A-39: the `firm_id` a court row on a case (a stage, a deadline) carries.
 *
 * The row follows the CASE's firm (`service_requests.firm_id`, read by the
 * caller and passed in), and only while the caller is an active member of
 * that firm; otherwise the row is the owner's own (null). A firm is never
 * written that the caller is not an active member of. A case without a firm remains personal.
 *
 * A failed membership read refuses the write (status 500): no firm is guessed.
 */
export async function resolveCaseRowFirmId(
  supabase: SupabaseClient,
  userId: string,
  caseFirmId: string | null,
): Promise<{ firmId: string | null } | { error: string; status: 500 }> {
  if (!caseFirmId) return { firmId: null };
  const query = supabase
    .from("firm_members")
    .select("firm_id")
    .eq("user_id", userId)
    .eq("status", "active");

  const { data, error } = await query.eq("firm_id", caseFirmId).limit(1).maybeSingle();
  if (error) {
    console.error("[case rows] firm_members lookup failed:", error.message, error.code);
    return { error: FIRM_CHECK_FAILED_AR, status: 500 };
  }
  const firmId = (data as { firm_id?: string | null } | null)?.firm_id ?? null;
  return { firmId: firmId || null };
}

/**
 * The firm a task, a contract or a map on a case carries: the case's
 * (resolveCaseRowFirmId). On a case with no firm, none — except the firm
 * account's own, which are the office's as they always were (owner v10, 19 Dec
 * 2026, R30 Q17; the database agrees, public.firm_account_case).
 */
export async function resolveCaseFileFirmId(
  supabase: SupabaseClient,
  userId: string,
  caseFirmId: string | null,
): Promise<{ firmId: string | null } | { error: string; status: 500 }> {
  return caseFirmId ? resolveCaseRowFirmId(supabase, userId, caseFirmId) : readOwnFirmId(supabase, userId);
}
