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
import { STRINGS } from "../i18n/strings.js";
import { useUiLocale } from "./LanguageSwitcher.js";
import { useDialogFocus } from "./useDialogFocus.js";

type MoveFeatureDialogProps = {
  scene: BoardScene;
  featureId: string;
  /** The one-column Tree shows full names, the map its short ones; the dialog says the same. */
  fullNames?: boolean;
  busy: boolean;
  onConfirmMove: (slot: BoardSlot) => Promise<void>;
  onClose: () => void;
  onRestoreFallback?: () => void;
};

function slotKey(slot: BoardSlot): string {
  return `${slot.branchId}:${slot.place}`;
}

/** Free places have only their label, so nothing is said twice. */
function optionKindLabel(option: MovePlaceOption): string | null {
  switch (option.kind) {
    case "current":
      return STRINGS.board.moveDialog.current;
    case "occupied":
      return STRINGS.board.moveDialog.swap;
    case "gap":
    case "next":
      return null;
  }
}

export function MoveFeatureDialog({
  scene,
  featureId,
  fullNames = false,
  busy,
  onConfirmMove,
  onClose,
  onRestoreFallback,
}: MoveFeatureDialogProps) {
  const uiLocale = useUiLocale();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialogRef, { onRestoreFallback });
  const grid = useMemo(
    () => buildMoveSlotOptions(scene, featureId, fullNames),
    [scene, featureId, fullNames, uiLocale],
  );
  const [focusedSlot, setFocusedSlot] = useState<BoardSlot | null>(() => {
    const firstEnabled = grid.options.find(option => !option.disabled);
    return firstEnabled?.slot ?? grid.options[0]?.slot ?? null;
  });
  const cellRefs = useRef(new Map<string, HTMLButtonElement | null>());

  useEffect(() => {
    // It opens while its own intent is still busy, and a disabled button can't take the focus.
    if (!focusedSlot || busy) return;
    cellRefs.current.get(slotKey(focusedSlot))?.focus();
  }, [focusedSlot, busy]);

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
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal board-move-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-feature-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div>
            <h2 id="move-feature-title">{STRINGS.board.moveDialog.title(grid.featureTitle)}</h2>
            <p className="modal-subtitle">{STRINGS.board.moveDialog.hint}</p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label={STRINGS.board.moveDialog.close}>
            ×
          </button>
        </div>

        <div className="modal-body">
          <div
            className="board-move-columns"
            style={{ "--move-branch-cols": String(Math.max(1, grid.columns.length)) } as CSSProperties}
            role="grid"
            aria-label={STRINGS.board.moveDialog.places}
          >
            {grid.columns.map(column => (
              <section
                key={column.branchId}
                className="board-move-column"
                aria-label={column.branchName}
              >
                <div className="board-move-branch-name">{column.branchName}</div>
                <div className="board-move-column-list" role="rowgroup">
                  {column.options.map(option => {
                    const key = slotKey(option.slot);
                    const kindLabel = optionKindLabel(option);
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
                        aria-label={
                          option.kind === "occupied"
                            ? STRINGS.board.moveDialog.swapWith(option.label)
                            : undefined
                        }
                        disabled={option.disabled || busy}
                        tabIndex={isFocused ? 0 : -1}
                        onKeyDown={event => handleCellKeyDown(option.slot, event)}
                        onClick={() => void onConfirmMove(option.slot)}
                      >
                        {kindLabel && <span className="board-move-cell-kind">{kindLabel}</span>}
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
            {STRINGS.board.moveDialog.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
