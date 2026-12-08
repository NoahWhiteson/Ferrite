import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const STORAGE_KEY = "ade-right-dock-width";
const DEFAULT_W = 400;
const MIN_W = 280;
/** Match original grid feel: up to ~50vw, but never eat the chat column. */
const MAX_DOCK_VIEW_RATIO = 0.5;
const MIN_MAIN_CHAT_PX = 300;

function clampWidth(w: number, chromeReservePx: number): number {
  const maxByViewport = window.innerWidth * MAX_DOCK_VIEW_RATIO;
  const maxByChat = window.innerWidth - chromeReservePx - MIN_MAIN_CHAT_PX;
  const maxW = Math.max(MIN_W, Math.min(maxByViewport, maxByChat));
  return Math.min(maxW, Math.max(MIN_W, w));
}

function readStoredWidth(chromeReservePx: number): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(n) && n >= MIN_W) return clampWidth(n, chromeReservePx);
  } catch {
    /* ignore */
  }
  return clampWidth(DEFAULT_W, chromeReservePx);
}

type Options = {
  /** Fixed chrome only: rail, optional chat sidebar, resize handle (not min chat width). */
  chromeReservePx: number;
};

export function useRightDockWidth({ chromeReservePx }: Options) {
  const reserveRef = useRef(chromeReservePx);
  reserveRef.current = chromeReservePx;

  const [width, setWidth] = useState(() =>
    clampWidth(readStoredWidth(chromeReservePx), chromeReservePx),
  );
  const [isResizing, setIsResizing] = useState(false);
  const widthRef = useRef(width);
  widthRef.current = width;

  const onResizePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      setIsResizing(true);
      const startX = e.clientX;
      const startW = widthRef.current;

      const onMove = (ev: PointerEvent) => {
        const delta = startX - ev.clientX;
        const next = clampWidth(startW + delta, reserveRef.current);
        setWidth(next);
      };

      const onUp = () => {
        setIsResizing(false);
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", onUp);
        try {
          localStorage.setItem(STORAGE_KEY, String(widthRef.current));
        } catch {
          /* ignore */
        }
      };

      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
      handle.addEventListener("pointercancel", onUp);
    },
    [],
  );

  useEffect(() => {
    setWidth((w) => clampWidth(w, chromeReservePx));
  }, [chromeReservePx]);

  useEffect(() => {
    const onWindowResize = () => {
      const clamped = clampWidth(widthRef.current, reserveRef.current);
      if (clamped !== widthRef.current) setWidth(clamped);
    };
    window.addEventListener("resize", onWindowResize);
    return () => window.removeEventListener("resize", onWindowResize);
  }, []);

  return { width, isResizing, onResizePointerDown };
}