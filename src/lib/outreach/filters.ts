/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): the contact filters.
 *
 * One shape for the list, the pick and the campaign's saved filters. The
 * database applies them in ONE place, `public.outreach_search` (migration
 * 20261230_10); this file only cleans what a client sends so the function
 * receives known keys with well-formed values. An unknown key or a malformed
 * value inside the filters is dropped; filters that are not an object, or are
 * over FILTERS_INPUT_MAX, are an error (a 400 — review M13: never a silent
 * "no filter", which would list and pick everyone).
 *
 * Pure, imports only its sibling by relative `.ts` path, so `node --test`
 * loads it directly and the routes and the page share it.
 */
import { isRegionCode } from "./saudiRegions.ts";
import type { RegionCode } from "./saudiRegions.ts";

export type OutreachFilters = {
  q?: string;
  regions?: RegionCode[];
  cities?: string[];
  kind?: "any" | "lawyer" | "firm";
  membership?: string[];
  verification?: string[];
  sources?: string[];
  sent?: "any" | "never" | "ever";
  sentCountMin?: number;
  sentCountMax?: number;
  lastSentBefore?: string; // YYYY-MM-DD (Riyadh calendar)
  lastSentAfter?: string; // YYYY-MM-DD
  template?: string;
  /** Only with a template; absent → "not_sent" (review C1). */
  templateMode?: "sent" | "not_sent";
  /** "stop" needs 20261231_20; those contacts are opted out, so the list sends includeOptedOut with it. */
  replied?: "any" | "none" | "any_reply" | "video_brochure" | "call_request" | "text" | "stop";
  registered?: "any" | "yes" | "no";
  includeOptedOut?: boolean; // list view only; pick always excludes
  /**
   * Only the opted-out (20261231_20). The list sends it with includeOptedOut.
   * The pick drops includeOptedOut and KEEPS this key, so «هم فقط» matches no
   * row; dropping it there too would pick everyone who is not opted out.
   */
  optedOutOnly?: boolean;
  order?: "name" | "last_sent_desc" | "created_desc";
};

const Q_CAP = 100;
const ITEM_CAP = 200;
const CITIES_MAX = 300;
const LIST_MAX = 50;
const COUNT_MAX = 1_000_000;
/** The longest filters object read, as JSON (search and pick bodies). */
export const FILTERS_INPUT_MAX = 16_000;

const KINDS = ["any", "lawyer", "firm"] as const;
const SENT = ["any", "never", "ever"] as const;
const TEMPLATE_MODES = ["sent", "not_sent"] as const;
const REPLIED = ["any", "none", "any_reply", "video_brochure", "call_request", "text", "stop"] as const;
const REGISTERED = ["any", "yes", "no"] as const;
const ORDERS = ["name", "last_sent_desc", "created_desc"] as const;
const SOURCES = ["gold", "firms", "generic", "manual"] as const;

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

function text(v: unknown, cap: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/[​-‏‪-‮⁦-⁩﻿]/g, "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, cap) : undefined;
}

function list(v: unknown, max: number): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  for (const x of v) {
    const s = text(x, ITEM_CAP);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out.length ? out : undefined;
}

function count(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(Math.floor(n), COUNT_MAX);
}

function day(v: unknown): string | undefined {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 2000 && y <= 2100 ? v : undefined;
}

/** Known keys with well-formed values only; everything else is dropped. */
export function sanitizeFilters(x: unknown): OutreachFilters {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return {};
  const o = x as Record<string, unknown>;
  const f: OutreachFilters = {};

  const q = text(o.q, Q_CAP);
  if (q) f.q = q;

  if (Array.isArray(o.regions)) {
    const regions = [...new Set(o.regions.filter(isRegionCode))];
    if (regions.length) f.regions = regions;
  }
  const cities = list(o.cities, CITIES_MAX);
  if (cities) f.cities = cities;
  const kind = oneOf(o.kind, KINDS);
  if (kind) f.kind = kind;
  const membership = list(o.membership, LIST_MAX);
  if (membership) f.membership = membership;
  const verification = list(o.verification, LIST_MAX);
  if (verification) f.verification = verification;
  if (Array.isArray(o.sources)) {
    const sources = [...new Set(o.sources.filter((s): s is string => oneOf(s, SOURCES) !== undefined))];
    if (sources.length) f.sources = sources;
  }

  const sent = oneOf(o.sent, SENT);
  if (sent) f.sent = sent;
  const min = count(o.sentCountMin);
  if (min !== undefined) f.sentCountMin = min;
  const max = count(o.sentCountMax);
  if (max !== undefined) f.sentCountMax = max;
  const before = day(o.lastSentBefore);
  if (before) f.lastSentBefore = before;
  const after = day(o.lastSentAfter);
  if (after) f.lastSentAfter = after;

  const template = text(o.template, 512);
  if (template) {
    f.template = template;
    // Review C1 (2026-12-07): a template with no (or an unknown) mode means
    // «لم يُرسل لهم» — what the page's dropdown shows by default and what
    // outreach_search reads when the mode is absent. Written out so the
    // client, this file and the SQL never disagree again.
    f.templateMode = oneOf(o.templateMode, TEMPLATE_MODES) ?? "not_sent";
  }

  const replied = oneOf(o.replied, REPLIED);
  if (replied) f.replied = replied;
  const registered = oneOf(o.registered, REGISTERED);
  if (registered) f.registered = registered;
  if (o.includeOptedOut === true) f.includeOptedOut = true;
  if (o.optedOutOnly === true) f.optedOutOnly = true;
  const order = oneOf(o.order, ORDERS);
  if (order) f.order = order;
  return f;
}

/**
 * A request body's `filters` (contacts/search, contacts/pick) → clean filters.
 * Absent or null → {} (no filter asked for). Not an object, or longer than
 * FILTERS_INPUT_MAX as JSON → an Arabic error the route answers with a 400
 * (review M13: the list and the pick must never quietly drop the filters).
 */
export function parseFiltersInput(x: unknown): { filters: OutreachFilters } | { error: string } {
  if (x === undefined || x === null) return { filters: {} };
  if (typeof x !== "object" || Array.isArray(x)) return { error: "الفلاتر غير صالحة" };
  let size: number;
  try {
    size = JSON.stringify(x).length;
  } catch {
    return { error: "الفلاتر غير صالحة" };
  }
  if (size > FILTERS_INPUT_MAX) return { error: "الفلاتر أطول من المسموح. قلّل المدن أو القوائم المختارة." };
  return { filters: sanitizeFilters(x) };
}
