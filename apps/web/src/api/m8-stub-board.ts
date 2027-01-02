/**
 * Demo states for what the Board says about itself (board-truth-ui). Add them to
 * `?demo=m8&view=board`:
 *
 *   sync=pending | blocked | diverged | moved   unpublished edits; a refused commit; two versions;
 *                                               two versions that change while the choices are open
 *   sync=local | local-blocked                  local-only Board (no Board file on branch): no badge,
 *                                               share from Board menu (or refused on local changes)
 *   commit=fallback | signing | both | legacy | refuse-queued | refuse-private | refuse-changed
 *                                               Merge tab commit preview and edit refusal states
 *   checks=missing | report | runner            checks not set up; no test report; the run timed out
 *   checks=unlocated                            a failed result whose name is in two test files
 *   coordinator=none | offline                  no coordinator; a request that fails to send
 *
 * These also work without `view=board` (coordinator-start-failure):
 *
 *   coordinator=error                           the model is refused while a message waits; "Try
 *                                               again" fails again until another model is selected
 *   coordinator=error-empty                     an error with nothing waiting
 *   coordinator=error-reply                     a turn failed after half an answer, and the error text
 *                                               also came as a reply. "Try again" works
 *   coordinator=quota                           quota used up while a message waits; a retry works.
 *                                               No reset time is known, so it says since when
 *   coordinator=quota-reset                     the same, with a reset time a minute ahead: then it
 *                                               ends by itself and the message still waits. The
 *                                               reviews of #24 (Lookup) and #43 (no feature) wait too
 *   coordinator=quota-empty                     quota used up with nothing waiting; a new message waits
 *   coordinator=waiting                         not running with a message waiting; "Start now" works
 *   coordinator=waiting-slow                    the same, and a start takes ten seconds: time to see
 *                                               "Starting…" or click Stop. A new message starts it too
 *   coordinator=changed                         the coordinator's profile changed: messages, answers,
 *                                               redirects and the start of the waiting message are
 *                                               refused until "Confirm and send" or "Confirm and start".
 *                                               Two changes are named
 *   coordinator=changed-wake                    the same, after an automatic start already met it, with
 *                                               five changes: three are named
 *   coordinator=changed-busy                    the same, and confirming fails: the coordinator is busy.
 *                                               Confirmed before the update, so there is no list
 *   coordinator=changed-empty                   the profile changed and nothing waits: the note doesn't
 *                                               promise that the next message starts the coordinator
 *   coordinator=stopped-held                    after Stop with two messages: first is marked stopped
 *                                               ("won't be answered"), second is marked held ("goes
 *                                               along with your next message"), nothing is running (2.8)
 *   coordinator=running-queued                  turn running on first message while a second message is
 *                                               queued behind it; clicking Stop marks first stopped and
 *                                               second held without starting anything (2.8)
 *   agents=unchecked                            Settings → Agents: the check of Claude Code failed, Kimi
 *                                               Code's works on Recheck, and OpenCode's fails again
 *   decisions=none                              nothing waits for the person, plus a planned feature
 *                                               that no Task names
 *   decisions=confirm                           only two confirmations of another Task wait
 *                                               (fewer-approvals); works without `view=board` too
 *   decisions=long-question                     a single pending coordinator question with a 60-line
 *                                               proposal (keep-up-with-the-person 2.1); works with
 *                                               and without `view=board`
 *   decisions=answered-long                     answered long Markdown proposal + held long-first-line
 *                                               Q/A above a newest reply (heard-at-once 2.2)
 *   projects=same-name                          sidebar with colliding project names (o/money, p/money,
 *                                               work/app/api, personal/app/api) alongside unique ones
 *                                               (heard-at-once 2.4)
 *   setup=new                                   no worker list was ever saved in the App defaults:
 *                                               saving the first coordinator of "New Project (Empty)"
 *                                               also adds it as a worker
 *   verified=none                               no verified feature, with the reason
 *   verified=off                                no hidden acceptance at all: no Verified filter
 *   merged=clone | recent                       features finished without a Task still count as Merged;
 *                                               or five recent Merges newest-first with times, also-touched,
 *                                               and touched-vs-merged feature detail
 *
 * What waits for the person (waiting-for-you); these work with and without `view=board`:
 *
 *   waiting=projects                            a second project, "conduit", waits for an approval
 *   waiting=arrive                              "conduit" asks for an approval and then a question, ten
 *                                               seconds in: time to hide the tab for a notification
 *   tasks=loose                                 two Tasks without a feature run and nothing waits
 *   tasks=six                                   one working Task on all six features (overview rail
 *                                               dedup + feature-unit filter pills)
 *   tasks=also-touches                          running #1 works on two features and also touches four
 *                                               others while #2 waits on one of them (stays Planned)
 *   tasks=recent-step                           Task #2 finished an edit 5 seconds ago and thinks
 *                                               (keep-up-with-the-person 2.3a)
 *   tasks=stopped-review                        Task #24 waits in review after the person pressed
 *                                               Stop (keep-up-with-the-person 2.2)
 *   tasks=unreviewed-ready                      Ready #25 (reviewed) beside Ready #27 (not reviewed,
 *                                               coded) and #26 (not reviewed, legacy summary) (2.2)
 *   tasks=attempt-reason                        Attempt 2 Tasks showing all four reasons (new wish,
 *                                               review findings, failed checks, changed base) beside
 *                                               an older Attempt 2 Task without a reason (2.3)
 *   tasks=review-clock                          Long conversation with Ready #25/#26 (notes + commits
 *                                               for Merge scroll check), Reviewing #24 ticking at
 *                                               2m 41s on one shared clock across sidebar/row/bar,
 *                                               and CJK punctuation emphasis in a reply (2.9, 2.10)
 *
 * A remembered Merge (merge-in-one-click); Merge on Task #19 also leads there without the URL:
 *
 *   merge=waiting                               #19 rebuilds and merges by itself, #18 waits for it,
 *                                               and #14 fell back: it needs a new click
 *   merge=taken-back                            the same, but #19's click was taken back: its checks
 *                                               run again and it stays in the tray and the Ready group
 *   merge=conflict-repair                       #4 merged and #5 clicked Merge, hit a conflict, and
 *                                               is being fitted to #4's changes beside live activity (2.7)
 *   merge=conflict-resolved                     #5 finished repairing the conflict with #4 and is Ready
 *                                               again with a calm note to click Merge once more (2.7)
 *
 * First-use folder creation and Board drafting (first-use):
 *
 *   add=empty | no-commits | missing | manual   folder picker returns a plain folder, an unborn
 *                                               repository, or a missing folder (triggering the
 *                                               create-folder / Git init offer), or falls back to
 *                                               the manual path dialog (/workspace/empty,
 *                                               /workspace/no-commits, /workspace/new-folder,
 *                                               /workspace/no-parent/new-folder, /workspace/home,
 *                                               /workspace/inside-repo, /workspace/missing)
 *   see=work                                    see-the-work demo: worker #2 silent 40s after edits
 *                                               with long brief and growing unfinished diff, live
 *                                               coordinator step in live bar, coordinator-handled #10
 *                                               continuing on its own, multi-routed chips, cancelled
 *                                               Task in Closed, deferred feature on the Board
 *   draft=error | sync-error | quota | unavailable
 *                                               Board draft fails asynchronously with a model error,
 *                                               synchronously with a rejected model, with a usage
 *                                               limit + reset time, or with 503 service unavailable
 *
 * Stay on the Board (stay-on-the-board):
 *
 *   empty=ready | question | working | error    "New Project (Empty)" has a coordinator and no Board:
 *                                               ready to send a first request, waiting on an open
 *                                               question, thinking on a request, or in an error
 *   diff=rich                                   Task #1 carries a multi-file diff with a long lock
 *                                               file, the Board file, very long lines, a renamed,
 *                                               a deleted and a binary file
 *
 * Unattended chains (unattended-chains):
 *
 *   chain=line | line-5 | confirm | stop        a line of four Tasks (#2, #3, #4 Ready in order,
 *                                               #5 waiting); `line-5` (or `chain=line&count=5`)
 *                                               shows five Ready Tasks (#2–#6) all with notes
 *                                               before Merge and #7 waiting on a full line;
 *                                               `confirm` puts partial checks on #3 so the line
 *                                               button is replaced by a reason naming #3; `stop`
 *                                               lands #2 and stops at #3 on local edits
 */
