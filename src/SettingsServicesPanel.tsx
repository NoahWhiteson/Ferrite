import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  AlertCircleIcon,
  MinusSignCircleIcon,
} from "@hugeicons/core-free-icons";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { countCatalogTools, getAgentToolGroups } from "./agentToolCatalog";
import {
  defaultServiceHealthRows,
  runAllServiceHealthChecks,
  runServiceHealthCheck,
  type HealthStatus,
  type ServiceHealthId,
  type ServiceHealthRow,
} from "./serviceHealth";
import {
  formatUptime,
  getDayOutcomes,
  recordServiceHealthResult,
  uptimePercent,
  type DayOutcome,
} from "./serviceHealthHistory";

const SERVICE_GROUPS: {
  id: string;
  title: string;
  ids: ServiceHealthId[];
}[] = [
  {
    id: "inference",
    title: "Inference APIs",
    ids: ["deepseek_chat", "openai_api_chat"],
  },
  {
    id: "chatgpt",
    title: "ChatGPT plan",
    ids: ["openai_codex_catalog", "openai_codex_chat"],
  },
];

type StatusTab = "status" | "tools";

function rowStatusIcon(status: HealthStatus) {
  if (status === "ok") return CheckmarkCircle02Icon;
  if (status === "fail") return AlertCircleIcon;
  return MinusSignCircleIcon;
}

function rowStatusClass(status: HealthStatus): string {
  if (status === "ok") return "status-page__icon--ok";
  if (status === "fail") return "status-page__icon--fail";
  return "status-page__icon--muted";
}

function overallFromRows(rows: ServiceHealthRow[]): {
  label: string;
  tone: "ok" | "warn" | "muted";
} {
  const tested = rows.filter((r) => r.status === "ok" || r.status === "fail");
  if (tested.length === 0) {
    return { label: "Run tests to verify connectivity", tone: "muted" };
  }
  const anyFail = tested.some((r) => r.status === "fail");
  if (anyFail) {
    return { label: "Some systems need attention", tone: "warn" };
  }
  return { label: "All systems operational", tone: "ok" };
}

function UptimeTimeline({ outcomes }: { outcomes: DayOutcome[] }) {
  return (
    <div className="status-timeline" aria-hidden>
      <div className="status-timeline__bars">
        {outcomes.map((o, i) => (
          <span
            key={i}
            className={`status-timeline__bar status-timeline__bar--${o}`}
          />
        ))}
      </div>
      <div className="status-timeline__labels">
        <span>90 days ago</span>
        <span>Today</span>
      </div>
    </div>
  );
}

