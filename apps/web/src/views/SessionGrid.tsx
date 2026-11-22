import type { CSSProperties } from "react";
import type { ColumnCount } from "../state/preferences.js";
import type { SessionViewModel } from "../state/viewModels.js";
import { SessionPane } from "./SessionPane.js";

type SessionGridProps = {
  sessions: readonly SessionViewModel[];
  columns: ColumnCount;
  hasProject: boolean;
  focusedSessionId?: string | null;
  promptPrefill?: { sessionId: string; text: string; nonce: number } | null;
  onFocusSession?: (sessionId: string) => void;
  onOpenAddProject: () => void;
  onOpenNewSession: () => void;
  onPrompt: (sessionId: string, text: string) => Promise<void>;
  onSetMode: (sessionId: string, modeId: string) => Promise<void>;
  onCancel: (sessionId: string) => Promise<void>;
  onResume: (sessionId: string) => Promise<void>;
  onClose: (sessionId: string) => Promise<void>;
  onResolveApproval: (sessionId: string, requestId: string, optionId: string | null) => Promise<void>;
};

export function SessionGrid({
  sessions,
  columns,
  hasProject,
  focusedSessionId = null,
  promptPrefill = null,
  onFocusSession,
  onOpenAddProject,
  onOpenNewSession,
  onPrompt,
  onSetMode,
  onCancel,
  onResume,
  onClose,
  onResolveApproval,
}: SessionGridProps) {
  if (!hasProject) {
    return (
      <div className="empty-workspace">
        <h2>No project selected</h2>
        <p>Add a local Git repository to start running agent sessions side by side.</p>
        <button type="button" className="btn btn-primary" onClick={onOpenAddProject}>
          + Add project
        </button>
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="empty-workspace">
        <h2>No sessions in this project</h2>
        <p>Start one or more agent sessions to work side by side in chat mode.</p>
        <button type="button" className="btn btn-primary" onClick={onOpenNewSession}>
          + New session
        </button>
      </div>
    );
  }

  const style = { "--grid-cols": String(columns) } as CSSProperties;

  return (
    <div className="session-grid" style={style}>
      {sessions.map(vm => (
        <SessionPane
          key={vm.session.id}
          vm={vm}
          isFocused={focusedSessionId === vm.session.id}
          prefill={
            promptPrefill && promptPrefill.sessionId === vm.session.id
              ? { text: promptPrefill.text, nonce: promptPrefill.nonce }
              : null
          }
          onFocus={onFocusSession}
          onPrompt={onPrompt}
          onSetMode={onSetMode}
          onCancel={onCancel}
          onResume={onResume}
          onClose={onClose}
          onResolveApproval={onResolveApproval}
        />
      ))}
    </div>
  );
}
