import { ADE_SYSTEM_PROMPT } from "./adeSystemPrompt";
import { runAgentToolByName, toolKindFromName } from "./agentToolRunner";
import {
  isCommandAutoAllowed,
  setCommandAutoAllowed,
  waitForCommandApproval,
} from "./commandApproval";
import type { ModelId } from "./models";
import {
  appendAssistantPart,
  markAssistantToolDone,
  newMessageId,
  updateAssistantTextPart,
  updateCommandApprovalPart,
  type AssistantToolPart,
  type Chat,
  type ChatMessage,
  type CommandApprovalStatus,
} from "./chatStore";
import { streamDeepseekChat } from "./deepseekStream";
import {
  assertModelReady,
  resolveApiModel,
  type ApiChatMessage,
  type ApiToolCall,
} from "./modelApi";
import { openAiToolsForAde } from "./openaiToolSchemas";

const MAX_TOOL_ROUNDS = 12;

type SetChats = (fn: (prev: Chat[]) => Chat[]) => void;

type Params = {
  chatId: string;
  assistantId: string;
  modelId: ModelId;
  getMessages: () => ChatMessage[];
  setChats: SetChats;
  setStreamingTextPartId: (id: string | null) => void;
  signal?: AbortSignal;
};

function uiMessagesToApi(thread: ChatMessage[]): ApiChatMessage[] {
  const api: ApiChatMessage[] = [{ role: "system", content: ADE_SYSTEM_PROMPT }];

  for (const msg of thread) {
    if (msg.role === "user") {
      api.push({ role: "user", content: msg.content });
      continue;
    }
    const text = msg.parts
      .filter((p) => p.type === "text")
      .map((p) => p.content)
      .join("\n\n")
      .trim();
    if (text) api.push({ role: "assistant", content: text });
  }

  return api;
}

function addToolPart(
  setChats: SetChats,
  chatId: string,
  assistantId: string,
  tool: AssistantToolPart,
) {
  setChats((prev) =>
    prev.map((c) =>
      c.id === chatId
        ? {
            ...c,
            messages: appendAssistantPart(c.messages, assistantId, tool),
          }
        : c,
    ),
  );
}

