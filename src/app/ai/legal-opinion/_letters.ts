/**
 * l28 Track M item B (owner ٩): «الخطابات والمراسلات» inside «الرأي الفصل».
 *
 * The owner merged «المتحدث الذكي» (/ai/communicate) into the legal opinion:
 * three letter styles run the library-grounded `legal-opinion-letter` wizard
 * (LetterWorkflow), and a fourth small option keeps the short e-mail and
 * WhatsApp messages the `communicate` tool wrote (5 points), so nothing users
 * had is lost. Both tool ids are unchanged; only the page moved.
 *
 * Pure data, no React: _letters.test.ts loads it under `node --test`.
 */
import type { CommunicateType } from "../../../lib/ai/tools.ts";

export const LETTERS_SECTION_TITLE_AR = "الخطابات والمراسلات";
export const LETTERS_PATH = "/ai/legal-opinion";

export interface LetterStyle {
  id: "notice" | "legal" | "reply" | "short";
  label: string;
  desc: string;
  /** The LETTER_TYPES id the wizard opens on; null = the wizard's own picker (or, for «short», no letter). */
  letterType: string | null;
  tool: "legal-opinion-letter" | "communicate";
}

/**
 * The owner's three styles, then the short message. «إخطار رسمي» is the
 * existing `notice` type word for word; «رد مهني» is the `reply` type added for
 * it (none of the ten fitted); «خطاب قانوني» is every other legal letter, so it
 * opens the wizard's family picker (warning, demand, termination, settlement…)
 * rather than forcing one of them.
 */
export const LETTER_STYLES: readonly LetterStyle[] = [
  {
    id: "notice",
    label: "إخطار رسمي",
    desc: "إخطار مكتوب إلى جهة أو طرف بواقعة أو إجراء، مستند إلى نصوص المكتبة.",
    letterType: "notice",
    tool: "legal-opinion-letter",
  },
  {
    id: "legal",
    label: "خطاب قانوني",
    desc: "إنذار، مطالبة مالية، فسخ عقد، تسوية ودية، تظلم… تختار نوعه ثم يُكتب مستنداً إلى المكتبة.",
    letterType: null,
    tool: "legal-opinion-letter",
  },
  {
    id: "reply",
    label: "رد مهني",
    desc: "رد مكتوب على خطاب أو إنذار وصلك، بلغة مهنية ومستند إلى النصوص.",
    letterType: "reply",
    tool: "legal-opinion-letter",
  },
  {
    id: "short",
    label: "رسالة قصيرة (بريد إلكتروني / واتساب)",
    desc: "رسالة موجزة بالنبرة التي تختارها، تنسخها أو ترسلها عبر واتساب.",
    letterType: null,
    tool: "communicate",
  },
];

export type LetterStyleId = LetterStyle["id"];
/** "menu" = the four options on their own (a bare ?type=letter, e.g. the old /ai/communicate). */
export type LettersView = "menu" | LetterStyleId;

function isLetterStyle(value: string | null): value is LetterStyleId {
  return LETTER_STYLES.some((s) => s.id === value);
}

/** What `?type=…&style=…` opens: null for the normal page. */
export function lettersViewFor(type: string | null, style: string | null): LettersView | null {
  if (type !== "letter") return null;
  return isLetterStyle(style) ? style : "menu";
}

/**
 * l28 fix round 1 (M2): a communicate draft left by a refused short message (two
 * hours, useAiRun) reopens the short message only when the address names no
 * view (a bare return to the page) or names the short message itself (the
 * top-up's return address) — never over another view the address asked for.
 */
export function shortDraftApplies(type: string | null, style: string | null): boolean {
  return style === "short" || (!type && !style);
}

/** The address of a letters view (kept in the URL so a top-up comes back to it). */
export function lettersViewHref(view: LettersView): string {
  return view === "menu" ? `${LETTERS_PATH}?type=letter` : `${LETTERS_PATH}?type=letter&style=${view}`;
}

/** The short message's two channels: types the communicate tool accepts (COMMUNICATE_TYPES). */
export const SHORT_MESSAGE_TYPES: ReadonlyArray<{ id: CommunicateType; label: string; channel: string }> = [
  { id: "email", label: "بريد إلكتروني", channel: "Email" },
  { id: "wa", label: "رسالة واتساب", channel: "WhatsApp" },
];
