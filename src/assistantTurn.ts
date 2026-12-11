import { contributorNotes, type ModelAssignment } from "./multiModelChat";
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
import { agentModelRoute, type ModelId } from "./models";
import { runAcpTurn } from "./acpTurn";
import {
  appendAssistantPart,
  markAssistantJevUsed,
  markAssistantToolDone,
  newMessageId,
  removeAssistantTextPart,
  updateAssistantToolPart,
  updateAssistantTextPart,
  updateCommandApprovalPart,
  finalizeAssistantPlanIfDraft,
  updatePlanOfferPart,
  upsertAssistantPlanPart,
  type AssistantToolPart,
  type Chat,
  type ChatMessage,
  type ChatCleanupPreviewItem,
  type CommandApprovalKind,
  type CommandApprovalStatus,
} from "./chatStore";
import { streamDeepseekChat } from "./deepseekStream";
import { streamGoogleChat } from "./googleStream";
import { streamOpenAiChat } from "./openaiStream";
import { streamOpenAiCodexChat } from "./openaiCodexStream";
import {
  chatModelForAuth,
  resolveChatCompletionAuth,
  searchGateApiModel,
  type ApiChatMessage,
  type ApiToolCall,
} from "./modelApi";
import {
  parseOfferFollowUpTool,
  type ParsedOfferFollowUp,
} from "./parseOfferFollowUpTool";
import { splitTrailingFollowUpOffer, userReplyForOffer } from "./followUpOffer";
import {
  parseOfferPlanTool,
  parsePartialWritePlanTool,
  parseWritePlanTool,
  type ParsedWritePlan,
} from "./parsePlanTools";
import type { StreamToolCallAccum } from "./chatCompletionsStream";
import { persistPlanMarkdown, PLAN_FILE_RELATIVE } from "./planFile";
import { isPlanWriteUnlocked } from "./planParts";
import {
  planToolDoneLabel,
  planToolStatusFromMarkdown,
} from "./planWritingStatus";
import { waitForPlanOffer } from "./planOffer";
import { openAiToolsForAde } from "./openaiToolSchemas";
import { getMaxToolRoundsCap } from "./settingsGeneral";
import { recordUsageOutput } from "./usageLedger";
import { getSkillIdForToolName } from "./skillCatalog";
import { formatSkillsSystemHint } from "./skillStore";
import {
  buildJevInjection,
  JEV_AGENT_HINT,
  runJevContextTool,
} from "./jevContext";
import { recordJevSavings } from "./jevSavings";
import { isJevActive } from "./settingsExperimental";

type SetChats = (fn: (prev: Chat[]) => Chat[]) => void;

