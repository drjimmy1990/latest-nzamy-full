/**
 * Outreach contacts routes (contacts POST, contacts/search, contacts/pick,
 * contacts/[id] PATCH): the pure checks of their input, so `node --test`
 * executes them (./contactsInput.test.ts). The routes import next/server and
 * cannot load there.
 */
import { normalizeSaudiMobile, sanitizeContactInput, type OutreachContactInput } from "../../../../../../lib/outreach/contactImport.ts";
import { parseFiltersInput, type OutreachFilters } from "../../../../../../lib/outreach/filters.ts";

/** The list's page size: default 50, at most 200. */
export const LIST_DEFAULT = 50;
export const LIST_MAX = 200;
const OFFSET_MAX = 1_000_000;
/** One pick: 1..500 contacts (a campaign takes at most 500). */
export const PICK_MAX = 500;
const NOTE_MAX = 500;

function intField(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v)) return fallback;
  return Math.min(Math.max(v, min), max);
}

/**
 * POST contacts/search { filters, limit, offset } → clean values (review M2:
 * the list's search left the URL). A malformed limit / offset falls back as
 * the old GET's did; filters that are not an object or are over the cap are
 * an Arabic error (a 400, review M13).
 */
export function parseSearch(body: unknown): { filters: OutreachFilters; limit: number; offset: number } | { error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  const parsed = parseFiltersInput(b.filters);
  if ("error" in parsed) return parsed;
  return {
    filters: parsed.filters,
    limit: intField(b.limit, LIST_DEFAULT, 1, LIST_MAX),
    offset: intField(b.offset, 0, 0, OFFSET_MAX),
  };
}

/** { phone, name, city? } → a manual contact row (source manual), or an Arabic error. */
export function parseManualAdd(body: unknown): OutreachContactInput | { error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  const phone = normalizeSaudiMobile(b.phone);
  if (!phone) return { error: "اكتب رقم جوال سعودياً صحيحاً (يبدأ بـ 05 أو +9665)" };
  const row = sanitizeContactInput({
    phone_e164: phone,
    full_name: b.name,
    city_raw: typeof b.city === "string" ? b.city : null,
    is_lawyer: false,
    is_firm: false,
    source: "manual",
    extra: {},
  });
  if (!row) return { error: "بيانات غير صالحة" };
  if (!row.full_name) return { error: "اكتب الاسم" };
  return row;
}

/**
 * { filters, limit, random } → what outreach_search is called with. The pick
 * ALWAYS excludes opted-out contacts, whatever the filters say.
 */
export function parsePick(body: unknown): { filters: OutreachFilters; limit: number; random: boolean } | { error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  const limit = b.limit;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > PICK_MAX) {
    return { error: `العدد بين 1 و${PICK_MAX}` };
  }
  const parsed = parseFiltersInput(b.filters);
  if ("error" in parsed) return parsed;
  const filters = parsed.filters;
  delete filters.includeOptedOut;
  // optedOutOnly stays (20261231_20): without includeOptedOut it matches no row,
  // so «هم فقط» picks nobody instead of silently picking everyone else.
  return { filters, limit, random: b.random === true };
}

export type OptOutInput = { optedOut: boolean; note: string | null | undefined };

/** { optedOut, note? } → the request, or an Arabic error. `note` undefined: leave it as it is. */
export function parseOptOut(body: unknown): OptOutInput | { error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  if (typeof b.optedOut !== "boolean") return { error: "حدّد الإيقاف أو الإعادة" };
  if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return { error: "الملاحظة غير صالحة" };
  const note = typeof b.note === "string" ? b.note.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX) || null : b.note === null ? null : undefined;
  return { optedOut: b.optedOut, note };
}

export type OptOutState = { opted_out_at: string | null; opt_out_source: string | null; opt_out_note: string | null };

/**
 * The contact's new opt-out columns.
 *   - opt out: a contact already out keeps its time and source (a lawyer's
 *     own «إيقاف» stays his); a new one is `manual`, now.
 *   - back in: time and source cleared, the note is the one sent (or none).
 *     A contact who opted out HIMSELF (button / reply) comes back only with a
 *     written reason — the note is the record of why he may be messaged
 *     again (ruling, builder A report).
 */
export function optOutPatch(current: OptOutState, input: OptOutInput, nowIso: string): OptOutState | { error: string } {
  if (input.optedOut) {
    const already = current.opted_out_at !== null;
    return {
      opted_out_at: already ? current.opted_out_at : nowIso,
      opt_out_source: already ? (current.opt_out_source ?? "manual") : "manual",
      opt_out_note: input.note === undefined ? current.opt_out_note : input.note,
    };
  }
  const selfOut = current.opted_out_at !== null && (current.opt_out_source === "button" || current.opt_out_source === "reply");
  if (selfOut && !input.note) {
    return { error: "هذا المحامي طلب إيقاف الرسائل بنفسه. اكتب سبب إعادته في الملاحظة." };
  }
  // the reason for bringing him back stays on the row (and in the audit row)
  return { opted_out_at: null, opt_out_source: null, opt_out_note: input.note ?? null };
}

/** outreach_search's rows without the window `total` column, and the total. */
export function splitTotal<T extends { total?: unknown }>(rows: T[] | null | undefined): { rows: Omit<T, "total">[]; total: number | null } {
  const list = rows ?? [];
  const first = list[0]?.total;
  const total = typeof first === "number" ? first : typeof first === "string" && /^\d+$/.test(first) ? Number(first) : null;
  return {
    rows: list.map(({ total: _t, ...rest }) => {
      void _t;
      return rest;
    }),
    total,
  };
}
