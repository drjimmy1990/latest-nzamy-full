/**
 * caseMapKeys — ENH-15 (CP1 review): which key the case map takes, and whether
 * it stops the browser's own action. The map listens on the whole page, as the
 * old canvas did (CaseGraphView: window keydown), so its shortcuts work before
 * the board is clicked and after a toolbar button; at page scope it leaves the
 * page's keys alone when it has nothing to do with them:
 *  - never inside a text field (target or focused element), never twice;
 *  - Ctrl+C copies the selected cards WITHOUT preventDefault (page text still copies);
 *  - Ctrl+V only with something on the board's clipboard; Delete/Backspace only
 *    with a selection;
 *  - Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z, Ctrl+G, Ctrl+A, Escape as the old canvas.
 */
import { historyShortcut, isEditableTarget, type ShortcutEventLike } from "../../../app/dashboard/business/kanban/_graph-history.ts";
import { boardShortcut } from "../../../app/dashboard/business/kanban/_graph-clipboard.ts";

export type BoardKeyAction = "undo" | "redo" | "copy" | "paste" | "group" | "selectAll" | "delete" | "escape";
type Editable = { tagName?: string; isContentEditable?: boolean } | null | undefined;

export function boardKey(
  e: ShortcutEventLike & { defaultPrevented?: boolean },
  ctx: { target: Editable; active: Editable; hasSelection: boolean; hasClipboard: boolean },
): { action: BoardKeyAction; prevent: boolean } | null {
  if (e.defaultPrevented) return null;
  if (isEditableTarget(ctx.target) || isEditableTarget(ctx.active)) return null;
  const h = historyShortcut(e);
  if (h) return { action: h, prevent: true };
  const b = boardShortcut(e);
  if (b === "copy") return ctx.hasSelection ? { action: "copy", prevent: false } : null;
  if (b === "paste") return ctx.hasClipboard ? { action: "paste", prevent: true } : null;
  if (b === "group") return { action: "group", prevent: true };
  if (b === "selectAll") return { action: "selectAll", prevent: true };
  if (e.key === "Delete" || e.key === "Backspace") return ctx.hasSelection ? { action: "delete", prevent: true } : null;
  if (e.key === "Escape") return { action: "escape", prevent: false };
  return null;
}