export async function runAssistantTurn(params: Params) {
  const { chatId, assistantId, modelId, setChats, setStreamingTextPartId } =
    params;

  let apiMessages = uiMessagesToApi(params.getMessages());

  try {
    const { apiKey } = assertModelReady(modelId);
    const model = resolveApiModel(modelId);
    const tools = openAiToolsForAde();

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      if (params.signal?.aborted) return;

      let textPartId: string | null = null;
      let accumulated = "";

      const streamResult = await streamDeepseekChat({
        apiKey,
        model,
        messages: apiMessages,
        tools,
        signal: params.signal,
        onTextDelta: (delta) => {
          accumulated += delta;
          if (!textPartId) {
            textPartId = newMessageId();
            setStreamingTextPartId(textPartId);
            setChats((prev) =>
              prev.map((c) =>
                c.id === chatId
                  ? {
                      ...c,
                      messages: appendAssistantPart(c.messages, assistantId, {
                        type: "text",
                        id: textPartId!,
                        content: accumulated,
                      }),
                    }
                  : c,
              ),
            );
            return;
          }
          const id = textPartId;
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: updateAssistantTextPart(
                      c.messages,
                      assistantId,
                      id,
                      accumulated,
                    ),
                  }
                : c,
            ),
          );
        },
      });

      setStreamingTextPartId(null);

      const assistantApi: ApiChatMessage = {
        role: "assistant",
        content: streamResult.content || null,
      };

      if (streamResult.toolCalls.length === 0) {
        if (!textPartId && streamResult.content) {
          const id = newMessageId();
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: appendAssistantPart(c.messages, assistantId, {
                      type: "text",
                      id,
                      content: streamResult.content,
                    }),
                  }
                : c,
            ),
          );
        }
        return;
      }

      const apiToolCalls: ApiToolCall[] = streamResult.toolCalls.map((t) => ({
        id: t.id || `call_${newMessageId()}`,
        type: "function" as const,
        function: { name: t.name, arguments: t.arguments },
      }));
      assistantApi.tool_calls = apiToolCalls;
      apiMessages = [...apiMessages, assistantApi];

      for (const call of apiToolCalls) {
        if (params.signal?.aborted) return;

        const toolUiId = newMessageId();
        let path = ".";
        let parsed: {
          path?: string;
          command?: string;
          title?: string;
          terminal_id?: string;
          close_all?: boolean;
          reason?: string;
        } = {};
        try {
          parsed = JSON.parse(call.function.arguments) as typeof parsed;
          if (
            call.function.name === "terminal_exec" &&
            typeof parsed.command === "string"
          ) {
            path = parsed.command;
          } else if (
            call.function.name === "create_terminal" &&
            typeof parsed.title === "string" &&
            parsed.title.trim()
          ) {
            path = parsed.title.trim();
          } else if (typeof parsed.path === "string") {
            path = parsed.path;
          } else if (call.function.name === "create_terminal") {
            path = "New shell";
          } else if (call.function.name === "close_terminal") {
            path = parsed.close_all
              ? "all"
              : parsed.terminal_id?.trim() || "terminal";
          }
        } catch {
          /* keep default */
        }

        const kind =
          toolKindFromName(call.function.name) ?? ("read" as const);

        let result: Awaited<ReturnType<typeof runAgentToolByName>>["result"] | undefined;

        const command =
          typeof parsed.command === "string" ? parsed.command.trim() : "";
        const reason =
          typeof parsed.reason === "string" && parsed.reason.trim()
            ? parsed.reason.trim()
            : "";
        const useInteractive =
          typeof parsed.terminal_id === "string" &&
          parsed.terminal_id.trim().length > 0;

        const needsApproval =
          call.function.name === "terminal_exec" &&
          !useInteractive &&
          !!command &&
          !isCommandAutoAllowed();

        const wentThroughApproval = needsApproval;

        if (needsApproval) {
          const approvalId = newMessageId();
          const decisionPromise = waitForCommandApproval(approvalId);
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: appendAssistantPart(c.messages, assistantId, {
                      type: "command_approval",
                      id: approvalId,
                      command,
                      reason,
                      status: "pending",
                    }),
                  }
                : c,
            ),
          );

          const decision = await decisionPromise;
          const status: CommandApprovalStatus =
            decision === "decline"
              ? "declined"
              : decision === "allow_always"
                ? "allow_always"
                : "accepted";

          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: updateCommandApprovalPart(
                      c.messages,
                      assistantId,
                      approvalId,
                      status,
                    ),
                  }
                : c,
            ),
          );

          if (decision === "allow_always") setCommandAutoAllowed();
          if (decision === "decline") {
            result = {
              ok: false,
              error: "User declined running this command.",
            };
          }
        }

        addToolPart(setChats, chatId, assistantId, {
          type: "tool",
          id: toolUiId,
          kind,
          path,
          status: "running",
          hideFromTimeline: wentThroughApproval,
        });

        if (result === undefined) {
          const ran = await runAgentToolByName(
            call.function.name,
            call.function.arguments,
          );
          result = ran.result;
        }

        const payload = result.ok
          ? result.summary
          : `Error: ${result.error}`;

        setChats((prev) =>
          prev.map((c) =>
            c.id === chatId
              ? {
                  ...c,
                  messages: markAssistantToolDone(
                    c.messages,
                    assistantId,
                    toolUiId,
                  ),
                }
              : c,
          ),
        );

        apiMessages = [
          ...apiMessages,
          {
            role: "tool",
            tool_call_id: call.id,
            content: payload,
          },
        ];
      }
    }

    appendErrorPart(
      setChats,
      chatId,
      assistantId,
      "Stopped after too many tool rounds.",
    );
  } catch (err) {
    setStreamingTextPartId(null);
    const message = err instanceof Error ? err.message : String(err);
    appendErrorPart(setChats, chatId, assistantId, message);
  }
}

function appendErrorPart(
  setChats: SetChats,
  chatId: string,
  assistantId: string,
  message: string,
) {
  setChats((prev) =>
    prev.map((c) =>
      c.id === chatId
        ? {
            ...c,
            messages: appendAssistantPart(c.messages, assistantId, {
              type: "text",
              id: newMessageId(),
              content: message,
            }),
          }
        : c,
    ),
  );
}