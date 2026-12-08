import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  /** Max height of the resizable body region (px). */
  bodyMaxHeight?: number;
  width?: number;
  ariaLabel?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  panelClassName?: string;
  headerExtra?: ReactNode;
};

const BODY_MAX_DEFAULT = 400;

export function Modal({
  open,
  onClose,
  title,
  meta,
  children,
  bodyMaxHeight = BODY_MAX_DEFAULT,
  width = 360,
  ariaLabel,
  initialFocusRef,
  panelClassName = "",
  headerExtra,
}: Props) {
  const titleId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const [bodyHeight, setBodyHeight] = useState<number | null>(null);

  const measure = () => {
    const el = contentRef.current;
    if (!el) return;
    setBodyHeight(Math.min(el.scrollHeight, bodyMaxHeight));
  };

  useLayoutEffect(() => {
    if (!open) {
      setBodyHeight(null);
      return;
    }
    measure();
    const el = contentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, children, bodyMaxHeight]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(
      () => initialFocusRef?.current?.focus(),
      0,
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, initialFocusRef]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={onClose}
    >
      <div
        className={["modal-panel", panelClassName].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-label={ariaLabel}
        style={{ width: `min(${width}px, 100%)` }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <div className="modal-head-leading">
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            {meta != null ? <span className="modal-meta">{meta}</span> : null}
          </div>
          {headerExtra}
        </header>

        <div
          className="modal-body-shell"
          style={{
            height: bodyHeight ?? undefined,
            ["--modal-body-max" as string]: `${bodyMaxHeight}px`,
          }}
        >
          <div ref={contentRef} className="modal-body">
            {children}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}