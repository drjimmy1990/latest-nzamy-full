/**
 * entityFullAnswersServer.ts — OWN16-23 (owner v9, 16 Dec 2026; release 30): does
 * this person belong to a company, a government body or an association whose legal
 * department, lawyer or adviser the TEAM verified? public.entity_full_answers_of()
 * (20270119_55) answers for the entity's owner and for a member who accepted the
 * invitation and is active.
 *
 * Read with the service client, for the id the caller has already verified. Only a
 * clear «true» raises the level: an error, a missing function (the SQL not run
 * yet) or anything else is the practical level.
 */
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";

/** True or false; null when the mark could not be read; undefined before the SQL has run. */
export async function readEntityFullAnswers(userId: string): Promise<boolean | null | undefined> {
  try {
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("entity_full_answers_of", { p_user: userId });
    if (!error) return data === true;
    if (error.code === "PGRST202" || error.code === "42883") return undefined;
    console.error("[ai] reading the entity's verified mark failed:", error.code);
  } catch (err) {
    console.error("[ai] reading the entity's verified mark failed:", (err as { name?: string } | null)?.name ?? "error");
  }
  return null;
}

/** The EntityMarkReader every AI route passes. */
export async function entityFullAnswersOf(userId: string): Promise<boolean> {
  return (await readEntityFullAnswers(userId)) === true;
}
