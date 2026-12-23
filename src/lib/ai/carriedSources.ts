/**
 * carriedSources.ts — library texts that one run of a conversation hands to the next
 * («الصائغ المرحلي», sayeghStaged.ts): the texts he approved are the ones the memo is
 * written from, checked against and refined with, under the same numbers.
 *
 * A run that hands its texts on keeps them in ai_runs.source_ids (`given`), which only the
 * server reads; a citation shown to the user leaves them out (runCore.mapCitations).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PackageSource, SourceKind, SourceRef } from "./retrieval.ts";
import type { CarryPlan } from "./sayeghStaged.ts";

/** A text as the model is sent it; «own» is one the lawyer pasted. */
export type SentSource = Omit<PackageSource, "kind"> & { kind: SourceKind | "own" };
export type SentRef = Omit<SourceRef, "kind"> & { kind: SourceKind | "own" };
export interface Sent {
  sources: SentSource[];
  map: Record<string, SentRef>;
}
type Kept = SentRef & { given: { title: string; text: string } };

const isKept = (v: unknown): v is Kept => {
  const given = (v as { given?: { title?: unknown; text?: unknown } } | null)?.given;
  return typeof given?.title === "string" && typeof given.text === "string";
};

/** The source map with each text beside its reference, to be stored on the run. */
export function keptTexts(sent: Sent): Record<string, Kept> {
  return Object.fromEntries(sent.sources.map((s) => [s.sid, { ...sent.map[s.sid], given: { title: s.title, text: s.text } }]));
}

/** The texts a run was sent, read back from what it keeps; null when one of them was not kept. */
export function sentTexts(stored: unknown): SentSource[] | null {
  if (!stored || typeof stored !== "object") return null;
  const all = Object.entries(stored as Record<string, unknown>);
  if (!all.every(([, kept]) => isKept(kept))) return null;
  return (all as Array<[string, Kept]>).map(([sid, { kind, given }]) => ({ sid, kind, title: given.title, text: given.text }));
}

/** The plan's texts, or null when they cannot all be read. */
export async function readCarried(admin: SupabaseClient, userId: string, plan: CarryPlan): Promise<Sent | null> {
  const { data, error } = await admin.from("ai_runs").select("source_ids").eq("id", plan.runId).eq("user_id", userId).maybeSingle();
  const stored = (data as { source_ids?: unknown } | null)?.source_ids;
  if (error || !stored || typeof stored !== "object") return null;
  const all = stored as Record<string, unknown>;
  const out: Sent = { sources: [], map: {} };
  const sids = plan.sids ?? Object.keys(all).filter((sid) => !plan.drop.includes(sid));
  for (const [n, from] of sids.entries()) {
    const kept = all[from];
    if (!isKept(kept)) return null;
    const { given, ...ref } = kept;
    const sid = plan.sids ? `S${n + 1}` : from;
    out.sources.push({ sid, kind: ref.kind, title: given.title, text: given.text });
    out.map[sid] = ref;
  }
  for (const { sid, text, sent, ...ref } of plan.added) {
    out.sources.push({ sid, kind: ref.kind, title: sent ?? ref.title, text });
    out.map[sid] = ref;
  }
  return out;
}

/** What a search found after the carried texts, each once, in one numbering. An article's own text and a part of its bylaw share an id, so the title tells them apart. */
export function withCarried(carried: Sent, found: Sent): Sent {
  const key = (r: SentRef) => `${r.kind}|${r.id}|${r.title}`;
  const have = new Set(Object.values(carried.map).map(key));
  const out: Sent = { sources: [...carried.sources], map: { ...carried.map } };
  for (const s of found.sources) {
    const ref = found.map[s.sid];
    if (!ref || have.has(key(ref))) continue;
    const sid = `S${out.sources.length + 1}`;
    out.sources.push({ ...s, sid });
    out.map[sid] = ref;
  }
  return out;
}
