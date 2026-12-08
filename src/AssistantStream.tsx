import { TextEffect } from "@/components/core/text-effect";
import { useEffect, useMemo, useRef, useState } from "react";
import { AssistantMarkdown } from "./AssistantMarkdown";

type Props = {
  text: string;
  play: boolean;
  /** Live API tokens — plain text, no word animation. */
  live?: boolean;
  onComplete?: () => void;
};

const WORD_MS = 42;

/** Words, whitespace, and newlines as separate stream tokens. */
export function tokenizeForStream(text: string): string[] {
  const tokens = text.match(/\S+|\n|\s+/g);
  return tokens ?? [];
}

type StreamChunk = {
  id: number;
  text: string;
};

export function AssistantStream({
  text,
  play,
  live,
  onComplete,
}: Props) {
  const tokens = useMemo(() => tokenizeForStream(text), [text]);
  const [count, setCount] = useState(play ? 0 : tokens.length);
  const [chunks, setChunks] = useState<StreamChunk[]>([]);
  const chunkId = useRef(0);
  const prevCount = useRef(0);
  const completedRef = useRef(false);
  const done = count >= tokens.length;

  useEffect(() => {
    if (!play) {
      setCount(tokens.length);
      setChunks([]);
      prevCount.current = tokens.length;
      return;
    }
    completedRef.current = false;
    chunkId.current = 0;
    prevCount.current = 0;
    setCount(0);
    setChunks([]);
  }, [play, text, tokens.length]);

  useEffect(() => {
    if (!play || done) return;
    let idx = 0;
    let last = performance.now();
    let raf = 0;

    const step = (now: number) => {
      if (idx >= tokens.length) return;
      if (now - last >= WORD_MS) {
        idx += 1;
        last = now;
        setCount(idx);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [play, done, tokens.length]);

  useEffect(() => {
    if (!play || count <= prevCount.current) return;
    const slice = tokens.slice(prevCount.current, count).join("");
    prevCount.current = count;
    chunkId.current += 1;
    setChunks((prev) => [...prev, { id: chunkId.current, text: slice }]);
  }, [play, count, tokens]);

  useEffect(() => {
    if (!play || !done || completedRef.current) return;
    completedRef.current = true;
    onComplete?.();
  }, [play, done, onComplete]);

  if (live) {
    if (!text.trim()) return null;
    return (
      <div className="chat-msg__body">
        <AssistantMarkdown content={text} />
      </div>
    );
  }

  if (!play) {
    if (!text.trim()) return null;
    return (
      <div className="chat-msg__body">
        <AssistantMarkdown content={text} />
      </div>
    );
  }

  return (
    <div className="chat-msg__body ai-stream" aria-busy={!done}>
      <p className="ai-stream__prose">
        {chunks.map((chunk) => (
          <TextEffect
            key={chunk.id}
            as="span"
            per="char"
            preset="fade"
            speedReveal={2.2}
            speedSegment={1.4}
            className="ai-stream__effect"
          >
            {chunk.text}
          </TextEffect>
        ))}
      </p>
    </div>
  );
}