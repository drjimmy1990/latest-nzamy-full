/**
 * answerPresentation.ts — owner v3 (01/09 item 3, «قرار أحدث صريح», 11 Dec
 * 2026): an INDIVIDUAL gets a practical, simplified answer that shows no text
 * of an article or a judicial principle; the references and their check stay
 * in the background. He must not GET them either — not on his screens, not in
 * an export, not in any reply he can reach. The professional keeps everything.
 * Owner v9 (16 Dec 2026, QA13-06 / OWN16-09): the same holds for every account
 * that is not a lawyer or a law firm — business, government, NGO, provider.
 *
 * ONE POLICY, decided on the server:
 *   answerPresentationFor   the viewer's account type → "practical" | "full".
 *                           FAILS CLOSED: only a positively read type of the
 *                           FULL list gets "full"; an individual, a signed-out
 *                           visitor, a null / empty / unknown type and a
 *                           failed profile read are all "practical".
 *   presentationForViewer   the same, with the owner's exception (OWN16-23,
 *                           owner v9, 16 Dec 2026): the people of a company, a
 *                           government body or an association whose legal
 *                           department, lawyer or adviser the TEAM verified get
 *                           the full level (full_answers_verified_at, 20270119_55,
 *                           read by entityFullAnswersServer.ts). The entity's own
 *                           word (has_legal_dept, service_model) is never read. A
 *                           mark that is off, missing or unreadable → practical.
 *
 * ONE STRIP, applied at every point a stored or fresh run reaches a practical
 * viewer (the runs API, «سجلّي», the external API):
 *   presentRunFor           full → the same object; practical → a COPY with
 *                           `citations: []`, every [S…] marker removed from
 *                           every text of the output (all marker forms), the
 *                           source lists (`consulted_sources`,
 *                           `citation_check`, `cited`, …) dropped, and
 *                           `output.practical = true` so every screen reads
 *                           the server's decision. The stored row is never
 *                           changed: the citations stay in ai_runs for the
 *                           background check.
 *                           The library's own assistant is exempt: it belongs
 *                           to the separate «المكتبة للمهنيين فقط» item.
 *
 * Dispatch checks practical answers against their sources. Earlier runs
 * have only source links, so remove explicitly labelled quotes on read.
 * Plain names and numbers («وفق المادة ٨٠ من نظام العمل») are allowed.
 *
 * Pure: relative imports only (type-only for Supabase), so `node --test` runs it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeCitationMarkers, stripCitationMarkers } from "./citationMarkers.ts";
import { legacyPracticalAnswer, practicalContractText } from "./practicalAnswer.ts";
import { isLibraryAiTool } from "../library/readQuota.ts";

export type AnswerPresentation = "practical" | "full";

/**
 * The account types that keep the texts and the sources: a lawyer (a consultant
 * is a `lawyer` account with practice_kind "consultant"), a law firm, the staff.
 * Everything else is practical.
 */
export const FULL_ANSWER_TYPES: readonly string[] = Object.freeze([
  "lawyer",
  "firm",
  "admin",
]);

/** The viewer's account type → how he gets an AI answer. Anything not positively a FULL type is practical. */
export function answerPresentationFor(userType: unknown): AnswerPresentation {
  return typeof userType === "string" && FULL_ANSWER_TYPES.includes(userType) ? "full" : "practical";
}

/** A `profiles.user_type` read → the presentation; an error, no row or no type is practical. */
export function presentationFromProfileRead(
  read: { data?: unknown; error?: unknown } | null | undefined,
): AnswerPresentation {
  if (!read || read.error) return "practical";
  const data = read.data as { user_type?: unknown } | null | undefined;
  return answerPresentationFor(data?.user_type);
}

/** Is this person the owner, or an accepted active member, of an entity the team verified? */
export type EntityMarkReader = (userId: string) => Promise<boolean>;

/**
 * The viewer's presentation: his own account type, else the team's mark on an
 * entity he belongs to. A type that was not read is practical whatever the mark
 * says, and a caller that passes no reader gets the type's answer alone.
 */
export async function presentationForViewer(userType: unknown, userId: string, entityMark?: EntityMarkReader): Promise<AnswerPresentation> {
  if (answerPresentationFor(userType) === "full") return "full";
  if (!entityMark || typeof userType !== "string" || !userType) return "practical";
  try {
    return (await entityMark(userId)) === true ? "full" : "practical";
  } catch {
    return "practical";
  }
}

/**
 * The word the workflows write for. They answer an "individual" practically and
 * every other account type in full, so a practical reader is always sent as
 * "individual" (owner v9, 16 Dec 2026), and a verified entity's member who holds an
 * individual account is sent as the company's.
 */
export function workflowRoleFor(userType: string, presentation: AnswerPresentation): string {
  if (presentation === "practical") return "individual";
  return userType === "individual" ? "corporate" : userType;
}

