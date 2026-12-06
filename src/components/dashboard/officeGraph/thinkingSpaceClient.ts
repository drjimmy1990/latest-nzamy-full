/**
 * thinkingSpaceClient.ts — the client of /api/v1/lawyer/thinking-space
 * (ENH-15, «مساحة التفكير الحر»).
 *
 * Same contract as the case board's client (caseFreeBoardService): the
 * space's version is the row's `updated_at`, kept as the exact string the
 * server sent; a save carries it and the server writes only if the space is
 * still at that version. Save errors are GraphSaveError, so the shared
 * autosave controller retries a blip and stops on a conflict or a refusal.
 *
 * Sharing (PATCH) changes the row too: it hands back the new version and this
 * client keeps it, so the next save is not a false conflict. Saves and share
 * changes run one after another, and a read waits for them.
 *
 * A colleague's shared space and the list of them are only ever read (GET).
 */

import { isDemoMode } from "../../../lib/runtimeMode.ts";
import { GraphSaveError, canonicalJson, kindForStatus } from "../../../lib/services/caseGraphAutosave.ts";
import { checkThinkingSpace, type ThinkingSpacePayload } from "../../../lib/services/thinkingSpace.ts";

export interface OwnSpace extends ThinkingSpacePayload {
  updatedAt: string;
  sharedWithFirm: boolean;
  /** his case cards whose case he can no longer open («القضية لم تعد متاحة») */
  unavailableCaseCardIds: string[];
  /** case id → title, for the cases he can open */
  caseTitles: Record<string, string>;
}

export interface OwnSpaceRead {
  /** null = no space saved yet */
  space: OwnSpace | null;
  /** the account belongs to a firm (it may share) */
  canShare: boolean;
}

export interface SharedSpaceEntry {
  ownerId: string;
  ownerName: string;
  updatedAt: string;
}

export interface SharedSpace extends ThinkingSpacePayload {
  updatedAt: string;
  ownerName: string;
  caseTitles: Record<string, string>;
}

export class SpaceReadError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "SpaceReadError";
    this.status = status;
  }
}

const OWN_URL = "/api/v1/lawyer/thinking-space";
const SHARED_URL = "/api/v1/lawyer/thinking-space/shared";
const DEMO = "وضع العرض التجريبي محلي بالكامل: لا يُرسَل أي حفظ أو تعديل إلى الخادم.";

type FetchLike = typeof fetch;

/** The version this page last read or wrote: undefined = never read, null = read, no space yet. */
let version: string | null | undefined;
/** The last save / share change still running — the next one (and any read) waits for it. */
let inflight: Promise<unknown> | null = null;

/** Tests only: forget the version and anything running. */
export function _resetThinkingSpaceClient(): void {
  version = undefined;
  inflight = null;
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  return (await res.json().catch(() => null)) as Record<string, unknown> | null;
}

const asList = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const asTitles = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (typeof t === "string") out[k] = t;
  }
  return out;
};

function serialised<T>(run: () => Promise<T>): Promise<T> {
  const previous = inflight ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(run);
  inflight = next;
  const clear = () => { if (inflight === next) inflight = null; };
  next.then(clear, clear);
  return next;
}

