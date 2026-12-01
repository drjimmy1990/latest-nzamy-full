/**
 * journalMedia.ts — the journal's hosted pictures as data: URIs, for the PDF
 * (batch l21-journal). SERVER ONLY.
 *
 * The PDF's headless browser refuses every network request but data: and
 * about:blank (journalPdf.ts), so a news picture or the cover is read from
 * the deploy's public/ folder and inlined. Only a path that passes
 * JOURNAL_MEDIA_PATH (/journal/<YYYY-MM>/<name>.webp|png|jpg — the database
 * check of 20261220_60) is read, it must resolve inside public/journal/, and
 * a file over MAX_BYTES is skipped (the PDF prints without it).
 */
import "server-only";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { mediaFileFor } from "./journalMediaPath";

const MAX_BYTES = 2 * 1024 * 1024;

const MIME: Readonly<Record<string, string>> = Object.freeze({ webp: "image/webp", png: "image/png", jpg: "image/jpeg" });

const cache = new Map<string, string | null>();

/** The picture as a data: URI, or null (bad path, missing, too large, unreadable). Cached per process. */
export function journalMediaDataUri(path: string, publicDir: string = join(process.cwd(), "public")): string | null {
  const file = mediaFileFor(path, publicDir);
  if (!file) return null;
  if (cache.has(file)) return cache.get(file) ?? null;
  let out: string | null = null;
  try {
    if (statSync(file).size <= MAX_BYTES) {
      const ext = file.slice(file.lastIndexOf(".") + 1);
      out = `data:${MIME[ext]};base64,${readFileSync(file).toString("base64")}`;
    }
  } catch {
    out = null;
  }
  if (cache.size > 64) cache.clear();
  cache.set(file, out);
  return out;
}
