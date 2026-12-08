import { ADE_SYSTEM_PROMPT } from "./adeSystemPrompt";
import { parseMentionTags } from "./mentionParse";
import { pickSearchQuery } from "./searchQuery";
import { shouldSearchWeb } from "./searchRouter";
import {
  WEB_SEARCH_INSTRUCTIONS,
  buildThreadContext,
  formatSearchContext,
  runWebSearch,
} from "./webSearchPipeline";
import { runAgentToolByName, toolKindFromName } from "./agentToolRunner";
import {
  DISALLOWED_SEARCH_SHELL_MESSAGE,
  isDisallowedSearchShell,
} from "./searchShellPolicy";
import { debugLog } from "./debugLog";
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
import { parseOfferFollowUpTool } from "./parseOfferFollowUpTool";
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

function uiMessagesToApi(
  thread: ChatMessage[],
  opts?: { systemSuffix?: string; lastUserCleanText?: string },
): ApiChatMessage[] {
  let system = ADE_SYSTEM_PROMPT;
  if (opts?.systemSuffix) {
    system += opts.systemSuffix;
  }
  const api: ApiChatMessage[] = [{ role: "system", content: system }];

  for (let i = 0; i < thread.length; i += 1) {
    const msg = thread[i]!;
    if (msg.role === "user") {
      const isLastUser = !thread.slice(i + 1).some((m) => m.role === "user");
      const content =
        isLastUser && opts?.lastUserCleanText
          ? opts.lastUserCleanText
          : msg.content;
      api.push({ role: "user", content });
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

  const thread = params.getMessages();

  try {
    const { apiKey } = assertModelReady(modelId);
    const model = resolveApiModel(modelId);
    const tools = openAiToolsForAde();

    const lastUser = [...thread].reverse().find((m) => m.role === "user");
    const rawUserText = lastUser?.role === "user" ? lastUser.content : "";
    const mentionMeta = parseMentionTags(rawUserText);
    const threadContext = buildThreadContext(thread);
    const searchSeed = mentionMeta.cleanText || rawUserText;

    let systemSuffix = "";

    if (searchSeed) {
      let gate = { search: false, query: "" };
      const skipGate = mentionMeta.forceWeb === true;
      if (!skipGate) {
        try {
          gate = await shouldSearchWeb(apiKey, searchSeed, threadContext);
        } catch (gateErr) {
          debugLog("warn", "search-gate", "gate failed", gateErr);
        }
      } else {
        gate = { search: true, query: "" };
      }
      const doSearch = mentionMeta.forceWeb === true || gate.search;
      if (doSearch) {
        const query = pickSearchQuery({
          forceWeb: mentionMeta.forceWeb,
          userText: searchSeed,
          gateQuery: gate.query,
          gateSearch: gate.search,
        });
        const webToolId = newMessageId();
        addToolPart(setChats, chatId, assistantId, {
          type: "tool",
          id: webToolId,
          kind: "web_search",
          path: query,
          status: "running",
        });

        try {
          const hits = await runWebSearch(query);
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: markAssistantToolDone(
                      c.messages,
                      assistantId,
                      webToolId,
                    ),
                  }
                : c,
            ),
          );
          systemSuffix = `\n\n${WEB_SEARCH_INSTRUCTIONS}\n\n${formatSearchContext(hits)}`;
          debugLog("info", "web-pipeline", "injected search context", {
            query,
            hits: hits.length,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: markAssistantToolDone(
                      c.messages,
                      assistantId,
                      webToolId,
                    ),
                  }
                : c,
            ),
          );
          throw new Error(`Web search failed: ${message}`);
        }
      }
    }

    let apiMessages = uiMessagesToApi(thread, {
      systemSuffix,
      lastUserCleanText:
        mentionMeta.cleanText && mentionMeta.cleanText !== rawUserText
          ? mentionMeta.cleanText
          : undefined,
    });
    let turnTextPartId: string | null = null;
    let committedText = "";

    const pushTurnText = (fullText: string) => {
      if (!fullText) return;
      if (!turnTextPartId) {
        turnTextPartId = newMessageId();
        setStreamingTextPartId(turnTextPartId);
        setChats((prev) =>
          prev.map((c) =>
            c.id === chatId
              ? {
                  ...c,
                  messages: appendAssistantPart(c.messages, assistantId, {
                    type: "text",
                    id: turnTextPartId!,
                    content: fullText,
                  }),
                }
              : c,
          ),
        );
        return;
      }
      const id = turnTextPartId;
      setStreamingTextPartId(id);
      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: updateAssistantTextPart(
                  c.messages,
                  assistantId,
                  id,
                  fullText,
                ),
              }
            : c,
        ),
      );
    };

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      if (params.signal?.aborted) return;

      let roundText = "";

      const streamResult = await streamDeepseekChat({
        apiKey,
        model,
        messages: apiMessages,
        tools,
        signal: params.signal,
        onTextDelta: (delta) => {
          roundText += delta;
          const fullText =
            committedText && roundText
              ? `${committedText}\n\n${roundText}`
              : `${committedText}${roundText}`;
          pushTurnText(fullText);
        },
      });

      setStreamingTextPartId(null);

      const roundContent = roundText || streamResult.content || "";
      if (roundContent.trim()) {
        committedText =
          committedText && roundContent
            ? `${committedText}\n\n${roundContent}`
            : committedText || roundContent;
        pushTurnText(committedText);
      }

      const assistantApi: ApiChatMessage = {
        role: "assistant",
        content: streamResult.content || null,
      };

      if (streamResult.toolCalls.length === 0) {
        if (!turnTextPartId && streamResult.content?.trim()) {
          pushTurnText(streamResult.content);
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

      let roundHadWorkspaceTools = false;

      for (const call of apiToolCalls) {
        if (params.signal?.aborted) return;

        if (call.function.name === "offer_follow_up") {
          const offer = parseOfferFollowUpTool(call.function.arguments);
          if (offer) {
            setChats((prev) =>
              prev.map((c) =>
                c.id === chatId
                  ? {
                      ...c,
                      messages: appendAssistantPart(c.messages, assistantId, {
                        type: "follow_up_offer",
                        id: newMessageId(),
                        question: offer.question,
                        acceptMessage: offer.acceptMessage,
                      }),
                    }
                  : c,
              ),
            );
          }
          apiMessages = [
            ...apiMessages,
            {
              role: "tool",
              tool_call_id: call.id,
              content: offer
                ? "Tab follow-up registered for the user."
                : "Error: offer_follow_up requires question ending with ?",
            },
          ];
          continue;
        }

        roundHadWorkspaceTools = true;

        const toolUiId = newMessageId();
        let path = ".";
        let parsed: {
          path?: string;
          pattern?: string;
          new_name?: string;
          from?: string;
          to?: string;
          command?: string;
          title?: string;
          terminal_id?: string;
          close_all?: boolean;
          reason?: string;
          url?: string;
          query?: string;
        } = {};
        try {
          parsed = JSON.parse(call.function.arguments) as typeof parsed;
          if (
            call.function.name === "web_fetch" &&
            typeof parsed.url === "string"
          ) {
            path = parsed.url.trim();
          } else if (
            call.function.name === "grep" &&
            typeof parsed.pattern === "string"
          ) {
            path = parsed.pattern.trim();
          } else if (
            call.function.name === "rename_file" &&
            typeof parsed.path === "string" &&
            typeof parsed.new_name === "string"
          ) {
            path = `${parsed.path} → ${parsed.new_name.trim()}`;
          } else if (
            call.function.name === "move_file" &&
            typeof parsed.from === "string" &&
            typeof parsed.to === "string"
          ) {
            path = `${parsed.from} → ${parsed.to.trim()}`;
          } else if (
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

        if (
          call.function.name === "terminal_exec" &&
          command &&
          isDisallowedSearchShell(command)
        ) {
          result = {
            ok: false,
            error: DISALLOWED_SEARCH_SHELL_MESSAGE,
          };
        }

        const needsApproval =
          call.function.name === "terminal_exec" &&
          !useInteractive &&
          !!command &&
          !result &&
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

      if (!roundHadWorkspaceTools) return;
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
    debugLog("error", "assistant", "turn failed", message);
    appendErrorPart(setChats, chatId, assistantId, message);
  }
}

function appendErrorPart(
  setChats: SetChats,
  chatId: string,
  assistantId: string,
  message: string,
) {
  debugLog("warn", "assistant", message);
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