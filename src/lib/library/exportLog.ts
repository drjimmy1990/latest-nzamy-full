/**
 * exportLog.ts — the pure half of the library's export log (owner v10,
 * 19 Dec 2026, B 5.5 / R30 Q22; table public.library_export_log, 20270122_30):
 * which document an action belongs to, what the browser may send, and the row
 * the monitor page shows. Counts and a reference only: a body with any other
 * field, or a reference with spaces (a sentence), is refused, so a library
 * text can never reach the log.
 *
 * It counts what goes through the site's own buttons, the print command and
 * text selected in a reader. A reader can still photograph his screen, so the
 * numbers are the least that was taken (the page says so).
 *
 * `node --test` loads it directly.
 */
import type { PersonRef } from "./monitorAdmin.ts";

export const EXPORT_KINDS = ["copy", "selection", "word", "pdf", "print", "image"] as const;
export type LibraryExportKind = (typeof EXPORT_KINDS)[number];
export const EXPORT_SOURCES = ["law", "order", "book", "precedent", "draft", "research", "library"] as const;
export type LibraryExportSource = (typeof EXPORT_SOURCES)[number];

export interface LibraryExportEntry {
  kind: LibraryExportKind;
  source: LibraryExportSource;
  /** The document's address name, or "" when the action is not one document. */
  ref: string;
  items: number;
  chars: number;
}

export const EXPORT_KIND_AR: Readonly<Record<LibraryExportKind, string>> = Object.freeze({
  copy: "نسخ بالزر",
  selection: "نسخ نص مظلَّل",
  word: "ملف Word",
  pdf: "ملف PDF",
  print: "طباعة",
  image: "صورة للمشاركة",
});

export const EXPORT_SOURCE_AR: Readonly<Record<LibraryExportSource, string>> = Object.freeze({
  law: "نظام",
  order: "مرسوم أو قرار",
  book: "كتاب",
  precedent: "مبادئ وسوابق",
  draft: "مسودة المكتبة",
  research: "باحث المكتبة",
  library: "قوائم المكتبة ونتائج البحث",
});

/** Letters, digits and the marks an address name uses: no space, so no sentence. */
const REF_RE = /^[\p{L}\p{M}\p{N}\-_.~()+:]{1,200}$/u;
const MAX_ITEMS = 10_000;
const MAX_CHARS = 20_000_000;

/** Pages directly under /laws that are not a document. */
const LAWS_PAGES: ReadonlySet<string> = new Set(["orders", "my", "subscribe", "research", "books", "page", "feqh-preview"]);

function decoded(segment: string): string | null {
  try {
    const value = decodeURIComponent(segment);
    return REF_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** The document a reader page shows, from its address. */
export function exportDocFromPath(pathname: string): { source: LibraryExportSource; ref: string } {
  const none = { source: "library" as const, ref: "" };
  const [first, second, third] = pathname.split("/").filter(Boolean);
  if (first === "laws" && second === "research") return { source: "research", ref: "" };
  if (first === "laws" && second === "orders" && third) {
    const ref = decoded(third);
    return ref ? { source: "order", ref } : none;
  }
  if (first === "laws" && second && !third && !LAWS_PAGES.has(second)) {
    const ref = decoded(second);
    return ref ? { source: "law", ref } : none;
  }
  if ((first === "book" || first === "precedents") && second) {
    const ref = decoded(second);
    return ref ? { source: first === "book" ? "book" : "precedent", ref } : none;
  }
  return none;
}

/** Where the document opens, for the monitor page. */
export function exportDocHref(source: string, ref: string): string | null {
  if (!ref) return null;
  const name = encodeURIComponent(ref);
  switch (source) {
    case "law": return `/laws/${name}`;
    case "order": return `/laws/orders/${name}`;
    case "book": return `/book/${name}`;
    case "precedent": return `/precedents/${name}`;
    default: return null;
  }
}

const FIELDS: ReadonlySet<string> = new Set(["kind", "source", "ref", "items", "chars"]);
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

function count(v: unknown, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : null;
}

/** POST /api/library/export-log: exactly the five fields, or null. */
export function parseExportLogBody(body: unknown): LibraryExportEntry | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => !FIELDS.has(k))) return null;
  if (!isOneOf(EXPORT_KINDS, b.kind) || !isOneOf(EXPORT_SOURCES, b.source)) return null;
  if (typeof b.ref !== "string" || (b.ref !== "" && !REF_RE.test(b.ref))) return null;
  const items = count(b.items, MAX_ITEMS);
  const chars = count(b.chars, MAX_CHARS);
  return items === null || chars === null ? null : { kind: b.kind, source: b.source, ref: b.ref, items, chars };
}

// ─── the monitor page ────────────────────────────────────────────────────────

export interface ExportRow {
  user_id: string;
  kind: string;
  source: string;
  ref: string;
  times: number | string;
  items: number | string;
  chars: number | string;
  last_at: string;
}

const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

export function exportRowDto(r: ExportRow, person: PersonRef | undefined) {
  return {
    userId: r.user_id,
    user: { name: person?.name ?? null, email: person?.email ?? null },
    kind: EXPORT_KIND_AR[r.kind as LibraryExportKind] ?? r.kind,
    source: EXPORT_SOURCE_AR[r.source as LibraryExportSource] ?? r.source,
    ref: r.ref,
    href: exportDocHref(r.source, r.ref),
    times: num(r.times),
    items: num(r.items),
    chars: num(r.chars),
    lastAt: r.last_at,
  };
}
export type ExportRowDto = ReturnType<typeof exportRowDto>;

export interface ExportTopRow {
  user_id: string;
  copies: number | string;
  selections: number | string;
  files: number | string;
  prints: number | string;
  images: number | string;
  documents: number | string;
  chars: number | string;
  last_at: string;
}

export function exportTopDto(r: ExportTopRow, person: PersonRef | undefined) {
  return {
    userId: r.user_id,
    user: { name: person?.name ?? null, email: person?.email ?? null },
    copies: num(r.copies),
    selections: num(r.selections),
    files: num(r.files),
    prints: num(r.prints),
    images: num(r.images),
    documents: num(r.documents),
    chars: num(r.chars),
    lastAt: r.last_at,
  };
}
export type ExportTopDto = ReturnType<typeof exportTopDto>;

export const EXPORT_LOG_MISSING_AR = "سجل النسخ والتنزيل لم يُفعَّل بعد في قاعدة البيانات؛ لا يُسجَّل شيء حتى يُفعَّل.";
