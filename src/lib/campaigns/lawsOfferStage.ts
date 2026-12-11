/**
 * lawsOfferStage.ts — the /laws-offer welcome offer in three stages (batch
 * l28, Track O; owner package of 6 Dec 2026, section ٥, and his 3-stage HTML
 * spec «معاينة_عرض_المكتبة_المتدرج_3_مراحل_laws_offer.html»).
 *
 * ONE stored start, platform_settings.laws_offer_stage1_starts_at, written
 * only by the SQL setter public.laws_offer_set_stage1_start (20261229_10).
 * While it is absent or unreadable the stage is `legacy`: everything behaves
 * exactly as before l28 (LAWYER30, the campaign row's own dates). Legacy is
 * ONLY the empty key.
 *
 *   free     (−∞, start + 10 d)   0 SAR — the LAWYER30 coupon; a start set a
 *            day or two early is already `free` (the offer is free today)
 *   paid150  [start + 10 d, start + 40 d)   150 SAR net (the price book)
 *   paid300  [start + 40 d, ∞)   300 SAR net, no countdown
 *
 * Asia/Riyadh has no daylight saving, so a day is always 24 hours: the
 * boundaries are plain millisecond sums. The SQL twin
 * public.laws_offer_stage_at(start, at) uses `240 / 960 * interval '1 hour'`, the
 * same instants; both sides are tested at the same boundaries.
 *
 * l30 (owner package v3, 11 Dec 2026, item 5: free until 31 Dec 2026, 150
 * from 1 Jan 2027, the 300 date not decided): the stages now follow explicit
 * instants, two more keys written by the SQL setter
 * public.laws_offer_set_stage_dates (20270107_30):
 *   laws_offer_stage2_starts_at — the paid150 start = the free stage's
 *     exclusive end; unset → start + 10 days (the l28 rule, so code and SQL
 *     agree whichever is deployed first);
 *   laws_offer_stage3_starts_at — the paid300 start; unset (JSON null) →
 *     paid150 has NO end: never an automatic move to 300.
 * The stage on `now` is lawsOfferStageBetween, twin of
 * public.laws_offer_stage_between; public.laws_offer_stage reads the same
 * three keys. lawsOfferStageAt / laws_offer_stage_at keep the l28 durations
 * and are no longer what any surface reads.
 *
 * Pure: no imports, so `node --test`, the browser and the price book load it.
 */

export type LawsOfferStage = "legacy" | "free" | "paid150" | "paid300";
export const LAWS_OFFER_STAGES: readonly LawsOfferStage[] = Object.freeze(["legacy", "free", "paid150", "paid300"] as const);

/** The platform_settings key (interface shared with the SQL and the admin snippet). */
export const LAWS_OFFER_STAGE1_SETTING_KEY = "laws_offer_stage1_starts_at";
/** l30: the paid150 start, which is the free stage's exclusive end (ISO, UTC; set by laws_offer_set_stage_dates). */
export const LAWS_OFFER_STAGE2_SETTING_KEY = "laws_offer_stage2_starts_at";
/** l30: the paid300 start (ISO, UTC), or JSON null while the owner has not decided it. */
export const LAWS_OFFER_STAGE3_SETTING_KEY = "laws_offer_stage3_starts_at";
/** l30: every key the stage reads, in stage order. */
export const LAWS_OFFER_STAGE_SETTING_KEYS: readonly string[] = Object.freeze([
  LAWS_OFFER_STAGE1_SETTING_KEY,
  LAWS_OFFER_STAGE2_SETTING_KEY,
  LAWS_OFFER_STAGE3_SETTING_KEY,
]);
/** Stage 1 (free) lasts this many days from the start. */
export const LAWS_OFFER_FREE_DAYS = 10;
/** Stage 2 (150) ends this many days after the start; stage 3 (300) follows for good. */
export const LAWS_OFFER_PAID150_UNTIL_DAY = 40;