export function SettingsServicesPanel() {
  const [tab, setTab] = useState<StatusTab>("status");
  const [rows, setRows] = useState<ServiceHealthRow[]>(() =>
    defaultServiceHealthRows(),
  );
  const [historyTick, setHistoryTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SERVICE_GROUPS.map((g) => [g.id, true])),
  );
  const abortRef = useRef<AbortController | null>(null);
  const toolGroups = useMemo(() => getAgentToolGroups(), []);
  const toolCount = useMemo(() => countCatalogTools(), [toolGroups]);
  const overall = useMemo(() => overallFromRows(rows), [rows]);

  const rowById = useMemo(() => {
    const m = new Map<ServiceHealthId, ServiceHealthRow>();
    rows.forEach((r) => m.set(r.id, r));
    return m;
  }, [rows]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const persistResults = useCallback((results: ServiceHealthRow[]) => {
    for (const r of results) {
      recordServiceHealthResult(r.id, r.status);
    }
    setHistoryTick((t) => t + 1);
  }, []);

  const setRunning = useCallback((id?: ServiceHealthId) => {
    setRows((prev) =>
      prev.map((row) =>
        id && row.id !== id
          ? row
          : { ...row, status: "running", detail: "Testing…" },
      ),
    );
  }, []);

  const runOne = useCallback(
    async (id: ServiceHealthId) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setBusy(true);
      setRunning(id);
      const result = await runServiceHealthCheck(id, ac.signal);
      setRows((prev) => prev.map((r) => (r.id === id ? result : r)));
      persistResults([result]);
      setBusy(false);
    },
    [persistResults, setRunning],
  );

  const runAll = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setRunning();
    const results = await runAllServiceHealthChecks(ac.signal);
    setRows(results);
    persistResults(results);
    setBusy(false);
  }, [persistResults, setRunning]);

  const toggleGroup = (id: string) => {
    setOpenGroups((g) => ({ ...g, [id]: !g[id] }));
  };

  return (
    <div className="status-page">
      <header className="status-page__hero">
        <div
          className={`status-page__banner status-page__banner--${overall.tone}`}
        >
          <HugeiconsIcon
            icon={
              overall.tone === "ok"
                ? CheckmarkCircle02Icon
                : overall.tone === "warn"
                  ? AlertCircleIcon
                  : MinusSignCircleIcon
            }
            size={22}
            strokeWidth={2}
          />
          <span>{overall.label}</span>
        </div>
        <button
          type="button"
          className="settings-btn settings-btn--accent status-page__run"
          disabled={busy}
          onClick={() => void runAll()}
        >
          {busy ? "Testing…" : "Run all tests"}
        </button>
      </header>

      <StatusTabs tab={tab} onTab={setTab} toolCount={toolCount} />

      {tab === "status" ? (
        <div className="status-page__groups">
          {SERVICE_GROUPS.map((group) => {
            const open = openGroups[group.id] !== false;
            const groupRows = group.ids
              .map((id) => rowById.get(id))
              .filter((r): r is ServiceHealthRow => !!r);
            void historyTick;
            const groupUptime = (() => {
              const pcts = group.ids
                .map((id) => uptimePercent(id))
                .filter((p): p is number => p !== null);
              if (!pcts.length) return null;
              return pcts.reduce((a, b) => a + b, 0) / pcts.length;
            })();

            return (
              <section key={group.id} className="status-page__group">
                <button
                  type="button"
                  className="status-page__group-head"
                  aria-expanded={open}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span className="status-page__group-left">
                    <HugeiconsIcon
                      icon={open ? ArrowDown01Icon : ArrowRight01Icon}
                      size={18}
                      strokeWidth={2}
                    />
                    <span className="status-page__group-title">
                      {group.title}
                    </span>
                  </span>
                  <span className="status-page__group-uptime">
                    Uptime {formatUptime(groupUptime)}
                  </span>
                </button>

                {open ? (
                  <ul className="status-page__services">
                    {groupRows.map((row) => (
                      <li key={row.id} className="status-page__service">
                        <StatusService
                          row={row}
                          busy={busy}
                          historyTick={historyTick}
                          onTest={() => void runOne(row.id)}
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            );
          })}
          <p className="status-page__footnote">
            Probes use ≤8 completion tokens and expect{" "}
            <code>FERRITE_OK</code>. Catalog check uses no LLM tokens. History
            is stored locally (90 days).
          </p>
        </div>
      ) : (
        <div className="status-page__tools">
          {toolGroups.map((group) => (
            <ToolGroupBlock
              key={group.id}
              title={group.title}
              sub={group.description}
            >
              <ul className="agent-tool-catalog__list">
                {group.tools.map((tool) => (
                  <li key={tool.name} className="agent-tool-catalog__item">
                    <code className="agent-tool-catalog__name">{tool.name}</code>
                    <span className="agent-tool-catalog__desc">
                      {tool.description}
                    </span>
                  </li>
                ))}
              </ul>
            </ToolGroupBlock>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusTabs({
  tab,
  onTab,
  toolCount,
}: {
  tab: StatusTab;
  onTab: (t: StatusTab) => void;
  toolCount: number;
}) {
  return (
    <div className="status-page__tabs" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={tab === "status"}
        className={`status-page__tab${tab === "status" ? " status-page__tab--active" : ""}`}
        onClick={() => onTab("status")}
      >
        Status
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === "tools"}
        className={`status-page__tab${tab === "tools" ? " status-page__tab--active" : ""}`}
        onClick={() => onTab("tools")}
      >
        Tools ({toolCount})
      </button>
    </div>
  );
}

function StatusService({
  row,
  busy,
  historyTick,
  onTest,
}: {
  row: ServiceHealthRow;
  busy: boolean;
  historyTick: number;
  onTest: () => void;
}) {
  const outcomes = useMemo(
    () => getDayOutcomes(row.id),
    [row.id, historyTick],
  );
  const uptime = useMemo(
    () => uptimePercent(row.id),
    [row.id, historyTick],
  );

  return (
    <>
      <div className="status-page__service-head">
        <div className="status-page__service-title-row">
          <HugeiconsIcon
            icon={rowStatusIcon(row.status)}
            size={18}
            strokeWidth={2}
            className={rowStatusClass(row.status)}
          />
          <span className="status-page__service-name">{row.label}</span>
          <span className="status-page__service-uptime">
            Uptime {formatUptime(uptime)}
          </span>
        </div>
        <p className="status-page__service-desc">{row.description}</p>
        <p className="status-page__service-detail">{row.detail}</p>
        <UptimeTimeline outcomes={outcomes} />
      </div>
      <button
        type="button"
        className="settings-btn settings-btn--muted status-page__test-btn"
        disabled={busy}
        onClick={onTest}
      >
        Test
      </button>
    </>
  );
}

function ToolGroupBlock({
  title,
  sub,
  children,
}: {
  title: string;
  sub: string;
  children: ReactNode;
}) {
  return (
    <div className="agent-tool-catalog__group">
      <h4 className="agent-tool-catalog__title">{title}</h4>
      <p className="agent-tool-catalog__sub">{sub}</p>
      {children}
    </div>
  );
}