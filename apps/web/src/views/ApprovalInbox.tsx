import { useEffect, useRef, useState } from "react";
import type { ApprovalItem } from "../state/viewModels.js";

type ApprovalInboxProps = {
  items: readonly ApprovalItem[];
  onResolve: (sessionId: string, requestId: string, optionId: string | null) => Promise<void>;
  onClose: () => void;
};

export function ApprovalInbox({ items, onResolve, onClose }: ApprovalInboxProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (panelRef.current && target && !panelRef.current.contains(target)) {
        const toggleButton = (target as Element).closest?.(".btn-inbox");
        if (!toggleButton) onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [onClose]);

  async function handleSelect(item: ApprovalItem, optionId: string | null) {
    const key = `${item.sessionId}:${item.requestId}`;
    setBusyKey(key);
    setError(null);
    try {
      await onResolve(item.sessionId, item.requestId, optionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send approval");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div
      ref={panelRef}
      className="inbox-popover"
      role="dialog"
      aria-label="Approvals inbox"
    >
      <div className="inbox-header">
        <strong>Pending approvals ({items.length})</strong>
        <button type="button" className="btn-icon" onClick={onClose} aria-label="Close approvals inbox">
          ×
        </button>
      </div>

      {error && <div className="inline-error">{error}</div>}

      {items.length === 0 ? (
        <p className="inbox-empty">No pending approval requests across sessions.</p>
      ) : (
        <ul className="inbox-list">
          {items.map(item => {
            const key = `${item.sessionId}:${item.requestId}`;
            const isBusy = busyKey === key;
            return (
              <li key={key} className="inbox-item">
                <div className="inbox-meta">
                  <span className="inbox-session">{item.sessionTitle}</span>
                  <span className="meta-pill">{item.agentName}</span>
                </div>
                <div className="inbox-title">{item.title}</div>
                <div className="approval-actions">
                  {item.options.map(option => (
                    <button
                      key={option.optionId}
                      type="button"
                      disabled={isBusy}
                      className={`btn btn-sm approval-btn approval-${option.kind}`}
                      onClick={() => handleSelect(item, option.optionId)}
                    >
                      {option.name}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
