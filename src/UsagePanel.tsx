import { useEffect, useState } from "react";
import { ModelIcon } from "./ModelIcon";
import { fetchCodexUsage, type CodexUsageSnapshot } from "./codexUsage";
import {
  loadCachedCodexUsage,
  saveCodexUsageCache,
} from "./codexUsageCache";
import {
  ensureOpenAiChatGptSession,
  hasOpenAiChatGptLink,
} from "./openaiSession";
import {
  PROVIDER_CONFIGS,
  isProviderReady,
  openExternalUrl,
  providerStatusLabel,
  type ProviderId,
} from "./modelProviders";
import { useModelProviders } from "./useModelProviders";
import {
  codexWindowToBar,
  formatResetLabel,
  planDisplayName,
  providerLedgerLimits,
  type LimitBarModel,
} from "./usageLimits";
import { useUsageEvents } from "./useUsageLedger";

function LimitBar({
  title,
  bar,
}: {
  title: string;
  bar: LimitBarModel | null;
}) {
  if (!bar) return null;
  const used = Math.min(100, Math.max(0, bar.usedPercent));
  const left = Math.max(0, Math.round(100 - used));
  const warn = left <= 10;

  return (
    <div className="usage-limit">
      <div className="usage-limit__head">
        <span className="usage-limit__title">{title}</span>
        <span className="usage-limit__reset">
          Resets {formatResetLabel(bar)}
        </span>
      </div>
      <div className="usage-limit__track" aria-hidden>
        <div
          className={`usage-limit__fill${warn ? " usage-limit__fill--warn" : ""}`}
          style={{ width: `${used}%` }}
        />
      </div>
      <div className="usage-limit__foot">
        <span />
        <span
          className={
            warn ? "usage-limit__left usage-limit__left--warn" : "usage-limit__left"
          }
        >
          {left}% left
        </span>
      </div>
    </div>
  );
}

const PROVIDER_ORDER: ProviderId[] = ["openai", "anthropic", "deepseek"];

type Props = {
  active: boolean;
};

