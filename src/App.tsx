import { AnimatePresence, motion } from "motion/react";
import {
  lazy,
  Suspense,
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
  File01Icon,
  Folder01Icon,
  Settings02Icon,
  ShoppingBag01Icon,
} from "@hugeicons/core-free-icons";
import { ChatView } from "./ChatView";
import { Modal } from "./Modal";
import { modelLabelForPicker } from "./codexModels";
import {
  contributorAssignment, isSimpleRequest, leadAssignment, modelHistory, routeModelTeam,
  savedModelIds, type ModelAssignment,
} from "./multiModelChat";
import { ChatBackdrop } from "./ChatBackdrop";
import { confirmDialog } from "./confirmDialog";
import { runAssistantTurn } from "./assistantTurn";
import { generateChatTitle } from "./chatTitle";
import {
  assertModelReady,
  resolveChatCompletionAuth,
  searchGateApiModel,
} from "./modelApi";
import { DEFAULT_MODEL_ID, getModel, type ModelId } from "./models";
import {
  pendingAttachmentsFromFiles,
  pickComposerAttachments,
  stagePendingAttachments,
  type PendingComposerAttachment,
} from "./chatAttachments";
import {
  type AssistantPlanPart,
  type ChatAssistantMessage,
  type AssistantToolPart,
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
import { isFileChangeKind, type FileEditSummaryItem } from "./fileEditSummary";
import type { FilePreview, FileViewerSelection } from "./fileViewer";
import { useRightDockWidth } from "./useRightDockWidth";
import { TerminalPanel } from "./TerminalPanel";
import { useTerminals } from "./useTerminals";
import { recordChatUsage } from "./usageLedger";
import { DebugLogPanel } from "./DebugLogPanel";
import { debugLog } from "./debugLog";
import { registerChatAgentBridge } from "./chatAgentBridge";
import { registerTerminalUiBridge } from "./terminalUiBridge";
import { prefetchOpenCodeConnection } from "./opencodeConnection";
import "./App.css";

type SidebarTab = "chat" | "projects" | "shop";

const TEAM_WARNING_KEY = "ade-multi-model-warning-dismissed";
const CROSSFADE = { duration: 0.22, ease: "easeInOut" as const };
const FileViewerPanel = lazy(() => import("./FileViewerPanel"));

export default function App() {
  const appearance = useAppearanceSettings();
  const [message, setMessage] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingComposerAttachment[]
  >([]);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("chat");
  const [modelIds, setModelIds] = useState<ModelId[]>([DEFAULT_MODEL_ID]);
  const modelId = modelIds[0];
  const [selectedModelTab, setSelectedModelTab] = useState<ModelId | null>(null);
  const [modelStreams, setModelStreams] = useState<Record<string, string>>({});
  const [warning, setWarning] = useState<{ chatId: string | null; text?: string } | null>(null);
  const [dismissWarning, setDismissWarning] = useState(false);
  const acceptedWarning = useRef(false);
  const warningFocusRef = useRef<HTMLButtonElement>(null);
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
  const [singleStream, setStreamingTextPartId] = useState<string | null>(
    null,
  );
  const [runningChatId, setRunningChatId] = useState<string | null>(null);
  const [inferenceStoppable, setInferenceStoppable] = useState(false);
  const inferenceAbortRef = useRef<AbortController | null>(null);
  const preparingSend = useRef(false);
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
  const [fileViewer, setFileViewer] = useState<{
    key: number;
    chatId: string | null;
    selection: FileViewerSelection;
  } | null>(null);
  const fileViewerKey = useRef(0);
  const filePickerOpen = useRef(false);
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
  const modelTabs = useMemo(() => {
    if (!activeChat) return [];
    const previous = activeChat.messages.flatMap((entry) =>
      entry.role === "assistant" && entry.modelId ? [entry.modelId] : [],
    );
    return previous.length || modelIds.length > 1 ? [...new Set([...modelIds, ...previous])] : [];
  }, [activeChat, modelIds]);
  const activeModelTab = selectedModelTab && modelTabs.includes(selectedModelTab)
    ? selectedModelTab : modelTabs[0];
  const visibleMessages = useMemo(() => (activeChat?.messages ?? []).filter((entry) =>
    entry.role === "user" || !entry.modelId || entry.modelId === activeModelTab,
  ), [activeChat?.messages, activeModelTab]);
  const streamingTextPartId = activeModelTab ? modelStreams[activeModelTab] || singleStream : singleStream;
  const activePlan = useMemo(() => findActivePlanInMessages(visibleMessages), [visibleMessages]);
  const showPlanDock =
    !settingsTab &&
    planPanelOpen &&
    (!!activePlan || planPanelAwaiting);
  const showFileDock = !!fileViewer && !settingsTab && sidebarTab !== "shop" &&
    (fileViewer.selection.kind === "picked" || fileViewer.chatId === activeChatId);
  const showRightDock = showFileDock || showPlanDock || showTerminalDock;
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

  const showFile = useCallback((selection: FileViewerSelection) => {
    setFileViewer({ key: ++fileViewerKey.current, chatId: activeChatId, selection });
  }, [activeChatId]);

  const reviewFileEdit = (item: FileEditSummaryItem) => {
    showFile({
      kind: "change",
      path: item.path,
      editDiffIds: item.editDiffIds,
      deleted: item.kind === "delete",
      created: item.kind === "create",
    });
  };

  const openToolFile = (tool: AssistantToolPart) => {
    if (isFileChangeKind(tool.kind)) {
      showFile({
        kind: "change",
        path: tool.path,
        editDiffIds: [tool.editDiffId],
        deleted: tool.kind === "delete",
        created: tool.kind === "create",
      });
    } else {
      showFile({ kind: "source", path: tool.path });
    }
  };

  const pickFile = useCallback(async () => {
    if (!isTauriApp() || filePickerOpen.current) return;
    filePickerOpen.current = true;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const file = await invoke<FilePreview | null>("pick_file_preview");
      if (!file) return;
      setSettingsTab(null);
      setSidebarTab((tab) => tab === "shop" ? "chat" : tab);
      showFile({ kind: "picked", file });
    } catch (error) {
      window.alert(`Could not open file: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      filePickerOpen.current = false;
    }
  }, [showFile]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        isTauriApp() && (event.metaKey || event.ctrlKey) &&
        !event.shiftKey && !event.altKey && event.key.toLowerCase() === "o"
      ) {
        event.preventDefault();
        void pickFile();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickFile]);

  const startNewChat = () => {
    inferenceAbortRef.current?.abort();
    setActiveChatId(null);
    setSelectedModelTab(null);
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
        visibleMessages,
        streamingTextPartId,
      ),
    [visibleMessages, streamingTextPartId],
  );

  const [workspacePath, setWorkspacePath] = useState("");
  useEffect(() => { prefetchOpenCodeConnection(workspacePath); }, [workspacePath]);
  const [sessionWorkspacePath, setSessionWorkspacePath] = useState<
    string | null
  >(null);
  const sessionWorkspacePathRef = useRef(sessionWorkspacePath);
  sessionWorkspacePathRef.current = sessionWorkspacePath;
  const [sessionProjectId, setSessionProjectId] = useState<string | null>(null);
  const workspaceParentCustomized = Boolean(
    sessionWorkspacePath?.trim() || sessionProjectId || activeChat?.projectId,
  );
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
        if (!cancelled && !sessionWorkspacePathRef.current?.trim()) {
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
    const projectPath = projectId
      ? projects.find((p) => p.id === projectId)?.path?.trim()
      : undefined;

    if (activeChatId) {
      let toolRoot = projectPath || picked;
      if (!projectId) {
        try {
          const parent = await ensureParentWorkspacePath({
            sessionWorkspacePath: picked,
            sessionProjectId: null,
            projects,
          });
          toolRoot = await ensureChatWorkspaceDirectory(parent, activeChatId);
        } catch {
          toolRoot = picked;
        }
      }
      setWorkspacePath(toolRoot);
      patchChat(activeChatId, {
        projectId,
        workspacePath: projectId ? null : toolRoot,
        archived: false,
      });
      if (projectId) {
        setSessionProjectId(projectId);
        setSessionWorkspacePath(null);
      } else {
        setSessionProjectId(null);
        setSessionWorkspacePath(picked);
      }
      await syncWorkspaceRoot(toolRoot);
      return;
    }

    const displayPath = projectPath || picked;
    setWorkspacePath(displayPath);
    if (projectId) {
      setSessionProjectId(projectId);
      setSessionWorkspacePath(null);
    } else {
      setSessionProjectId(null);
      setSessionWorkspacePath(picked);
    }
    await syncWorkspaceRoot(displayPath);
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
        if (chat.id !== activeChatId) {
          inferenceAbortRef.current?.abort();
          setSelectedModelTab(null);
          setActiveChatId(chat.id);
          setModelIds(savedModelIds(chat));
        }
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
    (ids: ModelId[]) => {
      setModelIds(ids);
      if (activeChatId) patchChat(activeChatId, { modelId: ids[0], modelIds: ids });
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
    setStreamingTextPartId(null);
    setModelStreams({});
    setInferenceStoppable(false);
  }, []);

  const updateModelStream = useCallback((id: ModelId, partId: string | null) => {
    setModelStreams((current) => ({ ...current, [id]: partId ?? "" }));
  }, []);

  const closeWarning = useCallback(() => setWarning(null), []);

  const sendMessage = async (overrideText?: string, confirmed = false) => {
    if (runningChatId === activeChatId && runningChatId) {
      stopInference();
      return;
    }
    if (preparingSend.current || inferenceAbortRef.current) return;

    const text = (overrideText ?? message).trim();
    if (!text && pendingAttachments.length === 0) return;
    const multi = modelIds.length > 1;
    if (multi && !confirmed && !acceptedWarning.current && localStorage.getItem(TEAM_WARNING_KEY) !== "1") {
      setDismissWarning(false);
      setWarning({ chatId: activeChatId, text: overrideText });
      return;
    }

    preparingSend.current = true;
    const chatId = activeChatId ?? newChatId();
    const isNewChat = !activeChatId;
    let chatWorkspacePath = activeChat?.workspacePath?.trim() || workspacePath;
    const pendingSnapshot = [...pendingAttachments];
    let attachments: Awaited<ReturnType<typeof stagePendingAttachments>> | undefined;
    try {
      if (isNewChat) {
        const parent = await ensureParentWorkspacePath({
          sessionWorkspacePath,
          sessionProjectId,
          projects,
        });
        chatWorkspacePath = await ensureChatWorkspaceDirectory(parent, chatId);
      }
      if (pendingSnapshot.length) attachments = await stagePendingAttachments(pendingSnapshot);
      if (activeChatIdRef.current !== activeChatId) return;
      if (isNewChat) {
        await syncWorkspaceRoot(chatWorkspacePath);
        if (activeChatIdRef.current !== activeChatId) return;
        setWorkspacePath(chatWorkspacePath);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      window.alert(`Could not prepare the chat: ${detail}`);
      return;
    } finally {
      preparingSend.current = false;
    }

    const controller = new AbortController();
    inferenceAbortRef.current = controller;
    setModelStreams({});
    setStreamingTextPartId(null);

    const userMsg = {
      id: newMessageId(),
      role: "user" as const,
      content: text || "(see attachments)",
      attachments,
    };
    const usageText = text || pendingSnapshot.map((attachment) => attachment.name).join(", ") || "attachments";
    const simple = multi && !attachments?.length && isSimpleRequest(text);
    const { ready, lead } = multi ? routeModelTeam(modelIds, simple) : { ready: modelIds, lead: modelId };
    const tagged = multi || modelTabs.length > 0;
    const contributors = modelIds.filter((id) => id !== lead);
    const placeholders = modelIds.map((id): ChatAssistantMessage => {
      const delegated = simple && !!lead && ready.includes(id) && id !== lead;
      const parts = delegated ? [{
        type: "text" as const,
        id: newMessageId(),
        content: `${modelLabelForPicker(lead)} can handle this on its own.`,
      }] : [];
      return {
        id: newMessageId(), role: "assistant", parts, ...(tagged ? { modelId: id } : {}), delegated,
        contributorIndex: multi && !simple && ready.includes(id) && id !== lead
          ? contributors.indexOf(id) : undefined,
      };
    });
    const threadMsgs = [userMsg, ...placeholders];

    if (isNewChat) {
      setChats((prev) => [{
        id: chatId, title: chatTitleFromText(usageText), messages: threadMsgs,
        createdAt: Date.now(), projectId: sessionProjectId,
        workspacePath: chatWorkspacePath, modelId, modelIds,
      }, ...prev]);
      setActiveChatId(chatId);
    } else {
      setChats((prev) => prev.map((chat) => chat.id === chatId
        ? { ...chat, messages: [...chat.messages, ...threadMsgs], modelId, modelIds }
        : chat));
    }

    if (tagged && lead) setSelectedModelTab(lead);
    setMessage("");
    const stagedIds = new Set(pendingSnapshot.map((attachment) => attachment.id));
    setPendingAttachments((current) => current.filter((attachment) => !stagedIds.has(attachment.id)));
    setRunningChatId(chatId);
    setInferenceStoppable(multi);

    const appendStatus = (assistantId: string, content: string) => {
      setChats((prev) => prev.map((chat) => chat.id === chatId ? {
        ...chat, messages: appendAssistantPart(chat.messages, assistantId, {
          type: "text", id: newMessageId(), content,
        }),
      } : chat));
    };

    const run = async (index: number, assignment?: ModelAssignment) => {
      const id = modelIds[index];
      const assistant = placeholders[index];
      if (controller.signal.aborted || assistant.delegated) return "";
      try {
        assertModelReady(id);
        recordChatUsage(id, usageText);
        let result = "";
        await runAssistantTurn({
          chatId, assistantId: assistant.id, modelId: id, workspacePath: chatWorkspacePath,
          getMessages: () => [...modelHistory(activeChat?.messages ?? [], id), userMsg],
          setChats,
          setStreamingTextPartId: (partId) => {
            if (controller.signal.aborted || inferenceAbortRef.current !== controller) return;
            if (tagged) updateModelStream(id, partId);
            else setStreamingTextPartId(partId);
          },
          signal: controller.signal,
          assignment,
          onResult: (reply) => { result = reply; },
          onInferenceActive: () => {
            if (!controller.signal.aborted) setInferenceStoppable(true);
          },
          onPlanPanelOpen: () => setPlanPanelOpen(true),
        });
        return result;
      } catch (err) {
        if (!controller.signal.aborted) appendStatus(assistant.id, err instanceof Error ? err.message : String(err));
        return "";
      }
    };

    const runTeam = async () => {
      if (!multi) {
        await run(0);
        return;
      }
      const results = await Promise.all(contributors.map(async (id) => {
        const index = modelIds.indexOf(id);
        const { contributorIndex } = placeholders[index];
        const result = await run(index, contributorIndex === undefined ? undefined : contributorAssignment(contributorIndex));
        return result ? `${modelLabelForPicker(id)}:\n${result.slice(0, 3500)}` : "";
      }));
      if (lead) await run(modelIds.indexOf(lead), simple ? { skipSearchGate: true } : leadAssignment(results.filter(Boolean)));
    };

    void runTeam().finally(() => {
      if (controller.signal.aborted) {
        const ids = new Set(placeholders.map((entry) => entry.id));
        setChats((prev) => prev.map((chat) => chat.id !== chatId ? chat : {
          ...chat,
          messages: chat.messages.map((entry) => entry.role === "assistant" && ids.has(entry.id) &&
            !entry.parts.some((part) => part.type === "text")
            ? { ...entry, parts: [...entry.parts, { type: "text", id: newMessageId(), content: "Stopped." }] }
            : entry),
        }));
      }
      if (inferenceAbortRef.current !== controller) return;
      inferenceAbortRef.current = null;
      setInferenceStoppable(false);
      setRunningChatId(null);
    });

    const model = getModel(modelId);
    if (
      isNewChat && !multi &&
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
      if (!activeChatId || inferenceAbortRef.current || preparingSend.current) return;
      const chat = chats.find((entry) => entry.id === activeChatId);
      if (!chat) return;
      const index = chat.messages.findIndex((entry) => entry.id === assistantMessageId);
      const previous = chat.messages[index];
      if (previous?.role !== "assistant" || previous.delegated) return;
      const id = previous.modelId ?? savedModelIds(chat)[0];
      const thread = modelHistory(chat.messages.slice(0, index), id);
      const user = [...thread].reverse().find((entry) => entry.role === "user");
      if (!user) return;

      const controller = new AbortController();
      inferenceAbortRef.current = controller;
      setStreamingTextPartId(null);
      setModelStreams({});
      setInferenceStoppable(false);
      setRunningChatId(activeChatId);

      const assistantId = newMessageId();
      const replacement: ChatAssistantMessage = { ...previous, id: assistantId, parts: [], archivedTools: [] };
      setChats((prev) => prev.map((entry) => entry.id !== activeChatId ? entry : {
        ...entry,
        messages: previous.modelId || modelTabs.length
          ? entry.messages.map((message) => message.id === assistantMessageId ? replacement : message)
          : [...entry.messages.slice(0, index), replacement],
      }));

      const writeError = (err: unknown) => {
        const detail = err instanceof Error ? err.message : String(err);
        setChats((prev) => prev.map((entry) => entry.id !== activeChatId ? entry : {
          ...entry,
          messages: appendAssistantPart(entry.messages, assistantId, {
            type: "text", id: newMessageId(), content: detail,
          }),
        }));
      };
      const run = async () => {
        assertModelReady(id);
        recordChatUsage(id, user.content);
        await runAssistantTurn({
          chatId: activeChatId, assistantId, modelId: id,
          workspacePath: chat.workspacePath || workspacePath,
          getMessages: () => thread,
          setChats,
          setStreamingTextPartId: (partId) => {
            if (controller.signal.aborted) return;
            if (activeModelTab) updateModelStream(activeModelTab, partId);
            else setStreamingTextPartId(partId);
          },
          signal: controller.signal,
          assignment: previous.contributorIndex === undefined
            ? undefined : contributorAssignment(previous.contributorIndex),
          onInferenceActive: () => {
            if (!controller.signal.aborted) setInferenceStoppable(true);
          },
          onPlanPanelOpen: () => setPlanPanelOpen(true),
        });
      };
      void run().catch(writeError).finally(() => {
        if (inferenceAbortRef.current !== controller) return;
        inferenceAbortRef.current = null;
        setInferenceStoppable(false);
        setRunningChatId(null);
      });
    },
    [activeChatId, activeModelTab, chats, modelTabs.length, updateModelStream, workspacePath],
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
            {isTauriApp() ? (
              <button
                type="button"
                className={`sidebar-rail__btn${showFileDock ? " sidebar-rail__btn--active" : ""}`}
                aria-label="Open File"
                title={navigator.platform.includes("Mac") ? "Open File (⌘O)" : "Open File (Ctrl+O)"}
                onClick={() => void pickFile()}
              >
                <HugeiconsIcon icon={File01Icon} size={20} strokeWidth={2} />
              </button>
            ) : null}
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
                workspacePath={workspacePath}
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
                    messages={visibleMessages}
                    modelTabs={modelTabs}
                    activeModelTab={activeModelTab}
                    onModelTabChange={setSelectedModelTab}
                    streamingTextPartId={streamingTextPartId}
                    onAssistantTextPartComplete={(_messageId, partId) => {
                      if (activeModelTab) {
                        setModelStreams((current) => current[activeModelTab] === partId
                          ? { ...current, [activeModelTab]: "" } : current);
                      } else {
                        setStreamingTextPartId((current) => current === partId ? null : current);
                      }
                    }}
                    onArchiveTool={handleArchiveTool}
                    onRemoveTool={handleRemoveTool}
                    onArchiveApproval={handleArchiveApproval}
                    onCommandApproval={handleCommandApproval}
                    onPlanOffer={handlePlanOffer}
                    onArchivePlanOffer={handleArchivePlanOffer}
                    onReviewFileEdit={isTauriApp() ? reviewFileEdit : undefined}
                    onOpenToolFile={isTauriApp() ? openToolFile : undefined}
                    onOpenWorkspaceFile={isTauriApp() ? (path) => showFile({ kind: "source", path }) : undefined}
                    message={message}
                    modelIds={modelIds}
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
                    workspaceParentCustomized={workspaceParentCustomized}
                    onWorkspacePathPick={() => void handleWorkspacePathPick()}
                    openTerminalCount={
                      settingsTab || showPlanDock ? 0 : terminals.runningCount
                    }
                    onOpenTerminals={terminals.openPanel}
                    hasPlan={
                      !settingsTab &&
                      (!showPlanDock || showFileDock) &&
                      (!!activePlan || planPanelAwaiting)
                    }
                    onOpenPlan={() => {
                      setFileViewer(null);
                      setPlanPanelOpen(true);
                    }}
                    chatTitle={activeChat?.title ?? "New chat"}
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {showRightDock ? (
          <RightDockSlot onResizePointerDown={onResizePointerDown}>
            {showFileDock && fileViewer ? (
              <Suspense fallback={null}>
                <FileViewerPanel
                  key={fileViewer.key}
                  selection={fileViewer.selection}
                  onClose={() => setFileViewer(null)}
                />
              </Suspense>
            ) : showPlanDock ? (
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

      <Modal
        open={warning !== null}
        onClose={closeWarning}
        title="Use multiple models?"
        initialFocusRef={warningFocusRef}
        width={400}
      >
        <div className="multi-model-warning">
          <p>Running several models on one request can consume tokens much faster.</p>
          <label>
            <input
              type="checkbox"
              checked={dismissWarning}
              onChange={(event) => setDismissWarning(event.target.checked)}
            />
            Don’t show me this again
          </label>
          <div className="multi-model-warning__actions">
            <button ref={warningFocusRef} type="button" className="settings-btn settings-btn--muted" onClick={closeWarning}>Cancel</button>
            <button type="button" className="settings-btn settings-btn--accent" onClick={() => {
              if (!warning || warning.chatId !== activeChatId) {
                closeWarning();
                return;
              }
              acceptedWarning.current = true;
              if (dismissWarning) localStorage.setItem(TEAM_WARNING_KEY, "1");
              closeWarning();
              void sendMessage(warning.text, true);
            }}>Continue</button>
          </div>
        </div>
      </Modal>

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
