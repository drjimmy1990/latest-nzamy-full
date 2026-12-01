/**
 * journalMediaPath.ts — pure half of journalMedia.ts (batch l21-journal):
 * which file under public/ a journal picture path names. No I/O, relative
 * imports only, so `node --test` loads it (journalMedia.ts is server-only).
 */
import { resolve, sep } from "node:path";
import { cleanMediaPath } from "./journal.ts";

/** The file under `publicDir` a picture path names (inside public/journal/ only), or null. */
export function mediaFileFor(path: unknown, publicDir: string): string | null {
  const clean = cleanMediaPath(path);
  if (!clean) return null;
  const root = resolve(publicDir, "journal");
  const file = resolve(publicDir, `.${clean}`);
  return file.startsWith(root + sep) ? file : null;
}