type Params = {
  chatId: string;
  assistantId: string;
  modelId: ModelId;
  workspacePath: string;
  getMessages: () => ChatMessage[];
  setChats: SetChats;
  setStreamingTextPartId: (id: string | null) => void;
  signal?: AbortSignal;
  assignment?: ModelAssignment;
  onResult?: (text: string) => void;
  /** Fires once the model is streaming or a tool is executing (not during auth/search-gate). */
  onInferenceActive?: () => void;
  /** Opens the plan side panel when write_plan runs. */
  onPlanPanelOpen?: () => void;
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

const READ_ONLY_TOOLS = new Set([
  "list_directory",
  "read_file",
  "search_files",
  "grep",
  "glob_files",
  "search_assets",
  "jev_context",
  "asset_library_skill",
  "gradient_design_skill",
]);

export async function runAssistantTurn(params: Params) {
  const { chatId, assistantId, modelId, setChats, setStreamingTextPartId } =
    params;

  const thread = params.getMessages();
  let inferenceActiveSent = false;
  const markInferenceActive = () => {
    if (inferenceActiveSent) return;
    inferenceActiveSent = true;
    params.onInferenceActive?.();
  };

  let sessionOutputText = "";
  let finalResult = "";
  const noteAssistantOutput = (chunk: string) => {
    const t = chunk.trim();
    if (!t) return;
    sessionOutputText = sessionOutputText
      ? `${sessionOutputText}\n\n${t}`
      : t;
  };
  const flushUsageOutput = () => {
    if (params.signal?.aborted) return;
    recordUsageOutput(modelId, sessionOutputText);
  };

  let planPartId: string | null = null;
  let planToolUiId: string | null = null;
  let planDraftTitle = "";
  let lastPlanMarkdown = "";

  try {
    const route = agentModelRoute(modelId);
    if (route) {
      markInferenceActive();
      const reply = await runAcpTurn({
        chatId, assistantId, route, workspacePath: params.workspacePath,
        messages: thread, signal: params.signal, setChats, setStreamingTextPartId,
        assignment: params.assignment,
      });
      finalResult = reply;
      noteAssistantOutput(reply);
      return;
    }
    const chatAuth = await resolveChatCompletionAuth(modelId);
    const model = chatModelForAuth(modelId, chatAuth);
    const readOnly = params.assignment?.readOnly;
    const tools = openAiToolsForAde().filter((tool) => !readOnly || READ_ONLY_TOOLS.has(tool.function.name));

    const lastUser = [...thread].reverse().find((m) => m.role === "user");
    const rawUserText = lastUser?.role === "user" ? lastUser.content : "";
    const mentionMeta = parseMentionTags(rawUserText);
    const threadContext = buildThreadContext(thread);
    const searchSeed = mentionMeta.cleanText || rawUserText;

    let systemSuffix = formatSkillsSystemHint();
    if (isJevActive()) {
      systemSuffix += JEV_AGENT_HINT;
    }

    if (searchSeed && !readOnly && params.workspacePath) {
      try {
        const jev = await buildJevInjection(searchSeed);
        if (jev) {
          systemSuffix += jev.suffix;
          recordJevSavings(jev.tokensSaved, jev.usdSaved);
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: markAssistantJevUsed(c.messages, assistantId),
                  }
                : c,
            ),
          );
          debugLog("info", "jev", "injected context", {
            files: jev.selectedPaths.length,
            tokensSaved: jev.tokensSaved,
          });
        }
      } catch (err) {
        debugLog("warn", "jev", "context build failed", err);
      }
    }

    const libraryRequested = /\basset library\b/i.test(rawUserText);
    if (searchSeed && !readOnly && (mentionMeta.forceWeb || (!params.assignment?.skipSearchGate && !libraryRequested))) {
      let gate = { search: false, query: "" };
      const skipGate = mentionMeta.forceWeb === true;
      if (!skipGate) {
        try {
          gate = await shouldSearchWeb(
            chatAuth,
            searchGateApiModel(modelId, chatAuth),
            searchSeed,
            threadContext,
          );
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
        markInferenceActive();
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
          systemSuffix += `\n\n${WEB_SEARCH_INSTRUCTIONS}\n\n${formatSearchContext(hits)}`;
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

    if (params.signal?.aborted) return;
    if (params.assignment?.instructions) systemSuffix += `\n\n${params.assignment.instructions}`;
    let apiMessages = await uiMessagesToApi(thread, {
      systemSuffix,
      lastUserCleanText:
        mentionMeta.cleanText && mentionMeta.cleanText !== rawUserText
          ? mentionMeta.cleanText
          : undefined,
    });
    const notes = contributorNotes(params.assignment);
    const latest = apiMessages[apiMessages.length - 1];
    if (notes && latest?.role === "user") {
      latest.content = typeof latest.content === "string"
        ? `${latest.content}\n\n${notes}`
        : [...latest.content, { type: "text", text: notes }];
    }
    let turnTextPartId: string | null = null;
    const loadedSkillIds = new Set<string>();
    let exploreOnlyRounds = 0;
    let followUp: ParsedOfferFollowUp | null = null;
    const fileChanges = new Map<string, "create" | "edit" | "delete">();
    let successfulTools = 0;
    let lastToolError = "";

    const EXPLORATION_TOOL_NAMES = new Set([
      "web_fetch",
      "search_assets",
      "list_directory",
      "read_file",
      "search_files",
      "grep",
      "glob_files",
      "list_skills",
      "get_workspace_info",
      "git_status",
      "git_diff",
      "read_chat",
      "list_chats",
      "search_chats",
      "read_terminal",
      "diff_file",
      "jev_context",
    ]);

    const clearInterimAssistantText = () => {
      if (!turnTextPartId) return;
      const partId = turnTextPartId;
      turnTextPartId = null;
      setStreamingTextPartId(null);
      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: removeAssistantTextPart(
                  c.messages,
                  assistantId,
                  partId,
                ),
              }
            : c,
        ),
      );
    };

    const pushTurnText = (fullText: string) => {
      if (!fullText) return;
      if (!turnTextPartId) {
        const id = newMessageId();
        turnTextPartId = id;
        setStreamingTextPartId(id);
        setChats((prev) =>
          prev.map((c) =>
            c.id === chatId
              ? {
                  ...c,
                  messages: appendAssistantPart(c.messages, assistantId, {
                    type: "text",
                    id,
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

    let planCompleteChatAnnounced = false;
    let planWriteApproved = isPlanWriteUnlocked(params.getMessages());

    const announcePlanCompleteInChat = (title: string) => {
      if (planCompleteChatAnnounced) return;
      planCompleteChatAnnounced = true;
      const safeTitle = title.trim() || "Project plan";
      const text = `I wrote the plan **${safeTitle}** in the Plan panel and saved it to \`${PLAN_FILE_RELATIVE}\` in this chat folder. Open it on the right when you are ready, then press **Build It!** to have me implement it step by step.`;
      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: appendAssistantPart(c.messages, assistantId, {
                  type: "text",
                  id: newMessageId(),
                  content: text,
                }),
              }
            : c,
        ),
      );
      noteAssistantOutput(text);
    };

    const syncPlanToolStatus = (markdown: string) => {
      lastPlanMarkdown = markdown;
      const path = planToolStatusFromMarkdown(markdown);
      markInferenceActive();
      if (!planToolUiId) {
        planToolUiId = newMessageId();
        addToolPart(setChats, chatId, assistantId, {
          type: "tool",
          id: planToolUiId,
          kind: "plan",
          path,
          status: "running",
        });
        return;
      }
      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: updateAssistantToolPart(
                  c.messages,
                  assistantId,
                  planToolUiId!,
                  { path },
                ),
              }
            : c,
        ),
      );
    };

    const finishPlanTool = () => {
      if (!planToolUiId) return;
      const toolId = planToolUiId;
      const path = planToolDoneLabel(lastPlanMarkdown);
      setChats((prev) =>
        prev.map((c) => {
          if (c.id !== chatId) return c;
          const withPath = updateAssistantToolPart(
            c.messages,
            assistantId,
            toolId,
            { path },
          );
          return {
            ...c,
            messages: markAssistantToolDone(withPath, assistantId, toolId),
          };
        }),
      );
    };

    const pushPlanDraft = (draft: ParsedWritePlan) => {
      if (!planWriteApproved) return;
      if (!planPartId) planPartId = newMessageId();
      const title =
        draft.title.trim() || planDraftTitle.trim() || "Project plan";
      if (!planDraftTitle.trim()) planDraftTitle = title;
      const markdown = draft.markdown;
      if (markdown.trim()) {
        void persistPlanMarkdown(markdown, title);
      }
      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: upsertAssistantPlanPart(
                  c.messages,
                  assistantId,
                  planPartId!,
                  {
                    title,
                    emoji: draft.emoji,
                    markdown,
                    status: draft.complete ? "ready" : "writing",
                  },
                ),
              }
            : c,
        ),
      );
      syncPlanToolStatus(markdown);
      params.onPlanPanelOpen?.();
    };

    const onWritePlanStreamArgs = (argsJson: string) => {
      if (!planWriteApproved) return;
      const partial = parsePartialWritePlanTool(argsJson, planDraftTitle);
      if (partial) pushPlanDraft(partial);
    };

    const onToolCallsUpdate = (calls: StreamToolCallAccum[]) => {
      for (const tc of calls) {
        if (tc.name === "write_plan") onWritePlanStreamArgs(tc.arguments);
      }
    };

    const streamReply = (
      messages: ApiChatMessage[],
      availableTools: typeof tools,
      onTextDelta: (delta: string) => void,
    ) => {
      const options = {
        model,
        messages,
        tools: availableTools,
        signal: params.signal,
        onTextDelta,
      };
      return chatAuth.transport === "codex_subscription"
        ? streamOpenAiCodexChat({
            ...options,
            accessToken: chatAuth.accessToken,
            accountId: chatAuth.accountId,
            onWritePlanToolDelta: availableTools.length ? onWritePlanStreamArgs : undefined,
          })
        : chatAuth.provider === "openai"
          ? streamOpenAiChat({
              ...options,
              headers: chatAuth.headers,
              onToolCallsUpdate: availableTools.length ? onToolCallsUpdate : undefined,
            })
          : chatAuth.provider === "google"
            ? streamGoogleChat({
                ...options,
                apiKey:
                  chatAuth.headers.Authorization?.replace(/^Bearer\s+/i, "") ??
                  "",
                onToolCallsUpdate: availableTools.length ? onToolCallsUpdate : undefined,
              })
            : streamDeepseekChat({
                ...options,
                apiKey:
                  chatAuth.headers.Authorization?.replace(/^Bearer\s+/i, "") ??
                  "",
                onToolCallsUpdate: availableTools.length
                  ? onToolCallsUpdate
                  : undefined,
              });
    };

    const finishReply = (rawText: string): boolean => {
      let text = rawText.trim();
      if (followUp && text.endsWith(followUp.question)) {
        text = text.slice(0, -followUp.question.length).trimEnd();
      }
      const { body, offer } = followUp || successfulTools || lastToolError
        ? splitTrailingFollowUpOffer(text)
        : { body: text, offer: null };
      if (offer && !followUp) {
        followUp = { question: offer, acceptMessage: userReplyForOffer(offer) };
      }
      if (!body.trim() && !planCompleteChatAnnounced) return false;

      if (body.trim()) {
        pushTurnText(body);
        noteAssistantOutput(body);
        finalResult = body;
      } else {
        clearInterimAssistantText();
      }
      setStreamingTextPartId(null);

      if (followUp) {
        const { question, acceptMessage } = followUp;
        const partId = newMessageId();
        setChats((prev) =>
          prev.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  messages: appendAssistantPart(chat.messages, assistantId, {
                    type: "follow_up_offer",
                    id: partId,
                    question,
                    acceptMessage,
                  }),
                }
              : chat,
          ),
        );
      }
      return true;
    };

    const fallbackReply = (): string => {
      if (fileChanges.size > 0) {
        const verbs = { create: "Created", edit: "Updated", delete: "Deleted" };
        const highlights = [...fileChanges].slice(0, 3).map(([path, kind]) =>
          `${verbs[kind]} ${path.replace(/[\r\n]/g, " ")}.`,
        );
        if (fileChanges.size > highlights.length) {
          const remaining = fileChanges.size - highlights.length;
          highlights.push(`Also changed ${remaining} more ${remaining === 1 ? "file" : "files"}.`);
        }
        if (lastToolError) highlights.push("One of the tool calls reported an error.");
        return highlights.join(" ");
      }
      if (lastToolError) {
        return `A tool call failed: ${lastToolError.replace(/\s+/g, " ").slice(0, 220)}`;
      }
      if (successfulTools) return "I ran the tools shown under Actions and couldn’t generate a summary.";
      return "I couldn’t generate a reply. Please try again.";
    };

    const ensureReply = async (text: string) => {
      if (params.signal?.aborted) return;
      if (finishReply(text)) return;
      clearInterimAssistantText();

      try {
        const response = await streamReply(
          [
            ...apiMessages,
            {
              role: "system",
              content: "Give the user a brief final answer to their request in plain language. Report what was done and any unresolved issue based on the tool results. Respond in text, without a tool call or a follow-up offer.",
            },
          ],
          [],
          () => undefined,
        );
        if (params.signal?.aborted) return;
        if (finishReply(response.content)) return;
      } catch (error) {
        if (params.signal?.aborted) return;
        debugLog("warn", "assistant", "final reply retry failed", String(error));
      }
      finishReply(fallbackReply());
    };

    const configuredRoundCap = getMaxToolRoundsCap();
    const toolRoundCap = readOnly ? Math.min(configuredRoundCap ?? 6, 6) : configuredRoundCap;
    for (let round = 0; toolRoundCap === null || round < toolRoundCap; round += 1) {
      if (params.signal?.aborted) return;

      planWriteApproved ||= isPlanWriteUnlocked(params.getMessages());

      markInferenceActive();

      let roundText = "";

      const onTextDelta = (delta: string) => {
        if (params.signal?.aborted) return;
        roundText += delta;
        pushTurnText(roundText);
      };

      const streamResult = await streamReply(apiMessages, tools, onTextDelta);

      if (params.signal?.aborted) {
        clearInterimAssistantText();
        return;
      }

      setStreamingTextPartId(null);

      const roundContent = streamResult.content.trim() || roundText.trim();

      const assistantApi: ApiChatMessage = {
        role: "assistant",
        content: streamResult.content || null,
      };

      if (streamResult.toolCalls.length === 0) {
        await ensureReply(roundContent);
        return;
      }

      clearInterimAssistantText();

      const apiToolCalls: ApiToolCall[] = streamResult.toolCalls.map((t) => ({
        id: t.id || `call_${newMessageId()}`,
        type: "function" as const,
        function: { name: t.name, arguments: t.arguments },
      }));
      assistantApi.tool_calls = apiToolCalls;
      apiMessages = [...apiMessages, assistantApi];

      let roundHadWorkspaceTools = false;
      let planNeedsMoreWork = false;

      for (const call of apiToolCalls) {
        if (params.signal?.aborted) return;
        if (readOnly && !READ_ONLY_TOOLS.has(call.function.name)) {
          apiMessages.push({
            role: "tool",
            tool_call_id: call.id,
            content: "This contributor session only allows workspace inspection.",
          });
          continue;
        }

        if (call.function.name === "offer_plan") {
          const parsed = parseOfferPlanTool(call.function.arguments);
          if (!parsed) {
            apiMessages = [
              ...apiMessages,
              {
                role: "tool",
                tool_call_id: call.id,
                content: "Error: offer_plan requires a non-empty topic.",
              },
            ];
            continue;
          }
          const offerId = newMessageId();
          const decisionPromise = waitForPlanOffer(offerId);
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: appendAssistantPart(c.messages, assistantId, {
                      type: "plan_offer",
                      id: offerId,
                      topic: parsed.topic,
                      reason: parsed.reason,
                      status: "pending",
                    }),
                  }
                : c,
            ),
          );
          const decision = await decisionPromise;
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: updatePlanOfferPart(
                      c.messages,
                      assistantId,
                      offerId,
                      decision === "accept" ? "accepted" : "declined",
                    ),
                  }
                : c,
            ),
          );
          if (decision === "accept") {
            planNeedsMoreWork = true;
            planWriteApproved = true;
            planDraftTitle = parsed.topic;
            syncPlanToolStatus("");
            pushPlanDraft({
              title: parsed.topic,
              emoji: "📋",
              markdown: "",
              complete: false,
            });
          }
          apiMessages = [
            ...apiMessages,
            {
              role: "tool",
              tool_call_id: call.id,
              content:
                decision === "accept"
                  ? `User accepted. Call write_plan with a detailed markdown plan for: ${parsed.topic}`
                  : "User declined generating a plan for now.",
            },
          ];
          continue;
        }

        if (call.function.name === "write_plan") {
          if (!planWriteApproved) {
            apiMessages = [
              ...apiMessages,
              {
                role: "tool",
                tool_call_id: call.id,
                content:
                  "Error: call offer_plan first and wait until the user accepts the plan card (Generate plan). write_plan is blocked until then.",
              },
            ];
            continue;
          }
          const parsed = parseWritePlanTool(call.function.arguments);
          if (!parsed) {
            apiMessages = [
              ...apiMessages,
              {
                role: "tool",
                tool_call_id: call.id,
                content:
                  "Error: write_plan requires title and markdown string.",
              },
            ];
            continue;
          }
          pushPlanDraft(parsed);
          planNeedsMoreWork = !parsed.complete;
          if (parsed.complete) {
            finishPlanTool();
            announcePlanCompleteInChat(parsed.title);
          }
          const savedNote = parsed.markdown.trim()
            ? ` Also saved to ${PLAN_FILE_RELATIVE} in this chat folder.`
            : "";
          apiMessages = [
            ...apiMessages,
            {
              role: "tool",
              tool_call_id: call.id,
              content: parsed.complete
                ? `Plan saved in the Plan panel.${savedNote} ADE posted a short completion message in chat for the user. Do not repeat that announcement — wait for Build It! before large implementation.`
                : `Plan panel updated.${savedNote} Call write_plan again with more content or complete:true when finished.`,
            },
          ];
          continue;
        }

        if (call.function.name === "jev_context") {
          let focusQuery = "";
          try {
            const jevArgs = JSON.parse(call.function.arguments) as {
              query?: string;
            };
            focusQuery =
              typeof jevArgs.query === "string" ? jevArgs.query.trim() : "";
          } catch {
            focusQuery = "";
          }

          const toolUiId = newMessageId();
          addToolPart(setChats, chatId, assistantId, {
            type: "tool",
            id: toolUiId,
            kind: "jev",
            path: focusQuery || "workspace",
            status: "running",
          });

          const jevOut = await runJevContextTool(focusQuery);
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

          if (!jevOut.ok) {
            lastToolError = jevOut.error;
            apiMessages = [
              ...apiMessages,
              {
                role: "tool",
                tool_call_id: call.id,
                content: `Error: ${jevOut.error}`,
              },
            ];
            continue;
          }

          recordJevSavings(jevOut.tokensSaved, jevOut.usdSaved);
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: markAssistantJevUsed(c.messages, assistantId),
                  }
                : c,
            ),
          );
          successfulTools += 1;
          debugLog("info", "jev", "tool context", {
            query: focusQuery,
            files: jevOut.paths.length,
          });

          apiMessages = [
            ...apiMessages,
            {
              role: "tool",
              tool_call_id: call.id,
              content: `${jevOut.content}\n\n(${jevOut.paths.length} files selected. Use read_file only for paths not listed.)`,
            },
          ];
          continue;
        }

        if (call.function.name === "offer_follow_up") {
          const offer = parseOfferFollowUpTool(call.function.arguments);
          if (offer) followUp = offer;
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
          } else if (call.function.name === "search_assets") {
            path = typeof parsed.query === "string" ? parsed.query.trim() : "Asset Library";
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
          const skillId = getSkillIdForToolName(call.function.name);
          if (skillId && loadedSkillIds.has(skillId)) {
            result = {
              ok: true,
              summary:
                "Skill already loaded this turn. Use those instructions — do not call this skill tool again.",
            };
          } else {
            const ran = await runAgentToolByName(
              call.function.name,
              call.function.arguments,
            );
            result = ran.result;
            if (skillId && result.ok) loadedSkillIds.add(skillId);
          }
        }

        if (result.ok) {
          successfulTools += 1;
          if (kind === "create" || kind === "edit" || kind === "delete") {
            fileChanges.set(path, kind);
          }
        } else {
          lastToolError = result.error;
        }

        const payload = result.ok
          ? result.summary
          : `Error: ${result.error}`;

        const toolDetails = result.ok
          ? {
              linesAdded: result.linesAdded,
              linesRemoved: result.linesRemoved,
              editDiffId: result.editDiffId,
            }
          : { failed: true };

        setChats((prev) =>
          prev.map((c) =>
            c.id === chatId
              ? {
                  ...c,
                  messages: markAssistantToolDone(
                    c.messages,
                    assistantId,
                    toolUiId,
                    toolDetails,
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

      if (!roundHadWorkspaceTools && !planNeedsMoreWork) {
        await ensureReply(roundContent);
        return;
      }

      noteAssistantOutput(roundContent);

      const roundToolNames = apiToolCalls.map((t) => t.function.name);
      const exploreOnly = roundToolNames.every((n) =>
        EXPLORATION_TOOL_NAMES.has(n),
      );
      if (exploreOnly) {
        exploreOnlyRounds += 1;
      } else {
        exploreOnlyRounds = 0;
      }
      if (exploreOnlyRounds >= 4) {
        apiMessages = [
          ...apiMessages,
          {
            role: "system",
            content: readOnly
              ? "Finish with concise findings based on the information you gathered."
              : "You have done several read-only / fetch rounds. Stop listing and fetching. Implement with edit_file or create_file, or give the user a concise answer with what you have.",
          },
        ];
        exploreOnlyRounds = 0;
      }
    }

    const capNote = `I reached the ${toolRoundCap} tool-round limit.`;
    if (readOnly) {
      await ensureReply("");
    } else {
      finishReply(fileChanges.size ? `${fallbackReply()} ${capNote}` : capNote);
    }
  } catch (err) {
    setStreamingTextPartId(null);
    if (params.signal?.aborted) return;
    const message = err instanceof Error ? err.message : String(err);
    debugLog("error", "assistant", "turn failed", message);
    appendErrorPart(setChats, chatId, assistantId, message);
  } finally {
    if (!params.signal?.aborted) params.onResult?.(finalResult);
    const finalizePlanId = planPartId;
    if (finalizePlanId && !params.signal?.aborted) {
      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: finalizeAssistantPlanIfDraft(
                  c.messages,
                  assistantId,
                  finalizePlanId,
                ),
              }
            : c,
        ),
      );
    }
    if (planToolUiId && !params.signal?.aborted) {
      const toolId = planToolUiId;
      const path = planToolDoneLabel(lastPlanMarkdown);
      setChats((prev) =>
        prev.map((c) => {
          if (c.id !== chatId) return c;
          const assistant = c.messages.find(
            (m) => m.role === "assistant" && m.id === assistantId,
          );
          const toolPart =
            assistant?.role === "assistant"
              ? assistant.parts.find(
                  (p): p is AssistantToolPart =>
                    p.type === "tool" && p.id === toolId,
                )
              : undefined;
          if (!toolPart || toolPart.status === "done") return c;
          const withPath = updateAssistantToolPart(
            c.messages,
            assistantId,
            toolId,
            { path },
          );
          return {
            ...c,
            messages: markAssistantToolDone(withPath, assistantId, toolId),
          };
        }),
      );
    }
    flushUsageOutput();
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