async function get(url: string, fetchImpl: FetchLike, fallback: string): Promise<Record<string, unknown> | null> {
  let res: Response;
  try {
    res = await fetchImpl(url, { credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new SpaceReadError("تعذّر الاتصال بالخادم.", 0);
  }
  const json = await readJson(res);
  if (!res.ok) throw new SpaceReadError(typeof json?.error === "string" ? json.error : fallback, res.status);
  return json;
}

/**
 * The caller's own space (null when he has none yet) and whether he may share.
 * Throws SpaceReadError on any failure — the board must not start editing (and
 * so must never autosave an empty space over a real one) after a failed read.
 */
export async function getOwnSpace(fetchImpl: FetchLike = fetch): Promise<OwnSpaceRead> {
  if (inflight) await inflight.catch(() => undefined);
  return readOwnSpace(fetchImpl);
}

/** The read itself — also used inside a save (409), which must not wait for itself. */
async function readOwnSpace(fetchImpl: FetchLike): Promise<OwnSpaceRead> {
  const json = await get(OWN_URL, fetchImpl, "تعذّرت قراءة المساحة.");
  const canShare = json?.canShare === true;
  const d = json?.data as Record<string, unknown> | null | undefined;
  if (d == null) {
    version = null;
    return { space: null, canShare };
  }
  if (typeof d !== "object" || typeof d.updatedAt !== "string") {
    throw new SpaceReadError("وصلت المساحة بصيغة غير متوقعة.", 500);
  }
  const space: OwnSpace = {
    cards: asList(d.cards),
    links: asList(d.links),
    updatedAt: d.updatedAt,
    sharedWithFirm: d.sharedWithFirm === true,
    unavailableCaseCardIds: asList<unknown>(d.unavailableCaseCardIds).filter((x): x is string => typeof x === "string"),
    caseTitles: asTitles(d.caseTitles),
  };
  version = space.updatedAt;
  return { space, canShare };
}

/**
 * Full replace of the saved space, if it is still the version this page last
 * saw. Throws GraphSaveError (retryable / conflict / fatal).
 */
export function saveOwnSpace(space: ThinkingSpacePayload, fetchImpl: FetchLike = fetch): Promise<void> {
  return serialised(() => putOwnSpace(space, fetchImpl));
}

async function putOwnSpace(space: ThinkingSpacePayload, fetchImpl: FetchLike): Promise<void> {
  if (isDemoMode) throw new GraphSaveError(DEMO, "fatal");
  // never read → never write (the space would overwrite what it never saw)
  if (version === undefined) throw new GraphSaveError("لم تُقرأ المساحة المحفوظة بعد.", "fatal");
  // the server's own check, first: a space it would refuse is never sent
  const checked = checkThinkingSpace(space);
  if (!checked.ok) throw new GraphSaveError(checked.error, "fatal");
  // what the server would store (rounded positions, known fields only) is what is sent and compared
  const sent = checked.value;
  let res: Response;
  try {
    res = await fetchImpl(OWN_URL, {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ cards: sent.cards, links: sent.links, baseUpdatedAt: version }),
    });
  } catch {
    throw new GraphSaveError("تعذّر الاتصال بالخادم.", "retryable");
  }
  const json = await readJson(res);
  if (res.ok) {
    if (typeof json?.updatedAt === "string") version = json.updatedAt;
    return;
  }
  if (res.status === 409) {
    // A save whose answer was lost did land; its retry finds its own version.
    // If the server holds exactly this space, take the version — no conflict.
    const current = await readOwnSpace(fetchImpl).catch(() => null);
    if (current?.space
      && canonicalJson({ cards: current.space.cards, links: current.space.links })
        === canonicalJson({ cards: sent.cards, links: sent.links })) {
      return;
    }
  }
  throw new GraphSaveError(typeof json?.error === "string" ? json.error : "تعذّر حفظ المساحة.", kindForStatus(res.status));
}

/** Share the space with the firm, or stop sharing it → the setting now saved. Throws Error with the reason. */
export function setSpaceShared(on: boolean, fetchImpl: FetchLike = fetch): Promise<boolean> {
  return serialised(async () => {
    if (isDemoMode) throw new Error(DEMO);
    let res: Response;
    try {
      res = await fetchImpl(OWN_URL, {
        method: "PATCH",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ sharedWithFirm: on }),
      });
    } catch {
      throw new Error("تعذّر الاتصال بالخادم.");
    }
    const json = await readJson(res);
    if (!res.ok || typeof json?.sharedWithFirm !== "boolean") {
      throw new Error(typeof json?.error === "string" ? json.error : "تعذّر تغيير المشاركة.");
    }
    if (typeof json.updatedAt === "string") version = json.updatedAt;
    return json.sharedWithFirm;
  });
}

/** Colleagues' spaces shared with the caller's firm (names and dates only). */
export async function listSharedSpaces(fetchImpl: FetchLike = fetch): Promise<SharedSpaceEntry[]> {
  const json = await get(SHARED_URL, fetchImpl, "تعذّرت قراءة المساحات المشتركة.");
  return asList<Record<string, unknown>>(json?.data).flatMap((e) =>
    e && typeof e.ownerId === "string"
      ? [{ ownerId: e.ownerId, ownerName: typeof e.ownerName === "string" ? e.ownerName : "زميل", updatedAt: typeof e.updatedAt === "string" ? e.updatedAt : "" }]
      : []);
}

/** One colleague's shared space, already cut to what the caller may see. Read-only. */
export async function getSharedSpace(ownerId: string, fetchImpl: FetchLike = fetch): Promise<SharedSpace> {
  const json = await get(`${SHARED_URL}/${encodeURIComponent(ownerId)}`, fetchImpl, "تعذّرت قراءة المساحة.");
  const d = json?.data as Record<string, unknown> | null | undefined;
  if (!d || typeof d !== "object" || typeof d.updatedAt !== "string") {
    throw new SpaceReadError("وصلت المساحة بصيغة غير متوقعة.", 500);
  }
  return {
    cards: asList(d.cards),
    links: asList(d.links),
    updatedAt: d.updatedAt,
    ownerName: typeof d.ownerName === "string" ? d.ownerName : "زميل",
    caseTitles: asTitles(d.caseTitles),
  };
}
