import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

export type DropdownPlacement = "top" | "bottom" | "right";
export type DropdownAlign = "start" | "end";

export type DropdownTriggerProps = {
  open: boolean;
  toggle: () => void;
  setOpen: (open: boolean) => void;
  menuId: string;
};

type Props = {
  trigger: (props: DropdownTriggerProps) => ReactElement;
  children: ReactNode;
  placement?: DropdownPlacement;
  className?: string;
  menuClassName?: string;
  /** Render the menu on `document.body` so it is not clipped by overflow ancestors. */
  portal?: boolean;
  /** When portaling, set menu width to the trigger width (profile card). */
  portalMatchAnchorWidth?: boolean;
  align?: DropdownAlign;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Return `false` to keep the menu open (e.g. when a nested modal is open). */
  onEscape?: () => void | boolean;
};

export function Dropdown({
  trigger,
  children,
  placement = "top",
  className = "",
  menuClassName = "",
  portal = false,
  portalMatchAnchorWidth = false,
  align = "start",
  open: controlledOpen,
  onOpenChange,
  initialFocusRef,
  onEscape,
}: Props) {
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [portalStyle, setPortalStyle] = useState<CSSProperties>({});
  const [portalOpenVisual, setPortalOpenVisual] = useState(false);

  const open = controlledOpen ?? uncontrolledOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      onOpenChange?.(next);
      if (controlledOpen === undefined) setUncontrolledOpen(next);
    },
    [controlledOpen, onOpenChange],
  );

  const toggle = useCallback(() => setOpen(!open), [open, setOpen]);

  const updatePortalPosition = useCallback(() => {
    const anchor = rootRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;

    const rect = anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const menuW = menuRect.width || menu.offsetWidth;
    const menuH = menuRect.height || menu.offsetHeight;
    const gap = 8;
    const pad = 8;

    let top: number;
    let left: number;

    if (placement === "right") {
      left = rect.right + gap;
      top = rect.top + (rect.height - menuH) / 2;
    } else if (placement === "bottom") {
      top = rect.bottom + gap;
      left = align === "end" ? rect.right - menuW : rect.left;
    } else {
      top = rect.top - menuH - gap;
      left = align === "end" ? rect.right - menuW : rect.left;
    }

    left = Math.max(pad, Math.min(left, window.innerWidth - menuW - pad));
    top = Math.max(pad, Math.min(top, window.innerHeight - menuH - pad));

    const style: CSSProperties = { top, left, bottom: "auto", right: "auto" };
    if (portalMatchAnchorWidth) style.width = rect.width;
    setPortalStyle(style);
  }, [align, placement, portalMatchAnchorWidth]);

  useEffect(() => {
    if (!portal) return;
    if (!open) {
      setPortalOpenVisual(false);
      return;
    }
    const id = window.requestAnimationFrame(() => setPortalOpenVisual(true));
    return () => window.cancelAnimationFrame(id);
  }, [open, portal]);

  useLayoutEffect(() => {
    if (!open || !portal) return;
    updatePortalPosition();
    const raf = window.requestAnimationFrame(() => {
      updatePortalPosition();
      window.requestAnimationFrame(updatePortalPosition);
    });
    window.addEventListener("resize", updatePortalPosition);
    window.addEventListener("scroll", updatePortalPosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePortalPosition);
      window.removeEventListener("scroll", updatePortalPosition, true);
    };
  }, [open, portal, updatePortalPosition, children]);

  useEffect(() => {
    if (!open) return;

    const t = window.setTimeout(() => initialFocusRef?.current?.focus(), 0);

    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const allow = onEscape?.();
      if (allow === false) return;
      setOpen(false);
    };

    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen, initialFocusRef, onEscape]);

  const rootClass = [
    "dropdown",
    open ? "dropdown--open" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const menuVisuallyOpen = open && (!portal || portalOpenVisual);

  const menuClass = [
    "dropdown__menu",
    `dropdown__menu--${placement}`,
    portal ? "dropdown__menu--portal" : "",
    portal && align === "end" ? "dropdown__menu--align-end" : "",
    menuVisuallyOpen ? "dropdown__menu--open" : "",
    menuClassName,
  ]
    .filter(Boolean)
    .join(" ");

  const menuNode = (
    <div
      ref={menuRef}
      id={menuId}
      className={menuClass}
      style={portal ? portalStyle : undefined}
      aria-hidden={!menuVisuallyOpen}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );

  return (
    <div ref={rootRef} className={rootClass}>
      {trigger({ open, toggle, setOpen, menuId })}
      {portal
        ? open
          ? createPortal(menuNode, document.body)
          : null
        : menuNode}
    </div>
  );
}