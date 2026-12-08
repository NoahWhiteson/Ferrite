import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { useMemo, useState } from "react";
import { ModelIcon } from "./ModelIcon";
import {
  computeDailyBuckets,
  computeModelUsageRows,
  estimateUsageCostUsd,
  formatRequestCount,
  formatTokenCount,
  reduceUsageTotals,
  type DailyUsageBucket,
  type UsageEvent,
} from "./usageLedger";
import { useUsageSummary } from "./useUsageLedger";

type Props = {
  events: UsageEvent[];
};

function formatUsd(n: number): string {
  if (n <= 0) return "$0.00";
  if (n < 0.01) return "<$0.01";
  if (n < 100) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(0)}`;
}

function TokenChart({ buckets }: { buckets: DailyUsageBucket[] }) {
  const max = Math.max(1, ...buckets.map((b) => b.totalTokens));
  const hasAny = buckets.some((b) => b.totalTokens > 0);

  if (!hasAny) {
    return (
      <p className="usage-muted usage-muted--inset">
        No token activity in this window.
      </p>
    );
  }

  return (
    <div
      className="usage-stats-chart"
      role="img"
      aria-label="Token usage over the last 14 days"
    >
      {buckets.map((b) => {
        const pct = Math.max(2, (b.totalTokens / max) * 100);
        return (
          <div key={b.dayStart} className="usage-stats-chart__col">
            <div
              className="usage-stats-chart__bar-wrap"
              title={`${formatTokenCount(b.totalTokens)} tokens`}
            >
              <div
                className="usage-stats-chart__bar"
                style={{ height: `${pct}%` }}
              />
            </div>
            <span className="usage-stats-chart__label">{b.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function UsageStatsSection({ events }: Props) {
  const summary = useUsageSummary();
  const [open, setOpen] = useState(false);

  const allTime = useMemo(() => reduceUsageTotals(events), [events]);
  const modelRows = useMemo(() => computeModelUsageRows(events), [events]);
  const buckets = useMemo(() => computeDailyBuckets(events, 14), [events]);
  const estimatedUsd = useMemo(() => estimateUsageCostUsd(events), [events]);

  const teaser =
    summary.hasData && allTime.totalTokens > 0
      ? `${formatTokenCount(allTime.totalTokens)} tokens · ${formatUsd(estimatedUsd)} est.`
      : "Local estimates from your chats";

  return (
    <section className={`usage-stats${open ? " usage-stats--open" : ""}`}>
      <button
        type="button"
        className="usage-stats__toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="usage-stats__toggle-text">
          <span className="usage-stats__title">Stats</span>
          {!open ? (
            <span className="usage-stats__teaser">{teaser}</span>
          ) : null}
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={16}
          strokeWidth={2}
          className="usage-stats__chevron"
        />
      </button>

      {open ? (
        <div className="usage-stats__body">
          {!summary.hasData ? (
            <p className="usage-muted">
              Send a message to start tracking tokens, models, and estimated
              cost on this device.
            </p>
          ) : (
            <>
              <div className="usage-stats-grid">
                <StatCard
                  label="Total tokens"
                  value={formatTokenCount(allTime.totalTokens)}
                  detail={`${formatTokenCount(allTime.inputTokens)} in · ${formatTokenCount(allTime.outputTokens)} out`}
                />
                <StatCard
                  label="Requests"
                  value={formatRequestCount(allTime.requests)}
                  detail={`${formatTokenCount(summary.last5h.totalTokens)} in last 5h`}
                />
                <StatCard
                  label="Est. cost"
                  value={formatUsd(estimatedUsd)}
                  detail="Heuristic from model tier, not billing"
                />
                <StatCard
                  label="Avg / request"
                  value={formatTokenCount(Math.round(summary.averagePerRequest))}
                  detail={`~${formatTokenCount(Math.round(summary.averageWeeklyTokens))} tokens / week`}
                />
              </div>

              <h4 className="usage-stats__heading">Last 14 days</h4>
              <TokenChart buckets={buckets} />

              <h4 className="usage-stats__heading">By model</h4>
              {modelRows.length === 0 ? (
                <p className="usage-muted usage-muted--inset">No model breakdown yet.</p>
              ) : (
                <ul className="usage-stats-models">
                  {modelRows.map((row) => (
                    <li key={row.modelId} className="usage-stats-model">
                      <span className="usage-stats-model__icon">
                        <ModelIcon provider={row.provider} />
                      </span>
                      <div className="usage-stats-model__text">
                        <span className="usage-stats-model__name">{row.label}</span>
                        <span className="usage-stats-model__meta">
                          {formatTokenCount(row.totals.totalTokens)} tokens ·{" "}
                          {formatRequestCount(row.totals.requests)} req ·{" "}
                          {formatUsd(row.estimatedUsd)}
                        </span>
                      </div>
                      <span className="usage-stats-model__share">
                        {allTime.totalTokens > 0
                          ? `${Math.round((row.totals.totalTokens / allTime.totalTokens) * 100)}%`
                          : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="usage-stats-card">
      <span className="usage-stats-card__label">{label}</span>
      <span className="usage-stats-card__value">{value}</span>
      <span className="usage-stats-card__detail">{detail}</span>
    </div>
  );
}