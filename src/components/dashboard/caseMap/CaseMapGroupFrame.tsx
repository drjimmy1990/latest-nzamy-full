"use client";

/**
 * CaseMapGroupFrame — ENH-15: the frame drawn behind the cards of one group
 * (groupFrames in caseMapModel), as an xyflow node of type "frame" that the
 * canvas derives from the document — it is never saved.
 *
 * Only its header takes the pointer (the body lets clicks reach the board
 * and the cards). A LOCKED group's header is a drag handle: the canvas moves
 * every member with it and records ONE moveNodes when the drag ends. A click
 * or right-click on the header opens the group menu (lock / «فك المجموعة»).
 */
import { createContext, memo, useContext } from "react";
import type { Node, NodeProps } from "@xyflow/react";
import { Lock, LockOpen } from "@phosphor-icons/react";
import type { GroupFrame } from "./caseMapModel";

export type CaseMapFrameNode = Node<{ frame: GroupFrame }, "frame">;

export const FRAME_HANDLE_CLASS = "case-map-frame-handle";

export interface CaseMapFrameActions {
  isDark: boolean;
  openGroupMenu(groupId: string, at: { x: number; y: number }): void;
}

export const CaseMapFrameContext = createContext<CaseMapFrameActions | null>(null);

const CaseMapGroupFrame = memo(function CaseMapGroupFrame({ data }: NodeProps<CaseMapFrameNode>) {
  const a = useContext(CaseMapFrameContext);
  const f = data.frame;
  if (!a) return null;
  const open = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    a.openGroupMenu(f.id, { x: e.clientX, y: e.clientY });
  };
  return (
    <div
      dir="rtl"
      className="rounded-[18px]"
      style={{
        width: f.w,
        height: f.h,
        pointerEvents: "none",
        border: `2px ${f.locked ? "solid" : "dashed"} ${f.color}80`,
        background: `${f.color}0d`,
      }}
    >
      <div
        className={`${FRAME_HANDLE_CLASS} ms-3 mt-1 inline-flex max-w-[80%] items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold`}
        style={{
          pointerEvents: "all",
          cursor: f.locked ? "grab" : "pointer",
          background: `${f.color}26`,
          color: a.isDark ? "#e4e4e7" : f.color,
        }}
        title={f.locked ? "مجموعة مقفولة — اسحب من هنا لتحريك بطاقاتها معاً، وانقر للخيارات" : "مجموعة — انقر للخيارات"}
        onClick={open}
        onContextMenu={open}
      >
        {f.locked ? <Lock size={10} /> : <LockOpen size={10} />}
        <span className="truncate">{f.label || "مجموعة"}</span>
      </div>
    </div>
  );
});

export default CaseMapGroupFrame;
