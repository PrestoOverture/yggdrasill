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
 *   decisions=short-answer                      three short messages above one 16-line recommended
 *                                               plan carrying a one-click shortAnswer button
 *   decisions=two-questions                     two open question cards (first with shortAnswer,
 *                                               second without) to inspect multi-card tray room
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
 *   draft=running | stopped                     "New Project (Empty)" mid-draft (coordinator active
 *                                               with Stop and partial branches) or stopped draft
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
 *
 * Existing project (existing-project 4.2 & 4.3):
 *
 *   board=groups                                4 branches, 8 features, 6 grouped samples each
 *                                               (~549 tests): passes with skips, 1 without a test
 *                                               beside 98 passes, 1 failing group naming its first
 *                                               failing test, skipped-only feature, no Docker
 *   skips=all | clean | new | uncompared        Ready Tasks on master: clean check with 31 known
 *                                               skips (passes, not orange, 1-click Merge, off
 *                                               falsification hidden), 2 new skips + 31 known,
 *                                               and uncompared (target timed out)
 */
import {
  boardSyncSchema,
  MAX_SAMPLE_GROUP_TESTS,
  reportProblem,
  type BoardSampleScene,
  type BoardSync,
  type BoardSyncIntent,
  type BoardView,
  type TestCounts,
} from "@ygg/protocol";
import { formatBoardSyncRefusal, type BoardSyncActionResult } from "../state/board-truth.js";

export type DemoCoordinatorTrouble =
  | "error" | "error-empty" | "quota" | "quota-empty" | "waiting" | "waiting-slow"
  | "changed" | "changed-wake" | "changed-busy" | "changed-empty" | "quota-reset" | "error-reply"
  | "stopped-held" | "running-queued";

export type DemoBoardOptions = {
  sync?: "pending" | "blocked" | "diverged" | "moved" | "local" | "local-blocked";
  commit?: "fallback" | "signing" | "both" | "legacy" | "refuse-queued" | "refuse-private" | "refuse-changed";
  checks?: "missing" | "report" | "unlocated" | "runner" | "error";
  coordinator?: "none" | "offline" | DemoCoordinatorTrouble;
  decisions?: "none" | "confirm" | "short-answer" | "two-questions" | "long-question" | "answered-long";
  projects?: "same-name" | "many";
  setup?: "new";
  verified?: "none" | "off";
  merged?: "clone" | "recent";
  waiting?: "projects" | "arrive";
  tasks?: "loose" | "six" | "also-touches" | "recent-step" | "stopped-review" | "unreviewed-ready" | "attempt-reason" | "review-clock";
  merge?: "waiting" | "taken-back" | "conflict-repair" | "conflict-resolved";
  agents?: "unchecked";
  add?: "empty" | "no-commits" | "missing" | "manual";
  draft?: "running" | "stopped";
  empty?: "ready" | "question" | "working" | "error";
  diff?: "rich";
  chain?: "line" | "line-5" | "confirm" | "stop";
  see?: "work";
  board?: "groups";
  skips?: "all" | "clean" | "new" | "uncompared";
};