/** The signed-in viewer's presentation from his own profile row (and the mark). Any failure is practical. */
export async function readViewerPresentation(client: SupabaseClient, userId: string, entityMark?: EntityMarkReader): Promise<AnswerPresentation> {
  try {
    const read = await client.from("profiles").select("user_type").eq("id", userId).maybeSingle();
    if (presentationFromProfileRead(read) === "full") return "full";
    return await presentationForViewer(read.error ? null : (read.data as { user_type?: unknown } | null)?.user_type, userId, entityMark);
  } catch {
    return "practical";
  }
}

/** A text without any source marker, whatever form the model wrote it in. */
export function practicalText(text: string): string {
  return stripCitationMarkers(normalizeCitationMarkers(text));
}

/** Output keys that list sources or link to them: never sent to a practical viewer. */
const SOURCE_KEYS: ReadonlySet<string> = new Set([
  "citations",
  "consulted_sources",
  "citation_check",
  "cited",
  "sources",
  "source_ids",
]);
const MAX_DEPTH = 8;

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function stripValue(value: unknown, depth: number, clean: (text: string) => string): unknown {
  if (typeof value === "string") return clean(value);
  if (depth > MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.map((v) => stripValue(v, depth + 1, clean));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SOURCE_KEYS.has(k)) continue;
      out[k] = k === "answer" && typeof v === "string" ? legacyPracticalAnswer(practicalText(v)) : stripValue(v, depth + 1, clean);
    }
    return out;
  }
  return value;
}

/**
 * A run (a stored row, a list row, a POST reply body) as a practical viewer
 * gets it: a new object, the input untouched. `citations` becomes [] where the
 * run carries the key; an object output is stripped and stamped
 * `practical: true`; a text output loses its markers. A simplified contract's
 * clauses also lose an article's quoted text, and nothing of their own.
 */
export function practicalRunView<T extends object>(run: T, tool?: unknown): T {
  const r = run as Record<string, unknown>;
  const clean = (tool ?? r.tool) === "simple-contract" ? (text: string) => practicalContractText(practicalText(text)) : practicalText;
  const out: Record<string, unknown> = { ...r };
  if (Object.prototype.hasOwnProperty.call(r, "citations")) out.citations = [];
  if (Object.prototype.hasOwnProperty.call(r, "output")) {
    if (isPlainObject(r.output)) out.output = { ...(stripValue(r.output, 1, clean) as Record<string, unknown>), practical: true };
    else if (typeof r.output === "string") out.output = legacyPracticalAnswer(practicalText(r.output));
  }
  return out as T;
}

/**
 * The one helper every read path calls: full → the same object; practical →
 * practicalRunView, except for the library's own assistant (its own item).
 */
export function presentRunFor<T extends object>(run: T, tool: unknown, presentation: AnswerPresentation): T {
  if (presentation === "full") return run;
  if (isLibraryAiTool(tool) || isLibraryAiTool((run as { tool?: unknown }).tool)) return run;
  return practicalRunView(run, tool);
}

/** True when the server stamped this output practical. */
export function isPracticalOutput(output: unknown): boolean {
  return isPlainObject(output) && output.practical === true;
}

const isFoundText = (e: unknown): boolean => {
  const kind = isPlainObject(e) ? e.kind : null;
  return kind === "law" || kind === "principle";
};

/**
 * The waiting screen's events for this viewer: a practical viewer does not
 * get the titles of the texts that were found (kinds `law` / `principle`).
 */
export function practicalProgressEvents<T extends { kind?: unknown }>(events: T[], presentation: AnswerPresentation): T[] {
  if (presentation === "full") return events;
  return events.filter((e) => !isFoundText(e));
}

/**
 * A progress reply (GET /api/v1/ai/runs/progress, /runs/<id>/events) as this
 * viewer gets it. Nothing to hide → the same body, no read. Otherwise the
 * viewer's type and the run's tool (his own run only) are read: a practical
 * viewer loses the `law` / `principle` titles, unless the run is the library's
 * own assistant. A failed read hides them.
 */
export async function progressBodyFor(
  client: SupabaseClient,
  userId: string,
  runId: unknown,
  body: Record<string, unknown>,
  entityMark?: EntityMarkReader,
): Promise<Record<string, unknown>> {
  const events = body.events;
  if (!Array.isArray(events) || !events.some(isFoundText)) return body;
  const presentation = await readViewerPresentation(client, userId, entityMark);
  if (presentation === "full") return body;
  if (typeof runId === "string" && runId) {
    try {
      const run = await client.from("ai_runs").select("tool").eq("id", runId).eq("user_id", userId).maybeSingle();
      if (!run.error && isLibraryAiTool((run.data as { tool?: unknown } | null)?.tool)) return body;
    } catch {
      // hidden below
    }
  }
  return { ...body, events: practicalProgressEvents(events as Array<{ kind?: unknown }>, presentation) };
}

/**
 * The citation sheet (source-preview): a practical viewer may preview a text
 * only when the library's own assistant cited it (that is the library item);
 * a text cited by his practical tools is never shown to him.
 */
export function sourcePreviewAllowedFor(runs: ReadonlyArray<{ tool?: unknown }>, presentation: AnswerPresentation): boolean {
  if (presentation === "full") return runs.length > 0;
  return runs.some((r) => isLibraryAiTool(r.tool));
}
