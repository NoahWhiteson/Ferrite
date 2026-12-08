import { useEffect, useRef } from "react";
import type { AssistantPart } from "./chatStore";

export const TOOL_ARCHIVE_DELAY_MS = 1500;

export function useScheduleToolArchival(
  messageId: string,
  parts: AssistantPart[],
  onArchive: (messageId: string, partId: string) => void,
  onRemove?: (messageId: string, partId: string) => void,
) {
  const timersRef = useRef<Map<string, number>>(new Map());
  const archivedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const part of parts) {
      if (part.type !== "tool" || part.status !== "done") continue;
      if (timersRef.current.has(part.id) || archivedRef.current.has(part.id)) {
        continue;
      }

      const timeoutId = window.setTimeout(() => {
        timersRef.current.delete(part.id);
        archivedRef.current.add(part.id);
        if (part.hideFromTimeline) {
          onRemove?.(messageId, part.id);
        } else {
          onArchive(messageId, part.id);
        }
      }, TOOL_ARCHIVE_DELAY_MS);

      timersRef.current.set(part.id, timeoutId);
    }
  }, [parts, messageId, onArchive]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers.values()) window.clearTimeout(id);
      timers.clear();
    };
  }, [messageId]);
}