/** GET /api/v1/campaigns/laws-offer-stage */
export const LAWS_OFFER_STAGE_ENDPOINT = "/api/v1/campaigns/laws-offer-stage";

/** The price-book item sold in the paid stages (src/lib/pricing/priceBook.ts). */
export const LAWS_OFFER_ITEM_ID = "laws-offer";

const DAY_MS = 86_400_000;

export interface LawsOfferStageInfo {
  stage: LawsOfferStage;
  /** The stored start (ISO), null in legacy. */
  startsAt: string | null;
  /** When this stage ends (ISO, exclusive): free always; paid150 only once a paid300 start is set (l30). */
  endsAt: string | null;
}

/** l30: the three raw platform_settings values (jsonb; undefined when the row is absent). */
export interface LawsOfferStageSettings {
  stage1: unknown;
  stage2: unknown;
  stage3: unknown;
}

/** l30: platform_settings rows `{ key, value }` → the three raw values; anything unreadable is unset. */
export function lawsOfferStageSettingsFromRows(rows: unknown): LawsOfferStageSettings {
  const out: LawsOfferStageSettings = { stage1: undefined, stage2: undefined, stage3: undefined };
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    if (typeof r !== "object" || r === null) continue;
    const { key, value } = r as { key?: unknown; value?: unknown };
    if (key === LAWS_OFFER_STAGE1_SETTING_KEY) out.stage1 = value;
    else if (key === LAWS_OFFER_STAGE2_SETTING_KEY) out.stage2 = value;
    else if (key === LAWS_OFFER_STAGE3_SETTING_KEY) out.stage3 = value;
  }
  return out;
}

function isStageSettings(v: unknown): v is LawsOfferStageSettings {
  return typeof v === "object" && v !== null && !Array.isArray(v) && "stage1" in v && "stage2" in v && "stage3" in v;
}

const LEGACY: LawsOfferStageInfo = Object.freeze({ stage: "legacy", startsAt: null, endsAt: null });

/** An ISO instant WITH a zone — never a local time, never a bare date (the SQL setter writes UTC «…Z»). */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

