import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { BoardScene } from "@ygg/protocol";
import {
  buildMoveSlotOptions,
  moveDialogFocus,
  type BoardSlot,
  type MovePlaceOption,
} from "../state/board.js";

type MoveFeatureDialogProps = {
  scene: BoardScene;
  featureId: string;
  busy: boolean;
  onConfirmMove: (slot: BoardSlot) => Promise<void>;
  onClose: () => void;
};

function slotKey(slot: BoardSlot): string {
  return `${slot.branchId}:${slot.place}`;
}

function optionKindLabel(option: MovePlaceOption): string {
  switch (option.kind) {
    case "current":
      return "Current";
    case "occupied":
      return "Swap";
    case "gap":
      return "Gap";
    case "next":
      return "Next";
  }
}

export function MoveFeatureDialog({
  scene,
  featureId,
  busy,
  onConfirmMove,
  onClose,
}: MoveFeatureDialogProps) {
  const grid = useMemo(() => buildMoveSlotOptions(scene, featureId), [scene, featureId]);
  const [focusedSlot, setFocusedSlot] = useState<BoardSlot | null>(() => {
    const firstEnabled = grid.options.find(option => !option.disabled);
    return firstEnabled?.slot ?? grid.options[0]?.slot ?? null;
  });
  const cellRefs = useRef(new Map<string, HTMLButtonElement | null>());

  useEffect(() => {
    if (!focusedSlot) return;
    cellRefs.current.get(slotKey(focusedSlot))?.focus();
  }, [focusedSlot]);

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

  function handleCellKeyDown(slot: BoardSlot, event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (
      event.key !== "ArrowUp" &&
      event.key !== "ArrowDown" &&
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight"
    ) {
      return;
    }
    event.preventDefault();
    const next = moveDialogFocus(grid, slot, event.key);
    setFocusedSlot(next);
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
              Choose an empty gap or next place to move this feature, or pick another feature to
              swap positions. Use arrow keys and Enter, or Esc to cancel.
            </p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close move dialog">
            ×
          </button>
        </div>

        <div className="modal-body">
          <div
            className="board-move-columns"
            style={{ "--move-branch-cols": String(Math.max(1, grid.columns.length)) } as CSSProperties}
            role="grid"
            aria-label="Branch places"
          >
            {grid.columns.map(column => (
              <section
                key={column.branchId}
                className="board-move-column"
                aria-label={`${column.branchName} places`}
              >
                <div className="board-move-branch-name">{column.branchName}</div>
                <div className="board-move-column-list" role="rowgroup">
                  {column.options.map(option => {
                    const key = slotKey(option.slot);
                    const isFocused = focusedSlot !== null && slotKey(focusedSlot) === key;
                    return (
                      <button
                        key={key}
                        ref={el => {
                          if (el) cellRefs.current.set(key, el);
                          else cellRefs.current.delete(key);
                        }}
                        type="button"
                        className={`board-move-cell is-${option.kind}`}
                        disabled={option.disabled || busy}
                        tabIndex={isFocused ? 0 : -1}
                        onKeyDown={event => handleCellKeyDown(option.slot, event)}
                        onClick={() => void onConfirmMove(option.slot)}
                      >
                        <span className="board-move-cell-kind">{optionKindLabel(option)}</span>
                        <span className="board-move-cell-label">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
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
