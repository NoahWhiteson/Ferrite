import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { Dropdown } from "./Dropdown";
import { ModelIcon } from "./ModelIcon";
import { ModelPickerModal } from "./ModelPickerModal";
import { getTopUsedModelIds, recordModelUse } from "./modelUsage";
import {
  getVisibleModels,
  resolveVisibleModelId,
  visibleModelCount,
} from "./modelVisibility";
import { modelLabelForPicker } from "./codexModels";
import { getModel, type ModelDef, type ModelId } from "./models";
import { useModelVisibility } from "./useModelVisibility";

type Props = {
  modelId: ModelId;
  onModelChange: (id: ModelId) => void;
};

function filterModels(query: string): ModelDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return getVisibleModels().filter(
    (m) =>
      m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
  );
}

export function ModelSelect({ modelId, onModelChange }: Props) {
  const visible = useModelVisibility();
  const [open, setOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [topIds, setTopIds] = useState<ModelId[]>(() => getTopUsedModelIds(3));
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = getModel(modelId);

  useEffect(() => {
    const next = resolveVisibleModelId(modelId);
    if (next !== modelId) onModelChange(next);
  }, [modelId, onModelChange, visible]);

  const searching = query.trim().length > 0;
  const visibleModels = useMemo(() => {
    if (searching) return filterModels(query);
    const visible = new Set(getVisibleModels().map((m) => m.id));
    return topIds.filter((id) => visible.has(id)).map((id) => getModel(id));
  }, [searching, query, topIds, visible]);

  const pick = (id: ModelId, opts?: { closeModal?: boolean }) => {
    recordModelUse(id);
    setTopIds(getTopUsedModelIds(3));
    onModelChange(id);
    setOpen(false);
    setQuery("");
    if (opts?.closeModal) setModalOpen(false);
  };

  const openAllModels = () => {
    setOpen(false);
    setModalOpen(true);
  };

  return (
    <>
      <Dropdown
        className="model-select"
        menuClassName="model-select-menu"
        placement="top"
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
          if (next) setTopIds(getTopUsedModelIds(3));
        }}
        initialFocusRef={searchRef}
        onEscape={() => !modalOpen}
        trigger={({ open: isOpen, toggle, menuId }) => (
          <button
            type="button"
            className="model-select-trigger"
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            aria-controls={menuId}
            aria-label={`Model: ${modelLabelForPicker(selected.id)}`}
            onClick={toggle}
          >
            <ModelIcon provider={selected.provider} />
            <span className="model-select-label">
              {modelLabelForPicker(selected.id)}
            </span>
            <span className="model-select-points">{selected.points} pts</span>
            <span
              className={`model-select-chevron${isOpen ? " model-select-chevron--open" : ""}`}
              aria-hidden
            >
              <HugeiconsIcon icon={ArrowDown01Icon} size={13} strokeWidth={2} />
            </span>
          </button>
        )}
      >
        <input
          ref={searchRef}
          type="search"
          className="dropdown-search model-select-search"
          placeholder="Search models…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search models"
        />

        {!searching ? (
          <p className="dropdown-section-label">Most used</p>
        ) : null}

        <ul
          className={`model-select-list${searching ? " model-select-list--scroll" : ""}`}
          role="listbox"
          aria-label="Models"
        >
          {visibleModels.length === 0 ? (
            <li className="model-select-empty" role="presentation">
              No matches
            </li>
          ) : (
            visibleModels.map((model, i) => (
              <li
                key={model.id}
                role="none"
                className="model-select-item"
                style={{ "--item-i": i } as CSSProperties}
              >
                <button
                  type="button"
                  role="option"
                  tabIndex={open ? 0 : -1}
                  aria-selected={model.id === modelId}
                  className={`model-select-option${model.id === modelId ? " model-select-option--active" : ""}`}
                  onClick={() => pick(model.id)}
                >
                  <span className="model-select-option-leading">
                    <ModelIcon provider={model.provider} />
                    <span className="model-select-option-name">
                      {modelLabelForPicker(model.id)}
                    </span>
                  </span>
                  <span className="model-select-points">{model.points} pts</span>
                </button>
              </li>
            ))
          )}
        </ul>

        {!searching ? (
          <button
            type="button"
            className="dropdown-footer-action model-select-all-models"
            onClick={openAllModels}
          >
            All models ({visibleModelCount()})
          </button>
        ) : null}
      </Dropdown>

      <ModelPickerModal
        open={modalOpen}
        modelId={modelId}
        onClose={() => setModalOpen(false)}
        onSelect={(id) => pick(id, { closeModal: true })}
      />
    </>
  );
}

export type { ModelId };