import { boardSyncSchema, reportProblem, type BoardSync, type BoardSyncIntent, type BoardView } from "@ygg/protocol";
import { formatBoardSyncRefusal, type BoardSyncActionResult } from "../state/board-truth.js";

export type DemoCoordinatorTrouble =
  | "error" | "error-empty" | "quota" | "quota-empty" | "waiting" | "waiting-slow"
  | "changed" | "changed-wake" | "changed-busy" | "changed-empty" | "quota-reset" | "error-reply"
  | "stopped-held" | "running-queued";

export type DemoBoardOptions = {
  sync?: "pending" | "blocked" | "diverged" | "moved" | "local" | "local-blocked";
  commit?: "fallback" | "signing" | "both" | "legacy" | "refuse-queued" | "refuse-private" | "refuse-changed";
  checks?: "missing" | "report" | "unlocated" | "runner";
  coordinator?: "none" | "offline" | DemoCoordinatorTrouble;
  decisions?: "none" | "confirm" | "long-question" | "answered-long";
  projects?: "same-name";
  setup?: "new";
  verified?: "none" | "off";
  merged?: "clone" | "recent";
  waiting?: "projects" | "arrive";
  tasks?: "loose" | "six" | "also-touches" | "recent-step" | "stopped-review" | "unreviewed-ready" | "attempt-reason" | "review-clock";
  merge?: "waiting" | "taken-back" | "conflict-repair" | "conflict-resolved";
  agents?: "unchecked";
  add?: "empty" | "no-commits" | "missing" | "manual";
  draft?: "error" | "sync-error" | "quota" | "unavailable";
  empty?: "ready" | "question" | "working" | "error";
  diff?: "rich";
  chain?: "line" | "line-5" | "confirm" | "stop";
  see?: "work";
};

