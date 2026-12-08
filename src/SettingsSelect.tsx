import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { Dropdown } from "./Dropdown";

export type SelectOption<T extends string> = {
  value: T;
  label: string;
  emoji?: string;
};

type Props<T extends string> = {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
};

export function SettingsSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value) ?? options[0];

  return (
    <Dropdown
      className="settings-select-dropdown"
      menuClassName="settings-select-menu"
      placement="bottom"
      open={open}
      onOpenChange={setOpen}
      trigger={({ open, toggle, menuId }) => (
        <button
          type="button"
          className="settings-select-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label={ariaLabel}
          onClick={toggle}
        >
          <span className="settings-select-trigger__label">
            {selected.emoji ? (
              <span className="settings-select-emoji" aria-hidden>
                {selected.emoji}
              </span>
            ) : null}
            <span>{selected.label}</span>
          </span>
          <span
            className={`settings-select-chevron${open ? " settings-select-chevron--open" : ""}`}
            aria-hidden
          >
            <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
          </span>
        </button>
      )}
    >
      <ul className="dropdown-menu-list settings-select-list" role="listbox">
        {options.map((opt) => (
          <li key={opt.value} role="none">
            <button
              type="button"
              role="option"
              aria-selected={opt.value === value}
              className={`dropdown-menu-item settings-select-option${opt.value === value ? " settings-select-option--active" : ""}`}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            >
              {opt.emoji ? (
                <span className="settings-select-emoji" aria-hidden>
                  {opt.emoji}
                </span>
              ) : null}
              {opt.label}
            </button>
          </li>
        ))}
      </ul>
    </Dropdown>
  );
}