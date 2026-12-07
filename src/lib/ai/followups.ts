/**
 * followups.ts — batch l28 Track F: the two or three questions the model
 * suggests after an answer of quick-answer, the assistant or the library
 * assistant (n8n/ai/workflows.mjs FOLLOWUPS_RULE / FOLLOWUP_SPLIT), stored as
 * the output's `followups`. The same rule here as in the workflow's parser, and
 * again wherever they are drawn: at most three, each a short line, never a
 * link, a brace, a tag or a source marker (a suggestion cites nothing). A bad
 * item is dropped, never repaired.
 *
 * Pure and import-free, so tools.ts, the pages and `node --test` share it.
 */

/** The output's key (runCore skips it when it collects citations). */
export const FOLLOWUPS_KEY = "followups";
export const FOLLOWUPS_MAX = 3;
export const FOLLOWUP_MAX_CHARS = 120;

const LINK = /(?:https?:\/\/|www\.)|[a-z0-9-]+\.(?:com|net|org|sa|gov|edu|io|me|ly|info)\b/i;
const BAD_CHARS = /[{}<>]/;
const MARKER = /[[［【]\s*[Ss]\s*[0-9٠-٩]/;

/** The suggestions worth showing, in order: trimmed, each once, three at most; [] for anything else. */
export function cleanFollowups(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const q = item.replace(/\s+/g, " ").trim();
    if (q.length < 3 || q.length > FOLLOWUP_MAX_CHARS) continue;
    if (LINK.test(q) || BAD_CHARS.test(q) || MARKER.test(q)) continue;
    if (out.includes(q)) continue;
    out.push(q);
    if (out.length >= FOLLOWUPS_MAX) break;
  }
  return out;
}

/** `base` with the cleaned suggestions, or `base` itself when none is left (no empty key). */
export function withFollowups(base: Record<string, unknown>, raw: unknown): Record<string, unknown> {
  const followups = cleanFollowups(raw);
  return followups.length > 0 ? { ...base, [FOLLOWUPS_KEY]: followups } : base;
}