/** platform_settings.value (jsonb) → the start in ms, or null (absent, null, not an ISO instant). */
export function parseStage1Start(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!ISO_INSTANT.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

export function lawsOfferStageAt(startMs: number | null, nowMs: number): LawsOfferStageInfo {
  if (startMs === null || !Number.isFinite(startMs) || !Number.isFinite(nowMs)) return { ...LEGACY };
  const startsAt = new Date(startMs).toISOString();
  const freeEnd = startMs + LAWS_OFFER_FREE_DAYS * DAY_MS;
  // before the start too: the offer is already free today (LAWYER30), and once the start is known
  // «مجاناً حتى … ثم ١٥٠» is the honest wording (coordinator, 7 Dec 2026)
  if (nowMs < freeEnd) return { stage: "free", startsAt, endsAt: new Date(freeEnd).toISOString() };
  const paidEnd = startMs + LAWS_OFFER_PAID150_UNTIL_DAY * DAY_MS;
  if (nowMs < paidEnd) return { stage: "paid150", startsAt, endsAt: new Date(paidEnd).toISOString() };
  return { stage: "paid300", startsAt, endsAt: null };
}

/**
 * The last instant inside an EXCLUSIVE end (ms − 1), NaN when unreadable. The
 * setter stores the free end as 20 Dec 00:00 Riyadh (the redeem function
 * accepts while now() < ends_at), so the day to name is 19 Dec; the older
 * «23:59:59» ends keep their own day. founderWindow.ts does the same.
 */
export function lastInstantMs(endsAt: string | null | undefined): number {
  if (typeof endsAt !== "string") return Number.NaN;
  const ms = Date.parse(endsAt);
  return Number.isFinite(ms) ? ms - 1 : Number.NaN;
}

/**
 * l30: the stage from explicit instants — twin of public.laws_offer_stage_between
 * (20270107_30), held to the same rows by src/app/l30-lawyer30-dates.test.ts.
 *   null start                  → legacy
 *   before the free end         → free (also before the start); the free end is
 *                                 the paid150 start, or start + 10 days when unset
 *   from the paid300 start      → paid300 (only when one is set)
 *   otherwise                   → paid150, ending at the paid300 start (null = no end)
 */
export function lawsOfferStageBetween(
  startMs: number | null,
  stage2Ms: number | null,
  stage3Ms: number | null,
  nowMs: number,
): LawsOfferStageInfo {
  if (startMs === null || !Number.isFinite(startMs) || !Number.isFinite(nowMs)) return { ...LEGACY };
  const startsAt = new Date(startMs).toISOString();
  const freeEnd = stage2Ms !== null && Number.isFinite(stage2Ms) ? stage2Ms : startMs + LAWS_OFFER_FREE_DAYS * DAY_MS;
  if (nowMs < freeEnd) return { stage: "free", startsAt, endsAt: new Date(freeEnd).toISOString() };
  const paid300 = stage3Ms !== null && Number.isFinite(stage3Ms) ? stage3Ms : null;
  if (paid300 !== null && nowMs >= paid300) return { stage: "paid300", startsAt, endsAt: null };
  return { stage: "paid150", startsAt, endsAt: paid300 === null ? null : new Date(paid300).toISOString() };
}

/**
 * The stage on `now` from the settings: the three raw values
 * (LawsOfferStageSettings, what readLawsOfferSetting answers since l30), or
 * the stage-1 start's raw value alone (no paid150 / paid300 key: free until
 * start + 10 days, then paid150 with no end).
 */
export function lawsOfferStageFromSetting(value: unknown, now: Date): LawsOfferStageInfo {
  const s: LawsOfferStageSettings = isStageSettings(value) ? value : { stage1: value, stage2: undefined, stage3: undefined };
  return lawsOfferStageBetween(parseStage1Start(s.stage1), parseStage1Start(s.stage2), parseStage1Start(s.stage3), now.getTime());
}

export type LawsOfferPaidStage = "paid150" | "paid300";

export function isPaidStage(stage: LawsOfferStage | null | undefined): stage is LawsOfferPaidStage {
  return stage === "paid150" || stage === "paid300";
}

export function isLawsOfferStage(v: unknown): v is LawsOfferStage {
  return typeof v === "string" && (LAWS_OFFER_STAGES as readonly string[]).includes(v);
}

/** The stage API's answer (amounts in halalas, VAT-exclusive net, total with VAT). */
export interface LawsOfferStageReply {
  stage: LawsOfferStage;
  endsAt: string | null;
  net: number;
  vatPercent: number;
  total: number;
  serverNow: string;
}

const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isInstant = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));

/** GET /api/v1/campaigns/laws-offer-stage, read defensively; null for anything unexpected (callers then show legacy). */
export function parseLawsOfferStageReply(body: unknown): LawsOfferStageReply | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (!isLawsOfferStage(b.stage)) return null;
  if (!isAmount(b.net) || !isAmount(b.total) || b.total < b.net) return null;
  if (b.vatPercent !== 0 && b.vatPercent !== 15) return null;
  if (!isInstant(b.serverNow)) return null;
  // free always ends; paid150 ends only once a paid300 start is set (l30); paid300 and legacy never
  const hasEnd = b.stage === "free" || (b.stage === "paid150" && b.endsAt !== null);
  if (hasEnd ? !isInstant(b.endsAt) : b.endsAt !== null) return null;
  if (!isPaidStage(b.stage) && (b.net !== 0 || b.total !== 0)) return null;
  return {
    stage: b.stage,
    endsAt: hasEnd ? (b.endsAt as string) : null,
    net: b.net,
    vatPercent: b.vatPercent,
    total: b.total,
    serverNow: b.serverNow,
  };
}
