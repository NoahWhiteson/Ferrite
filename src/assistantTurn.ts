import { uiMessagesToApi } from "./attachmentApi";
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
import { getChatTitle } from "./chatAgentBridge";
import { debugLog } from "./debugLog";
import {
  chatApprovalDestructive,
  readToolRiskFlags,
  terminalExecNeedsApproval,
} from "./approvalPolicy";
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
  type ChatCleanupPreviewItem,
  type CommandApprovalKind,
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
import { getMaxToolRoundsCap } from "./settingsGeneral";
import { getSkillIdForToolName } from "./skillCatalog";
import { formatSkillsSystemHint } from "./skillStore";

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

    let systemSuffix = formatSkillsSystemHint();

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

    let apiMessages = await uiMessagesToApi(thread, {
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

    const toolRoundCap = getMaxToolRoundsCap();
    for (let round = 0; toolRoundCap === null || round < toolRoundCap; round += 1) {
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
          chat_id?: string;
          chat_ids?: string[];
          message?: string;
          target?: string;
          staged?: boolean;
          content?: string;
        } = {};
        try {
          parsed = JSON.parse(call.function.arguments) as typeof parsed;
          if (call.function.name === "list_skills") {
            path = "installed";
          } else if (getSkillIdForToolName(call.function.name)) {
            path = call.function.name;
          } else if (
            call.function.name === "web_fetch" &&
            typeof parsed.url === "string"
          ) {
            path = parsed.url.trim();
          } else if (call.function.name === "list_chats") {
            path = "sidebar";
          } else if (
            call.function.name === "read_chat" &&
            typeof parsed.chat_id === "string"
          ) {
            path = parsed.chat_id.trim();
          } else if (
            call.function.name === "rename_chat" &&
            typeof parsed.title === "string"
          ) {
            path = parsed.title.trim();
          } else if (
            call.function.name === "delete_chat" &&
            typeof parsed.chat_id === "string"
          ) {
            path = parsed.chat_id.trim();
          } else if (call.function.name === "search_chats") {
            path =
              typeof parsed.query === "string" ? parsed.query.trim() : "chats";
          } else if (
            call.function.name === "glob_files" &&
            typeof parsed.pattern === "string"
          ) {
            path = parsed.pattern.trim();
          } else if (
            call.function.name === "git_commit" &&
            typeof parsed.message === "string"
          ) {
            path = parsed.message.trim();
          } else if (call.function.name === "run_make") {
            const t =
              typeof parsed.target === "string" ? parsed.target.trim() : "";
            path = t ? `make ${t}` : "make";
          } else if (call.function.name === "get_workspace_info") {
            path = "info";
          } else if (call.function.name === "read_terminal") {
            path = parsed.terminal_id?.trim() || "latest";
          } else if (call.function.name === "cleanup_chats") {
            const n = Array.isArray(parsed.chat_ids)
              ? parsed.chat_ids.filter((id) => typeof id === "string").length
              : 0;
            path = `${n} chats`;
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

        const chatIdArg =
          typeof parsed.chat_id === "string" ? parsed.chat_id.trim() : "";
        const cleanupChatIds = Array.isArray(parsed.chat_ids)
          ? [
              ...new Set(
                parsed.chat_ids
                  .filter((id): id is string => typeof id === "string")
                  .map((id) => id.trim())
                  .filter(Boolean),
              ),
            ]
          : [];

        let approvalCommand = command;
        let chatCleanupPreview: ChatCleanupPreviewItem[] | undefined;
        let approvalKind: CommandApprovalKind = "terminal";
        const toolRisk = readToolRiskFlags(parsed);
        let approvalDestructive = toolRisk.destructive;

        if (call.function.name === "rename_chat" && chatIdArg) {
          const nextTitle =
            typeof parsed.title === "string" ? parsed.title.trim() : "";
          const prevTitle = getChatTitle(chatIdArg);
          approvalCommand = `Rename chat: "${prevTitle ?? chatIdArg}" → "${nextTitle}"`;
          approvalKind = "chat";
          approvalDestructive = chatApprovalDestructive("rename_chat", parsed);
        } else if (call.function.name === "delete_chat" && chatIdArg) {
          const prevTitle = getChatTitle(chatIdArg);
          approvalCommand = "Remove 1 chat";
          chatCleanupPreview = [
            { chatId: chatIdArg, title: prevTitle ?? chatIdArg },
          ];
          approvalKind = "chat";
          approvalDestructive = chatApprovalDestructive("delete_chat", parsed);
        } else if (
          call.function.name === "cleanup_chats" &&
          cleanupChatIds.length
        ) {
          const n = cleanupChatIds.length;
          approvalCommand = `Remove ${n} chat${n === 1 ? "" : "s"}`;
          chatCleanupPreview = cleanupChatIds.map((id) => ({
            chatId: id,
            title: getChatTitle(id) ?? id,
          }));
          approvalKind = "chat";
          approvalDestructive = chatApprovalDestructive("cleanup_chats", parsed);
        }

        const makeTarget =
          typeof parsed.target === "string" ? parsed.target.trim() : "";
        const makeCommand = makeTarget ? `make ${makeTarget}` : "make";
        const commitMessage =
          typeof parsed.message === "string" ? parsed.message.trim() : "";

        if (call.function.name === "run_make") {
          approvalCommand = makeCommand;
        } else if (call.function.name === "git_commit" && commitMessage) {
          approvalCommand = `git commit -m ${JSON.stringify(commitMessage)}`;
        }

        const execStyleApprovalFlags =
          call.function.name === "git_commit"
            ? { destructive: toolRisk.destructive, requiresApproval: true }
            : call.function.name === "run_make"
              ? toolRisk
              : toolRisk;

        const needsExecStyleApproval =
          !result &&
          ((call.function.name === "terminal_exec" &&
            !useInteractive &&
            !!command) ||
            call.function.name === "run_make" ||
            (call.function.name === "git_commit" && !!commitMessage));

        const needsTerminalApproval =
          needsExecStyleApproval &&
          terminalExecNeedsApproval(
            execStyleApprovalFlags,
            isCommandAutoAllowed(),
          );

        const needsChatApproval =
          ((call.function.name === "rename_chat" && !!chatIdArg) ||
            (call.function.name === "delete_chat" && !!chatIdArg) ||
            (call.function.name === "cleanup_chats" &&
              cleanupChatIds.length > 0)) &&
          !result;

        const needsApproval = needsTerminalApproval || needsChatApproval;
        const approvalReason =
          needsChatApproval && reason
            ? reason
            : needsTerminalApproval
              ? reason
              : needsChatApproval
                ? reason || "Chat change requested by assistant"
                : reason;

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
                      command: approvalCommand,
                      reason: approvalReason,
                      status: "pending",
                      chatCleanup: chatCleanupPreview,
                      approvalKind,
                      destructive: approvalDestructive,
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

          if (decision === "allow_always" && needsTerminalApproval) {
            setCommandAutoAllowed();
          }
          if (decision === "decline") {
            result = {
              ok: false,
              error: needsChatApproval
                ? "User declined this chat change."
                : "User declined running this command.",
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

        const lineStats =
          result.ok &&
          (kind === "edit" || kind === "create") &&
          (result.linesAdded !== undefined || result.linesRemoved !== undefined)
            ? {
                linesAdded: result.linesAdded,
                linesRemoved: result.linesRemoved,
              }
            : undefined;

        setChats((prev) =>
          prev.map((c) =>
            c.id === chatId
              ? {
                  ...c,
                  messages: markAssistantToolDone(
                    c.messages,
                    assistantId,
                    toolUiId,
                    lineStats,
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
      toolRoundCap === null
        ? "Stopped after too many tool rounds."
        : `Stopped after ${toolRoundCap} tool rounds — raise the cap in Settings → General or ask to continue.`,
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