const CHOICES = {
  sync: ["pending", "blocked", "diverged", "moved", "local", "local-blocked"],
  commit: ["fallback", "signing", "both", "legacy", "refuse-queued", "refuse-private", "refuse-changed"],
  checks: ["missing", "report", "unlocated", "runner"],
  coordinator: ["none", "offline", "error", "error-empty", "quota", "quota-empty", "waiting", "waiting-slow", "changed", "changed-wake", "changed-busy", "changed-empty", "quota-reset", "error-reply", "stopped-held", "running-queued"],
  decisions: ["none", "confirm", "long-question", "answered-long"],
  projects: ["same-name"],
  setup: ["new"],
  verified: ["none", "off"],
  merged: ["clone", "recent"],
  waiting: ["projects", "arrive"],
  tasks: ["loose", "six", "also-touches", "recent-step", "stopped-review", "unreviewed-ready", "attempt-reason", "review-clock"],
  merge: ["waiting", "taken-back", "conflict-repair", "conflict-resolved"],
  agents: ["unchecked"],
  add: ["empty", "no-commits", "missing", "manual"],
  draft: ["error", "sync-error", "quota", "unavailable"],
  empty: ["ready", "question", "working", "error"],
  diff: ["rich"],
  chain: ["line", "line-5", "confirm", "stop"],
  see: ["work"],
} as const;

export function parseDemoBoardOptions(params: URLSearchParams): DemoBoardOptions {
  const parsed: DemoBoardOptions = Object.fromEntries(
    Object.entries(CHOICES).flatMap(([key, allowed]) => {
      const value = params.get(key);
      return value && (allowed as readonly string[]).includes(value) ? [[key, value]] : [];
    }),
  );
  if (
    parsed.chain === "line" &&
    (params.get("count") === "5" || params.get("tasks") === "5" || params.get("notes") === "5")
  ) {
    parsed.chain = "line-5";
  }
  return parsed;
}

export const DEMO_ACCEPTANCE_UNAVAILABLE =
  "Acceptance can't run here: this project has no confined runner.";
export const DEMO_FROZEN_BINDING_REV = 4;

const BRANCH = "main";
const sha = (digit: string) => digit.repeat(40);

const pending = (boardRev: number, branchHasBoard = true): BoardSync => ({
  state: "pending",
  branch: BRANCH,
  branchHasBoard,
  refSha: sha("a"),
  pendingRevs: 1,
  refRev: boardRev,
  ...(branchHasBoard ? { branchRev: boardRev - 1 } : {}),
});
const inSync: BoardSync = { state: "in_sync", branch: BRANCH, branchHasBoard: true };

