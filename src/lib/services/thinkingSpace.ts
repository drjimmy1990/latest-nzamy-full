/**
 * thinkingSpace.ts — ENH-15 «مساحة التفكير الحر» (owner q٦٢): the lawyer's own
 * free space beside the office map. One per lawyer (public.thinking_spaces,
 * 20261227_10), private; a firm account may share it with its office,
 * read-only for the members.
 *
 * Two kinds of card: a free card (title, text, one of the seven case-map
 * colours, a position) and a case card, which stores the case id ONLY — never
 * its title or notes, so the row itself holds nothing of a case.
 *
 * Here: the shape every save is checked against, what a firm colleague may
 * see of a shared space (redactSpace — the server applies it; RLS gives
 * members no direct read at all), and who may read shared spaces.
 *
 * Pure: the API routes check and redact with it, the board builds its payload
 * with it, and `node --test` loads it.
 */
import { isCaseMapColorKey, type CaseMapColorKey } from "./caseMapColors.ts";
import { FREE_BOARD_LIMITS } from "./caseFreeBoard.ts";
import { FIRM_CASE_VIEW_ROLES } from "../../constants/entityRouteAccess.ts";

export type SpaceColor = CaseMapColorKey;

export type SpaceFreeCard = { id: string; kind?: "note"; title: string; text: string; color: SpaceColor; x: number; y: number };
export type SpaceCaseCard = { id: string; kind: "case"; case_id: string; x: number; y: number };
export type SpaceCard = SpaceFreeCard | SpaceCaseCard;
export type SpaceLink = { id: string; from: string; to: string };

export interface ThinkingSpacePayload {
  cards: SpaceCard[];
  links: SpaceLink[];
}

export const THINKING_SPACE_LIMITS = {
  cards: 300,
  links: 600,
  /** the whole space as UTF-8 JSON — the database's own check is 1 MB (20261227_10) */
  bytes: 1_048_576,
  title: FREE_BOARD_LIMITS.title,
  text: FREE_BOARD_LIMITS.text,
  /** a card's position is kept within ±coord on both axes */
  coord: FREE_BOARD_LIMITS.coord,
  /** a case id is a service_requests id: the house CASE_ID_RE length (caseStageBuckets) */
  caseId: 128,
} as const;

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number) => String(n).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/**
 * A service_requests id, as the house checks it elsewhere (caseStageBuckets,
 * client case summary). CP2: the id goes into the viewer's PostgREST .in()
 * filter, where a quote, comma or bracket breaks (or widens) the lookup and
 * every read of the space fails.
 */
const CASE_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

function utf8Bytes(s: string): number {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length;
  return s.length * 3;
}

function coord(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const c = THINKING_SPACE_LIMITS.coord;
  return Math.round(Math.min(c, Math.max(-c, v)));
}

export type ThinkingSpaceCheck = { ok: true; value: ThinkingSpacePayload } | { ok: false; error: string };

const RELOAD = "أعد تحميل الصفحة وحاول مرة أخرى.";

/**
 * A space as sent by a client → the space that is stored, or why it is
 * refused (the message is shown to the lawyer). Refused: not two lists, too
 * many cards or links, a card without a valid id, an unknown kind or colour,
 * a case card without a case id, a title or text over its limit, a position
 * that is not a number, two cards or two links with one id, a link to a card
 * that is not there, a card linked to itself, the same two cards linked twice
 * (either way), over 1 MB. Positions are rounded and kept on the board.
 * A case card is stored as {id, kind, case_id, x, y} — anything else sent
 * with it is dropped.
 */
