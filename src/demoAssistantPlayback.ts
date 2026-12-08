import {
  appendAssistantPart,
  markAssistantToolDone,
  newMessageId,
  type AssistantPart,
  type AssistantToolPart,
  type Chat,
} from "./chatStore";
import type { DemoStep } from "./chatToolDemo";

export type DemoPlayback = {
  chatId: string;
  assistantId: string;
  steps: DemoStep[];
  index: number;
};

type StartHandlers = {
  onStreamPart: (assistantId: string, partId: string) => void;
  onIdle: () => void;
};

type UpdateChats = (fn: (prev: Chat[]) => Chat[]) => void;

function pushPart(
  setChats: UpdateChats,
  chatId: string,
  assistantId: string,
  part: AssistantPart,
) {
  setChats((prev) =>
    prev.map((c) =>
      c.id === chatId
        ? { ...c, messages: appendAssistantPart(c.messages, assistantId, part) }
        : c,
    ),
  );
}

export function runDemoStep(
  playback: DemoPlayback,
  setChats: UpdateChats,
  handlers: StartHandlers,
  schedule: (fn: () => void, ms: number) => number,
): boolean {
  const step = playback.steps[playback.index];
  if (!step) {
    handlers.onIdle();
    return false;
  }

  if (step.type === "text") {
    const partId = newMessageId();
    pushPart(setChats, playback.chatId, playback.assistantId, {
      type: "text",
      id: partId,
      content: step.content,
    });
    handlers.onStreamPart(playback.assistantId, partId);
    playback.index += 1;
    return true;
  }

  const partId = newMessageId();
  const toolPart: AssistantToolPart = {
    type: "tool",
    id: partId,
    kind: step.kind,
    path: step.path,
    status: "running",
  };
  pushPart(setChats, playback.chatId, playback.assistantId, toolPart);
  handlers.onIdle();
  playback.index += 1;

  schedule(() => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === playback.chatId
          ? {
              ...c,
              messages: markAssistantToolDone(
                c.messages,
                playback.assistantId,
                partId,
              ),
            }
          : c,
      ),
    );
    runDemoStep(playback, setChats, handlers, schedule);
  }, step.durationMs);

  return true;
}

export function advanceAfterTextStream(
  playback: DemoPlayback,
  setChats: UpdateChats,
  handlers: StartHandlers,
  schedule: (fn: () => void, ms: number) => number,
): DemoPlayback | null {
  runDemoStep(playback, setChats, handlers, schedule);
  if (playback.index >= playback.steps.length) return null;
  return playback;
}