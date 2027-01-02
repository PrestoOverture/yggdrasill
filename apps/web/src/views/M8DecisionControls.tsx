import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type MouseEvent,
} from "react";
import type { ToolKind } from "@ygg/protocol";
import { getStrings, type UiLocale } from "../i18n/strings.js";
import { ConfirmChangedCoordinator, focusAfterConfirm, useCoordinatorConfirm } from "./ConfirmChangedCoordinator.js";
import { MarkdownText } from "./MarkdownText.js";
import {
  APPROVAL_INLINE_MAX_CHARS_PER_LINE,
  APPROVAL_INLINE_MAX_LINES,
  analyzeApprovalCommand,
  computeCommandCharsPerLine,
  formatToolKindLabel,
  handleApprovalOptionClick,
  measureFirstLineVisualRows,
  prepareApprovalOptions,
  resolveVisibleAlwaysConfirm,
  type PendingAlwaysApprovalConfirm,
  type PreparedApprovalOption,
} from "../state/m8-legibility.js";
import {
  isLikelyLongQuestionText,
  measureQuestionScrollOverflow,
  type QuestionScrollOverflow,
} from "../state/question-scroll.js";
import {
  canUseQuestionShortAnswer,
  normalizeQuestionShortAnswer,
  type TaskAnswer,
} from "../state/task-confirmation.js";
import { stripControlCodes } from "../state/terminal-text.js";

export type ApprovalOptionControlItem = {
  optionId: string;
  name: string;
  kind: string;
  disabled?: boolean;
  title?: string;
};

function deriveFallbackApprovalKey(options: readonly ApprovalOptionControlItem[]): string {
  return options.map(opt => `${opt.optionId}\u0000${opt.kind}\u0000${opt.name}`).join("\u0001");
}

function isOptionLabelVisuallyClipped(buttonEl: HTMLButtonElement | undefined): boolean {
  if (!buttonEl) return false;
  const labelEl = buttonEl.querySelector<HTMLElement>(".approval-btn-label");
  if (!labelEl) return false;
  return labelEl.clientHeight > 0 && labelEl.scrollHeight > labelEl.clientHeight + 1;
}

function isKeyboardFocusVisible(el: HTMLElement | undefined): boolean {
  if (!el || typeof el.matches !== "function") return true;
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

/** The tray and Task panel scroll, so a preview mounted under the last button can start off-screen. */
function scrollPreviewIntoView(el: HTMLElement | null): void {
  el?.scrollIntoView?.({ block: "nearest" });
}

export function ApprovalAlwaysConfirmBox({
  confirm,
  busy,
  canResolve = true,
  locale,
  onConfirm,
  onBack,
}: {
  confirm: PendingAlwaysApprovalConfirm;
  busy: boolean;
  canResolve?: boolean;
  locale?: UiLocale;
  onConfirm: (optionId: string) => void | Promise<void>;
  onBack: () => void;
}) {
  const strings = getStrings(locale);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (typeof window === "undefined") return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || busy) return;
      event.preventDefault();
      event.stopPropagation();
      onBackRef.current();
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [busy]);

  return (
    <div
      className="m8-confirm-box m8-approval-always-confirm"
      role="region"
      data-always-confirm="true"
      data-confirm-option-id={confirm.optionId}
      aria-label={strings.cards.approvalAlwaysConfirmTitle}
    >
      <strong className="m8-approval-always-confirm-title">
        {strings.cards.approvalAlwaysConfirmTitle}
      </strong>
      <div className="m8-approval-always-confirm-text" tabIndex={0}>
        {confirm.fullLabel}
      </div>
      <div className="m8-approval-always-confirm-actions">
        <button
          type="button"
          className="btn btn-sm m8-approval-always-confirm-proceed"
          data-action="confirm-always"
          disabled={!canResolve || busy}
          onClick={() => void onConfirm(confirm.optionId)}
        >
          {strings.cards.approvalAlwaysConfirmProceed}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          data-action="cancel-always"
          disabled={busy}
          onClick={onBack}
        >
          {strings.cards.approvalAlwaysConfirmBack}
        </button>
      </div>
    </div>
  );
}

