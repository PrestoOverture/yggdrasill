import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { BoardScene } from "@ygg/protocol";
import { buildMoveSlotOptions, type BoardSlot } from "../state/board.js";

type MoveFeatureDialogProps = {
  scene: BoardScene;
  featureId: string;
  busy: boolean;
  onConfirmMove: (slot: BoardSlot) => Promise<void>;
  onClose: () => void;
};

export function MoveFeatureDialog({
  scene,
  featureId,
  busy,
  onConfirmMove,
  onClose,
}: MoveFeatureDialogProps) {
  const grid = useMemo(() => buildMoveSlotOptions(scene, featureId), [scene, featureId]);
  const [focusedIndex, setFocusedIndex] = useState(() => {
    const firstEnabled = grid.options.findIndex(option => !option.disabled);
    return firstEnabled >= 0 ? firstEnabled : 0;
  });
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const target = cellRefs.current[focusedIndex];
    target?.focus();
  }, [focusedIndex]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  function handleCellKeyDown(index: number, event: ReactKeyboardEvent<HTMLButtonElement>) {
    const cols = grid.cols;
    const total = grid.options.length;
    let nextIndex: number | null = null;

    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % total;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + total) % total;
    } else if (event.key === "ArrowDown") {
      nextIndex = index + cols < total ? index + cols : index % cols;
    } else if (event.key === "ArrowUp") {
      nextIndex = (index - cols + total) % total;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      if (nextIndex >= 0 && nextIndex < total) {
        setFocusedIndex(nextIndex);
      }
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal board-move-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-feature-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="move-feature-title">Move &ldquo;{grid.featureTitle}&rdquo;</h2>
            <p className="modal-subtitle">
              Choose an empty space to place this card, or pick another card to swap positions. Use
              arrow keys and Enter, or Esc to cancel.
            </p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close move dialog">
            ×
          </button>
        </div>

        <div className="modal-body">
          <div
            className="board-move-grid"
            style={{ "--move-cols": String(grid.cols) } as CSSProperties}
            role="grid"
            aria-label="Destination map slots"
          >
            {grid.options.map((option, index) => (
              <button
                key={`${option.gridRow}-${option.gridCol}`}
                ref={el => {
                  cellRefs.current[index] = el;
                }}
                type="button"
                className={`board-move-cell is-${option.kind}`}
                style={{
                  gridRow: option.gridRow,
                  gridColumn: option.gridCol,
                }}
                disabled={option.disabled || busy}
                tabIndex={index === focusedIndex ? 0 : -1}
                onKeyDown={event => handleCellKeyDown(index, event)}
                onClick={() => void onConfirmMove(option.slot)}
              >
                <span className="board-move-cell-kind">
                  {option.kind === "current"
                    ? "Current"
                    : option.kind === "occupied"
                      ? "Swap"
                      : option.kind === "free"
                        ? "Open"
                        : "Blocked"}
                </span>
                <span className="board-move-cell-label">{option.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
