/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): the contact filters.
 *
 * One shape for the list, the pick and the campaign's saved filters. The
 * database applies them in ONE place, `public.outreach_search` (migration
 * 20261230_10); this file only cleans what a client sends so the function
 * receives known keys with well-formed values. Anything unknown or malformed
 * is dropped, never an error: a stale bookmark still opens the list.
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
  templateMode?: "sent" | "not_sent";
  replied?: "any" | "none" | "any_reply" | "video_brochure" | "call_request" | "text";
  registered?: "any" | "yes" | "no";
  includeOptedOut?: boolean; // list view only; pick always excludes
  order?: "name" | "last_sent_desc" | "created_desc";
};

const Q_CAP = 100;
const ITEM_CAP = 200;
const CITIES_MAX = 300;
const LIST_MAX = 50;
const COUNT_MAX = 1_000_000;
/** The longest `filters=` query value read (URL-encoded JSON). */
export const FILTERS_PARAM_MAX = 16_000;

const KINDS = ["any", "lawyer", "firm"] as const;
const SENT = ["any", "never", "ever"] as const;
const TEMPLATE_MODES = ["sent", "not_sent"] as const;
const REPLIED = ["any", "none", "any_reply", "video_brochure", "call_request", "text"] as const;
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
    const mode = oneOf(o.templateMode, TEMPLATE_MODES);
    if (mode) f.templateMode = mode;
  }

  const replied = oneOf(o.replied, REPLIED);
  if (replied) f.replied = replied;
  const registered = oneOf(o.registered, REGISTERED);
  if (registered) f.registered = registered;
  if (o.includeOptedOut === true) f.includeOptedOut = true;
  const order = oneOf(o.order, ORDERS);
  if (order) f.order = order;
  return f;
}

/** The `filters=` query value (URL-decoded JSON) → clean filters; anything unreadable → {}. */
export function parseFiltersParam(raw: string | null | undefined): OutreachFilters {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > FILTERS_PARAM_MAX) return {};
  try {
    return sanitizeFilters(JSON.parse(raw));
  } catch {
    return {};
  }
}
