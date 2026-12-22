/**
 * sheetSaver.ts — the sheet of a negotiation, saved at every press: one write at a time, each on the version the
 * one before it made, so his own presses never look like another window's. A write that failed keeps the sheet
 * until his next press, or his word, sends it again; one refused as old sends nothing more.
 */
import type { Sheet } from "../../../lib/contracts/negotiation.ts";

export type SaveReply = { ok: true; rev: number } | { ok: false; error: string; stale: boolean };
export interface SaveState { saving: boolean; problem: string | null; stale: boolean }
export const SAVED: SaveState = { saving: false, problem: null, stale: false };
const OFFLINE: SaveReply = { ok: false, error: "تعذّر الحفظ — تحقق من اتصالك ثم أعد المحاولة", stale: false };

export function sheetSaver({ rev: start, put, onState }: { rev: number; put: (sheet: Sheet, rev: number) => Promise<SaveReply>; onState: (state: SaveState) => void }) {
  let rev = start;
  let waiting: Sheet | null = null;
  let stale = false;
  let writing: Promise<boolean> | null = null;

  async function write(): Promise<boolean> {
    while (waiting) {
      const sheet: Sheet = waiting;
      waiting = null;
      onState({ saving: true, problem: null, stale: false });
      const reply = await put(sheet, rev).catch(() => OFFLINE);
      if (reply.ok) {
        rev = reply.rev;
        continue;
      }
      waiting ??= sheet;
      stale = reply.stale;
      onState({ saving: false, problem: reply.error, stale });
      return false;
    }
    onState(SAVED);
    return true;
  }
  /** Sends what waits; true once everything he pressed is on the server. */
  function flush(): Promise<boolean> {
    if (stale) return Promise.resolve(false);
    if (!writing && !waiting) return Promise.resolve(true);
    writing ??= write().finally(() => { writing = null; });
    return writing;
  }
  return {
    /** Written even when it is the one the server has: a round asks it, so none starts from a window left behind. */
    save(sheet: Sheet): Promise<boolean> {
      waiting = sheet;
      return flush();
    },
    flush,
  };
}
