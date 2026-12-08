import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { latestFollowUpInThread } from "./followUpOffer";
import { useFollowUpTabKey } from "./useFollowUpTabKey";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ChartColumnIcon,
  ChatIcon,
  Folder01Icon,
  Settings02Icon,
  ShoppingBag01Icon,
} from "@hugeicons/core-free-icons";
import { ChatView } from "./ChatView";
import { ChatBackdrop } from "./ChatBackdrop";
import { confirmDialog } from "./confirmDialog";
import { runAssistantTurn } from "./assistantTurn";
import { generateChatTitle } from "./chatTitle";
import {
  assertModelReady,
  resolveChatCompletionAuth,
  searchGateApiModel,
} from "./modelApi";
import { DEFAULT_MODEL_ID, getModel, isModelId, type ModelId } from "./models";
import {
  pendingAttachmentsFromFiles,
  pickComposerAttachments,
  stagePendingAttachments,
  type PendingComposerAttachment,
} from "./chatAttachments";
import {
  type AssistantPlanPart,
  type Chat,
  archiveAssistantCommandApproval,
  archiveAssistantPlanOffer,
  archiveAssistantTool,
  markAssistantPlanBuilt,
  removeAssistantToolPart,
  appendAssistantPart,
  chatTitleFromText,
  newChatId,
  newMessageId,
} from "./chatStore";
import {
  loadChatWorkspace,
  saveChatWorkspace,
  type Project,
} from "./chatWorkspace";
import {
  ensureChatWorkspaceDirectory,
  ensureParentWorkspacePath,
  resolveChatWorkspacePath,
} from "./chatWorkspacePaths";
import {
  ProjectCreateModal,
  type ProjectModalMode,
} from "./ProjectCreateModal";
import { DEFAULT_WORKSPACE_PATH, isTauriApp } from "./projectPaths";
import {
  findProjectIdForPath,
  pickWorkspaceDirectory,
  syncWorkspaceRoot,
} from "./workspaceLocation";
import { SidebarChatRow } from "./SidebarChatRow";
import { ShopView } from "./ShopView";
import { ChatSidebar } from "./ChatSidebar";
import { ProjectsSidebar } from "./ProjectsSidebar";
import { ProfileCard } from "./ProfileCard";
import { SettingsView, type SettingsTabId } from "./SettingsView";
import { useAppearanceSettings } from "./useAppearanceSettings";
import { submitCommandApproval } from "./commandApproval";
import { submitPlanOffer } from "./planOffer";
import { findActivePlanInMessages } from "./planParts";
import { PlanPanel } from "./PlanPanel";
import { RightDockSlot } from "./RightDockSlot";
import { useRightDockWidth } from "./useRightDockWidth";
import { TerminalPanel } from "./TerminalPanel";
import { useTerminals } from "./useTerminals";
import { recordChatUsage } from "./usageLedger";
import { DebugLogPanel } from "./DebugLogPanel";
import { debugLog } from "./debugLog";
import { registerChatAgentBridge } from "./chatAgentBridge";
import { registerTerminalUiBridge } from "./terminalUiBridge";
import "./App.css";

type SidebarTab = "chat" | "projects" | "shop";

const CROSSFADE = { duration: 0.22, ease: "easeInOut" as const };

