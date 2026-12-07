import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { ModelIcon } from "./ModelIcon";
import { ModelPickerModal } from "./ModelPickerModal";
import { getTopUsedModelIds, recordModelUse } from "./modelUsage";
import { ALL_MODELS, getModel, type ModelDef, type ModelId } from "./models";

type Props = {
  modelId: ModelId;
  onModelChange: (id: ModelId) => void;
};

function filterModels(query: string): ModelDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return ALL_MODELS.filter(
    (m) =>
      m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
  );
}

export function ModelSelect({ modelId, onModelChange }: Props) {
  const [open, setOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [topIds, setTopIds] = useState<ModelId[]>(() => getTopUsedModelIds(3));
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = getModel(modelId);

  const searching = query.trim().length > 0;
  const visibleModels = useMemo(() => {
    if (searching) return filterModels(query);
    return topIds.map((id) => getModel(id));
  }, [searching, query, topIds]);

  useEffect(() => {
    if (!open) return;
    setTopIds(getTopUsedModelIds(3));
    const t = window.setTimeout(() => searchRef.current?.focus(), 0);
    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !modalOpen) setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, modalOpen]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const pick = (id: ModelId, opts?: { closeModal?: boolean }) => {
    recordModelUse(id);
    setTopIds(getTopUsedModelIds(3));
    onModelChange(id);
    setOpen(false);
    if (opts?.closeModal) setModalOpen(false);
  };

  const openAllModels = () => {
    setOpen(false);
    setModalOpen(true);
  };

  return (
    <div
      className={`model-select${open ? " model-select--open" : ""}`}
      ref={rootRef}
    >
      <button
        type="button"
        className="model-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Model"
        onClick={() => setOpen((o) => !o)}
      >
        <ModelIcon provider={selected.provider} />
        <span className="model-select-label">{selected.label}</span>
        <span className="model-select-points">{selected.points} pts</span>
        <span
          className={`model-select-chevron${open ? " model-select-chevron--open" : ""}`}
          aria-hidden
        >
          <HugeiconsIcon icon={ArrowDown01Icon} size={13} strokeWidth={2} />
        </span>
      </button>

      <div
        className="model-select-menu"
        aria-hidden={!open}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={searchRef}
          type="search"
          className="model-select-search"
          placeholder="Search models…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search models"
        />

        {!searching ? (
          <p className="model-select-section-label">Most used</p>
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
                      {model.label}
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
            className="model-select-all-models"
            onClick={openAllModels}
          >
            All models ({ALL_MODELS.length})
          </button>
        ) : null}
      </div>

      <ModelPickerModal
        open={modalOpen}
        modelId={modelId}
        onClose={() => setModalOpen(false)}
        onSelect={(id) => pick(id, { closeModal: true })}
      />
    </div>
  );
}

export type { ModelId };