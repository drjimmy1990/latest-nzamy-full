"use client";

/**
 * CaseMapToolbarSlot — ENH-15: «خريطة القضية» has ONE bar. The shell
 * (CaseMap.tsx) owns it and leaves a slot in it; whichever view is mounted
 * (strategic map or quick board) puts its own buttons there through
 * CaseMapToolbarPortal. Outside a shell the buttons render in place, as a row
 * of their own, so a view still works when mounted alone.
 *
 * React events from portaled buttons still bubble through the VIEW's tree,
 * never through the board's keyboard wrapper (a sibling), so typing in the
 * bar does not reach the board's shortcuts.
 */
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** undefined = no shell above; null = a shell whose slot is not mounted yet. */
const SlotContext = createContext<HTMLElement | null | undefined>(undefined);

export function CaseMapToolbarProvider({ target, children }: { target: HTMLElement | null; children: ReactNode }) {
  return <SlotContext.Provider value={target}>{children}</SlotContext.Provider>;
}

export function CaseMapToolbarPortal({ children, inlineClassName }: { children: ReactNode; inlineClassName?: string }) {
  const target = useContext(SlotContext);
  if (target === undefined) return <div className={inlineClassName}>{children}</div>;
  if (target === null) return null;
  return createPortal(<div dir="rtl" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>, target);
}
