import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { StarIcon } from "@hugeicons/core-free-icons";
import { Modal } from "./Modal";
import { ModelIcon } from "./ModelIcon";
import { getFavoriteIds, toggleFavorite } from "./modelFavorites";
import { getVisibleModels, visibleModelCount } from "./modelVisibility";
import { modelLabelForPicker } from "./codexModels";
import { MODEL_GROUPS, type ModelDef, type ModelId } from "./models";
import { useModelVisibility } from "./useModelVisibility";

type Props = {
  open: boolean;
  modelId: ModelId;
  onClose: () => void;
  onSelect: (id: ModelId) => void;
};

function filterCatalog(query: string): ModelDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return getVisibleModels();
  return getVisibleModels().filter(
    (m) =>
      m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
  );
}

export function ModelPickerModal({
  open,
  modelId,
  onClose,
  onSelect,
}: Props) {
  useModelVisibility();
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState<ModelId[]>(() => getFavoriteIds());
  const searchRef = useRef<HTMLInputElement>(null);

  const searching = query.trim().length > 0;
  const filteredIds = useMemo(
    () => new Set(filterCatalog(query).map((m) => m.id)),
    [query],
  );

  useEffect(() => {
    if (!open) return;
    setFavorites(getFavoriteIds());
    setQuery("");
  }, [open]);

  const onToggleFavorite = (id: ModelId, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFavorite(id);
    setFavorites(getFavoriteIds());
  };

  const renderRow = (model: ModelDef) => {
    const fav = favorites.includes(model.id);
    return (
      <div key={model.id} className="model-picker-row">
        <button
          type="button"
          className={`model-select-option model-picker-select${model.id === modelId ? " model-select-option--active" : ""}`}
          onClick={() => onSelect(model.id)}
        >
          <span className="model-select-option-leading">
            <ModelIcon provider={model.provider} />
            <span className="model-select-option-name">
              {modelLabelForPicker(model.id)}
            </span>
          </span>
          <span className="model-select-points">{model.points} pts</span>
        </button>
        <button
          type="button"
          className={`model-picker-fav${fav ? " model-picker-fav--on" : ""}`}
          aria-label={fav ? "Remove from favorites" : "Add to favorites"}
          aria-pressed={fav}
          onClick={(e) => onToggleFavorite(model.id, e)}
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
      title="All models"
      meta={visibleModelCount()}
      initialFocusRef={searchRef}
    >
      <input
        ref={searchRef}
        type="search"
        className="model-select-search"
        placeholder="Search models…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search all models"
      />

      <div className="model-picker-body">
        {searching ? (
          <section className="model-picker-section">
            {filteredIds.size === 0 ? (
              <p className="model-select-empty">No matches</p>
            ) : (
              <div className="model-picker-rows">
                {filterCatalog(query).map(renderRow)}
              </div>
            )}
          </section>
        ) : (
          MODEL_GROUPS.map((group) => {
            const models = group.models.filter((m) => filteredIds.has(m.id));
            if (models.length === 0) return null;
            return (
              <section key={group.provider} className="model-picker-section">
                <h3 className="model-select-section-label">{group.title}</h3>
                <div className="model-picker-rows">
                  {models.map(renderRow)}
                </div>
              </section>
            );
          })
        )}
      </div>
    </Modal>
  );
}