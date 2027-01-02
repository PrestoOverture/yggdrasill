import { useId, useRef, useState, type KeyboardEvent } from "react";
import { STRINGS } from "../i18n/strings.js";
import {
  filterModelComboboxOptions,
  resolveHighlightedModelOptionIndex,
  resolveModelComboboxDisplay,
  type ModelComboboxOption,
} from "../state/agent-settings.js";

type ModelComboboxProps = {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly ModelComboboxOption[];
  cachedModelNames?: Readonly<Record<string, string>> | null;
  resolvingName?: boolean;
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
  cachedModelNames = null,
  resolvingName = false,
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
  const [typingText, setTypingText] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const defaultOption = options.find(option => option.isDefault);
  /** "Agent default" with its model, where that is known. */
  const labelOf = (option: ModelComboboxOption) =>
    option.mutedHint ? STRINGS.agents.agentDefaultModelWithProfile(option.mutedHint) : option.label;
  const effectivePlaceholder =
    placeholder ?? (defaultOption && labelOf(defaultOption)) ?? STRINGS.agents.modelCustomPlaceholder;

  const resolvedDisplay = resolveModelComboboxDisplay(value, options, cachedModelNames);
  const showMutedChecking = resolvingName && !hasTyped && Boolean(value.trim());
  const inputValue = hasTyped ? typingText : resolvedDisplay.displayText;
  const inputTitle =
    resolvedDisplay.hasDistinctName && resolvedDisplay.modelId
      ? STRINGS.agents.modelIdTooltip(resolvedDisplay.displayText, resolvedDisplay.modelId)
      : (resolvedDisplay.modelId ?? effectivePlaceholder);

  const visibleOptions = filterModelComboboxOptions(
    options,
    hasTyped ? typingText : value,
    hasTyped,
  );

  function openMenu() {
    if (disabled) return;
    setOpen(true);
    setHasTyped(false);
    setTypingText("");
    const currentIndex = options.findIndex(option => option.id === value);
    setHighlightedIndex(currentIndex >= 0 ? currentIndex : 0);
  }

  function closeMenu() {
    setOpen(false);
    setHasTyped(false);
    setTypingText("");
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
      event.nativeEvent.stopPropagation();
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
          className={`input m8-model-input ${showMutedChecking ? "is-muted-id" : ""}`}
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          value={inputValue}
          title={inputTitle}
          data-model-id={value || undefined}
          data-model-resolving={showMutedChecking ? "true" : undefined}
          disabled={disabled}
          placeholder={effectivePlaceholder}
          onFocus={() => openMenu()}
          onBlur={() => closeMenu()}
          onChange={event => {
            const nextText = event.target.value;
            const nextVisible = filterModelComboboxOptions(options, nextText, true);
            setOpen(true);
            setHasTyped(true);
            setTypingText(nextText);
            setHighlightedIndex(resolveHighlightedModelOptionIndex(nextVisible, nextText, true));
            onChange(nextText);
          }}
          onKeyDown={handleKeyDown}
        />
        {showMutedChecking && (
          <span className="m8-model-checking-hint" data-model-checking="true">
            {STRINGS.agents.modelCheckingHint}
          </span>
        )}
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
        <ul id={listboxId} className="m8-model-listbox" role="listbox" tabIndex={-1} aria-label={ariaLabel}>
          {visibleOptions.map((option, index) => {
            const selected = option.id === value;
            const optionTitle = option.detail
              ? STRINGS.agents.modelIdTooltip(option.label, option.detail)
              : labelOf(option);
            return (
              <li
                key={option.id || "__agent_default__"}
                role="option"
                aria-selected={selected}
                title={optionTitle}
                className={`m8-model-option ${selected ? "is-selected" : ""} ${
                  index === highlightedIndex ? "is-highlighted" : ""
                }`}
                onMouseDown={event => {
                  event.preventDefault();
                  selectOption(option);
                }}
              >
                <span className="m8-model-option-label">{labelOf(option)}</span>
                {option.detail && (
                  <code className="m8-model-option-detail">{option.detail}</code>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
