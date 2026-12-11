import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon, StarIcon } from "@hugeicons/core-free-icons";
import { Modal } from "./Modal";
import { ModelBrandIcon, ModelIcon } from "./ModelIcon";
import { MODEL_BRAND_LABELS, type ModelBrand } from "./modelBrands";
import { getFavoriteIds, toggleModelFavorite } from "./modelFavorites";
import { getVisibleModels } from "./modelVisibility";
import { modelLabelForPicker } from "./codexModels";
import { ALL_MODELS, agentModelRoute, MODEL_SOURCE_LABELS, type ModelDef, type ModelId } from "./models";
import { assertModelReady } from "./modelApi";
import { useModelProviders } from "./useModelProviders";
import { useModelVisibility } from "./useModelVisibility";

type Props = {
  open: boolean;
  modelIds: ModelId[];
  onClose: () => void;
  onSelect: (id: ModelId, additive: boolean) => void;
};

type ModelChoice = {
  key: ModelId;
  label: string;
  icon: ModelDef;
  routes: ModelDef[];
};

function modelNameKey(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function modelSlug(id: ModelId): string {
  return agentModelRoute(id)?.slug.split("/").pop() ?? id;
}

export function mainModelChoices(models: ModelDef[]): ModelChoice[] {
  const directModels = new Map<string, ModelDef>();
  for (const model of ALL_MODELS) {
    for (const name of [model.id, model.label, modelLabelForPicker(model.id)]) {
      directModels.set(modelNameKey(name), model);
    }
  }

  const groups = new Map<string, ModelChoice>();
  for (const model of models) {
    const route = agentModelRoute(model.id);
    const direct = route
      ? directModels.get(modelNameKey(modelSlug(model.id))) ??
        directModels.get(modelNameKey(model.label)) ??
        (route.provider === "opencode"
          ? directModels.get(modelNameKey(model.label.replace(/\s+\(?free\)?$/i, "")))
          : undefined)
      : model;
    const key = direct?.id ?? `${model.brand ?? "other"}:${modelNameKey(model.label)}`;
    const existing = groups.get(key);
    if (existing) {
      existing.routes.push(model);
      continue;
    }
    const primary = direct ?? model;
    groups.set(key, {
      key: primary.id,
      label: modelLabelForPicker(primary.id),
      icon: primary,
      routes: [model],
    });
  }
  return [...groups.values()];
}

function connectedProviders(choice: ModelChoice, currentId: ModelId): ModelDef[] {
  const channels = new Map<string, ModelDef>();
  for (const route of choice.routes) {
    try {
      assertModelReady(route.id);
    } catch {
      continue;
    }

    const key = route.provider === "opencode" ? route.id : route.provider;
    const current = channels.get(key);
    if (
      !current || route.id === currentId ||
      (current.id !== currentId && modelSlug(route.id) === choice.key)
    ) {
      channels.set(key, route);
    }
  }
  return [...channels.values()];
}

function providerDetails(route: ModelDef, modelLabel: string): string {
  const upstream = route.upstreamProvider;
  const details = upstream && upstream !== MODEL_SOURCE_LABELS[route.provider] ? [upstream] : [];
  if (route.provider === "opencode" && modelNameKey(route.label) !== modelNameKey(modelLabel)) {
    details.push(route.label);
  }
  return details.join(" · ");
}

type PickerGroup = {
  key: ModelBrand | "favorites";
  label: string;
  models: ModelChoice[];
};

function favoriteIds(model: ModelChoice): ModelId[] {
  return [...new Set([model.key, ...model.routes.map((route) => route.id)])];
}

function groupChoices(choices: ModelChoice[], favorites: ModelId[], query: string): PickerGroup[] {
  const groups = new Map<PickerGroup["key"], PickerGroup>();
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);

  for (const model of choices) {
    const brand = model.icon.brand ?? model.icon.provider;
    const family = MODEL_BRAND_LABELS[brand];
    const searchable = [family, model.label, ...model.routes.flatMap((route) => [route.label, modelSlug(route.id)])]
      .join(" ").toLowerCase();
    const normalized = modelNameKey(searchable);
    if (!words.every((word) => searchable.includes(word) ||
      normalized.includes(modelNameKey(word)))) continue;

    const starred = !words.length && favoriteIds(model).some((id) => favorites.includes(id));
    const key = starred ? "favorites" : brand;
    const group = groups.get(key);
    if (group) group.models.push(model);
    else groups.set(key, { key, label: starred ? "Favorites" : family, models: [model] });
  }

  const order = ["favorites", ...Object.keys(MODEL_BRAND_LABELS)];
  return [...groups.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

export function ModelPickerModal({ open, modelIds, onClose, onSelect }: Props) {
  useModelVisibility();
  useModelProviders();
  const [query, setQuery] = useState("");
  const [choiceId, setChoiceId] = useState<ModelId | null>(null);
  const [familyKey, setFamilyKey] = useState<PickerGroup["key"] | null>(null);
  const additive = useRef(false);
  const [favorites, setFavorites] = useState(() => getFavoriteIds());
  const searchRef = useRef<HTMLInputElement>(null);
  const providerRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  const choices = mainModelChoices(getVisibleModels());
  const choice = choices.find((model) => model.key === choiceId);
  const providers = choice ? connectedProviders(choice, modelIds.find((id) => choice.routes.some((route) => route.id === id)) ?? modelIds[0]) : [];
  const searching = !!query.trim();
  const groups = groupChoices(choices, favorites, familyKey ? "" : query);
  const family = groups.find((group) => group.key === familyKey);

  useEffect(() => {
    if (!open) {
      setChoiceId(null);
      setQuery("");
      setFamilyKey(null);
    } else {
      setFavorites(getFavoriteIds());
    }
  }, [open]);

  const renderModel = (model: ModelChoice) => {
    const ids = favoriteIds(model);
    const favorite = ids.some((id) => favorites.includes(id));
    const active = model.routes.some((route) => modelIds.includes(route.id));
    return (
      <div key={model.key} className="model-picker-row">
        <button
          type="button"
          className={`model-select-option model-picker-select${active ? " model-select-option--active" : ""}`}
          onClick={(event) => {
            additive.current = event.shiftKey;
            setChoiceId(model.key);
          }}
        >
          <span className="model-select-option-leading">
            <ModelIcon provider={model.icon.provider} brand={model.icon.brand} showProviderBadge={false} />
            <span className="model-select-option-name">{model.label}</span>
          </span>
          <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={2} aria-hidden />
        </button>
        <button
          type="button"
          className={`model-picker-fav${favorite ? " model-picker-fav--on" : ""}`}
          aria-label={`${favorite ? "Remove from" : "Add to"} favorites: ${model.label}`}
          aria-pressed={favorite}
          onClick={() => setFavorites(toggleModelFavorite(ids))}
        >
          <HugeiconsIcon icon={StarIcon} size={16} strokeWidth={2} />
        </button>
      </div>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={choice?.label ?? family?.label ?? "All models"}
      meta={choice ? undefined : family?.models.length ?? choices.length}
      initialFocusRef={choice ? providers.length ? providerRef : backRef : familyKey ? backRef : searchRef}
      panelClassName="model-picker-modal"
      headerExtra={choice || familyKey ? (
        <button
          ref={backRef}
          type="button"
          className="settings-btn settings-btn--muted model-picker-back"
          onClick={() => choice ? setChoiceId(null) : setFamilyKey(null)}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={14} strokeWidth={2} />
          {choice && family ? family.label : "All models"}
        </button>
      ) : null}
    >
      {choice ? (
        <div className="model-picker-provider">
          <p className="dropdown-section-label">Choose a provider</p>
          {providers.length ? (
            <div className="model-picker-rows">
              {providers.map((route, index) => {
                const details = providerDetails(route, choice.label);
                return (
                  <button
                    key={route.id}
                    ref={index === 0 ? providerRef : undefined}
                    type="button"
                    aria-pressed={modelIds.includes(route.id)}
                    className={`model-select-option${modelIds.includes(route.id) ? " model-select-option--active" : ""}`}
                    onClick={(event) => onSelect(route.id, additive.current || event.shiftKey)}
                  >
                    <span className="model-select-option-leading">
                      <ModelIcon provider={route.provider} showProviderBadge={false} />
                      <span className="model-select-option-name">
                        {MODEL_SOURCE_LABELS[route.provider]}
                        {details ? (
                          <span className="model-picker-provider__upstream"> · {details}</span>
                        ) : null}
                      </span>
                    </span>
                    <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={2} aria-hidden />
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="model-select-empty">No connected providers can run this model.</p>
          )}
        </div>
      ) : familyKey ? (
        <div className="model-picker-body model-picker-rows">
          {family?.models.length ? family.models.map(renderModel) : <p className="model-select-empty">No models</p>}
        </div>
      ) : (
        <>
          <input
            ref={searchRef}
            type="search"
            className="model-select-search"
            placeholder="Search models…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search all models"
          />
          <div className="model-picker-body">
            {groups.length ? groups.map((group) => {
              const label = (
                <>
                  {group.key === "favorites" ? (
                    <HugeiconsIcon icon={StarIcon} size={16} strokeWidth={2} aria-hidden />
                  ) : <ModelBrandIcon brand={group.key} />}
                  <span className="model-picker-family__label">{group.label}</span>
                  <span className="model-picker-family__count">{group.models.length}</span>
                </>
              );
              return (
                <section key={group.key} className="model-picker-family">
                  <h3>
                    {searching ? <span className="model-picker-family__header">{label}</span> : (
                      <button
                        type="button"
                        className="model-picker-family__header"
                        aria-label={`${group.label}, ${group.models.length} ${group.models.length === 1 ? "model" : "models"}`}
                        onClick={() => setFamilyKey(group.key)}
                      >
                        {label}
                        <HugeiconsIcon
                          icon={ArrowRight01Icon}
                          size={14}
                          strokeWidth={2}
                          aria-hidden
                        />
                      </button>
                    )}
                  </h3>
                  {searching && (
                    <div className="model-picker-family__models model-picker-rows">{group.models.map(renderModel)}</div>
                  )}
                </section>
              );
            }) : <p className="model-select-empty">No matches</p>}
          </div>
        </>
      )}
    </Modal>
  );
}
