import { useState } from "react";
import type { BoardM8Ready, MergeFallback, PendingMerge, WorkItem } from "@ygg/protocol";
import { getStrings, STRINGS, type StringsCatalog, type UiLocale } from "../i18n/strings.js";
import {
  isCheckedAgain,
  resolveMergeFallbackNotice,
  waitingMergeText,
  type MergeFallbackItemContext,
} from "../state/pending-merge.js";

export type TakeBackMergeFn = (taskId: string) => Promise<void>;

/**
 * Takes a remembered Merge click back. It replaces the Merge button, so it must be a
 * different element: the double-click guard then holds the second click of a double click.
 */
export function TakeBackButton({
  taskId,
  onTakeBack,
  disabled = false,
  strings = STRINGS,
}: {
  taskId: string;
  onTakeBack?: TakeBackMergeFn;
  disabled?: boolean;
  strings?: StringsCatalog;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        key="take-back"
        type="button"
        className="m8-take-back"
        data-take-back={taskId}
        title={strings.mergeWait.takeBackTitle}
        disabled={disabled || busy || !onTakeBack}
        onClick={event => {
          event.stopPropagation();
          setBusy(true);
          setError(null);
          onTakeBack!(taskId)
            .catch(err => setError(err instanceof Error ? err.message : strings.mergeWait.takeBackFailed))
            .finally(() => setBusy(false));
        }}
      >
        {strings.mergeWait.takeBack}
      </button>
      {error && <span className="m8-take-back-error" role="alert">{error}</span>}
    </>
  );
}

/** "Merges when checks pass · Take back" */
export function WaitingMergeLine({
  taskId,
  pendingMerge,
  onTakeBack,
  disabled,
  locale,
}: {
  taskId: string;
  pendingMerge: PendingMerge;
  onTakeBack?: TakeBackMergeFn;
  disabled?: boolean;
  locale?: UiLocale;
}) {
  const strings = getStrings(locale);
  return (
    <div className="m8-merge-wait" data-merge-waiting={taskId}>
      <span role="status">{waitingMergeText(pendingMerge, strings)}</span>
      <TakeBackButton taskId={taskId} onTakeBack={onTakeBack} disabled={disabled} strings={strings} />
    </div>
  );
}

/** "Checks run again, then you can merge", in the place of Merge after the click was taken back. */
export function CheckedAgainLine({ item, locale }: { item: WorkItem | undefined; locale?: UiLocale }) {
  return isCheckedAgain(item) ? (
    <div className="m8-merge-wait" data-checked-again={item!.id}>
      <span role="status">{getStrings(locale).mergeWait.checkedAgain}</span>
    </div>
  ) : null;
}

export function MergeFallbackLine({
  fallback,
  item,
  inConflictRepair = false,
  locale,
}: {
  fallback?: MergeFallback;
  item?: MergeFallbackItemContext | null;
  inConflictRepair?: boolean;
  locale?: UiLocale;
}) {
  const notice = resolveMergeFallbackNotice(fallback, {
    item,
    inConflictRepair,
    strings: getStrings(locale),
  });
  return notice ? (
    <p
      className="m8-merge-fallback"
      role="status"
      data-merge-fallback={notice.code}
      data-merge-fallback-kind={notice.kind}
    >
      {notice.text}
    </p>
  ) : null;
}

/** The Board rail's Tasks that merge by themselves. They are neither Ready nor waiting for the person. */
export function WaitingMergeSection({
  items,
  onOpenTask,
  onTakeBack,
  disabled,
  locale,
}: {
  items: readonly WorkItem[];
  onOpenTask: (taskId: string) => void;
  onTakeBack?: TakeBackMergeFn;
  disabled?: boolean;
  locale?: UiLocale;
}) {
  if (items.length === 0) return null;
  const strings = getStrings(locale);
  return (
    <section className="board-rail-section" data-board-section="waiting-merge">
      <h3 className="board-rail-section-title">{strings.mergeWait.sectionTitle}</h3>
      <ul className="board-m8-coming-up-list">
        {items.map(item => (
          <li key={item.id} className="board-m8-coming-up-item">
            <button type="button" className="board-m8-task-link" title={item.title} onClick={() => onOpenTask(item.id)}>
              <span className="board-m8-task-number">{strings.boardEvidence.taskRef(item.number)}</span>
              <span className="board-m8-task-title">{item.title}</span>
            </button>
            <WaitingMergeLine
              taskId={item.id}
              pendingMerge={item.pendingMerge!}
              onTakeBack={onTakeBack}
              disabled={disabled}
              locale={locale}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Tasks among these Board references whose Merge click waits, by number. */
export function waitingMergeItems(
  workItems: ReadonlyMap<string, WorkItem> | undefined,
  include: (item: WorkItem) => boolean = () => true,
): WorkItem[] {
  return [...(workItems?.values() ?? [])]
    .filter(item => item.pendingMerge && include(item))
    .sort((a, b) => a.number - b.number);
}

export function splitWaitingReady<T extends Pick<BoardM8Ready, "workItemId">>(
  entries: readonly T[],
  workItems: ReadonlyMap<string, WorkItem> | undefined,
): T[] {
  return entries.filter(entry => !workItems?.get(entry.workItemId)?.pendingMerge);
}
