import { useEffect, useState } from "react";
import { CHAT_BACKDROP_FPS, getBackdrop } from "./chatBackdrops";
import type { BackdropId } from "./settingsAppearance";

type Props = {
  backdropId: BackdropId;
  className?: string;
};

export function ChatBackdrop({ backdropId, className }: Props) {
  const { frames } = getBackdrop(backdropId);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    setFrame(0);
  }, [backdropId]);

  useEffect(() => {
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduceMotion || frames.length < 2) return;

    const ms = Math.round(1000 / CHAT_BACKDROP_FPS);
    const id = window.setInterval(() => {
      setFrame((f) => (f + 1) % frames.length);
    }, ms);

    return () => window.clearInterval(id);
  }, [frames]);

  const extra = className ? ` ${className}` : "";

  return (
    <div className={`chat-backdrop${extra}`} aria-hidden>
      <pre className="chat-backdrop__art">{frames[frame] ?? frames[0]}</pre>
    </div>
  );
}