export function UsagePanel({ active }: Props) {
  const events = useUsageEvents();
  const providers = useModelProviders();
  const connected = PROVIDER_ORDER.filter((id) => isProviderReady(id));
  const openAi = providers.openai;
  const usageAccountId = openAi.oauth?.accountId ?? null;

  const [codex, setCodex] = useState<CodexUsageSnapshot | null>(() =>
    loadCachedCodexUsage(usageAccountId),
  );
  const [codexBusy, setCodexBusy] = useState(() => !loadCachedCodexUsage(usageAccountId));
  const [codexError, setCodexError] = useState<string | null>(null);
  const [usageTab, setUsageTab] = useState<"overview" | "analytics">("overview");
  const openAiSubscription = hasOpenAiChatGptLink();
  const canTryUsage = openAiSubscription;

  useEffect(() => {
    const cached = loadCachedCodexUsage(usageAccountId);
    setCodex(cached);
    setCodexBusy(!cached);
    setCodexError(null);
  }, [usageAccountId]);

  useEffect(() => {
    if (!active || !canTryUsage) {
      return;
    }

    let cancelled = false;

    const load = async (background: boolean) => {
      if (!background) {
        const cached = loadCachedCodexUsage(usageAccountId);
        if (!cached) setCodexBusy(true);
      }
      if (!background) setCodexError(null);
      try {
        let accessToken: string | undefined;
        let accountId: string | undefined;
        if (openAiSubscription) {
          try {
            const session = await ensureOpenAiChatGptSession();
            accessToken = session.accessToken;
            accountId = session.accountId || undefined;
          } catch {
            /* usage fetch may still use stored CLI import */
          }
        }
        const snap = await fetchCodexUsage(accessToken, accountId);
        saveCodexUsageCache(snap, accountId);
        if (!cancelled) {
          setCodex(loadCachedCodexUsage(accountId ?? usageAccountId));
          setCodexError(null);
        }
      } catch (e) {
        if (!cancelled) {
          const cached = loadCachedCodexUsage(usageAccountId);
          if (!cached) setCodex(null);
          const msg = e instanceof Error ? e.message : String(e);
          setCodexError(
            cached
              ? null
              : msg.includes("Connect ChatGPT")
                ? msg
                : `${msg} Try signing out and using Sign in with ChatGPT under Models.`,
          );
        }
      } finally {
        if (!cancelled) setCodexBusy(false);
      }
    };

    void load(false);
    const id = window.setInterval(() => void load(true), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [
    active,
    canTryUsage,
    openAiSubscription,
    openAi.oauth?.accessToken,
    usageAccountId,
  ]);

  const planName = planDisplayName(
    codex?.planType ?? openAi.oauth?.planType,
    openAi.linkedLabel,
  );

  const fiveHour = codex?.fiveHour ? codexWindowToBar(codex.fiveHour) : null;
  const weekly = codex?.weekly ? codexWindowToBar(codex.weekly) : null;

  return (
    <div className="usage-panel">
      <div className="usage-seg" role="tablist" aria-label="Usage views">
        <button
          type="button"
          role="tab"
          className={`usage-seg__btn${usageTab === "overview" ? " usage-seg__btn--active" : ""}`}
          aria-selected={usageTab === "overview"}
          onClick={() => setUsageTab("overview")}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          className={`usage-seg__btn${usageTab === "analytics" ? " usage-seg__btn--active" : ""}`}
          aria-selected={usageTab === "analytics"}
          onClick={() => setUsageTab("analytics")}
        >
          Analytics
        </button>
      </div>

      {usageTab === "analytics" ? (
        <p className="usage-muted">Analytics coming soon.</p>
      ) : (
        <div className="settings-form usage-form">
          {canTryUsage ? (
            <>
              <section className="settings-section usage-block">
                <h3 className="settings-section__label">Your plan</h3>
                <p className="usage-block__hint">
                  Your subscription is managed through ChatGPT, not Ferrite.
                </p>
                <div className="usage-plan-row">
                  <p className="usage-plan-row__name">{planName}</p>
                  <button
                    type="button"
                    className="settings-btn settings-btn--muted usage-plan-row__action"
                    onClick={() =>
                      void openExternalUrl("https://chatgpt.com/#settings")
                    }
                  >
                    View plans
                  </button>
                </div>
              </section>

              <section className="settings-section usage-block">
                <h3 className="settings-section__label">Plan limits</h3>
                <div className="usage-limits">
                  {codexBusy && !codex ? (
                    <p className="usage-muted">Loading from ChatGPT…</p>
                  ) : codexBusy && codex ? (
                    <p className="usage-muted usage-muted--inline">
                      Updating limits…
                    </p>
                  ) : null}
                  {codexError ? (
                    <p className="usage-error" role="alert">
                      {codexError}
                    </p>
                  ) : null}
                  {!codexBusy && !codexError && !fiveHour && !weekly ? (
                    <p className="usage-muted">No limit data from ChatGPT.</p>
                  ) : null}
                  <LimitBar title="5-hour limit" bar={fiveHour} />
                  <LimitBar title="Weekly limit" bar={weekly} />
                </div>
              </section>
            </>
          ) : (
            <p className="usage-muted">
              Sign in with ChatGPT under Settings → Models to load plan limits.
            </p>
          )}

          <section className="settings-section usage-block">
            <h3 className="settings-section__label">Providers</h3>
            {connected.length === 0 ? (
              <p className="usage-muted">No providers connected.</p>
            ) : (
              <ul className="usage-provider-list">
                {connected.map((id) => {
                  const config = PROVIDER_CONFIGS.find((c) => c.id === id)!;
                  const account = providers[id];
                  const isApi = account.mode === "api";
                  const liveOpenAi =
                    id === "openai" &&
                    !isApi &&
                    (fiveHour || weekly);
                  const ledger = providerLedgerLimits(events, id);

                  return (
                    <li key={id} className="usage-provider-row">
                      <div className="usage-provider-row__head">
                        <span className="usage-provider-row__icon">
                          <ModelIcon provider={id} />
                        </span>
                        <div className="usage-provider-row__text">
                          <span className="usage-provider-row__name">
                            {config.name}
                          </span>
                          <span className="usage-provider-row__status">
                            {providerStatusLabel(id)}
                          </span>
                        </div>
                      </div>
                      {isApi ? (
                        <p className="usage-muted usage-muted--inset">
                          API billing — limits are on your {config.name} account.
                        </p>
                      ) : liveOpenAi ? (
                        <div className="usage-provider-row__limits">
                          <LimitBar title="5-hour limit" bar={fiveHour} />
                          <LimitBar title="Weekly limit" bar={weekly} />
                        </div>
                      ) : (
                        <div className="usage-provider-row__limits">
                          <LimitBar title="5-hour limit" bar={ledger.fiveHour} />
                          <LimitBar title="Weekly limit" bar={ledger.weekly} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}