export default function App() {
  const appearance = useAppearanceSettings();
  const [message, setMessage] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingComposerAttachment[]
  >([]);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("chat");
  const [modelId, setModelId] = useState<ModelId>(DEFAULT_MODEL_ID);
  const [chats, setChats] = useState<Chat[]>(() => loadChatWorkspace().chats);
  const [projects, setProjects] = useState<Project[]>(
    () => loadChatWorkspace().projects,
  );
  const [showArchivedChats, setShowArchivedChats] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [projectModalMode, setProjectModalMode] =
    useState<ProjectModalMode>("create");
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [projectModalChatId, setProjectModalChatId] = useState<string | null>(
    null,
  );
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [streamingTextPartId, setStreamingTextPartId] = useState<string | null>(
    null,
  );
  const [runningChatId, setRunningChatId] = useState<string | null>(null);
  const [inferenceStoppable, setInferenceStoppable] = useState(false);
  const inferenceAbortRef = useRef<AbortController | null>(null);
  const chatsRef = useRef(chats);
  const activeChatIdRef = useRef(activeChatId);
  chatsRef.current = chats;
  activeChatIdRef.current = activeChatId;
  const [settingsTab, setSettingsTab] = useState<SettingsTabId | null>(null);
  const [showPerf, setShowPerf] = useState(false);
  const [showDebugLog, setShowDebugLog] = useState(false);
  const [fps, setFps] = useState(0);
  const frames = useRef(0);
  const lastTick = useRef(performance.now());

  const showSecondarySidebar =
    settingsTab === null && (sidebarTab === "chat" || sidebarTab === "projects");
  const terminals = useTerminals();
  const terminalsRef = useRef(terminals);
  terminalsRef.current = terminals;
  const hasTerminals = terminals.terminals.length > 0;
  const showTerminalDock = !settingsTab && hasTerminals && terminals.panelOpen;
  const [planPanelOpen, setPlanPanelOpen] = useState(true);
  const [planPanelAwaiting, setPlanPanelAwaiting] = useState(false);
  const planPanelPlaceholder = useMemo(
    (): AssistantPlanPart => ({
      type: "plan",
      id: "plan-awaiting",
      title: "Project plan",
      emoji: "📋",
      markdown: "",
      status: "writing",
    }),
    [],
  );
  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [chats, activeChatId],
  );
  const activePlan = useMemo(
    () => findActivePlanInMessages(activeChat?.messages ?? []),
    [activeChat?.messages],
  );
  const showPlanDock =
    !settingsTab &&
    planPanelOpen &&
    (!!activePlan || planPanelAwaiting);
  const showRightDock = showPlanDock || showTerminalDock;
  const rightDockChromeReserve =
    52 + (showSecondarySidebar ? 280 : 0) + 8;
  const {
    width: rightDockWidth,
    isResizing: isResizingDock,
    onResizePointerDown,
  } = useRightDockWidth({ chromeReservePx: rightDockChromeReserve });

  const openSettings = (tab: SettingsTabId) => {
    setSettingsTab(tab);
  };

  const closeSettings = () => {
    setSettingsTab(null);
  };

  const startNewChat = () => {
    setActiveChatId(null);
    setMessage("");
  };

  const returnToChat = () => {
    if (settingsTab) closeSettings();
    setSidebarTab("chat");
    inferenceAbortRef.current?.abort();
    setStreamingTextPartId(null);
    startNewChat();
  };

  const handleNewChat = () => {
    if (settingsTab) closeSettings();
    setSidebarTab("chat");
    inferenceAbortRef.current?.abort();
    setStreamingTextPartId(null);
    startNewChat();
  };

  useEffect(() => {
    let id = 0;
    const loop = (t: number) => {
      frames.current += 1;
      const dt = t - lastTick.current;
      if (dt >= 1000) {
        setFps((frames.current * 1000) / dt);
        frames.current = 0;
        lastTick.current = t;
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && e.key.toLowerCase() === "f") setShowPerf((v) => !v);
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowDebugLog((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    debugLog("info", "app", "Ferrite ADE session", {
      tauri: isTauriApp(),
      userAgent: navigator.userAgent,
    });
  }, []);

  useEffect(() => {
    saveChatWorkspace({ chats, projects });
  }, [chats, projects]);

  const chatActive = activeChat !== null && activeChat.messages.length > 0;

  const latestFollowUp = useMemo(
    () =>
      latestFollowUpInThread(
        activeChat?.messages ?? [],
        streamingTextPartId,
      ),
    [activeChat?.messages, streamingTextPartId],
  );

  const [workspacePath, setWorkspacePath] = useState("");
  const [sessionWorkspacePath, setSessionWorkspacePath] = useState<
    string | null
  >(null);
  const [sessionProjectId, setSessionProjectId] = useState<string | null>(null);
  const [expandedProjectIds, setExpandedProjectIds] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    const chatOverride = activeChat?.workspacePath?.trim();
    if (chatOverride) {
      setWorkspacePath(chatOverride);
      void syncWorkspaceRoot(chatOverride);
      return;
    }

    const projectPath = activeChat?.projectId
      ? projects.find((p) => p.id === activeChat.projectId)?.path?.trim()
      : undefined;
    if (projectPath) {
      setWorkspacePath(projectPath);
      void syncWorkspaceRoot(projectPath);
      return;
    }

    if (sessionWorkspacePath?.trim()) {
      setWorkspacePath(sessionWorkspacePath.trim());
      void syncWorkspaceRoot(sessionWorkspacePath);
      return;
    }

    let cancelled = false;
    void (async () => {
      if (!isTauriApp()) {
        if (!cancelled) setWorkspacePath(DEFAULT_WORKSPACE_PATH);
        return;
      }
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const root = await invoke<string>("ensure_default_workspace");
        if (!cancelled) {
          setWorkspacePath(root);
          await syncWorkspaceRoot(root);
        }
      } catch {
        if (!cancelled) setWorkspacePath(DEFAULT_WORKSPACE_PATH);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeChat?.workspacePath,
    activeChat?.projectId,
    activeChat?.id,
    projects,
    sessionWorkspacePath,
  ]);

  const patchChat = useCallback((chatId: string, patch: Partial<Chat>) => {
    setChats((prev) =>
      prev.map((c) => (c.id === chatId ? { ...c, ...patch } : c)),
    );
  }, []);

  useEffect(() => {
    if (!activeChat?.id || activeChat.workspacePath?.trim()) return;
    let cancelled = false;
    void (async () => {
      try {
        const path = await resolveChatWorkspacePath(activeChat, projects);
        if (!path || cancelled) return;
        patchChat(activeChat.id, { workspacePath: path });
        setWorkspacePath(path);
        await syncWorkspaceRoot(path);
      } catch {
        /* keep parent fallback from sync effect */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeChat?.id, activeChat?.workspacePath, activeChat?.projectId, projects, patchChat]);

  registerTerminalUiBridge({
    focusTerminal: (id) => {
      terminalsRef.current.setActiveId(id);
      terminalsRef.current.openPanel();
      void terminalsRef.current.refresh();
    },
  });

  registerChatAgentBridge({
    listChats: () => chatsRef.current,
    getActiveChatId: () => activeChatIdRef.current,
    getWorkspaceInfo: () => {
      const activeId = activeChatIdRef.current;
      const chat = activeId
        ? chatsRef.current.find((c) => c.id === activeId)
        : undefined;
      return {
        workspaceRoot: workspacePath.trim(),
        activeChatId: activeId,
        activeChatTitle: chat?.title ?? null,
        chatWorkspacePath:
          chat?.workspacePath?.trim() || workspacePath.trim() || null,
        projectId: chat?.projectId ?? sessionProjectId,
      };
    },
    renameChat: (id, title) => {
      setChats((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title } : c)),
      );
    },
    deleteChat: (id) => {
      setChats((prev) => prev.filter((c) => c.id !== id));
      if (activeChatIdRef.current === id) {
        inferenceAbortRef.current?.abort();
        setStreamingTextPartId(null);
        setActiveChatId(null);
        setMessage("");
      }
    },
  });

  const handleWorkspacePathPick = useCallback(async () => {
    const picked = await pickWorkspaceDirectory();
    if (!picked) return;
    const projectId = await findProjectIdForPath(picked, projects);
    setWorkspacePath(picked);
    if (activeChatId) {
      patchChat(activeChatId, {
        projectId,
        workspacePath: projectId ? null : picked,
        archived: false,
      });
    } else if (projectId) {
      setSessionProjectId(projectId);
      setSessionWorkspacePath(null);
    } else {
      setSessionProjectId(null);
      setSessionWorkspacePath(picked);
    }
    await syncWorkspaceRoot(picked);
  }, [activeChatId, patchChat, projects]);

  const deleteChat = useCallback(
    async (chatId: string) => {
      const ok = await confirmDialog("Delete this chat?", "Delete chat");
      if (!ok) return;
      setChats((prev) => prev.filter((c) => c.id !== chatId));
      if (activeChatId === chatId) {
        inferenceAbortRef.current?.abort();
        setStreamingTextPartId(null);
        setActiveChatId(null);
        setMessage("");
      }
    },
    [activeChatId],
  );

  const renameChat = useCallback(
    (chatId: string) => {
      const current = chats.find((c) => c.id === chatId)?.title ?? "";
      const next = window.prompt("Rename chat", current);
      if (next?.trim()) patchChat(chatId, { title: next.trim() });
    },
    [chats, patchChat],
  );

  const toggleArchiveChat = useCallback(
    (chatId: string) => {
      const chat = chats.find((c) => c.id === chatId);
      if (!chat) return;
      const archived = !chat.archived;
      patchChat(chatId, { archived });
      if (archived && activeChatId === chatId) startNewChat();
    },
    [chats, patchChat, activeChatId],
  );

  const assignChatProject = useCallback(
    (chatId: string, projectId: string | null) => {
      patchChat(chatId, { projectId, archived: false });
    },
    [patchChat],
  );

  const openProjectModal = useCallback((chatId: string | null = null) => {
    setProjectModalMode("create");
    setEditingProjectId(null);
    setProjectModalChatId(chatId);
    setProjectModalOpen(true);
  }, []);

  const openEditProjectModal = useCallback((projectId: string) => {
    setProjectModalMode("edit");
    setEditingProjectId(projectId);
    setProjectModalChatId(null);
    setProjectModalOpen(true);
  }, []);

  const handleProjectCreated = useCallback(
    (project: Project, assignChatId: string | null) => {
      setProjects((prev) => [project, ...prev]);
      if (assignChatId) {
        patchChat(assignChatId, { projectId: project.id, archived: false });
      }
    },
    [patchChat],
  );

  const handleProjectUpdated = useCallback((project: Project) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === project.id ? project : p)),
    );
  }, []);

  const deleteProject = useCallback(
    async (projectId: string) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) return;
      const ok = await confirmDialog(
        `Delete project “${project.name}”? Chats stay in your sidebar, unassigned from this project.`,
        "Delete project",
      );
      if (!ok) return;
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      setChats((prev) =>
        prev.map((c) =>
          c.projectId === projectId ? { ...c, projectId: null } : c,
        ),
      );
      setExpandedProjectIds((prev) => {
        const next = new Set(prev);
        next.delete(projectId);
        return next;
      });
      if (sessionProjectId === projectId) {
        setSessionProjectId(null);
      }
    },
    [projects, sessionProjectId],
  );

  const editingProject =
    editingProjectId != null
      ? (projects.find((p) => p.id === editingProjectId) ?? null)
      : null;

  const toggleProjectChatList = useCallback((projectId: string) => {
    setExpandedProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  }, []);

  const renderSidebarChat = (chat: Chat, nested = false) => (
    <SidebarChatRow
      nested={nested}
      title={chat.title}
      active={chat.id === activeChatId}
      busy={chat.id === runningChatId}
      projects={projects}
      archived={Boolean(chat.archived)}
      inProject={Boolean(chat.projectId)}
      onSelect={() => {
        setActiveChatId(chat.id);
        const nextModel =
          chat.modelId && isModelId(chat.modelId)
            ? chat.modelId
            : DEFAULT_MODEL_ID;
        setModelId(nextModel);
        if (settingsTab) closeSettings();
      }}
      onRename={() => renameChat(chat.id)}
      onDelete={() => deleteChat(chat.id)}
      onToggleArchive={() => toggleArchiveChat(chat.id)}
      onAssignProject={(projectId) => assignChatProject(chat.id, projectId)}
      onNewProject={() => openProjectModal(chat.id)}
    />
  );

  const handleArchiveTool = useCallback((messageId: string, partId: string) => {
    setChats((prev) =>
      prev.map((c) => ({
        ...c,
        messages: archiveAssistantTool(c.messages, messageId, partId),
      })),
    );
  }, []);

  const handleRemoveTool = useCallback((messageId: string, partId: string) => {
    setChats((prev) =>
      prev.map((c) => ({
        ...c,
        messages: removeAssistantToolPart(c.messages, messageId, partId),
      })),
    );
  }, []);

  const handleArchiveApproval = useCallback(
    (messageId: string, partId: string) => {
      setChats((prev) =>
        prev.map((c) => ({
          ...c,
          messages: archiveAssistantCommandApproval(c.messages, messageId, partId),
        })),
      );
    },
    [],
  );

  const handleModelChange = useCallback(
    (id: ModelId) => {
      setModelId(id);
      if (activeChatId) {
        patchChat(activeChatId, { modelId: id });
      }
    },
    [activeChatId, patchChat],
  );

  const handleCommandApproval = useCallback(
    (_messageId: string, partId: string, decision: Parameters<typeof submitCommandApproval>[1]) => {
      submitCommandApproval(partId, decision);
    },
    [],
  );

  const handlePlanOffer = useCallback(
    (_messageId: string, partId: string, decision: Parameters<typeof submitPlanOffer>[1]) => {
      submitPlanOffer(partId, decision);
      if (decision === "accept") {
        setPlanPanelOpen(true);
        setPlanPanelAwaiting(true);
      }
    },
    [],
  );

  const handleArchivePlanOffer = useCallback(
    (messageId: string, partId: string) => {
      setChats((prev) =>
        prev.map((c) => ({
          ...c,
          messages: archiveAssistantPlanOffer(c.messages, messageId, partId),
        })),
      );
    },
    [],
  );

  const stopInference = useCallback(() => {
    inferenceAbortRef.current?.abort();
    inferenceAbortRef.current = null;
    setStreamingTextPartId(null);
    setInferenceStoppable(false);
    setRunningChatId(null);
  }, []);

  const sendMessage = async (overrideText?: string) => {
    if (
      inferenceStoppable &&
      runningChatId &&
      runningChatId === activeChatId
    ) {
      stopInference();
      return;
    }

    const text = (overrideText ?? message).trim();
    if (!text && pendingAttachments.length === 0) return;

    const pendingSnapshot = [...pendingAttachments];
    let attachments: Awaited<ReturnType<typeof stagePendingAttachments>> | undefined;
    if (pendingSnapshot.length > 0) {
      try {
        attachments = await stagePendingAttachments(pendingSnapshot);
        setPendingAttachments([]);
      } catch (err) {
        const errText = err instanceof Error ? err.message : String(err);
        window.alert(`Could not stage attachments: ${errText}`);
        return;
      }
    }

    const usageText =
      text || pendingSnapshot.map((p) => p.name).join(", ") || "attachments";
    recordChatUsage(modelId, usageText);
    inferenceAbortRef.current?.abort();
    inferenceAbortRef.current = new AbortController();
    setStreamingTextPartId(null);
    setInferenceStoppable(false);

    const userMsg = {
      id: newMessageId(),
      role: "user" as const,
      content: text || "(see attachments)",
      attachments,
    };
    const assistantId = newMessageId();
    const assistantMsg = {
      id: assistantId,
      role: "assistant" as const,
      parts: [],
      archivedTools: [],
    };

    const threadMsgs = [userMsg, assistantMsg];
    const chatId = activeChatId ?? newChatId();
    const isNewChat = !activeChatId;

    let chatWorkspacePath: string | null =
      activeChat?.workspacePath?.trim() ?? null;
    if (isNewChat) {
      try {
        const parent = await ensureParentWorkspacePath({
          sessionWorkspacePath,
          sessionProjectId,
          projects,
        });
        chatWorkspacePath = await ensureChatWorkspaceDirectory(parent, chatId);
        await syncWorkspaceRoot(chatWorkspacePath);
        setWorkspacePath(chatWorkspacePath);
      } catch (err) {
        const errText = err instanceof Error ? err.message : String(err);
        window.alert(`Could not create chat workspace folder: ${errText}`);
        return;
      }
    }

    if (isNewChat) {
      setChats((prev) => [
        {
          id: chatId,
          title: chatTitleFromText(usageText),
          messages: threadMsgs,
          createdAt: Date.now(),
          projectId: sessionProjectId,
          workspacePath: chatWorkspacePath,
          modelId,
        },
        ...prev,
      ]);
      setActiveChatId(chatId);
    } else {
      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChatId
            ? {
                ...c,
                messages: [...c.messages, userMsg, assistantMsg],
                modelId,
              }
            : c,
        ),
      );
    }

    const priorMessages = activeChat?.messages ?? [];
    const apiThread = [...priorMessages, userMsg];

    const model = getModel(modelId);
    try {
      assertModelReady(modelId);
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: appendAssistantPart(c.messages, assistantId, {
                  type: "text",
                  id: newMessageId(),
                  content: `${errText}\n\nOpen Settings → Models and add your ${model.provider} API key (DeepSeek: platform.deepseek.com).`,
                }),
              }
            : c,
        ),
      );
      setMessage("");
      return;
    }

    setRunningChatId(chatId);
    void runAssistantTurn({
      chatId,
      assistantId,
      modelId,
      getMessages: () => apiThread,
      setChats,
      setStreamingTextPartId,
      signal: inferenceAbortRef.current.signal,
      onInferenceActive: () => setInferenceStoppable(true),
      onPlanPanelOpen: () => setPlanPanelOpen(true),
    }).finally(() => {
      setInferenceStoppable(false);
      setRunningChatId((current) => (current === chatId ? null : current));
    });

    if (
      isNewChat &&
      (model.provider === "deepseek" || model.provider === "openai")
    ) {
      void resolveChatCompletionAuth(modelId)
        .then((auth) =>
          generateChatTitle({
            auth,
            model: searchGateApiModel(modelId, auth),
            userMessage: usageText,
          }),
        )
        .then((title) => {
          setChats((prev) =>
            prev.map((c) => (c.id === chatId ? { ...c, title } : c)),
          );
        })
        .catch(() => {
          /* keep truncated first-line title */
        });
    }

    setMessage("");
  };

  const handleBuildPlan = useCallback(() => {
    if (!activeChatId || !activePlan) return;
    const { assistantMessageId, part } = activePlan;
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChatId
          ? {
              ...c,
              messages: markAssistantPlanBuilt(
                c.messages,
                assistantMessageId,
                part.id,
              ),
            }
          : c,
      ),
    );
    void sendMessage(
      `Build it — execute this plan step by step in the workspace.\n\n---\n\n${part.markdown}`,
    );
  }, [activeChatId, activePlan, sendMessage]);

  useEffect(() => {
    if (activePlan) {
      setPlanPanelOpen(true);
      setPlanPanelAwaiting(false);
    }
  }, [activePlan?.part.id]);

  const regenerateAssistantMessage = useCallback(
    (assistantMessageId: string) => {
      if (!activeChatId || runningChatId === activeChatId) return;
      const chat = chats.find((c) => c.id === activeChatId);
      if (!chat) return;

      const cutIndex = chat.messages.findIndex((m) => m.id === assistantMessageId);
      if (cutIndex < 0) return;

      let userIdx = -1;
      for (let i = cutIndex - 1; i >= 0; i--) {
        if (chat.messages[i].role === "user") {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) return;

      const trimmed = chat.messages.slice(0, cutIndex);
      const apiThread = trimmed;
      const assistantId = newMessageId();
      const modelForChat =
        chat.modelId && isModelId(chat.modelId) ? chat.modelId : modelId;

      inferenceAbortRef.current?.abort();
      inferenceAbortRef.current = new AbortController();
      setStreamingTextPartId(null);
      setInferenceStoppable(false);

      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChatId
            ? {
                ...c,
                messages: [
                  ...trimmed,
                  {
                    id: assistantId,
                    role: "assistant" as const,
                    parts: [],
                    archivedTools: [],
                  },
                ],
                modelId: modelForChat,
              }
            : c,
        ),
      );

      try {
        assertModelReady(modelForChat);
      } catch (err) {
        const errText = err instanceof Error ? err.message : String(err);
        setChats((prev) =>
          prev.map((c) =>
            c.id === activeChatId
              ? {
                  ...c,
                  messages: appendAssistantPart(c.messages, assistantId, {
                    type: "text",
                    id: newMessageId(),
                    content: errText,
                  }),
                }
              : c,
          ),
        );
        return;
      }

      setModelId(modelForChat);
      setRunningChatId(activeChatId);
      void runAssistantTurn({
        chatId: activeChatId,
        assistantId,
        modelId: modelForChat,
        getMessages: () => apiThread,
        setChats,
        setStreamingTextPartId,
        signal: inferenceAbortRef.current.signal,
        onInferenceActive: () => setInferenceStoppable(true),
        onPlanPanelOpen: () => setPlanPanelOpen(true),
      }).finally(() => {
        setInferenceStoppable(false);
        setRunningChatId((current) =>
          current === activeChatId ? null : current,
        );
      });
    },
    [activeChatId, chats, modelId, runningChatId],
  );

  useFollowUpTabKey({
    enabled: chatActive && settingsTab === null,
    latestFollowUp,
    composerDraft: message,
    onAccept: (reply) => sendMessage(reply),
  });

  return (
    <div
      className={[
        "app",
        settingsTab ? "app--settings" : "",
        showSecondarySidebar ? "app--chat-sidebar-open" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <aside
        className="sidebar sidebar--collapsed sidebar--rail"
        data-tauri-drag-region="deep"
      >
        <div className="sidebar-main">
          <div className="sidebar-rail-top">
            <img
              className="sidebar-rail__logo"
              src="/ferrite-logo.png?v=4"
              alt="Ferrite"
              width={28}
              height={28}
              draggable={false}
            />
          </div>

          <nav className="sidebar-rail" aria-label="Quick navigation">
            <button
              type="button"
              className={`sidebar-rail__btn${sidebarTab === "chat" && !settingsTab ? " sidebar-rail__btn--active" : ""}`}
              aria-label="Chat"
              onClick={returnToChat}
            >
              <HugeiconsIcon icon={ChatIcon} size={20} strokeWidth={2} />
            </button>
            <button
              type="button"
              className={`sidebar-rail__btn${sidebarTab === "projects" && !settingsTab ? " sidebar-rail__btn--active" : ""}`}
              aria-label="Projects"
              onClick={() => {
                closeSettings();
                setSidebarTab("projects");
              }}
            >
              <HugeiconsIcon icon={Folder01Icon} size={20} strokeWidth={2} />
            </button>
            <button
              type="button"
              className={`sidebar-rail__btn${sidebarTab === "shop" && !settingsTab ? " sidebar-rail__btn--active" : ""}`}
              aria-label="Shop"
              onClick={() => {
                closeSettings();
                setSidebarTab("shop");
              }}
            >
              <HugeiconsIcon icon={ShoppingBag01Icon} size={20} strokeWidth={2} />
            </button>
            <button
              type="button"
              className={`sidebar-rail__btn${settingsTab === "usage" ? " sidebar-rail__btn--active" : ""}`}
              aria-label="Usage"
              onClick={() => openSettings("usage")}
            >
              <HugeiconsIcon icon={ChartColumnIcon} size={20} strokeWidth={2} />
            </button>
            <button
              type="button"
              className={`sidebar-rail__btn${settingsTab !== null && settingsTab !== "usage" ? " sidebar-rail__btn--active" : ""}`}
              aria-label="Settings"
              onClick={() => openSettings("general")}
            >
              <HugeiconsIcon icon={Settings02Icon} size={20} strokeWidth={2} />
            </button>
          </nav>
        </div>

        <ProfileCard expanded={false} onOpenSettings={openSettings} />
      </aside>

      {showSecondarySidebar && sidebarTab === "chat" ? (
        <ChatSidebar
          onNewChat={handleNewChat}
          chats={chats}
          showArchivedChats={showArchivedChats}
          onToggleArchived={() => setShowArchivedChats((v) => !v)}
          renderChatRow={renderSidebarChat}
        />
      ) : null}
      {showSecondarySidebar && sidebarTab === "projects" ? (
        <ProjectsSidebar
          projects={projects}
          chats={chats}
          expandedProjectIds={expandedProjectIds}
          onToggleProjectExpand={toggleProjectChatList}
          onNewProject={() => openProjectModal(null)}
          onEditProject={openEditProjectModal}
          onDeleteProject={deleteProject}
          renderChatRow={renderSidebarChat}
        />
      ) : null}

      <main
        className={[
          "main",
          settingsTab ? "main--settings" : "main--chat",
          showRightDock ? "main--terminals" : "",
          isResizingDock ? "main--dock-resizing" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        style={
          showRightDock
            ? ({ "--right-dock-w": `${rightDockWidth}px` } as CSSProperties)
            : undefined
        }
      >
        <div className="mac-window-drag" data-tauri-drag-region aria-hidden />
        <AnimatePresence mode="wait" initial={false}>
          {settingsTab ? (
            <motion.div
              key="settings"
              className="main-crossfade main-crossfade--settings"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={CROSSFADE}
            >
              <SettingsView
                tab={settingsTab}
                onTabChange={setSettingsTab}
                onClose={closeSettings}
              />
            </motion.div>
          ) : sidebarTab === "shop" ? (
            <motion.div
              key="shop"
              className="main-crossfade main-crossfade--shop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={CROSSFADE}
            >
              <ShopView />
            </motion.div>
          ) : (
            <motion.div
              key="chat"
              className="main-crossfade main-crossfade--chat"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={CROSSFADE}
            >
              {appearance.backdropEnabled && !chatActive ? (
                <ChatBackdrop backdropId={appearance.backdropId} />
              ) : null}
              <div className="chat-workspace">
                <div className="chat-surface hero--layered">
                  <ChatView
                    active={chatActive}
                    messages={activeChat?.messages ?? []}
                    streamingTextPartId={streamingTextPartId}
                    onAssistantTextPartComplete={() => {
                      setStreamingTextPartId(null);
                    }}
                    onArchiveTool={handleArchiveTool}
                    onRemoveTool={handleRemoveTool}
                    onArchiveApproval={handleArchiveApproval}
                    onCommandApproval={handleCommandApproval}
                    onPlanOffer={handlePlanOffer}
                    onArchivePlanOffer={handleArchivePlanOffer}
                    message={message}
                    modelId={modelId}
                    onMessageChange={setMessage}
                    onModelChange={handleModelChange}
                    inferenceRunning={
                      inferenceStoppable && runningChatId === activeChatId
                    }
                    onSend={() => void sendMessage()}
                    onStopInference={stopInference}
                    onSendUserMessage={(text) => void sendMessage(text)}
                    onRegenerateAssistant={regenerateAssistantMessage}
                    pendingAttachments={pendingAttachments}
                    onPickAttachments={() =>
                      void pickComposerAttachments().then((picked) => {
                        if (picked.length) {
                          setPendingAttachments((prev) => [...prev, ...picked]);
                        }
                      })
                    }
                    onPasteAttachmentFiles={(files) =>
                      void pendingAttachmentsFromFiles(files).then((picked) => {
                        if (picked.length) {
                          setPendingAttachments((prev) => [...prev, ...picked]);
                        }
                      })
                    }
                    onRemovePendingAttachment={(id) =>
                      setPendingAttachments((prev) =>
                        prev.filter((p) => p.id !== id),
                      )
                    }
                    workspacePath={workspacePath}
                    onWorkspacePathPick={() => void handleWorkspacePathPick()}
                    openTerminalCount={
                      settingsTab || showPlanDock ? 0 : terminals.runningCount
                    }
                    onOpenTerminals={terminals.openPanel}
                    hasPlan={
                      !settingsTab &&
                      !showPlanDock &&
                      (!!activePlan || planPanelAwaiting)
                    }
                    onOpenPlan={() => setPlanPanelOpen(true)}
                    chatTitle={activeChat?.title ?? "New chat"}
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {showRightDock ? (
          <RightDockSlot onResizePointerDown={onResizePointerDown}>
            {showPlanDock ? (
              <PlanPanel
                open={showPlanDock}
                plan={
                  activePlan?.part ??
                  (planPanelAwaiting ? planPanelPlaceholder : null)
                }
                inferenceRunning={
                  inferenceStoppable && runningChatId === activeChatId
                }
                onClose={() => setPlanPanelOpen(false)}
                onBuild={handleBuildPlan}
              />
            ) : (
              <TerminalPanel
                open={showTerminalDock}
                terminals={terminals.terminals}
                activeId={terminals.activeId}
                onSelect={terminals.setActiveId}
                onClose={terminals.closePanel}
                onKill={(id) => void terminals.killTerminal(id)}
              />
            )}
          </RightDockSlot>
        ) : null}
      </main>

      <ProjectCreateModal
        open={projectModalOpen}
        mode={projectModalMode}
        editingProject={editingProject}
        assignChatId={projectModalChatId}
        onClose={() => setProjectModalOpen(false)}
        onCreated={handleProjectCreated}
        onUpdated={handleProjectUpdated}
      />

      {showPerf && (
        <div className="perf">
          <strong>Performance</strong>
          <div>FPS: {fps.toFixed(1)}</div>
          <div className="perf-hint">Shift+F — hide</div>
        </div>
      )}

      <DebugLogPanel
        open={showDebugLog}
        onClose={() => setShowDebugLog(false)}
      />
    </div>
  );
}