const CHOICES = {
  sync: ["pending", "blocked", "diverged", "moved", "local", "local-blocked"],
  commit: ["fallback", "signing", "both", "legacy", "refuse-queued", "refuse-private", "refuse-changed"],
  checks: ["missing", "report", "unlocated", "runner", "error"],
  coordinator: ["none", "offline", "error", "error-empty", "quota", "quota-empty", "waiting", "waiting-slow", "changed", "changed-wake", "changed-busy", "changed-empty", "quota-reset", "error-reply", "stopped-held", "running-queued"],
  decisions: ["none", "confirm", "short-answer", "two-questions", "long-question", "answered-long"],
  projects: ["same-name", "many"],
  setup: ["new"],
  verified: ["none", "off"],
  merged: ["clone", "recent"],
  waiting: ["projects", "arrive"],
  tasks: ["loose", "six", "also-touches", "recent-step", "stopped-review", "unreviewed-ready", "attempt-reason", "review-clock"],
  merge: ["waiting", "taken-back", "conflict-repair", "conflict-resolved"],
  agents: ["unchecked"],
  add: ["empty", "no-commits", "missing", "manual"],
  draft: ["running", "stopped"],
  empty: ["ready", "question", "working", "error"],
  diff: ["rich"],
  chain: ["line", "line-5", "confirm", "stop"],
  see: ["work"],
  board: ["groups"],
  skips: ["all", "clean", "new", "uncompared"],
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
  if (view.lastRun) {
    view.lastRun.unlinkedCount = view.unboundTests.length;
  }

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
  if (options.checks === "error" && view.lastRun) {
    view.lastRun.exitCode = 1;
    view.lastRun.resultCount = 0;
    view.lastRun.counts = undefined;
    view.lastRun.unlinkedCount = 0;
    view.lastRun.runnerError = true;
    view.lastRun.error =
      "ERR_PNPM_BAD_PM_VERSION This project is configured to use v10.33.2 of pnpm.\nYour current pnpm is v9.0.0.";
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
  if (options.board === "groups") {
    applyDemoGroupsBoard(view);
  }
}

function sumCounts(list: readonly (TestCounts | undefined)[]): TestCounts {
  return list.reduce<TestCounts>(
    (acc, cur) =>
      cur
        ? {
            passed: acc.passed + cur.passed,
            failed: acc.failed + cur.failed,
            skipped: acc.skipped + cur.skipped,
          }
        : acc,
    { passed: 0, failed: 0, skipped: 0 },
  );
}

/**
 * 4 branches × 2 features × 6 grouped samples (= 8 features, 48 samples, ~549 tests)
 * modelling an existing Python table-formatting library without hidden acceptance.
 * Pass `branchLimit` (1–4) to build progressive branch-by-branch snapshots during drafting.
 */
export function applyDemoGroupsBoard(view: BoardView, branchLimit = 4): void {
  const sample = (
    id: string,
    text: string,
    place: number,
    covers: { file: string; suite?: string; prefix?: string } | undefined,
    tests: TestCounts | undefined,
    opts?: {
      status?: "passed_unfalsified" | "failed" | "untested";
      reasons?: string[];
      failureMessage?: string;
      failureName?: string;
    },
  ): BoardView["features"][number]["samples"][number] => {
    const status =
      opts?.status ??
      (!covers
        ? "untested"
        : tests && tests.failed > 0
          ? "failed"
          : tests && tests.passed > 0
            ? "passed_unfalsified"
            : "untested");
    const reasons =
      opts?.reasons ??
      (!covers
        ? ["no_test_bound"]
        : status === "untested" && tests && tests.skipped > 0
          ? ["skipped"]
          : []);
    return {
      id,
      text,
      layer: "intent",
      place,
      ...(covers ? { covers } : {}),
      ...(tests ? { tests } : {}),
      status,
      reasons,
      ...(covers && tests
        ? {
            result: {
              file: covers.file,
              name: opts?.failureName ?? covers.prefix ?? covers.suite ?? covers.file,
              status: tests.failed > 0 ? "failed" : tests.passed > 0 ? "passed" : "skipped",
              ...(tests.failed > 0
                ? {
                    failureKind: "assertion" as const,
                    message:
                      opts?.failureMessage ??
                      `${opts?.failureName ?? "test_case"}: AssertionError: expected output to match`,
                  }
                : {}),
              durationMs: 42,
            },
          }
        : {}),
      runCommit: view.head,
    };
  };

  view.trunk =
    "Format tabular data into readable plain-text, grid, markup and CLI tables with optional CJK wide-character alignment.";
  const allBranches = [
    { id: "parse", name: "Data parsing & formatting", summary: "Accept sequences, dicts and headers, infer types and align columns." },
    { id: "formats", name: "Table output formats", summary: "Render plain, grid, box and markup table layouts." },
    { id: "wide", name: "Wrapping & wide characters", summary: "Measure East Asian width, wrap cells and keep ANSI sequences intact." },
    { id: "cli", name: "Command line & options", summary: "CLI flags, column selection and optional integrations." },
  ];
  const clampedLimit = Math.max(1, Math.min(allBranches.length, branchLimit));
  view.branches = allBranches.slice(0, clampedLimit);
  const includedBranchIds = new Set(view.branches.map(b => b.id));

  const features: BoardView["features"] = [
    {
      id: "input-headers",
      title: "Input & header parsing",
      shortName: "Input & headers",
      summary: "Accept lists, dicts, iterators, and explicit or first-row headers.",
      branchId: "parse",
      place: 0,
      paths: ["tabulate/__init__.py", "test/test_input.py"],
      behaviours: [
        { id: "b1", text: "Normalizes lists of lists, dicts of iterables, and generators into uniform rows.", layer: "intent" },
        { id: "b2", text: "Preserves explicit headers and row indices when requested.", layer: "intent" },
      ],
      samples: [
        sample("in-lists", "Lists, tuples, and iterators", 0, { file: "test/test_input.py", prefix: "test_list_" }, { passed: 24, failed: 0, skipped: 0 }),
        sample("in-dicts", "Dicts of iterables and key headers", 1, { file: "test/test_input.py", prefix: "test_dict_" }, { passed: 22, failed: 0, skipped: 0 }),
        sample("in-headers", "Explicit and firstrow headers", 2, { file: "test/test_input.py", prefix: "test_headers_" }, { passed: 18, failed: 0, skipped: 0 }),
        sample("in-index", "Row index generation and custom indices", 3, { file: "test/test_input.py", prefix: "test_showindex_" }, { passed: 16, failed: 0, skipped: 0 }),
        sample("in-missing", "Missing values and ragged rows", 4, { file: "test/test_input.py", prefix: "test_missing_" }, { passed: 18, failed: 0, skipped: 1 }),
        sample("in-pandas", "DataFrame and NumPy inputs (optional deps)", 5, { file: "test/test_input.py", prefix: "test_optional_" }, { passed: 0, failed: 0, skipped: 2 }),
      ],
      status: "passed_unfalsified",
      tests: { passed: 98, failed: 0, skipped: 3 },
      changedSinceSeen: false,
      active: false,
    },
    {
      id: "types-align",
      title: "Type inference & column alignment",
      shortName: "Types & alignment",
      summary: "Infer column data types, format numbers, and align decimals.",
      branchId: "parse",
      place: 1,
      paths: ["tabulate/__init__.py", "test/test_internal.py"],
      behaviours: [
        { id: "b3", text: "Detects int, float, bool, and text columns automatically.", layer: "intent" },
        { id: "b4", text: "Aligns decimal points and supports custom floatfmt strings.", layer: "intent" },
      ],
      samples: [
        sample("ty-infer", "Column type inference", 0, { file: "test/test_internal.py", prefix: "test_type_" }, { passed: 24, failed: 0, skipped: 0 }),
        sample("ty-num", "Numeric parsing and disable_numparse", 1, { file: "test/test_internal.py", prefix: "test_numparse_" }, { passed: 22, failed: 0, skipped: 0 }),
        sample("ty-float", "Float and integer formatting", 2, { file: "test/test_internal.py", prefix: "test_floatfmt_" }, { passed: 20, failed: 0, skipped: 0 }),
        sample("ty-align", "Decimal, right, center, and left alignment", 3, { file: "test/test_internal.py", prefix: "test_align_" }, { passed: 18, failed: 0, skipped: 0 }),
        sample("ty-bool", "Boolean and None formatting", 4, { file: "test/test_internal.py", prefix: "test_bool_" }, { passed: 14, failed: 0, skipped: 0 }),
        sample("ty-locale-dec", "Locale-aware decimal separator formatting", 5, undefined, undefined),
      ],
      status: "untested",
      tests: { passed: 98, failed: 0, skipped: 0 },
      changedSinceSeen: false,
      active: false,
    },
    {
      id: "plain-grid",
      title: "Plain & grid border formats",
      shortName: "Plain & grid",
      summary: "Render simple, plain, grid, fancy_grid, outline, and box_cn borders.",
      branchId: "formats",
      place: 0,
      paths: ["tabulate/__init__.py", "test/test_output.py"],
      behaviours: [
        { id: "b5", text: "Draws aligned borders for plain, simple, grid, and Unicode box tables.", layer: "intent" },
      ],
      samples: [
        sample("fg-simple", "Simple and plain tables", 0, { file: "test/test_output.py", prefix: "test_simple_" }, { passed: 26, failed: 0, skipped: 0 }),
        sample("fg-grid", "ASCII grid and fancy_grid tables", 1, { file: "test/test_output.py", prefix: "test_grid_" }, { passed: 28, failed: 0, skipped: 0 }),
        sample("fg-outline", "Outline and rounded border formats", 2, { file: "test/test_output.py", prefix: "test_outline_" }, { passed: 22, failed: 0, skipped: 0 }),
        sample("fg-box", "Full-width box_cn and double-line formats", 3, { file: "test/test_output.py", prefix: "test_box_" }, { passed: 20, failed: 0, skipped: 0 }),
        sample("fg-sep", "Separating lines inside multi-section tables", 4, { file: "test/test_output.py", prefix: "test_separating_" }, { passed: 20, failed: 0, skipped: 0 }),
        sample("fg-empty", "Empty tables and single-column edge cases", 5, { file: "test/test_output.py", prefix: "test_empty_" }, { passed: 20, failed: 0, skipped: 0 }),
      ],
      status: "passed_unfalsified",
      tests: { passed: 136, failed: 0, skipped: 0 },
      changedSinceSeen: false,
      active: false,
    },
    {
      id: "markup",
      title: "Markup & safe escaping",
      shortName: "Markup & escape",
      summary: "Render GitHub Markdown, HTML, LaTeX, RST, MediaWiki, and Org tables.",
      branchId: "formats",
      place: 1,
      paths: ["tabulate/__init__.py", "test/test_markup.py"],
      behaviours: [
        { id: "b6", text: "Escapes special markup characters in HTML and LaTeX outputs.", layer: "intent" },
      ],
      samples: [
        sample("mk-pipe", "Pipe and GitHub Markdown tables", 0, { file: "test/test_markup.py", suite: "TestMarkdown", prefix: "test_pipe_" }, { passed: 22, failed: 0, skipped: 0 }),
        sample("mk-html", "HTML and unsafehtml escaping", 1, { file: "test/test_markup.py", suite: "TestMarkup", prefix: "test_html_" }, { passed: 20, failed: 0, skipped: 1 }),
        sample("mk-latex", "LaTeX and booktabs tables", 2, { file: "test/test_markup.py", suite: "TestMarkup", prefix: "test_latex_" }, { passed: 18, failed: 0, skipped: 1 }),
        sample("mk-rst", "reStructuredText and Jira tables", 3, { file: "test/test_markup.py", suite: "TestMarkup", prefix: "test_rst_" }, { passed: 14, failed: 0, skipped: 0 }),
        sample("mk-wiki", "MediaWiki, Textile, and Org-mode tables", 4, { file: "test/test_markup.py", suite: "TestMarkup", prefix: "test_wiki_" }, { passed: 12, failed: 0, skipped: 1 }),
        sample("mk-tsv", "TSV and CSV-safe quoting", 5, { file: "test/test_markup.py", suite: "TestMarkup", prefix: "test_tsv_" }, { passed: 8, failed: 0, skipped: 1 }),
      ],
      status: "passed_unfalsified",
      tests: { passed: 94, failed: 0, skipped: 4 },
      changedSinceSeen: false,
      active: false,
    },
    {
      id: "wide-chars",
      title: "Wide chars & Unicode width",
      shortName: "Wide chars",
      summary: "Measure CJK double-width glyphs, combining marks, and emoji.",
      branchId: "wide",
      place: 0,
      paths: ["tabulate/__init__.py", "test/test_wide.py"],
      behaviours: [
        { id: "b7", text: "Aligns Chinese, Japanese, and Korean cells without requiring wcwidth.", layer: "intent" },
      ],
      samples: [
        sample("wc-cjk", "CJK wide-character alignment", 0, { file: "test/test_wide.py", suite: "TestWideChars", prefix: "test_cjk_" }, { passed: 14, failed: 0, skipped: 0 }),
        sample("wc-emoji", "Emoji and grapheme width alignment", 1, { file: "test/test_wide.py", suite: "TestWideChars", prefix: "test_wide_" }, { passed: 10, failed: 1, skipped: 1 }, {
          failureName: "test_wide_emoji_align",
          failureMessage: "test_wide_emoji_align: AssertionError: expected display width 4, got 2",
        }),
        sample("wc-combining", "Zero-width combining marks", 2, { file: "test/test_wide.py", suite: "TestWideChars", prefix: "test_combining_" }, { passed: 10, failed: 0, skipped: 0 }),
        sample("wc-fallback", "Stdlib fallback without wcwidth installed", 3, { file: "test/test_no_wcwidth.py" }, { passed: 10, failed: 0, skipped: 0 }),
        sample("wc-mixed", "Mixed Latin and CJK headers", 4, { file: "test/test_wide.py", suite: "TestWideChars", prefix: "test_mixed_" }, { passed: 8, failed: 0, skipped: 1 }),
        sample("wc-fullwidth", "Full-width punctuation and digits", 5, { file: "test/test_wide.py", suite: "TestWideChars", prefix: "test_fullwidth_" }, { passed: 6, failed: 0, skipped: 1 }),
      ],
      status: "failed",
      tests: { passed: 58, failed: 1, skipped: 3 },
      changedSinceSeen: false,
      active: false,
    },
    {
      id: "wrap-ansi",
      title: "Line wrapping & ANSI codes",
      shortName: "Wrap & ANSI",
      summary: "Wrap long cells by maxcolwidths while keeping ANSI/OSC escape sequences.",
      branchId: "wide",
      place: 1,
      paths: ["tabulate/__init__.py", "test/test_wrapping.py"],
      behaviours: [
        { id: "b8", text: "Wraps multiline cells without counting ANSI colour escapes in column width.", layer: "intent" },
      ],
      samples: [
        sample("wa-maxcol", "Per-column maxcolwidths wrapping", 0, { file: "test/test_wrapping.py", prefix: "test_maxcolwidths_" }, { passed: 14, failed: 0, skipped: 0 }),
        sample("wa-multiline", "Embedded newline cells across formats", 1, { file: "test/test_wrapping.py", prefix: "test_multiline_" }, { passed: 12, failed: 0, skipped: 0 }),
        sample("wa-ansi", "ANSI color sequences width stripping", 2, { file: "test/test_wrapping.py", prefix: "test_ansi_" }, { passed: 12, failed: 0, skipped: 0 }),
        sample("wa-osc", "OSC-8 hyperlinks inside cells", 3, { file: "test/test_wrapping.py", prefix: "test_osc_" }, { passed: 10, failed: 0, skipped: 1 }),
        sample("wa-header-wrap", "Multi-line header wrapping", 4, { file: "test/test_wrapping.py", prefix: "test_headerwrap_" }, { passed: 8, failed: 0, skipped: 0 }),
        sample("wa-cjk-wrap", "Wrapping CJK text at display width", 5, { file: "test/test_wrapping.py", prefix: "test_cjk_wrap_" }, { passed: 8, failed: 0, skipped: 1 }),
      ],
      status: "passed_unfalsified",
      tests: { passed: 64, failed: 0, skipped: 2 },
      changedSinceSeen: false,
      active: false,
    },
    {
      id: "cli-flags",
      title: "CLI flags & column filter",
      shortName: "CLI & --columns",
      summary: "Parse CSV/TSV input from stdin/files and filter columns with --columns.",
      branchId: "cli",
      place: 0,
      paths: ["tabulate/cli.py", "test/test_cli.py"],
      behaviours: [
        { id: "b9", text: "Supports --format, --header, --sep, and --columns on the command line.", layer: "intent" },
      ],
      samples: [
        sample("cli-stdin", "Reading stdin and file paths", 0, { file: "test/test_cli.py", prefix: "test_stdin_" }, { passed: 9, failed: 0, skipped: 0 }),
        sample("cli-format", "Selecting output formats via -f/--format", 1, { file: "test/test_cli.py", prefix: "test_format_" }, { passed: 9, failed: 0, skipped: 0 }),
        sample("cli-sep", "Custom delimiters and quoting", 2, { file: "test/test_cli.py", prefix: "test_sep_" }, { passed: 8, failed: 0, skipped: 0 }),
        sample("cli-cols", "Selecting and reordering with --columns", 3, { file: "test/test_cli.py", prefix: "test_columns_" }, { passed: 10, failed: 0, skipped: 0 }),
        sample("cli-spaces", "Whitespace around commas in --columns", 4, { file: "test/test_cli.py", prefix: "test_columns_spaces_" }, { passed: 7, failed: 0, skipped: 0 }),
        sample("cli-errors", "Exit code 3 on invalid column names", 5, { file: "test/test_cli.py", prefix: "test_error_" }, { passed: 6, failed: 0, skipped: 0 }),
      ],
      status: "passed_unfalsified",
      tests: { passed: 49, failed: 0, skipped: 0 },
      changedSinceSeen: false,
      active: false,
    },
    {
      id: "optional-deps",
      title: "Optional package integrations",
      shortName: "Optional deps",
      summary: "Optional pandas, numpy, and dataclasses adapters skipped when uninstalled.",
      branchId: "cli",
      place: 1,
      paths: ["tabulate/__init__.py", "test/test_optional.py"],
      behaviours: [
        { id: "b10", text: "Supports optional pandas DataFrame and NumPy record arrays when installed.", layer: "intent" },
      ],
      samples: [
        sample("opt-pandas", "pandas DataFrame tables", 0, { file: "test/test_optional.py", prefix: "test_pandas_" }, { passed: 0, failed: 0, skipped: 4 }),
        sample("opt-numpy", "NumPy structured arrays", 1, { file: "test/test_optional.py", prefix: "test_numpy_" }, { passed: 0, failed: 0, skipped: 3 }),
        sample("opt-wcwidth", "External wcwidth parity", 2, { file: "test/test_optional.py", prefix: "test_wcwidth_" }, { passed: 0, failed: 0, skipped: 3 }),
        sample("opt-attrs", "attrs class instances", 3, { file: "test/test_optional.py", prefix: "test_attrs_" }, { passed: 0, failed: 0, skipped: 3 }),
        sample("opt-namedtuple", "Typed namedtuples", 4, { file: "test/test_optional.py", prefix: "test_namedtuple_" }, { passed: 0, failed: 0, skipped: 3 }),
        sample("opt-polars", "Polars table adapter", 5, { file: "test/test_optional.py", prefix: "test_polars_" }, { passed: 0, failed: 0, skipped: 2 }),
      ],
      status: "untested",
      tests: { passed: 0, failed: 0, skipped: 18 },
      changedSinceSeen: false,
      active: false,
    },
  ];

  const visibleFeatures = features.filter(f => f.branchId && includedBranchIds.has(f.branchId));
  const visibleFeatureIds = new Set(visibleFeatures.map(f => f.id));
  view.features = visibleFeatures;
  view.relations = [
    { featureId: "plain-grid", reliesOn: "input-headers", text: "Grid rendering formats normalized rows from input parsing.", evidence: [], verified: true },
    { featureId: "markup", reliesOn: "types-align", text: "Markup escaping uses aligned cell strings.", evidence: [], verified: true },
    { featureId: "cli-flags", reliesOn: "plain-grid", text: "CLI passes parsed rows to table border renderers.", evidence: [], verified: true },
  ].filter(r => visibleFeatureIds.has(r.featureId) && visibleFeatureIds.has(r.reliesOn));
  const allGraphPlaces: Record<string, { col: number; row: number }> = {
    "input-headers": { col: 0, row: 0 },
    "types-align": { col: 0, row: 1 },
    "plain-grid": { col: 1, row: 0 },
    markup: { col: 1, row: 1 },
    "wide-chars": { col: 2, row: 0 },
    "wrap-ansi": { col: 2, row: 1 },
    "cli-flags": { col: 3, row: 0 },
    "optional-deps": { col: 3, row: 1 },
  };
  view.graphPlaces = Object.fromEntries(
    Object.entries(allGraphPlaces).filter(([id]) => visibleFeatureIds.has(id)),
  );
  view.unboundTests = [];
  delete view.runningRun;
  delete view.runningVerify;
  const allTests = sumCounts(visibleFeatures.map(f => f.tests));
  const branchTests: Record<string, TestCounts> = {};
  for (const branch of view.branches) {
    branchTests[branch.id] = sumCounts(
      visibleFeatures.filter(f => f.branchId === branch.id).map(f => f.tests),
    );
  }
  view.tests = { all: allTests, branches: branchTests };
  view.lastRun = {
    id: "run-groups-1",
    commit: view.head,
    startedAt: "2027-01-02T08:59:00.000Z",
    exitCode: allTests.failed > 0 ? 1 : 0,
    resultCount: allTests.passed + allTests.failed + allTests.skipped,
    counts: allTests,
    unlinkedCount: 0,
  };
}

/** Builds a fresh progressive BoardView snapshot for demo drafting of an empty project. */
export function buildDemoDraftedBoardView(head: string, branchCount: number, rev: number): BoardView {
  const view: BoardView = {
    head,
    boardRev: rev,
    language: "zh",
    trunk: "",
    branches: [],
    features: [],
    relations: [],
    unlinked: { files: [], commits: [] },
    sinceLastSeen: null,
    coverageGap: { count: 0, paths: [] },
    hasTestCommand: true,
    boardSync: pending(rev, false),
  };
  applyDemoGroupsBoard(view, branchCount);
  return view;
}

const DEMO_WIDE_EMOJI_TESTS: {
  failed: readonly string[];
  skipped: readonly string[];
  passed: readonly string[];
} = {
  failed: ["test_wide_emoji_align"],
  skipped: ["test_wide_zwj_sequence"],
  passed: [
    "test_wide_cjk_width",
    "test_wide_hangul_padding",
    "test_wide_katakana_columns",
    "test_wide_ambiguous_symbols",
    "test_wide_mixed_header_align",
    "test_wide_multiline_cjk",
    "test_wide_box_border_width",
    "test_wide_fullwidth_digits",
    "test_wide_zero_width_space",
    "test_wide_rtl_markers",
  ],
};

/** Generates deterministic suite-qualified groupTests for a demo group sample (failures -> skips -> passes). */
export function buildDemoSampleGroupTests(
  sample: BoardView["features"][number]["samples"][number],
): BoardSampleScene["groupTests"] | undefined {
  if (!sample.covers || sample.test || !sample.tests) return undefined;
  const { failed, skipped, passed } = sample.tests;
  const total = failed + skipped + passed;
  if (total === 0) return undefined;

  const qualify = (title: string) =>
    sample.covers?.suite ? `${sample.covers.suite} > ${title}` : title;
  const basePrefix = sample.covers.prefix ?? "test_case_";
  const items: NonNullable<BoardSampleScene["groupTests"]>["items"] = [];

  if (sample.id === "wc-emoji") {
    for (const title of DEMO_WIDE_EMOJI_TESTS.failed.slice(0, failed)) {
      if (items.length < MAX_SAMPLE_GROUP_TESTS) items.push({ name: qualify(title), status: "failed" });
    }
    for (const title of DEMO_WIDE_EMOJI_TESTS.skipped.slice(0, skipped)) {
      if (items.length < MAX_SAMPLE_GROUP_TESTS) items.push({ name: qualify(title), status: "skipped" });
    }
    for (const title of DEMO_WIDE_EMOJI_TESTS.passed.slice(0, passed)) {
      if (items.length < MAX_SAMPLE_GROUP_TESTS) items.push({ name: qualify(title), status: "passed" });
    }
    return { items, remaining: Math.max(0, total - items.length) };
  }

  for (let i = 0; i < failed && items.length < MAX_SAMPLE_GROUP_TESTS; i += 1) {
    const title = i === 0 && sample.result?.name && sample.result.status === "failed"
      ? sample.result.name
      : `${basePrefix}fail_${i + 1}`;
    items.push({ name: qualify(title), status: "failed" });
  }
  for (let i = 0; i < skipped && items.length < MAX_SAMPLE_GROUP_TESTS; i += 1) {
    items.push({ name: qualify(`${basePrefix}skip_${i + 1}`), status: "skipped" });
  }
  for (let i = 0; i < passed && items.length < MAX_SAMPLE_GROUP_TESTS; i += 1) {
    items.push({ name: qualify(`${basePrefix}case_${i + 1}`), status: "passed" });
  }
  return { items, remaining: Math.max(0, total - items.length) };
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
