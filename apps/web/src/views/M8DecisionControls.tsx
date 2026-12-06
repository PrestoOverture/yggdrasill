import { useState, type FormEvent } from "react";
import { STRINGS } from "../i18n/strings.js";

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
  onSelectOption,
}: {
  options: readonly ApprovalOptionControlItem[];
  busy: boolean;
  canResolve?: boolean;
  onSelectOption: (optionId: string) => void | Promise<void>;
}) {
  return (
    <div className="approval-actions">
      {options.map(option => (
        <button
          key={option.optionId}
          type="button"
          disabled={!canResolve || busy || option.disabled}
          title={option.title}
          className={`btn btn-sm approval-btn approval-${option.kind}`}
          onClick={() => void onSelectOption(option.optionId)}
        >
          {option.name}
        </button>
      ))}
    </div>
  );
}

export function QuestionAnswerForm({
  ariaLabel,
  ariaLabelledBy,
  busy,
  canAnswer = true,
  placeholder = STRINGS.cards.questionPlaceholder,
  submitLabel = STRINGS.cards.questionSubmit,
  submittingLabel = STRINGS.cards.questionSubmitting,
  disabledReason,
  onSubmitAnswer,
}: {
  ariaLabel?: string;
  ariaLabelledBy?: string;
  busy: boolean;
  canAnswer?: boolean;
  placeholder?: string;
  submitLabel?: string;
  submittingLabel?: string;
  disabledReason?: string;
  onSubmitAnswer: (text: string) => boolean | void | Promise<boolean | void>;
}) {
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
        placeholder={placeholder}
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
        {busy ? submittingLabel : submitLabel}
      </button>
    </form>
  );
}
