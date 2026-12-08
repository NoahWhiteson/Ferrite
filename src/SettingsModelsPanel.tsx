import { useEffect, useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Brain02Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { MODEL_GROUPS } from "./models";
import { setModelVisible, visibleModelCount } from "./modelVisibility";
import { ModelIcon } from "./ModelIcon";
import {
  loadModelsSettings,
  saveModelsSettings,
  type ModelsSettings,
} from "./settingsModels";
import { SettingsToggle } from "./SettingsToggle";
import { PROVIDER_CONFIGS } from "./modelProviders";
import { ProviderConnectCard } from "./ProviderConnectCard";
import { useModelProviders } from "./useModelProviders";
import { useModelVisibility } from "./useModelVisibility";

export function SettingsModelsPanel() {
  const visible = useModelVisibility();
  const providers = useModelProviders();
  const visibleCount = visibleModelCount();
  const [query, setQuery] = useState("");
  const [settings, setSettings] = useState<ModelsSettings>(() =>
    loadModelsSettings(),
  );

  useEffect(() => {
    saveModelsSettings(settings);
  }, [settings]);

  const patch = (partial: Partial<ModelsSettings>) =>
    setSettings((s) => ({ ...s, ...partial }));

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return MODEL_GROUPS;
    return MODEL_GROUPS.map((group) => ({
      ...group,
      models: group.models.filter(
        (m) =>
          m.label.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          group.title.toLowerCase().includes(q),
      ),
    })).filter((group) => group.models.length > 0);
  }, [query]);

  const totalMatches = filteredGroups.reduce((n, g) => n + g.models.length, 0);

  return (
    <div className="settings-form settings-models-form">
      <section className="settings-section settings-models-providers">
        <h3 className="settings-section__label">Providers</h3>
        <p className="settings-section__hint">
          Sign in with ChatGPT (Codex), import Claude Code, or paste API keys.
          Credentials stay on this device.
        </p>
        <div className="provider-cards">
          {PROVIDER_CONFIGS.map((config) => (
            <ProviderConnectCard
              key={config.id}
              config={config}
              account={providers[config.id]}
            />
          ))}
        </div>
      </section>

      <section className="settings-section settings-models-catalog">
        <h3 className="settings-section__label">Models</h3>
        <p className="settings-models-intro">
          Choose which models appear in the composer.{" "}
          <span className="settings-models-intro__count">
            {visibleCount} visible
            {query.trim()
              ? ` · ${totalMatches} match${totalMatches === 1 ? "" : "es"}`
              : ""}
          </span>
        </p>

        <div className="settings-models-search">
          <HugeiconsIcon
            icon={Search01Icon}
            size={16}
            strokeWidth={2}
            aria-hidden
          />
          <input
            type="search"
            className="settings-models-search__input"
            placeholder="Search models…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search models"
          />
        </div>

        <div className="settings-models-list" aria-label="Model list">
          {filteredGroups.length === 0 ? (
            <p className="settings-models-empty">No models match your search.</p>
          ) : (
            filteredGroups.map((group) => (
              <div key={group.provider} className="settings-models-group">
                <h4 className="settings-models-group__label">{group.title}</h4>
                {group.models.map((model) => {
                  const on = visible.has(model.id);
                  const onlyOneLeft = on && visibleCount <= 1;
                  return (
                    <div
                      key={model.id}
                      className="settings-row settings-models-row"
                    >
                      <div className="settings-models-row__lead">
                        <ModelIcon provider={model.provider} />
                        <div className="settings-row__text">
                          <span className="settings-row__title">
                            {model.label}
                          </span>
                          <span className="settings-row__desc">
                            {model.points} pts per message
                          </span>
                        </div>
                      </div>
                      <div className="settings-row__control">
                        <SettingsToggle
                          label={`Show ${model.label} in picker`}
                          checked={on}
                          disabled={onlyOneLeft}
                          onChange={(next) => setModelVisible(model.id, next)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </section>

      <section className="settings-section settings-models-rules">
        <div className="settings-section-head">
          <h3 className="settings-section__label settings-section__label--inline">
            Custom rules
          </h3>
          <button
            type="button"
            className={`settings-models-memory${settings.memoryEnabled ? " settings-models-memory--on" : ""}`}
            aria-pressed={settings.memoryEnabled}
            onClick={() => patch({ memoryEnabled: !settings.memoryEnabled })}
          >
            <HugeiconsIcon icon={Brain02Icon} size={16} strokeWidth={2} />
            Memory
          </button>
        </div>
        <p className="settings-section__hint">
          Instructions appended to every chat (tone, stack, format).
        </p>
        <textarea
          className="settings-textarea"
          rows={3}
          placeholder="e.g. Use TypeScript. Be concise. Ask before deleting files."
          value={settings.customRules}
          onChange={(e) => patch({ customRules: e.target.value })}
          aria-label="Custom rules"
        />
      </section>
    </div>
  );
}