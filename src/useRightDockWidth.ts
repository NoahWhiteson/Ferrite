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
const MAX_VIEW_RATIO = 0.72;

function readStoredWidth(): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(n) && n >= MIN_W) return n;
  } catch {
    /* ignore */
  }
  return DEFAULT_W;
}

export function useRightDockWidth() {
  const [width, setWidth] = useState(readStoredWidth);
  const widthRef = useRef(width);
  widthRef.current = width;

  const onResizePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startW = widthRef.current;

      const maxW = () => Math.max(MIN_W, window.innerWidth * MAX_VIEW_RATIO);

      const onMove = (ev: PointerEvent) => {
        const delta = startX - ev.clientX;
        const next = Math.min(maxW(), Math.max(MIN_W, startW + delta));
        setWidth(next);
      };

      const onUp = () => {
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
    const onWindowResize = () => {
      const maxW = Math.max(MIN_W, window.innerWidth * MAX_VIEW_RATIO);
      if (widthRef.current > maxW) setWidth(maxW);
    };
    window.addEventListener("resize", onWindowResize);
    return () => window.removeEventListener("resize", onWindowResize);
  }, []);

  return { width, onResizePointerDown };
}