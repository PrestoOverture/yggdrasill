import { useState, type FormEvent } from "react";
import type { ToolKind } from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import {
  analyzeApprovalCommand,
  formatToolKindLabel,
  resolveApprovalOptionLabels,
} from "../state/m8-legibility.js";

export type ApprovalOptionControlItem = {
  optionId: string;
  name: string;
  kind: string;
  disabled?: boolean;
  title?: string;
};

export function ApprovalOptionButtons({
  options,
  busy,
  canResolve = true,
  locale,
  onSelectOption,
}: {
  options: readonly ApprovalOptionControlItem[];
  busy: boolean;
  canResolve?: boolean;
  locale?: UiLocale;
  onSelectOption: (optionId: string) => void | Promise<void>;
}) {
  const strings = getStrings(locale);
  const resolved = resolveApprovalOptionLabels(options, strings);
  return (
    <div className="approval-actions">
      {options.map((option, index) => {
        const display = resolved[index]!;
        return (
          <button
            key={option.optionId}
            type="button"
            disabled={!canResolve || busy || option.disabled}
            title={display.tooltip}
            className={`btn btn-sm approval-btn approval-${option.kind}`}
            onClick={() => void onSelectOption(option.optionId)}
          >
            {display.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Renders the redacted command + optional ACP toolKind badge beside or above
 * approval option buttons. Long commands start collapsed behind a short preview
 * that can be expanded and collapsed at any time without gating approval options.
 */
export function ApprovalDecisionPanel({
  commandText,
  toolKind,
  headlineId,
  headlineClassName,
  options,
  busy,
  canResolve = true,
  initialExpanded = false,
  expanded: expandedProp,
  onToggleExpanded,
  locale,
  onSelectOption,
}: {
  commandText: string;
  toolKind?: ToolKind;
  headlineId?: string;
  headlineClassName?: string;
  options: readonly ApprovalOptionControlItem[];
  busy: boolean;
  canResolve?: boolean;
  initialExpanded?: boolean;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  locale?: UiLocale;
  onSelectOption: (optionId: string) => void | Promise<void>;
}) {
  const strings = getStrings(locale);
  const analysis = analyzeApprovalCommand(commandText);
  const [localExpanded, setLocalExpanded] = useState(initialExpanded);
  const isControlled = expandedProp !== undefined;
  const expanded = isControlled ? expandedProp : localExpanded;
  const isExpanded = !analysis.isLong || expanded;
  const toolLabel = formatToolKindLabel(toolKind, strings);

  const previewText = analysis.isLong && !expanded ? analysis.previewText : commandText;

  function handleToggleExpanded() {
    if (onToggleExpanded) {
      onToggleExpanded();
    }
    if (!isControlled) {
      setLocalExpanded(prev => !prev);
    }
  }

  return (
    <div
      className={`m8-approval-decision ${analysis.isLong ? "is-long" : "is-inline"}`}
      data-command-long={analysis.isLong ? "true" : "false"}
      data-command-expanded={isExpanded ? "true" : "false"}
    >
      <div className="m8-approval-command-row">
        {toolLabel && (
          <span className="m8-tool-kind-badge" data-tool-kind={toolKind}>
            {toolLabel}
          </span>
        )}
        <div className={headlineClassName}>
          <pre
            id={headlineId}
            className={`m8-approval-command-pre ${
              analysis.isLong ? (expanded ? "is-expanded" : "is-collapsed") : ""
            }`}
          >
            <code>{previewText}</code>
          </pre>
        </div>
        {!analysis.isLong && (
          <ApprovalOptionButtons
            options={options}
            busy={busy}
            canResolve={canResolve}
            locale={locale}
            onSelectOption={onSelectOption}
          />
        )}
      </div>

      {analysis.isLong && (
        <div className="m8-approval-long-footer">
          <div className="m8-approval-expand-row">
            <button
              type="button"
              className="btn btn-xs btn-subtle m8-command-expand-btn"
              data-command-expand="true"
              aria-expanded={expanded}
              onClick={handleToggleExpanded}
            >
              {expanded
                ? strings.legibility.decisionsTray.hideFullCommand
                : strings.legibility.decisionsTray.showFullCommand}
            </button>
            {!expanded && analysis.hiddenLineCount > 0 && (
              <span className="muted-note m8-command-lines-hint">
                {strings.legibility.decisionsTray.hiddenLines(analysis.hiddenLineCount)}
              </span>
            )}
          </div>
          <ApprovalOptionButtons
            options={options}
            busy={busy}
            canResolve={canResolve}
            locale={locale}
            onSelectOption={onSelectOption}
          />
        </div>
      )}
    </div>
  );
}

export function QuestionAnswerForm({
  ariaLabel,
  ariaLabelledBy,
  busy,
  canAnswer = true,
  locale,
  placeholder,
  submitLabel,
  submittingLabel,
  disabledReason,
  onSubmitAnswer,
}: {
  ariaLabel?: string;
  ariaLabelledBy?: string;
  busy: boolean;
  canAnswer?: boolean;
  locale?: UiLocale;
  placeholder?: string;
  submitLabel?: string;
  submittingLabel?: string;
  disabledReason?: string;
  onSubmitAnswer: (text: string) => boolean | void | Promise<boolean | void>;
}) {
  const strings = getStrings(locale);
  const resolvedPlaceholder = placeholder ?? strings.cards.questionPlaceholder;
  const resolvedSubmitLabel = submitLabel ?? strings.cards.questionSubmit;
  const resolvedSubmittingLabel = submittingLabel ?? strings.cards.questionSubmitting;
  const [questionText, setQuestionText] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = questionText.trim();
    if (!trimmed || busy || !canAnswer) return;
    const outcome = await onSubmitAnswer(trimmed);
    if (outcome !== false) {
      setQuestionText("");
    }
  }

  return (
    <form className="m8-question-form" onSubmit={event => void handleSubmit(event)}>
      <input
        type="text"
        className="input"
        value={questionText}
        disabled={busy || !canAnswer}
        placeholder={resolvedPlaceholder}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        title={!canAnswer ? disabledReason : undefined}
        onChange={event => setQuestionText(event.target.value)}
      />
      <button
        type="submit"
        className="btn btn-sm btn-primary"
        disabled={busy || !canAnswer || !questionText.trim()}
        title={!canAnswer ? disabledReason : undefined}
      >
        {busy ? resolvedSubmittingLabel : resolvedSubmitLabel}
      </button>
    </form>
  );
}
