import { useId, useRef, useState, type KeyboardEvent } from "react";
import { STRINGS } from "../i18n/strings.js";
import {
  filterModelComboboxOptions,
  type ModelComboboxOption,
} from "../state/agent-settings.js";

type ModelComboboxProps = {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly ModelComboboxOption[];
  disabled?: boolean;
  placeholder?: string;
  defaultOpen?: boolean;
  onChange: (value: string) => void;
};

export function ModelCombobox({
  id,
  ariaLabel,
  value,
  options,
  disabled = false,
  placeholder,
  defaultOpen = false,
  onChange,
}: ModelComboboxProps) {
  const generatedId = useId();
  const inputId = id ?? `m8-model-combo-${generatedId}`;
  const listboxId = `${inputId}-listbox`;
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(defaultOpen);
  const [hasTyped, setHasTyped] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const defaultOption = options.find(option => option.isDefault);
  const effectivePlaceholder =
    placeholder ?? defaultOption?.label ?? STRINGS.agents.modelCustomPlaceholder;

  const visibleOptions = filterModelComboboxOptions(options, value, hasTyped);

  function openMenu() {
    if (disabled) return;
    setOpen(true);
    setHasTyped(false);
    setHighlightedIndex(0);
  }

  function closeMenu() {
    setOpen(false);
    setHasTyped(false);
  }

  function selectOption(option: ModelComboboxOption) {
    onChange(option.id);
    closeMenu();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else if (visibleOptions.length > 0) {
        setHighlightedIndex(prev => (prev + 1) % visibleOptions.length);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else if (visibleOptions.length > 0) {
        setHighlightedIndex(prev => (prev - 1 + visibleOptions.length) % visibleOptions.length);
      }
      return;
    }
    if (event.key === "Enter" && open && visibleOptions.length > 0) {
      const selected = visibleOptions[highlightedIndex];
      if (selected) {
        event.preventDefault();
        selectOption(selected);
      }
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    }
  }

  return (
    <div className="m8-model-combobox">
      <div className="m8-model-combobox-control">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          className="input m8-model-input"
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          value={value}
          disabled={disabled}
          placeholder={effectivePlaceholder}
          onFocus={() => openMenu()}
          onBlur={() => closeMenu()}
          onChange={event => {
            setOpen(true);
            setHasTyped(true);
            setHighlightedIndex(0);
            onChange(event.target.value);
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          className="btn-icon m8-model-toggle"
          tabIndex={-1}
          disabled={disabled}
          aria-label={STRINGS.agents.modelDropdownToggle}
          onMouseDown={event => {
            event.preventDefault();
            if (disabled) return;
            if (open) {
              closeMenu();
            } else {
              openMenu();
              inputRef.current?.focus();
            }
          }}
        >
          ▾
        </button>
      </div>

      {open && visibleOptions.length > 0 && (
        <ul id={listboxId} className="m8-model-listbox" role="listbox" aria-label={ariaLabel}>
          {visibleOptions.map((option, index) => {
            const selected = option.id === value;
            return (
              <li
                key={option.id || "__agent_default__"}
                role="option"
                aria-selected={selected}
                className={`m8-model-option ${selected ? "is-selected" : ""} ${
                  index === highlightedIndex ? "is-highlighted" : ""
                }`}
                onMouseDown={event => {
                  event.preventDefault();
                  selectOption(option);
                }}
              >
                <span className="m8-model-option-label">{option.label}</span>
                {option.detail && <code className="m8-model-option-detail">{option.detail}</code>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
