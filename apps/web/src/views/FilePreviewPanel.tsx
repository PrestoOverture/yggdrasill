import type { StubFileEntry } from "../api/m8-stub.js";
import { STRINGS } from "../i18n/strings.js";

type FilePreviewPanelProps = {
  filePath: string;
  fileEntry?: StubFileEntry;
  onBoardMode: boolean;
  onClose: () => void;
};

export function FilePreviewPanel({
  filePath,
  fileEntry,
  onBoardMode,
  onClose,
}: FilePreviewPanelProps) {
  return (
    <section className="m8-right-content" aria-label={`${STRINGS.files.panelTitle}: ${filePath}`}>
      <header className="m8-task-panel-header">
        <div className="m8-task-panel-nav">
          {onBoardMode ? (
            <button type="button" className="board-back-link" onClick={onClose}>
              {STRINGS.task.backToBoardInspector}
            </button>
          ) : (
            <span className="m8-card-kind-label">{STRINGS.files.panelTitle}</span>
          )}
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label={STRINGS.shell.closeRightPanel}
          >
            ×
          </button>
        </div>
        <div className="m8-task-panel-title-row">
          <code className="m8-file-preview-path">{filePath}</code>
        </div>
      </header>

      <div className="m8-task-panel-body">
        <div className="m8-checks-unavailable-card">
          <p>{STRINGS.files.placeholderNotice}</p>
          {fileEntry && (
            <div className="m8-kv-list">
              <div className="m8-kv-row">
                <span>Note</span>
                <span>{fileEntry.note}</span>
              </div>
              {fileEntry.featureId && (
                <div className="m8-kv-row">
                  <span>Board feature</span>
                  <code>{fileEntry.featureId}</code>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
