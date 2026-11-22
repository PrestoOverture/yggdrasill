import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { getSessionModeControl, type PlanEntry, type SessionViewModel, type TimelineItem } from "../state/viewModels.js";

type SessionPaneProps = {
  vm: SessionViewModel;
  isFocused?: boolean;
  prefill?: { text: string; nonce: number } | null;
  onFocus?: (sessionId: string) => void;
  onPrompt: (sessionId: string, text: string) => Promise<void>;
  onSetMode: (sessionId: string, modeId: string) => Promise<void>;
  onCancel: (sessionId: string) => Promise<void>;
  onResume: (sessionId: string) => Promise<void>;
  onClose: (sessionId: string) => Promise<void>;
  onResolveApproval: (sessionId: string, requestId: string, optionId: string | null) => Promise<void>;
};

function planIcon(status: PlanEntry["status"]): string {
  switch (status) {
    case "completed": return "✓";
    case "in_progress": return "◐";
    case "pending": return "○";
  }
}

function PlanPanel({ entries }: { entries: readonly PlanEntry[] }) {
  const completed = entries.filter(entry => entry.status === "completed").length;
  return (
    <details className="plan-panel" open>
      <summary className="plan-summary">
        <span>Plan</span>
        <span className="plan-progress">{completed}/{entries.length}</span>
      </summary>
      <ul className="plan-list">
        {entries.map((entry, idx) => (
          <li key={`${idx}-${entry.content}`} className="plan-item" data-plan-status={entry.status}>
            <span className="plan-icon" aria-hidden="true">{planIcon(entry.status)}</span>
            <span className="plan-content">{entry.content}</span>
            {entry.priority && (
              <span className={`priority-tag priority-${entry.priority}`}>{entry.priority}</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function TimelineEntry({
  item,
  busyApprovalId,
  onResolve,
}: {
  item: TimelineItem;
  busyApprovalId: string | null;
  onResolve: (requestId: string, optionId: string | null) => void;
}) {
  switch (item.kind) {
    case "subagent":
      return (
        <details className="thought-block">
          <summary className="thought-summary">
            {item.title || "Subagent"} {item.status && <span className="meta-pill">{item.status}</span>}
          </summary>
          <div className="subagent-stream">
            {item.description && <div className="thought-text">{item.description}</div>}
            {item.items.map(child => (
              <TimelineEntry key={child.key} item={child} busyApprovalId={busyApprovalId} onResolve={onResolve} />
            ))}
          </div>
        </details>
      );

    case "plan":
      return <PlanPanel entries={item.entries} />;

    case "user_message":
      return (
        <div className="msg msg-user">
          <div className="msg-label">You</div>
          <div className="msg-text">{item.text}</div>
        </div>
      );

    case "agent_message":
      return (
        <div className={`msg msg-agent ${item.final ? "" : "is-streaming"}`}>
          <div className="msg-text">
            {item.text}
            {!item.final && <span className="stream-caret" aria-label="Streaming" />}
          </div>
        </div>
      );

    case "agent_thought":
      return (
        <details className="thought-block">
          <summary className="thought-summary">Thought</summary>
          <div className="thought-text">{item.text}</div>
        </details>
      );

    case "tool_call":
      return (
        <div className="tool-card" data-tool-status={item.status}>
          <div className="tool-header">
            <span className="tool-title">{item.title || item.toolCallId}</span>
            <div className="tool-badges">
              {item.toolKind && <span className="meta-pill">{item.toolKind}</span>}
              <span className="tool-status" data-tool-status={item.status}>
                {item.status.replace("_", " ")}
              </span>
            </div>
          </div>
          {item.locations && item.locations.length > 0 && (
            <div className="tool-locations">
              {item.locations.map((loc, idx) => (
                <code key={`${loc}-${idx}`} className="loc-chip">{loc}</code>
              ))}
            </div>
          )}
          {item.output !== undefined && item.output !== "" && (
            <details className="tool-output">
              <summary>Output</summary>
              <pre>{item.output}</pre>
            </details>
          )}
        </div>
      );

    case "approval":
      if (item.resolved) {
        return (
          <div className="approval-resolved">
            <span className="approval-resolved-title">{item.title}</span>
            <span className="meta-pill">{item.resolvedOptionName ?? "Resolved"}</span>
          </div>
        );
      }
      return (
        <div className="approval-card" role="region" aria-label="Approval request">
          <div className="approval-heading">Approval required</div>
          <div className="approval-title">{item.title}</div>
          <div className="approval-actions">
            {item.options.map(option => (
              <button
                key={option.optionId}
                type="button"
                disabled={busyApprovalId === item.requestId}
                className={`btn btn-sm approval-btn approval-${option.kind}`}
                onClick={() => onResolve(item.requestId, option.optionId)}
              >
                {option.name}
              </button>
            ))}
          </div>
        </div>
      );

    case "turn_end": {
      const hasUsage = item.usage && (item.usage.inputTokens !== undefined || item.usage.outputTokens !== undefined);
      if (item.stopReason === "end_turn" && !hasUsage) return null;
      return (
        <div className="turn-end">
          <span>Turn ended: {item.stopReason.replace("_", " ")}</span>
          {hasUsage && (
            <span className="turn-usage">
              {item.usage?.inputTokens !== undefined ? `in ${item.usage.inputTokens}` : ""}
              {item.usage?.inputTokens !== undefined && item.usage?.outputTokens !== undefined ? " · " : ""}
              {item.usage?.outputTokens !== undefined ? `out ${item.usage.outputTokens}` : ""}
            </span>
          )}
        </div>
      );
    }

    case "status_notice":
      return (
        <div className="status-notice" data-status={item.status}>
          <strong>{item.status.replace("_", " ")}:</strong> {item.detail}
        </div>
      );

    case "error":
      return (
        <div className="event-error" role="alert">
          {item.message}
        </div>
      );
  }
}

export function SessionPane({
  vm,
  isFocused = false,
  prefill = null,
  onFocus,
  onPrompt,
  onSetMode,
  onCancel,
  onResume,
  onClose,
  onResolveApproval,
}: SessionPaneProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [busyAction, setBusyAction] = useState<"cancel" | "resume" | "close" | "mode" | null>(null);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<HTMLDivElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const lastPrefillNonceRef = useRef<number | null>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    if (!prefill || prefill.nonce === lastPrefillNonceRef.current) return;
    lastPrefillNonceRef.current = prefill.nonce;
    setDraft(prefill.text);
    const input = promptInputRef.current;
    if (input) {
      input.focus();
      const end = prefill.text.length;
      input.setSelectionRange(end, end);
    }
  }, [prefill]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [vm.items]);

  function handleStreamScroll() {
    const el = streamRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }

  async function submitPrompt() {
    const text = draft.trim();
    if (!text || sending || !vm.canPrompt || busyAction === "mode") return;
    setSending(true);
    setError(null);
    try {
      await onPrompt(vm.session.id, text);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send prompt");
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitPrompt();
    }
  }

  async function runAction(kind: NonNullable<typeof busyAction>, fn: () => Promise<void>) {
    setBusyAction(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : kind === "mode" ? "Failed to change mode" : `Failed to ${kind} session`);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproval(requestId: string, optionId: string | null) {
    setBusyApprovalId(requestId);
    setError(null);
    try {
      await onResolveApproval(vm.session.id, requestId, optionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to resolve approval");
    } finally {
      setBusyApprovalId(null);
    }
  }

  const mode = getSessionModeControl(vm.session);

  const placeholder = vm.status === "closed"
    ? "Session is closed"
    : vm.status === "interrupted"
      ? "Session interrupted — resume to continue"
      : vm.status === "running"
        ? "Agent is running…"
        : vm.status === "awaiting_approval"
          ? "Waiting for approval…"
          : vm.status === "starting"
            ? "Starting session…"
            : "Message agent… (Enter to send, Shift+Enter for newline)";

  return (
    <section
      className={`pane ${isFocused ? "is-focused" : ""}`}
      aria-label={vm.title}
      onMouseDown={() => onFocus?.(vm.session.id)}
      onFocusCapture={() => onFocus?.(vm.session.id)}
    >
      <header className="pane-header">
        <div className="pane-title-group">
          <h2 className="pane-title" title={vm.title}>{vm.title}</h2>
          <div className="pane-subtitle">
            <span className="agent-name">{vm.agentName}</span>
            {vm.profileName && vm.profileName !== vm.agentName && (
              <span className="profile-name" title={vm.profileName}>· {vm.profileName}</span>
            )}
          </div>
        </div>

        <div className="pane-controls">
          <select
            className="input pane-mode"
            aria-label="Permission mode"
            title={mode.currentLabel}
            value={mode.currentId}
            disabled={mode.disabled || busyAction !== null}
            onChange={event => {
              const modeId = event.target.value;
              void runAction("mode", () => onSetMode(vm.session.id, modeId));
            }}
          >
            {!mode.options.some(option => option.id === mode.currentId) && (
              <option value={mode.currentId} disabled>{mode.currentLabel}</option>
            )}
            {mode.options.map(option => (
              <option key={option.id} value={option.id} title={option.description}>{option.name}</option>
            ))}
          </select>
          <span
            className="status-badge"
            data-status={vm.status}
            data-tone={vm.statusBadge.tone}
            title={vm.statusDetail}
          >
            <span className="status-dot" aria-hidden="true" />
            {vm.statusBadge.label}
          </span>

          {vm.canCancel && (
            <button
              type="button"
              className="btn btn-sm btn-danger-subtle"
              disabled={busyAction !== null}
              onClick={() => runAction("cancel", () => onCancel(vm.session.id))}
            >
              {busyAction === "cancel" ? "Cancelling…" : "Cancel"}
            </button>
          )}

          {vm.canResume && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busyAction !== null}
              onClick={() => runAction("resume", () => onResume(vm.session.id))}
            >
              {busyAction === "resume" ? "Resuming…" : "Resume"}
            </button>
          )}

          {vm.canClose && (
            <button
              type="button"
              className="btn-icon"
              disabled={busyAction !== null}
              onClick={() => runAction("close", () => onClose(vm.session.id))}
              title="Close session"
              aria-label={`Close ${vm.title}`}
            >
              ×
            </button>
          )}
        </div>
      </header>

      {vm.plan.length > 0 && <PlanPanel entries={vm.plan} />}

      <div ref={streamRef} className="pane-stream" onScroll={handleStreamScroll}>
        {vm.items.length === 0 ? (
          <div className="pane-empty">No events yet. Send a prompt to begin.</div>
        ) : (
          vm.items.map(item => (
            <TimelineEntry
              key={item.key}
              item={item}
              busyApprovalId={busyApprovalId}
              onResolve={handleApproval}
            />
          ))
        )}
      </div>

      {error && (
        <div className="inline-error pane-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-icon" onClick={() => setError(null)} aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}

      <footer className="pane-footer">
        {vm.status === "interrupted" ? (
          <div className="interrupted-bar">
            <span>Session was interrupted.</span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busyAction !== null}
              onClick={() => runAction("resume", () => onResume(vm.session.id))}
            >
              {busyAction === "resume" ? "Resuming…" : "Resume session"}
            </button>
          </div>
        ) : (
          <div className="prompt-box">
            <textarea
              ref={promptInputRef}
              className="prompt-input"
              rows={2}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              disabled={vm.status === "closed"}
              aria-label={`Prompt for ${vm.title}`}
            />
            <div className="prompt-actions">
              {vm.canCancel ? (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-subtle"
                  disabled={busyAction !== null}
                  onClick={() => runAction("cancel", () => onCancel(vm.session.id))}
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!vm.canPrompt || sending || busyAction === "mode" || !draft.trim()}
                  onClick={() => void submitPrompt()}
                >
                  {sending ? "Sending…" : "Send"}
                </button>
              )}
            </div>
          </div>
        )}
      </footer>
    </section>
  );
}
