import type { PointerEvent, ReactNode } from "react";

type Props = {
  onResizePointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  children: ReactNode;
};

export function RightDockSlot({ onResizePointerDown, children }: Props) {
  return (
    <div className="right-dock-slot">
      <div
        className="right-dock-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize side panel"
        onPointerDown={onResizePointerDown}
      />
      {children}
    </div>
  );
}