export function ApprovalOptionButtons({
  options,
  preparedOptions,
  approvalKey,
  busy,
  canResolve = true,
  locale,
  activeConfirm = null,
  focusedOptionId = null,
  focusPreviewId,
  onRequestConfirm,
  onConfirmOption,
  onCancelConfirm,
  onFocusShortenedOption,
  onBlurShortenedOption,
  onSelectOption,
}: {
  options: readonly ApprovalOptionControlItem[];
  preparedOptions?: readonly PreparedApprovalOption[];
  approvalKey?: string;
  busy: boolean;
  canResolve?: boolean;
  locale?: UiLocale;
  activeConfirm?: PendingAlwaysApprovalConfirm | null;
  focusedOptionId?: string | null;
  focusPreviewId?: string;
  onRequestConfirm?: (confirm: PendingAlwaysApprovalConfirm) => void;
  onConfirmOption?: (optionId: string) => void | Promise<void>;
  onCancelConfirm?: () => void;
  onFocusShortenedOption?: (optionId: string) => void;
  onBlurShortenedOption?: (optionId: string) => void;
  onSelectOption: (optionId: string) => void | Promise<void>;
}) {
  const strings = getStrings(locale);
  const prepared = preparedOptions ?? prepareApprovalOptions(options, strings);
  const effectiveKey = approvalKey ?? deriveFallbackApprovalKey(options);

  if (activeConfirm) {
    return (
      <ApprovalAlwaysConfirmBox
        confirm={activeConfirm}
        busy={busy}
        canResolve={canResolve}
        locale={locale}
        onConfirm={optionId =>
          onConfirmOption ? onConfirmOption(optionId) : onSelectOption(optionId)
        }
        onBack={() => onCancelConfirm?.()}
      />
    );
  }

  return (
    <div className="approval-actions">
      {prepared.map(option => {
        const isShortened = option.isShortened;
        const describedBy =
          isShortened && focusedOptionId === option.optionId && focusPreviewId
            ? focusPreviewId
            : undefined;
        return (
          <button
            key={option.optionId}
            type="button"
            disabled={!canResolve || busy || option.disabled}
            title={option.tooltip}
            aria-label={isShortened ? option.fullLabel : undefined}
            aria-describedby={describedBy}
            data-approval-kind={option.kind}
            data-approval-prominence={option.prominence}
            data-option-id={option.optionId}
            data-option-shortened={isShortened ? "true" : "false"}
            className={`btn btn-sm approval-btn approval-${option.kind} approval-prominence-${option.prominence}`}
            onFocus={(event?: FocusEvent<HTMLButtonElement>) => {
              if (isShortened && isKeyboardFocusVisible(event?.currentTarget)) {
                onFocusShortenedOption?.(option.optionId);
              }
            }}
            onBlur={() => {
              if (isShortened) onBlurShortenedOption?.(option.optionId);
            }}
            onClick={(event?: MouseEvent<HTMLButtonElement>) => {
              const visuallyClipped =
                option.kind === "allow_always" &&
                isOptionLabelVisuallyClipped(event?.currentTarget);
              const decision = handleApprovalOptionClick(effectiveKey, option, visuallyClipped);
              if (decision.action === "confirm") {
                onRequestConfirm?.(decision.confirm);
                return;
              }
              void onSelectOption(decision.optionId);
            }}
          >
            {option.kind === "allow_always" ? (
              <span className="approval-btn-label">{option.displayLabel}</span>
            ) : (
              option.displayLabel
            )}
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
/**
 * The agent's own one-line purpose and a checkout warning shown above a pending approval command.
 * Renders nothing when the server sent neither, or when the purpose only repeats the command.
 */
export function ApprovalContextLines({
  commandText,
  purpose,
  touchesCheckout,
  locale,
}: {
  commandText: string;
  purpose?: string;
  touchesCheckout?: boolean;
  locale?: UiLocale;
}) {
  const strings = getStrings(locale);
  const line = purpose ? stripControlCodes(purpose).replace(/\s+/g, " ").trim() : "";
  const showPurpose = line !== "" && line !== commandText.replace(/\s+/g, " ").trim();
  if (!showPurpose && !touchesCheckout) return null;
  return (
    <div className="m8-approval-context">
      {showPurpose && (
        <p className="m8-approval-purpose" data-approval-purpose="true" title={line}>
          {line}
        </p>
      )}
      {touchesCheckout && (
        <p className="m8-approval-checkout-warning" data-approval-touches-checkout="true" role="note">
          <span aria-hidden="true">⚠</span> {strings.approvalContext.touchesCheckout}
        </p>
      )}
    </div>
  );
}

function commandPreClass(isLong: boolean, expanded: boolean): string {
  return `m8-approval-command-pre ${isLong ? (expanded ? "is-expanded" : "is-collapsed") : ""}`;
}

function CommandExpandRow({
  expanded,
  hiddenLineCount,
  locale,
  onToggle,
}: {
  expanded: boolean;
  hiddenLineCount: number;
  locale?: UiLocale;
  onToggle: () => void;
}) {
  const strings = getStrings(locale).legibility.decisionsTray;
  return (
    <div className="m8-approval-expand-row">
      <button
        type="button"
        className="btn btn-xs btn-subtle m8-command-expand-btn"
        data-command-expand="true"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        {expanded ? strings.hideFullCommand : strings.showFullCommand}
      </button>
      {!expanded && hiddenLineCount > 0 && (
        <span className="muted-note m8-command-lines-hint">{strings.hiddenLines(hiddenLineCount)}</span>
      )}
    </div>
  );
}

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function measureCommandElement(
  preEl: HTMLPreElement,
  commandText: string,
): { maxCharsPerLine: number | null; firstLineVisualRows: number | null } {
  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { maxCharsPerLine: null, firstLineVisualRows: null };
  }
  const style = window.getComputedStyle(preEl);
  const fontSize = Number.parseFloat(style.fontSize) || 12;
  const lineHeightPx = Number.parseFloat(style.lineHeight) || fontSize * 1.4;
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;

  let charWidthPx = fontSize * 0.6;
  if (typeof document !== "undefined") {
    try {
      const ctx = document.createElement("canvas").getContext?.("2d");
      if (ctx) {
        ctx.font = `${style.fontWeight || "400"} ${fontSize}px ${style.fontFamily || "monospace"}`;
        const measured = ctx.measureText("0").width;
        if (Number.isFinite(measured) && measured > 0) charWidthPx = measured;
      }
    } catch {
      // Fallback to 0.6 * fontSize.
    }
  }

  const maxCharsPerLine = computeCommandCharsPerLine({
    clientWidth: preEl.clientWidth,
    paddingLeft,
    paddingRight,
    charWidthPx,
  });

  let firstLineVisualRows: number | null = null;
  const firstLineLength = commandText.replace(/\r\n?/g, "\n").split("\n")[0]?.length ?? 0;
  const codeEl = preEl.firstElementChild;
  const textNode = codeEl?.firstChild;
  if (
    firstLineLength > 0 &&
    textNode &&
    textNode.nodeType === 3 &&
    typeof document !== "undefined" &&
    typeof document.createRange === "function"
  ) {
    const endOffset = Math.min(firstLineLength, (textNode.textContent ?? "").length);
    if (endOffset > 0) {
      const range = document.createRange();
      range.setStart(textNode, 0);
      range.setEnd(textNode, endOffset);
      const rect = range.getBoundingClientRect();
      firstLineVisualRows = measureFirstLineVisualRows({
        firstLineHeightPx: rect.height,
        lineHeightPx,
      });
    }
  }

  return { maxCharsPerLine, firstLineVisualRows };
}

/**
 * Measures a collapsed command `<pre>` in the live browser (and on resize) so wrapped
 * lines in narrow windows report the true hidden-line count.
 */
function useMeasuredApprovalCommand(commandText: string, expanded: boolean) {
  const preRef = useRef<HTMLPreElement | null>(null);
  const [measured, setMeasured] = useState<{
    maxCharsPerLine: number | null;
    firstLineVisualRows: number | null;
  }>({ maxCharsPerLine: null, firstLineVisualRows: null });

  const updateMeasurement = useCallback(() => {
    const el = preRef.current;
    if (!el || expanded) return;
    const next = measureCommandElement(el, commandText);
    setMeasured(prev =>
      prev.maxCharsPerLine === next.maxCharsPerLine &&
      prev.firstLineVisualRows === next.firstLineVisualRows
        ? prev
        : next,
    );
  }, [commandText, expanded]);

  useIsomorphicLayoutEffect(() => {
    updateMeasurement();
    const el = preRef.current;
    if (!el || expanded || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => updateMeasurement());
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, updateMeasurement]);

  const analysis = analyzeApprovalCommand(
    commandText,
    APPROVAL_INLINE_MAX_LINES,
    measured.maxCharsPerLine ?? APPROVAL_INLINE_MAX_CHARS_PER_LINE,
    { firstLineVisualRows: measured.firstLineVisualRows },
  );

  return { preRef, analysis };
}

/** A command outside an approval card, with the same preview. */
export function CollapsibleCommand({
  commandText: rawCommandText,
  initialExpanded = false,
  locale,
}: {
  commandText: string;
  initialExpanded?: boolean;
  locale?: UiLocale;
}) {
  const [expanded, setExpanded] = useState(initialExpanded);
  const commandText = stripControlCodes(rawCommandText);
  const { preRef, analysis } = useMeasuredApprovalCommand(commandText, expanded);
  return (
    <div
      className="m8-approval-decision m8-thread-command"
      data-command-long={analysis.isLong ? "true" : "false"}
      data-command-expanded={!analysis.isLong || expanded ? "true" : "false"}
    >
      <pre ref={preRef} className={commandPreClass(analysis.isLong, expanded)}>
        <code>{analysis.isLong && !expanded ? analysis.previewText : commandText}</code>
      </pre>
      {analysis.isLong && (
        <CommandExpandRow
          expanded={expanded}
          hiddenLineCount={analysis.hiddenLineCount}
          locale={locale}
          onToggle={() => setExpanded(open => !open)}
        />
      )}
    </div>
  );
}

export function ApprovalDecisionPanel({
  approvalKey,
  commandText: rawCommandText,
  purpose,
  touchesCheckout,
  toolKind,
  headlineId,
  headlineClassName,
  options,
  busy,
  canResolve = true,
  initialExpanded = false,
  initialConfirmOptionId,
  expanded: expandedProp,
  onToggleExpanded,
  locale,
  onSelectOption,
}: {
  approvalKey?: string;
  commandText: string;
  purpose?: string;
  touchesCheckout?: boolean;
  toolKind?: ToolKind;
  headlineId?: string;
  headlineClassName?: string;
  options: readonly ApprovalOptionControlItem[];
  busy: boolean;
  canResolve?: boolean;
  initialExpanded?: boolean;
  initialConfirmOptionId?: string;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  locale?: UiLocale;
  onSelectOption: (optionId: string) => void | Promise<void>;
}) {
  const strings = getStrings(locale);
  const focusPreviewId = useId();
  const commandText = stripControlCodes(rawCommandText);
  const effectiveApprovalKey = approvalKey ?? deriveFallbackApprovalKey(options);
  const preparedOptions = prepareApprovalOptions(options, strings);

  const [localExpanded, setLocalExpanded] = useState(initialExpanded);
  const [pendingConfirm, setPendingConfirm] = useState<PendingAlwaysApprovalConfirm | null>(() => {
    if (!initialConfirmOptionId) return null;
    const match = preparedOptions.find(
      opt => opt.optionId === initialConfirmOptionId && opt.kind === "allow_always",
    );
    return match
      ? {
          approvalKey: effectiveApprovalKey,
          optionId: match.optionId,
          fullLabel: match.fullLabel,
          originalName: match.originalName,
        }
      : null;
  });
  const [focusedShortenedOptionId, setFocusedShortenedOptionId] = useState<string | null>(null);

  useEffect(() => {
    setPendingConfirm(null);
    setFocusedShortenedOptionId(null);
  }, [effectiveApprovalKey]);

  const isControlled = expandedProp !== undefined;
  const expanded = isControlled ? expandedProp : localExpanded;
  const { preRef, analysis } = useMeasuredApprovalCommand(commandText, expanded);
  const isExpanded = !analysis.isLong || expanded;
  const toolLabel = formatToolKindLabel(toolKind, strings);
  const previewText = analysis.isLong && !expanded ? analysis.previewText : commandText;

  const activeConfirm = resolveVisibleAlwaysConfirm(
    pendingConfirm,
    effectiveApprovalKey,
    preparedOptions,
    canResolve,
  );
  const focusedShortenedOption =
    !activeConfirm && focusedShortenedOptionId
      ? preparedOptions.find(
          opt => opt.optionId === focusedShortenedOptionId && opt.isShortened,
        ) ?? null
      : null;

  function handleToggleExpanded() {
    if (onToggleExpanded) {
      onToggleExpanded();
    }
    if (!isControlled) {
      setLocalExpanded(prev => !prev);
    }
  }

  function handleRequestConfirm(confirm: PendingAlwaysApprovalConfirm) {
    setFocusedShortenedOptionId(null);
    setPendingConfirm(confirm);
  }

  function handleConfirmOption(optionId: string) {
    setPendingConfirm(null);
    setFocusedShortenedOptionId(null);
    return onSelectOption(optionId);
  }

  function handleCancelConfirm() {
    setPendingConfirm(null);
  }

  function handleDirectSelect(optionId: string) {
    setPendingConfirm(null);
    setFocusedShortenedOptionId(null);
    return onSelectOption(optionId);
  }

  const inlineButtons = !analysis.isLong && !activeConfirm;

  return (
    <div
      className={`m8-approval-decision ${analysis.isLong ? "is-long" : "is-inline"}`}
      data-command-long={analysis.isLong ? "true" : "false"}
      data-command-expanded={isExpanded ? "true" : "false"}
    >
      <ApprovalContextLines
        commandText={commandText}
        purpose={purpose}
        touchesCheckout={touchesCheckout}
        locale={locale}
      />
      <div className="m8-approval-command-row">
        {toolLabel && (
          <span className="m8-tool-kind-badge" data-tool-kind={toolKind}>
            {toolLabel}
          </span>
        )}
        <div className={headlineClassName}>
          <pre
            ref={preRef}
            id={headlineId}
            className={commandPreClass(analysis.isLong, expanded)}
          >
            <code>{previewText}</code>
          </pre>
        </div>
        {inlineButtons && (
          <ApprovalOptionButtons
            options={options}
            preparedOptions={preparedOptions}
            approvalKey={effectiveApprovalKey}
            busy={busy}
            canResolve={canResolve}
            locale={locale}
            focusedOptionId={focusedShortenedOptionId}
            focusPreviewId={focusPreviewId}
            onRequestConfirm={handleRequestConfirm}
            onConfirmOption={handleConfirmOption}
            onCancelConfirm={handleCancelConfirm}
            onFocusShortenedOption={setFocusedShortenedOptionId}
            onBlurShortenedOption={optionId =>
              setFocusedShortenedOptionId(prev => (prev === optionId ? null : prev))
            }
            onSelectOption={handleDirectSelect}
          />
        )}
      </div>

      {!analysis.isLong && activeConfirm && (
        <ApprovalAlwaysConfirmBox
          confirm={activeConfirm}
          busy={busy}
          canResolve={canResolve}
          locale={locale}
          onConfirm={handleConfirmOption}
          onBack={handleCancelConfirm}
        />
      )}

      {analysis.isLong && (
        <div className="m8-approval-long-footer">
          <CommandExpandRow
            expanded={expanded}
            hiddenLineCount={analysis.hiddenLineCount}
            locale={locale}
            onToggle={handleToggleExpanded}
          />
          <ApprovalOptionButtons
            options={options}
            preparedOptions={preparedOptions}
            approvalKey={effectiveApprovalKey}
            busy={busy}
            canResolve={canResolve}
            locale={locale}
            activeConfirm={activeConfirm}
            focusedOptionId={focusedShortenedOptionId}
            focusPreviewId={focusPreviewId}
            onRequestConfirm={handleRequestConfirm}
            onConfirmOption={handleConfirmOption}
            onCancelConfirm={handleCancelConfirm}
            onFocusShortenedOption={setFocusedShortenedOptionId}
            onBlurShortenedOption={optionId =>
              setFocusedShortenedOptionId(prev => (prev === optionId ? null : prev))
            }
            onSelectOption={handleDirectSelect}
          />
        </div>
      )}

      {focusedShortenedOption && (
        <div
          ref={scrollPreviewIntoView}
          id={focusPreviewId}
          className="m8-approval-option-focus-preview"
          role="tooltip"
          data-option-focus-preview="true"
        >
          {focusedShortenedOption.fullLabel}
        </div>
      )}
    </div>
  );
}

/**
 * Renders a resolved approval's command using the same collapsible 2-line preview as
 * pending approvals so long commands never push the resolution pill off screen or clip
 * long tokens at the panel edge.
 */
export function ApprovalResolvedPanel({
  commandText: rawCommandText,
  toolKind,
  resolutionLabel,
  resolutionTooltip,
  initialExpanded = false,
  expanded: expandedProp,
  onToggleExpanded,
  locale,
}: {
  commandText: string;
  toolKind?: ToolKind;
  resolutionLabel: string;
  resolutionTooltip?: string;
  initialExpanded?: boolean;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  locale?: UiLocale;
}) {
  const strings = getStrings(locale);
  const commandText = stripControlCodes(rawCommandText);
  const [localExpanded, setLocalExpanded] = useState(initialExpanded);
  const isControlled = expandedProp !== undefined;
  const expanded = isControlled ? expandedProp : localExpanded;
  const { preRef, analysis } = useMeasuredApprovalCommand(commandText, expanded);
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
      className={`m8-approval-decision m8-approval-resolved-decision ${
        analysis.isLong ? "is-long" : "is-inline"
      }`}
      data-command-long={analysis.isLong ? "true" : "false"}
      data-command-expanded={isExpanded ? "true" : "false"}
    >
      <div className="m8-approval-command-row">
        {toolLabel && (
          <span className="m8-tool-kind-badge" data-tool-kind={toolKind}>
            {toolLabel}
          </span>
        )}
        <div>
          <pre
            ref={preRef}
            className={commandPreClass(analysis.isLong, expanded)}
          >
            <code>{previewText}</code>
          </pre>
        </div>
      </div>

      <div className="m8-approval-long-footer m8-approval-resolved-footer">
        {analysis.isLong && (
          <CommandExpandRow
            expanded={expanded}
            hiddenLineCount={analysis.hiddenLineCount}
            locale={locale}
            onToggle={handleToggleExpanded}
          />
        )}
        <div className="m8-card-resolved">
          <span className="meta-pill" title={resolutionTooltip}>
            {resolutionLabel}
          </span>
        </div>
      </div>
    </div>
  );
}

/** `false` keeps what was typed; `coordinator_changed` also offers to confirm and send it. */
export type AnswerOutcome = boolean | void | "coordinator_changed";

/**
 * Renders a question proposal inside a bounded scrollable region so long plans never push
 * the reply field and button out of view, and shows a clear overflow fade and scroll cue
 * whenever more text lies below the visible cut edge.
 */
export function ScrollableQuestionText({
  id,
  text,
  className = "",
  locale,
}: {
  id?: string;
  text: string;
  className?: string;
  locale?: UiLocale;
}) {
  const strings = getStrings(locale);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState<QuestionScrollOverflow>(() => {
    const likelyLong = isLikelyLongQuestionText(text);
    return {
      hasOverflow: likelyLong,
      hasMoreAbove: false,
      hasMoreBelow: likelyLong,
    };
  });

  const updateOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const next = measureQuestionScrollOverflow({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    setOverflow(prev =>
      prev.hasOverflow === next.hasOverflow &&
      prev.hasMoreAbove === next.hasMoreAbove &&
      prev.hasMoreBelow === next.hasMoreBelow
        ? prev
        : next,
    );
  }, []);

  useIsomorphicLayoutEffect(() => {
    updateOverflow();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => updateOverflow());
    observer.observe(el);
    if (el.firstElementChild) {
      observer.observe(el.firstElementChild);
    }
    return () => observer.disconnect();
  }, [text, updateOverflow]);

  function handleScrollMore() {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(80, Math.round(el.clientHeight * 0.8));
    if (typeof el.scrollBy === "function") {
      el.scrollBy({ top: step, behavior: "smooth" });
    } else {
      el.scrollTop += step;
    }
    updateOverflow();
  }

  return (
    <div
      className="m8-question-scroll-wrap"
      data-question-scroll="true"
      data-question-overflow={overflow.hasOverflow ? "true" : "false"}
      data-more-above={overflow.hasMoreAbove ? "true" : "false"}
      data-more-below={overflow.hasMoreBelow ? "true" : "false"}
    >
      <div
        ref={scrollRef}
        className="m8-question-scroll-body"
        tabIndex={overflow.hasOverflow ? 0 : undefined}
        onScroll={updateOverflow}
      >
        <div id={id} className={className || undefined}>
          <MarkdownText text={text} showCopy={false} className="md-question" />
        </div>
      </div>
      {overflow.hasMoreBelow && (
        <div className="m8-question-more-bar" data-question-more-cue="true">
          <button
            type="button"
            className="m8-question-more-cue"
            onClick={handleScrollMore}
          >
            <span aria-hidden="true">↓</span> {strings.cards.questionMoreBelow}
          </button>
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
  requestKey,
  taskConfirmation = false,
  shortAnswer,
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
  /** The card that is answered. */
  requestKey: string;
  /** The card asks whether to create another Task: two buttons take the place of the text field. */
  taskConfirmation?: boolean;
  /** Optional one-click recommended short answer, sent verbatim like a typed answer. */
  shortAnswer?: string;
  onSubmitAnswer: (text: string) => AnswerOutcome | Promise<AnswerOutcome>;
}) {
  const strings = getStrings(locale);
  const resolvedPlaceholder = placeholder ?? strings.cards.questionPlaceholder;
  const resolvedSubmitLabel = submitLabel ?? strings.cards.questionSubmit;
  const resolvedSubmittingLabel = submittingLabel ?? strings.cards.questionSubmitting;
  const normalizedShortAnswer = taskConfirmation
    ? null
    : normalizeQuestionShortAnswer(shortAnswer);
  const [questionText, setQuestionText] = useState("");
  const [refused, setRefused] = useState(false);
  const [refusedAnswer, setRefusedAnswer] = useState<string | null>(null);
  const [choice, setChoice] = useState<TaskAnswer | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [activeKind, setActiveKind] = useState<"typed" | "short" | null>(null);
  const inFlightRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const confirmKey = `answer:${requestKey}`;
  const confirm = useCoordinatorConfirm(confirmKey);
  const confirming = confirm?.confirming ?? false;
  const isBusy = busy || localBusy;
  const hasDraft = questionText.length > 0;
  const shortAnswerEnabled = canUseQuestionShortAnswer({
    shortAnswer: normalizedShortAnswer,
    draftText: questionText,
    busy: isBusy,
    confirming,
    canAnswer,
  });
  // A confirmed answer closes the question later than the confirmation itself goes away.
  const confirmed = useRef(false);
  useEffect(() => () => {
    if (confirmed.current) focusAfterConfirm();
  }, []);

  async function send(
    chosen: TaskAnswer | null = choice,
    overrideText?: string,
    kind: "typed" | "short" = "typed",
  ) {
    const trimmed = taskConfirmation
      ? (chosen ?? "")
      : overrideText !== undefined
        ? overrideText.trim()
        : questionText.trim();
    if (!trimmed || inFlightRef.current || isBusy || !canAnswer) return;
    inFlightRef.current = true;
    setLocalBusy(true);
    setActiveKind(kind);
    confirm?.clear();
    try {
      const outcome = await onSubmitAnswer(trimmed);
      const wasRefused = outcome === "coordinator_changed";
      setRefused(wasRefused);
      setRefusedAnswer(wasRefused ? trimmed : null);
      if (outcome !== false && !wasRefused && kind === "typed") {
        setQuestionText("");
      }
    } finally {
      inFlightRef.current = false;
      setLocalBusy(false);
      setActiveKind(null);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!confirming) void send(null, undefined, "typed");
  }

  function handleShortAnswerClick() {
    if (!shortAnswerEnabled || !normalizedShortAnswer) return;
    void send(null, normalizedShortAnswer, "short");
  }

  function choose(answer: TaskAnswer) {
    if (confirming || inFlightRef.current || isBusy) return;
    setChoice(answer);
    void send(answer);
  }

  return (
    <>
    {taskConfirmation ? (
      <div
        className="m8-question-form m8-question-choices"
        data-question-form={formId}
        role="group"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
      >
        {(["confirm", "decline"] as const).map(answer => (
          <button
            key={answer}
            type="button"
            className={`btn btn-sm ${answer === (refused ? choice : "confirm") ? "btn-primary" : ""}`}
            data-task-answer={answer}
            // A refused choice stays marked: it is what "Confirm and send" sends.
            aria-pressed={refused ? choice === answer : undefined}
            disabled={isBusy || confirming || !canAnswer}
            title={!canAnswer ? disabledReason : undefined}
            onClick={() => choose(answer)}
          >
            {isBusy && choice === answer
              ? resolvedSubmittingLabel
              : answer === "confirm" ? strings.cards.taskConfirm : strings.cards.taskDecline}
          </button>
        ))}
      </div>
    ) : (
      <form className="m8-question-form" data-question-form={formId} onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          className="input"
          value={questionText}
          disabled={isBusy || !canAnswer}
          placeholder={resolvedPlaceholder}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          title={!canAnswer ? disabledReason : undefined}
          onChange={event => {
            setQuestionText(event.target.value);
            if (refusedAnswer && event.target.value.trim()) {
              setRefusedAnswer(null);
            }
          }}
        />
        {normalizedShortAnswer && (
          <button
            type="button"
            className={`btn btn-sm m8-question-short-answer-btn ${!hasDraft ? "btn-primary" : "btn-subtle"}`}
            data-action="short-answer"
            data-short-answer={normalizedShortAnswer}
            disabled={!shortAnswerEnabled}
            title={!canAnswer ? disabledReason : undefined}
            onClick={handleShortAnswerClick}
          >
            {isBusy && activeKind === "short" ? resolvedSubmittingLabel : normalizedShortAnswer}
          </button>
        )}
        <button
          type="submit"
          className={`btn btn-sm ${normalizedShortAnswer && !hasDraft ? "btn-subtle" : "btn-primary"}`}
          disabled={isBusy || confirming || !canAnswer || !questionText.trim()}
          title={!canAnswer ? disabledReason : undefined}
        >
          {isBusy && activeKind !== "short" ? resolvedSubmittingLabel : resolvedSubmitLabel}
        </button>
      </form>
    )}
    {refused && (
      <ConfirmChangedCoordinator
        requestKey={confirmKey}
        repeat={() =>
          send(
            choice,
            !questionText.trim() && refusedAnswer ? refusedAnswer : undefined,
            !questionText.trim() && refusedAnswer === normalizedShortAnswer ? "short" : "typed",
          )
        }
        onConfirmClick={() => { confirmed.current = true; }}
        focusFallbacks={[`[data-question-form="${formId}"] :is(input, button)`]}
        locale={locale}
      />
    )}
    </>
  );
}