/** Adds the states every demo shows, then the ones asked for in the URL. */
export function applyDemoBoard(view: BoardView, options: DemoBoardOptions): void {
  view.hasTestCommand = true;
  const unbound = (file: string, name: string) => ({ file, name });
  const lookup = [unbound("test/records.test.ts", "ignores surrounding spaces in an ID")];
  const csv = [
    unbound("test/export.test.ts", "quotes values that contain commas"),
    unbound("test/export.test.ts", "writes one row per record"),
    unbound("test/export.test.ts", "keeps the column order"),
  ];
  const loose = [unbound("test/startup.test.ts", "starts with an empty project")];
  for (const feature of view.features) {
    if (feature.id === "lookup") feature.unboundTests = lookup;
    if (feature.id === "csv") feature.unboundTests = csv;
  }
  view.unboundTests = [...lookup, ...csv, ...loose];

  if (options.sync === "pending" || options.sync === "blocked") view.boardSync = pending(view.boardRev, true);
  if (options.sync === "local" || options.sync === "local-blocked") view.boardSync = pending(view.boardRev, false);
  if (options.sync === "diverged" || options.sync === "moved") {
    view.boardSync = { ...pending(view.boardRev, true), state: "diverged", branchRev: view.boardRev + 1 };
  }
  // Nothing in these states works on a feature.
  if (options.tasks === "loose" || options.merged === "clone" || options.merged === "recent") {
    for (const feature of view.features) feature.active = false;
  }
  if (options.tasks === "also-touches") {
    for (const feature of view.features) {
      feature.active = feature.id === "lookup" || feature.id === "edit";
      if (!feature.active) feature.activeBy = undefined;
      if (feature.id === "csv") feature.scope = { state: "planned" };
    }
  }
  if (options.tasks === "six") {
    for (const feature of view.features) {
      feature.active = true;
      feature.activeBy = [
        { sessionId: "worker-2", title: "Task #2: Auto-fetch titles, add tags, and export Markdown" },
      ];
      if (feature.id === "csv") {
        feature.title = "Export filtered records to Markdown";
        delete feature.shortName;
      }
    }
  }
  if (options.checks === "missing") view.hasTestCommand = false;
  if (options.checks === "report" && view.lastRun) {
    view.lastRun.reportProblem = { kind: "missing", text: "The test command finished without writing a JUnit report." };
  }
  if (options.checks === "unlocated" && view.lastRun) {
    const name = "saves trimmed title", files = ["test/edit.test.ts", "test/title.test.ts"];
    view.lastRun.exitCode = 1;
    view.lastRun.reportProblem = reportProblem("unlocated", view.language, [
      { name, files, status: "passed" }, { name, files, status: "failed", failureKind: "assertion" },
    ]);
    for (const feature of view.features) {
      for (const sample of feature.samples) {
        if (sample.test?.name !== name) continue;
        sample.status = "untested";
        sample.reasons = ["result_not_located"];
        if (feature.status.startsWith("passed")) feature.status = "untested";
      }
    }
  }
  if (options.checks === "runner" && view.lastRun) {
    view.lastRun.timedOut = true;
    view.lastRun.timeoutSec = 600;
  }
  if (options.decisions === "none") {
    view.features.push({
      id: "import", title: "Import records from CSV", shortName: "CSV import",
      summary: "Bring records in from a spreadsheet export.", branchId: "export", place: 2,
      paths: [], behaviours: [], samples: [], status: "untested", changedSinceSeen: false, active: false,
      scope: { state: "planned" },
    });
    view.graphPlaces = { ...view.graphPlaces, import: { col: 0, row: 2 } };
  }
  if (options.see === "work") {
    // Export branch: passing samples without independent proof + 1 deferred feature (not untested).
    for (const feature of view.features) {
      if (feature.branchId !== "export") continue;
      for (const sample of feature.samples) {
        if (sample.status === "passed_verified") sample.status = "passed_unfalsified";
      }
      if (feature.status === "passed_verified") feature.status = "passed_unfalsified";
    }
    view.features.push({
      id: "bulk-import",
      title: "Bulk import records",
      shortName: "Bulk import",
      summary: "Deferred until the export schema settles.",
      branchId: "export",
      place: 2,
      paths: [],
      behaviours: [],
      samples: [],
      status: "untested",
      changedSinceSeen: false,
      active: false,
      scope: { state: "deferred" },
    });
    view.graphPlaces = { ...view.graphPlaces, "bulk-import": { col: 0, row: 2 } };
  }
  if (options.verified) {
    for (const feature of view.features) {
      for (const sample of feature.samples) {
        if (sample.status === "passed_verified") sample.status = "passed_unfalsified";
      }
      if (feature.status === "passed_verified") feature.status = "passed_unfalsified";
    }
  }
}

const changed = (): BoardSyncActionResult => ({
  status: "refused", message: formatBoardSyncRefusal("The branch or Board changed. Refresh before trying again"),
});

/** The demo's commit and choice routes. */
export function createDemoBoardSync(options: DemoBoardOptions) {
  let moved = false;
  return (view: BoardView | undefined, intent: BoardSyncIntent): BoardSyncActionResult => {
    if (!view?.boardSync) return changed();
    if ((options.sync === "blocked" || options.sync === "local-blocked") && intent.code === "commit_board") {
      return {
        status: "refused",
        message: formatBoardSyncRefusal("", { kind: "local_changes", paths: [".yggdrasill/board.json"], hasTracked: true }),
      };
    }
    if (options.sync === "moved" && !moved) {
      moved = true;
      view.boardRev += 1;
      view.boardSync = { ...view.boardSync, refSha: sha("b"), refRev: view.boardRev, branchRev: view.boardRev + 1 };
      return changed();
    }
    view.boardSync = boardSyncSchema.parse(intent.code === "keep_board" ? pending(view.boardRev, true) : inSync);
    return { status: "ok" };
  };
}

/** A Board edit in the demo leaves something to commit, as it does with a real server. */
export function markDemoBoardEdited(view: BoardView): void {
  if (view.boardSync?.state !== "diverged") {
    view.boardSync = pending(view.boardRev, view.boardSync?.branchHasBoard !== false);
  }
}
