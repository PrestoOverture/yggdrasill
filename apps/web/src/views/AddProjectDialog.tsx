import { useEffect, useState, type FormEvent } from "react";

type AddProjectDialogProps = {
  onAdd: (path: string) => Promise<void>;
  onClose: () => void;
};

export function AddProjectDialog({ onAdd, onClose }: AddProjectDialogProps) {
  const [path, setPath] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = path.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onAdd(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add project");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-project-title">
        <div className="modal-header">
          <div>
            <h2 id="add-project-title">Add project</h2>
            <p className="modal-subtitle">Enter the absolute path to an existing Git repository root.</p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close dialog">
            ×
          </button>
        </div>

        <form className="modal-body" onSubmit={event => void handleSubmit(event)}>
          <div className="field">
            <label htmlFor="project-path-input">Repository path</label>
            <input
              id="project-path-input"
              type="text"
              className="input"
              value={path}
              onChange={event => setPath(event.target.value)}
              placeholder="/path/to/your/repo"
              autoFocus
            />
          </div>

          {error && <div className="inline-error" role="alert">{error}</div>}

          <div className="modal-footer">
            <button type="button" className="btn btn-subtle" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!path.trim() || submitting}>
              {submitting ? "Adding…" : "Add project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