export function checkThinkingSpace(v: unknown): ThinkingSpaceCheck {
  const body = v as { cards?: unknown; links?: unknown } | null;
  if (!body || typeof body !== "object" || !Array.isArray(body.cards) || !Array.isArray(body.links)) {
    return { ok: false, error: "صيغة المساحة غير صحيحة." };
  }
  const L = THINKING_SPACE_LIMITS;
  if (body.cards.length > L.cards) return { ok: false, error: `المساحة تتسع لـ ${ar(L.cards)} بطاقة على الأكثر.` };
  if (body.links.length > L.links) return { ok: false, error: `المساحة تتسع لـ ${ar(L.links)} سهم على الأكثر.` };

  const cards: SpaceCard[] = [];
  const ids = new Set<string>();
  for (const raw of body.cards) {
    const c = raw as Record<string, unknown> | null;
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !ID_RE.test(c.id)) {
      return { ok: false, error: `تعذّر حفظ إحدى البطاقات. ${RELOAD}` };
    }
    if (ids.has(c.id)) return { ok: false, error: `تعذّر حفظ المساحة: بطاقتان متطابقتان. ${RELOAD}` };
    const x = coord(c.x);
    const y = coord(c.y);
    if (x === null || y === null) return { ok: false, error: "موضع البطاقة غير صحيح." };

    if (c.kind === "case") {
      const caseId = c.case_id;
      if (typeof caseId !== "string" || caseId.length > L.caseId || !CASE_ID_RE.test(caseId)) {
        return { ok: false, error: `بطاقة قضية بلا قضية. ${RELOAD}` };
      }
      ids.add(c.id);
      cards.push({ id: c.id, kind: "case", case_id: caseId, x, y });
      continue;
    }
    if (c.kind !== undefined && c.kind !== "note") return { ok: false, error: "نوع البطاقة غير معروف." };
    const title = typeof c.title === "string" ? c.title : "";
    const text = typeof c.text === "string" ? c.text : "";
    if (title.length > L.title) return { ok: false, error: `عنوان البطاقة حتى ${ar(L.title)} حرفًا.` };
    if (text.length > L.text) return { ok: false, error: `نص البطاقة حتى ${ar(L.text)} حرف.` };
    if (!isCaseMapColorKey(c.color)) return { ok: false, error: "لون البطاقة غير معروف." };
    ids.add(c.id);
    cards.push({ id: c.id, ...(c.kind === "note" ? { kind: "note" as const } : {}), title, text, color: c.color, x, y });
  }

  const links: SpaceLink[] = [];
  const linkIds = new Set<string>();
  const pairs = new Set<string>();
  for (const raw of body.links) {
    const l = raw as Record<string, unknown> | null;
    if (!l || typeof l !== "object" || typeof l.id !== "string" || !ID_RE.test(l.id)
        || typeof l.from !== "string" || typeof l.to !== "string") {
      return { ok: false, error: `تعذّر حفظ أحد الأسهم. ${RELOAD}` };
    }
    if (!ids.has(l.from) || !ids.has(l.to)) return { ok: false, error: `سهم يشير إلى بطاقة محذوفة. ${RELOAD}` };
    if (l.from === l.to) return { ok: false, error: `سهم يربط بطاقة بنفسها. ${RELOAD}` };
    const pair = l.from < l.to ? `${l.from}|${l.to}` : `${l.to}|${l.from}`;
    if (linkIds.has(l.id) || pairs.has(pair)) return { ok: false, error: `سهمان متطابقان. ${RELOAD}` };
    linkIds.add(l.id);
    pairs.add(pair);
    links.push({ id: l.id, from: l.from, to: l.to });
  }

  if (utf8Bytes(JSON.stringify({ cards, links })) > L.bytes) {
    return { ok: false, error: "امتلأت المساحة: اختصر نصوص بعض البطاقات أو احذف بعضها ثم تُحفظ." };
  }
  return { ok: true, value: { cards, links } };
}

/**
 * What a viewer gets of a space. `readableCaseIds` = the case ids among the
 * space's case cards that THIS viewer can open (read with the viewer's own
 * RLS client).
 *   owner  — nothing removed; his case cards he can no longer open are listed
 *            in unavailableCaseCardIds («القضية لم تعد متاحة»).
 *   member — a case card he cannot open is removed, so is every free card
 *            connected to it through free cards (a note, a note on that note,
 *            … — final review I2: the screen promises «ولا ما يتصل بها»), and
 *            every link touching a removed card. The walk stops at case cards:
 *            a visible case card stays even if it was linked to a hidden one
 *            (only the link goes), and so do its own notes, unless they also
 *            reach a hidden case through free cards. unavailableCaseCardIds is
 *            empty: nothing hints at what was removed.
 */
export function redactSpace(
  p: ThinkingSpacePayload,
  readableCaseIds: ReadonlySet<string>,
  viewer: "owner" | "member",
): ThinkingSpacePayload & { unavailableCaseCardIds: string[] } {
  const hidden = p.cards.filter((c): c is SpaceCaseCard => c.kind === "case" && !readableCaseIds.has(c.case_id));
  if (viewer === "owner") {
    return { cards: p.cards, links: p.links, unavailableCaseCardIds: hidden.map((c) => c.id) };
  }
  const hiddenCases = new Set(hidden.map((c) => c.id));
  const isFree = new Set(p.cards.filter((c) => c.kind !== "case").map((c) => c.id));
  const neighbours = new Map<string, string[]>();
  const meet = (a: string, b: string) => {
    const list = neighbours.get(a);
    if (list) list.push(b);
    else neighbours.set(a, [b]);
  };
  for (const l of p.links) {
    meet(l.from, l.to);
    meet(l.to, l.from);
  }
  // Every free card reachable from a hidden case through free cards goes with it.
  const removed = new Set(hiddenCases);
  const queue = [...hiddenCases];
  while (queue.length > 0) {
    const id = queue.pop()!;
    for (const n of neighbours.get(id) ?? []) {
      if (isFree.has(n) && !removed.has(n)) {
        removed.add(n);
        queue.push(n);
      }
    }
  }
  return {
    cards: p.cards.filter((c) => !removed.has(c.id)),
    links: p.links.filter((l) => !removed.has(l.from) && !removed.has(l.to)),
    unavailableCaseCardIds: [],
  };
}

/** The firm roles that read colleagues' shared spaces: those that open «قضايا المكتب». */
// Spec §5.3: the case-map roles, "e.g. not finance/HR/external" — an outside
// of-counsel opens the firm's case pages but not colleagues' private thinking (CP2).
export const FIRM_SPACE_READER_ROLES: readonly string[] = FIRM_CASE_VIEW_ROLES.filter((r) => r !== "external_of_counsel");

/** A firm's owner reads its members' shared spaces; a member only in a case-reading role. */
export function canReadSharedSpaces(role: string | null, isFirmOwner: boolean): boolean {
  if (isFirmOwner) return true;
  return role !== null && FIRM_SPACE_READER_ROLES.includes(role);
}
