import {
  getUiLocale,
  parseUiLocale,
  setUiLocale,
  type UiLocale,
} from "../state/locale.js";

export { getUiLocale, parseUiLocale, setUiLocale, type UiLocale };

const TASK_STATE_LABELS_EN: Readonly<Record<string, string>> = {
  queued: "queued",
  working: "working",
  reviewing: "reviewing",
  waiting: "waiting",
  ready: "ready",
  landing: "merging",
  landed: "merged",
  failed: "failed",
  interrupted: "interrupted",
  cancelled: "cancelled",
  discarded: "discarded",
};

const TASK_STATE_LABELS_ZH: Readonly<Record<string, string>> = {
  queued: "排队中",
  working: "进行中",
  reviewing: "审查中",
  waiting: "等待中",
  ready: "就绪",
  landing: "正在合并",
  landed: "已合并",
  failed: "失败",
  interrupted: "已中断",
  cancelled: "已取消",
  discarded: "已丢弃",
};

function formatTaskStateEn(state: string): string {
  return TASK_STATE_LABELS_EN[state] ?? state;
}

function formatTaskStateZh(state: string): string {
  return TASK_STATE_LABELS_ZH[state] ?? state;
}

export const STRINGS_EN = {
  mergeWait: {
    line: "Merges when checks pass",
    lineAfter: (taskNumber: number) => `Merges when checks pass, after #${taskNumber}`,
    takeBack: "Take back",
    takeBackTitle: "Take back your Merge click",
    takeBackFailed: "Couldn't take the merge back. Try again.",
    checkedAgain: "Checks run again, then you can merge",
    alreadyStarted: "The merge has already started.",
    sectionTitle: "Merging by itself",
    status: "Merge queued",
    fittingToTask: (taskNumber: number) => `Fitting to #${taskNumber}'s changes`,
    resolvingConflict: "Resolving merge conflict",
    clickAgainAfterRepair: "Won't merge automatically — click Merge again when Ready.",
    conflictResolved: "Conflict resolved and checked again — click Merge once more.",
    fallback: (reason: string) => `Didn't merge by itself: ${reason}.`,
    reasons: {
      checks_incomplete: "some checks were skipped or couldn't run",
      checks_failed: "the new checks failed",
      conflict: "it conflicts with the target branch",
      not_approved: "the coordinator didn't approve it",
      acceptance_failed: "acceptance didn't pass",
      worker_changed: "the worker had to change something",
      new_message: "the Task got a new message",
      interrupted: "the Task stopped before it could merge",
    },
  },
  chain: {
    onTopOf: (taskNumber: number) => `On top of #${taskNumber}`,
    mergeFirst: (taskNumber: number) => `Merge #${taskNumber} first`,
    mergeFirstExplain: (taskNumber: number) =>
      `Builds on #${taskNumber}. Merge #${taskNumber} first.`,
    mergeLineButton: (firstNumber: number, lastNumber: number) =>
      `Merge #${firstNumber} to #${lastNumber}`,
    mergeLineBusy: "Merging line…",
    mergingInOrder: "Merging in order",
    mergingInOrderProgress: (current: number, total: number) =>
      `Merging in order, ${current} of ${total}`,
    readyLineTitle: (count: number) => `${count} Tasks, merged in order`,
    mergeLineHeading: (count: number) => `${count} commits in order`,
    mergeLineConfirm: (firstNumber: number, lastNumber: number) =>
      `Merge #${firstNumber} to #${lastNumber}`,
    mergeLineClose: "Close",
    mergeLineMoreBelow: "Scroll down for more",
    mergeLineUnsavedBlock:
      "Save or cancel your commit message edit before merging the line.",
    dependencyWait: {
      ready: (taskNumber: number) => `Waiting for #${taskNumber} to be Ready`,
      merge: (taskNumber: number) => `Waiting for #${taskNumber} to merge`,
      changed: (taskNumber: number) => `#${taskNumber} changed; waiting for checks`,
      line_full: (taskNumber: number) => `Line full · waiting for #${taskNumber} to merge`,
      project_full: (taskNumber: number) =>
        `Project limit reached · waiting for #${taskNumber} to merge`,
      blocked: (taskNumber: number) => `Blocked by #${taskNumber}`,
    },
    disabled: {
      confirmation_required: (taskNumber: number) =>
        `Can't merge the line in one click: #${taskNumber} needs confirmation.`,
      not_ready: (taskNumber: number) =>
        `Can't merge the line yet: #${taskNumber} isn't Ready.`,
      not_approved: (taskNumber: number) =>
        `Can't merge the line yet: #${taskNumber} isn't approved.`,
      base_changed: (taskNumber: number) =>
        `Can't merge the line yet: #${taskNumber} needs a rebuild.`,
      busy: (taskNumber: number) =>
        `Can't merge the line right now: #${taskNumber} is busy.`,
    },
    stop: {
      title: "Line merge stopped",
      mergedSome: (numbers: readonly number[]) =>
        `Merged ${numbers.map(n => `#${n}`).join(", ")}.`,
      mergedNone: "Nothing merged.",
      stoppedAt: (taskNumber: number, reason: string) =>
        `Stopped at #${taskNumber}: ${reason}`,
      reasons: {
        candidate_changed: "its candidate changed; review it and click Merge again.",
        not_ready: "it is no longer Ready.",
        confirmation_required: "it needs your confirmation.",
        target_moved: "the target branch moved; click Merge again once it's ready.",
        interrupted: "the merge was interrupted.",
        land_refused_fallback: "Merge was refused.",
      },
      restReady: "The rest stays Ready and needs a new click.",
    },
    diffScope: {
      label: "Diff scope",
      thisTask: "This Task",
      wholeLine: "Whole line",
      showingTaskOnTopOf: (taskNumber: number, belowNumber: number) =>
        `Showing #${taskNumber}'s changes alone, on top of #${belowNumber}.`,
      showingTaskAlone: (taskNumber: number) =>
        `Showing #${taskNumber}'s changes alone.`,
      showingWholeLine: (taskNumber: number, targetBranch: string, shortBaseSha: string) =>
        `Showing the whole line up to #${taskNumber} against ${targetBranch} (@${shortBaseSha}).`,
    },
  },
  waiting: {
    minutes: (minutes: number) => `waiting ${minutes} min`,
    hours: (hours: number, minutes: number) => minutes ? `waiting ${hours} h ${minutes} min` : `waiting ${hours} h`,
    days: (days: number) => `waiting ${days} d`,
    project: (count: number) => `${count} waiting for you`,
    readyLabel: "Ready to merge",
    withoutFeatureTitle: "Not tied to a feature",
    notRunning: "not running",
  },
  notifications: {
    label: "Notify me when something waits for me",
    hint: "For this browser. Shown only while Yggdrasill is open in a tab that you are not looking at.",
    denied: "The browser blocks notifications for this page. Allow them in the site settings next to the address, then turn this on.",
    unanswered: "The browser did not allow notifications. Turn this on again and choose Allow.",
    unsupported: "This browser can't show notifications here. Use a browser that supports them.",
    separator: " · ",
    kinds: {
      approvals: (count: number) => count === 1 ? "An approval is needed" : `${count} approvals are needed`,
      questions: (count: number) => count === 1 ? "A question for you" : `${count} questions for you`,
      ready: (count: number) => count === 1 ? "A Task is ready to merge" : `${count} Tasks are ready to merge`,
    },
  },
  boardEvidence: {
    verification: "Verification",
    revertHeading: "Revert evidence",
    verifyHint: "Run a diagnostic check (reference only)",
    taskRef: (number: number) => `Task #${number}`,
    viaTaskRef: (number: number) => `via Task #${number}`,
    structureProof: (shortSha: string) => `Acceptance (structure) @${shortSha}`,
    revert: {
      en: {
        headline: (sha: string | null, checked: boolean) =>
          `${checked ? "Revert-checked" : "Revert check"}${sha ? ` @${sha}` : ""} (reference only)`,
        unfalsified: "A bound case still passed on the control",
        error: "The revert check encountered an error",
        missing: "Comparable test results were missing",
        declined: "The revert check was declined",
        changed_since: "Changed since the revert check",
      },
      zh: {
        headline: (sha: string | null, checked: boolean) =>
          `${checked ? "已做回退检查" : "回退检查"}${sha ? ` @${sha}` : ""}（仅供参考）`,
        unfalsified: "有绑定的测试用例在回退后仍通过",
        error: "回退检查出错",
        missing: "缺少可比较的测试结果",
        declined: "未执行回退检查",
        changed_since: "回退检查后发生了变更",
      },
    },
  },
  board: {
    rootBreadcrumb: "Board",
    backToBoard: "← Board",
    closeBranchPanel: "Close branch panel",
    closeBranchPanelHint: "Close branch panel (Esc)",
    backToBranch: "Back to branch",
    backToBranchHint: "Back to branch (Esc)",
    backToFeature: "Back to feature",
    backToFeatureHint: "Back to feature (Esc)",
    escHintTitle: "Press Escape to zoom out",
    moveButton: "Move",
    moveFeatureHint: "Move feature (M)",
    moveDialog: {
      title: (feature: string) => `Move “${feature}”`,
      hint: "Choose a free place, or another feature to swap with. Arrow keys and Enter work too, Esc cancels.",
      close: "Close",
      cancel: "Cancel",
      places: "Places",
      current: "Current",
      swap: "Swap",
      swapWith: (feature: string) => `Swap with ${feature}`,
      nextPlace: "Next place",
      emptyPlace: "Empty place",
    },
    unsortedBranch: "Unsorted",
    views: {
      tree: "Tree",
      graph: "Graph",
    },
    lenses: {
      all: "All",
      attention: "Attention",
    },
    actions: {
      runTests: "Run tests",
      runningTests: "Running tests…",
      markAsRead: "Mark as read",
      draftBoard: "Draft board",
      rearrange: "Re-arrange",
      askAgent: "Ask an agent",
    },
    composer: {
      placeholder: "Message coordinator… (#n for a Task)",
      sentToCoordinator: "Sent to coordinator",
      sentToTask: (taskNumber: number) => `Sent to #${taskNumber}`,
      waitingForCoordinator: (count: number) =>
        count === 1
          ? "1 message waiting for coordinator"
          : `${count} messages waiting for coordinator`,
      openConversation: "Open conversation",
      coordinatorReplyLabel: "Coordinator",
      coordinatorQuestionLabel: "Coordinator asked",
    },
    counts: {
      failed: "Failed",
      stale: "Stale",
      untested: "Untested",
      notRunYet: "Not run yet",
      noTest: "No test",
      passed_verified: "Verified",
      passed_unfalsified: "Passed",
      changed: "Changed",
      active: "Active",
      unmapped: "Unmapped",
      deferred: "Deferred",
    },
    attentionTags: {
      failed: "failed",
      stale: "stale",
      untested: "untested",
      changed_since_seen: "changed",
      active: "active",
      pending_decision: "needs you",
    },
    railTitles: {
      attention: "Needs your attention",
      sinceLastSeen: "Since you last looked",
      workingNow: "Working now",
      checkNext: "Check next",
      dependsOn: "Depends on",
      behaviours: "Expected behaviours",
      samples: "Samples",
      paths: "Paths",
    },
    layers: {
      fact: "fact",
      hypothesis: "unverified",
      verdict: "decided by human",
    },
    reasons: {
      test_changed_since_binding: "The test changed after it was bound.",
      test_changed_since_run: "The test changed after it ran.",
      feature_code_changed_since_run: "The feature code changed after the test ran.",
      run_had_uncommitted_changes: "The test run included uncommitted changes.",
      no_test_bound: "No test is bound to this sample.",
      not_in_last_run: "The test was absent from the last run.",
      result_not_located: "The test ran, but its result can't be tied to this file.",
      skipped: "The test was skipped.",
      no_run_yet: "The tests have not run yet.",
      deferred: "Deferred.",
    },
    railEmpty: {
      nothingNeedsYou: "No decisions pending",
      noBranchFeatures: "No features on this branch.",
      noBehaviours: "No expected behaviours recorded.",
      noSamples: "No samples attached to this feature.",
      noPaths: "No paths mapped.",
      noHistory: "No run history recorded for this sample.",
    },
    railControls: {
      showMore: (count: number) => `Show ${count} more`,
      showFewer: "Show fewer",
      moreCommits: (count: number) => `+${count} more ${count === 1 ? "commit" : "commits"}`,
      moreRelations: (count: number) => `${count} more`,
      evidence: "Evidence",
      quoteMissing: "Quote missing from this file",
      recheckRelation: "This relation needs rechecking.",
      noRelations: "There are no relations on this board yet.",
      jumpToSession: "Jump to session in Chat mode",
    },
    l2: {
      example: "Example",
      input: "Input",
      output: "Output",
      reasons: "Reasons",
      failureMessage: "Failure message",
      testSource: "Test source",
      sourceNotFound: "Source not found.",
      historyHeading: (count: number) => `History (${count})`,
      verify: "Verify",
      verifying: "Verifying…",
      startingVerification: "Starting verification…",
      verifyRunningNote: (head: string, base: string) => `Verifying @${head} against @${base}…`,
      verifyAlreadyRunning: "Verification is already running.",
      loadErrorTitle: "Could not load sample",
      loading: "Loading sample…",
      retry: "Retry",
      failureKinds: {
        errorLabel: "Error (did not reach assertion)",
        errorDescription: "Error — the test threw an error and did not reach its assertion.",
        assertionLabel: "Assertion failure",
        assertionDescription: "Assertion failure — the test reached its assertion and failed.",
      },
      historyResult: {
        passed: "passed",
        failed: "failed",
        skipped: "skipped",
        error: "error (did not reach assertion)",
        assertion: "assertion failure",
      },
    },
    commits: (count: number) => `+${count} ${count === 1 ? "commit" : "commits"}`,
    changedSinceSeen: "Changed since you last looked",
    failedSinceSeen: "Failed since you last looked",
    testFailed: "The test failed.",
    featureCount: (count: number) => `${count} ${count === 1 ? "feature" : "features"}`,
    branchPassedSamples: (count: number) =>
      `${count} ${count === 1 ? "sample" : "samples"} passed`,
    branchVerifiedSamples: (count: number) => `${count} with independent proof`,
    branchNotRunYet: (count: number) => `${count} not run yet`,
    branchNoTest: (count: number) => `${count} without a test`,
    plannedSample: (numbers: readonly number[]) =>
      `Planned · ${numbers.map(number => `Task #${number}`).join(", ")}`,
    branchStatusCount: (
      count: number,
      status: "failed" | "stale" | "untested" | "passed_verified" | "passed_unfalsified",
    ) =>
      status === "passed_verified"
        ? `${count} verified ${count === 1 ? "sample" : "samples"}`
        : status === "passed_unfalsified"
          ? `${count} passed`
          : `${count} ${status}`,
    tally: ({
      withoutTest,
      failed,
      passed,
      skipped,
      unlinked,
    }: {
      withoutTest?: number;
      failed?: number;
      passed?: number;
      skipped?: number;
      unlinked?: number;
    }) =>
      [
        withoutTest && `${withoutTest} without a test`,
        failed && `${failed} failed`,
        passed && `${passed} passed`,
        skipped && `${skipped} skipped`,
        unlinked && `${unlinked} not linked`,
      ]
        .filter(Boolean)
        .join(" · "),
    sampleGroup: {
      heading: "Test group",
      allTestsInFile: (file: string) => `All tests in ${file}`,
      otherTestsInFile: (file: string) => `Other tests in ${file}`,
      classLabel: (name: string) => `class ${name}`,
      suiteLabel: (name: string) => `suite ${name}`,
      prefixLabel: (prefix: string) => `prefix ${prefix}`,
      totalTests: (count: number) => `${count} ${count === 1 ? "test" : "tests"}`,
      failedOfTotal: (failed: number, total: number) =>
        total === 1 ? "1 test failed" : `${failed} of ${total} tests failed`,
      allPassed: (count: number) => `${count} ${count === 1 ? "test" : "tests"} passed`,
      allSkipped: (count: number) => `${count} ${count === 1 ? "test" : "tests"} skipped`,
      passedAndSkipped: (passed: number, skipped: number) =>
        `${passed} passed · ${skipped} skipped`,
      failedCount: (count: number) => `${count} failed`,
      skippedCount: (count: number) => `${count} skipped`,
      passedCount: (count: number) => `${count} passed`,
      failedLabel: "Failed",
      skippedLabel: "Skipped",
      passedTestsToggle: (count: number) =>
        count === 1 ? "Show 1 passed test" : `Show ${count} passed tests`,
      moreTests: (count: number) => `and ${count} more`,
      unverifiedHint: "Tests pass, without independent acceptance proof.",
    },
    statusSentenceNotRunYet: (count: number, total: number) =>
      `${count} of ${total} ${total === 1 ? "sample" : "samples"} ${count === 1 ? "has" : "have"} not run yet.`,
    statusSentenceNoTest: (count: number, total: number) =>
      `${count} of ${total} ${total === 1 ? "sample" : "samples"} ${count === 1 ? "has" : "have"} no test.`,
    statusSentence: (
      count: number,
      total: number,
      status: "failed" | "stale" | "untested" | "passed_verified" | "passed_unfalsified",
      explanation?: string,
    ) => {
      const phrase =
        status === "passed_unfalsified"
          ? "passed without independent acceptance proof"
          : status === "passed_verified"
            ? "passed and earned verification"
            : status === "failed"
              ? "failed"
              : `${count === 1 ? "is" : "are"} ${status}`;
      const subject = `${count} of ${total} ${total === 1 ? "sample" : "samples"} ${phrase}`;
      return explanation
        ? `${subject}: ${explanation[0]!.toLowerCase()}${explanation.slice(1)}`
        : `${subject}.`;
    },
    lastRun: (run: {
      commit: string;
      startedAtLabel: string;
      exitCode: number | null;
      timedOut?: boolean;
      timeoutSec?: number;
      error?: string;
      resultCount: number;
      omitResultCount?: boolean;
    }) => {
      const results = run.omitResultCount
        ? null
        : `${run.resultCount} ${run.resultCount === 1 ? "result" : "results"}`;
      const outcome = run.timedOut
        ? `timed out${run.timeoutSec === undefined ? "" : ` after ${run.timeoutSec} s`}`
        : run.exitCode
          ? `failed (exit ${run.exitCode})`
          : run.error
            ? "failed"
            : run.exitCode === null
              ? "did not finish"
              : "completed";
      const base = [
        `Last run ${outcome}`,
        run.commit.slice(0, 7),
        run.startedAtLabel,
        results,
      ]
        .filter(Boolean)
        .join(" · ");
      return run.error ? `${base} · ${run.error}` : base;
    },
    disabledReasons: {
      testsRunning: "Tests are already running.",
      noBaseCommit: "No first-parent base for this feature. Provide a base commit",
      verifyRunning: "Verification is already running.",
      noTestCommand: "No test command is configured.",
      noCommit: "There is no project commit to mark.",
      hostCheckRunning: "A host check is running.",
      mergeBlocked: "Open the Task to see what blocks Merge.",
      groupNoProof: "A group of tests gets no independent proof.",
    },
    empty: {
      noProjectBody: "Add a local Git repository to view its feature board.",
      loadingTitle: "Loading board…",
      loadingBody: (projectName: string) => `Fetching board scene for ${projectName}.`,
      noBoardTitle: (projectName: string) => `No board for ${projectName}`,
      noBoardBody:
        "Board mode maps your project's features, expected behaviours, and live test samples.",
      noBoardHint:
        "Draft the board with your coordinator agent to get started. The Board stays on this computer until you choose to share it.",
      draftBoard: "Draft the board",
      draftMessage: "Draft the board and bind existing tests.",
      draftSendingButton: "Sending…",
      draftWaitingButton: "Waiting for the coordinator…",
      draftQueuedButton: "Queued for the coordinator…",
      draftRunningButton: "Drafting…",
      draftOutlineProgress:
        "First the outline after about a minute, then branch by branch with its tests.",
      draftBranchesProgress: "Drafting branch by branch with its tests…",
      refresh: "Refresh",
      loadErrorTitle: "Could not load board",
      unknownError: "Unknown error",
      noFeaturesTitle: "No features on this board yet",
      noFeaturesBody:
        "Draft the board with your coordinator agent to map user-visible features and bind live tests.",
    },
    noRunsYet: "No test runs yet",
    runningTestsMeta: "Running tests…",
    verifyingSampleMeta: "Verifying sample…",
    updatingAfterMerge: "Updating board…",
    graphHelpSummary: (shown: number, total: number) =>
      `Arrows point to what to check. ${shown} of ${total} relations shown.`,
    graphHelpShortcutSuffix: "reads a focused feature’s relations.",
    m8: {
      titles: {
        needsYou: "Needs you",
        readyToMerge: "Ready to merge",
        waitingForYou: "Waiting for you",
        comingUp: "Coming up",
        alsoAffects: "Also affects",
        upcomingMarker: "Planned work coming up",
        projectWide: "Project-wide",
        coordinator: "Coordinator",
      },
      review: {
        approved: "Review approved",
        concern: "Review raised a concern",
        not_reviewed: "Not reviewed",
      },
      checksPartial: (skipped: number) => `Checks passed · ${skipped} skipped`,
      hostCheckPassed: "host check passed",
      acceptance: (
        outcome: "pass" | "fail" | "error" | "infra_error",
        counts: { pass: number; fail: number; error: number },
      ) => {
        const total = counts.pass + counts.fail + counts.error;
        if (outcome === "pass") return `Acceptance passed · ${counts.pass}/${total}`;
        if (outcome === "fail") {
          return `Acceptance failed · ${counts.fail + counts.error} of ${total} not passing`;
        }
        return outcome === "error" ? "Acceptance errored" : "Acceptance could not run";
      },
      baseBehind: (count: number) =>
        `Base is ${count} ${count === 1 ? "commit" : "commits"} behind`,
      overdue: "Waiting for Merge longer than expected",
      confirm: {
        confirmAcceptanceFailed: () => "Merge even though acceptance failed",
        confirmChecksUnavailable: () => "Merge without checks",
        confirmPartialChecks: (skipped: number, newSkips?: number) =>
          newSkips
            ? `Merge with ${newSkips} ${newSkips === 1 ? "test" : "tests"} newly skipped or missing`
            : `Merge with ${skipped} skipped ${skipped === 1 ? "check" : "checks"}`,
      },
      upcomingState: {
        queued: "Queued",
        waiting: "Waiting for dependencies",
      },
      blocker: (number: number, state: "failed" | "cancelled" | "discarded") =>
        `Task #${number} ${state}`,
      confirmationsHeading: "Merge confirmations",
      acceptConfirmationsHint: "Accept all confirmations to merge.",
      emptyAnswerError: "Enter an answer first.",
      dependsOnPrefix: "After",
      unscopedLabel: "Project-wide",
      actionFailedFallback: "Action failed.",
      zoomToFeatureLabel: "Open feature",
      diffLinkLabel: "Diff",
    },
  },
  acceptance: {
    label: "Acceptance",
    passed: "passed",
    failing: (count?: number) => (count && count > 0 ? `failing (${count})` : "failing"),
    infraError: "infrastructure error",
    notRun: "not run",
    checking: "checking",
    stalled: "stalled",
    exposed: "exposed",
    isolation: {
      separated: "separated",
      "in-process": "in-process",
    },
    base: "Base report",
    counts: (pass: number, fail: number, error: number) =>
      `${pass} passed · ${fail} failed · ${error} errors`,
    confirm: (count?: number) =>
      `Acceptance failing${count && count > 0 ? ` (${count})` : ""}. Merge anyway? This will not be verified and the affected features will be flagged.`,
    confirmInfraError:
      "Acceptance hit an infrastructure error. Merge anyway? This will not be verified and the affected features will be flagged.",
    landAnyway: "Merge anyway",
    forceLanded: "Force-merged · acceptance failing",
    provenance: "Acceptance-verified",
    noProof: "Acceptance verification withheld",
    structureProof: "structure",
    concern: (number: number, count?: number) =>
      `Task #${number} force-merged · acceptance failing${count && count > 0 ? ` (${count})` : ""}`,
    defaultImage: "Default image",
    setupCommands: "Setup commands",
    setupCommand: (row: number) => `Setup command ${row}`,
    addCommand: "Add setup command",
    removeCommand: (row: number) => `Remove setup command ${row}`,
    network: "Setup network",
    bridge: "Bridge",
    none: "None",
    cacheMounts: "Read-only cache mounts",
    hostPath: "Host path",
    containerPath: "Container path",
    addMount: "Add cache mount",
    removeMount: (row: number) => `Remove cache mount ${row}`,
    invalidImage: "Enter a valid acceptance image name.",
    invalidMount: "Enter absolute host and container paths for each cache mount.",
  },
  shell: {
    brand: "Yggdrasill",
    modes: {
      conversation: "Conversation",
      board: "Board",
    },
    unreadReplies: "Unread coordinator replies",
    connection: {
      Connected: "Connected",
      Connecting: "Connecting…",
      Reconnecting: "Reconnecting…",
      Restarted: "Disconnected",
      Unauthorized: "Disconnected",
      Demo: "Demo stub",
    },
    serverNotReachableBanner: "Server not reachable — retrying…",
    serverRestartedBanner: "Signed out. Open the link printed in the terminal.",
    unauthorizedBanner: "Signed out. Open the link printed in the terminal.",
    disconnectedLabel: "Disconnected",
    disconnectedLastKnown: (label: string) => `Last known: ${label}`,
    disconnectedWorkingGroup: "Last seen working (disconnected)",
    disconnectedCoordinatorTitle: "Disconnected — server status unknown",
    launchTokenTitle: "Sign in",
    launchTokenBody: "Open the link printed in the terminal.",
    openDemoPreview: "Open demo preview",
    noProjectTitle: "No project selected",
    noProjectBody: "Add a local Git repository to start a project conversation and feature board.",
    addProjectCta: "+ Add project",
    loadingProject: "Loading project conversation…",
    m8BackendUnavailableTitle: "Project conversation unavailable",
    m8BackendUnavailableBody:
      "This server does not expose the project conversation API yet. Past sessions and runs remain readable in Settings → History, or you can open the demo preview.",
    openSettings: "Settings",
    openTaskPanel: "Task panel",
    closeRightPanel: "Close panel",
    inspectorPanelLabel: "Inspector panel",
    retry: "Retry",
  },
  sidebar: {
    projectsHeading: "Projects",
    addProject: "Add project",
    tasksHeading: "Tasks",
    noTasks: "No tasks yet.",
    groups: {
      needs_you: "Needs you",
      working: "Working",
      up_next: "Up next",
      ready: "Ready",
      done: "Done",
      closed: "Closed",
      discarded: "Closed",
    },
    settingsButton: "Settings",
    expandSidebar: "Expand sidebar",
    collapseSidebar: "Collapse sidebar",
    railNavLabel: "Sidebar navigation",
    sidebarLabel: "Project sidebar",
    drawerLabel: "Expanded sidebar drawer",
  },
  coordinator: {
    pickerTitle: "Choose a coordinator for this project",
    pickerSubtitle:
      "Every project has one conversation driven by a coordinator with read-only repo access and MCP Board/Task tools. Pick a compatible profile to begin (no default is pre-selected).",
    noProfilesAvailable: "No MCP-compatible profiles are available yet.",
    startCoordinator: "Start coordinator",
    startingCoordinator: "Starting…",
    noCoordinatorBadge: "No coordinator",
    coordinatorPrefix: "Coordinator:",
    providerChangeTitle: "Switch coordinator provider?",
    providerChangeBody:
      "Switching providers starts a fresh coordinator session with a bounded project briefing (instructions, decisions, Board summary, open Tasks, and recent turns).",
    switchFrom: "From",
    switchTo: "To",
    confirmSwitch: "Confirm switch",
    cancelSwitch: "Cancel",
    incompatibleMcp: "Agent does not support MCP",
    unavailableAgent: "Agent unavailable",
    statusPrefix: "Status",
    notRunningStatus: "Not running",
    interruptedStatus: "Interrupted · Not running",
    nextMessageStartsHint: "Your next message starts the coordinator.",
    interruptedNextMessageHint:
      "Interrupted — not running. Your next message starts the coordinator.",
    quotaExhaustedTitle: "Coordinator quota exhausted",
    quotaModelLabel: "Model:",
    quotaResetsLabel: "Limit resets:",
    quotaSinceLabel: "Limit reached:",
    quotaHints: {
      choose_another_model: "Choose another agent or model in the agent settings",
    },
  },
  conversation: {
    loadEarlier: "Load earlier messages",
    loadingEarlier: "Loading earlier…",
    loadEarlierFailed: "Failed to load earlier messages",
    emptyTitle: "Conversation ready",
    emptyBody:
      "Ask the coordinator to explore the codebase, update the Board, or spin up background Tasks.",
    composerPlaceholder:
      "Message coordinator… (start with #n to route to a Task, Enter to send, Shift+Enter for newline)",
    send: "Send",
    sending: "Sending…",
    stop: "Stop",
    stopping: "Stopping…",
    stoppedSummary: (workingTaskNumbers: readonly number[], runningAcceptanceChecks: number) => {
      const taskPart =
        workingTaskNumbers.length === 1
          ? `Task #${workingTaskNumbers[0]}`
          : workingTaskNumbers.length > 1
            ? `Tasks ${workingTaskNumbers.map(n => `#${n}`).join(", ")}`
            : null;
      const checkPart =
        runningAcceptanceChecks === 1
          ? "1 acceptance check"
          : runningAcceptanceChecks > 1
            ? `${runningAcceptanceChecks} acceptance checks`
            : null;
      if (taskPart && checkPart) {
        return `Stopped. ${taskPart} and ${checkPart} keep running.`;
      }
      if (taskPart) {
        return workingTaskNumbers.length === 1
          ? `Stopped. ${taskPart} keeps running.`
          : `Stopped. ${taskPart} keep running.`;
      }
      if (checkPart) {
        return runningAcceptanceChecks === 1
          ? `Stopped. ${checkPart} keeps running.`
          : `Stopped. ${checkPart} keep running.`;
      }
      return "Stopped.";
    },
    alreadyStoppedNotice: "Already stopped.",
    stopFailedGeneric: "Could not stop the coordinator turn.",
    dismissNotice: "Dismiss notice",
    destinationToCoordinator: "Send to Coordinator",
    destinationRouteToTask: (taskNumber: number) => `Route to #${taskNumber}`,
    destinationReadyResetWarning: "Sending resets its Ready result.",
    destinationTaskNotFoundNote: "Task does not exist.",
    taskNotFoundError: (taskNumber: number) => `Task #${taskNumber} does not exist.`,
    retrySend: "Try again",
    sendFailedRestarted:
      "Could not send message because this browser is signed out. Open the link printed in the terminal.",
    sendFailedUnreachable:
      "Could not send message — the server is not reachable. Check that Yggdrasill is running, then try again.",
    sendFailedGeneric: "Could not send message. Try again.",
    youLabel: "You",
    coordinatorLabel: "Coordinator",
    streamingLabel: "Streaming",
    disconnectedStreamingLabel: "Disconnected",
    interruptedLabel: "Interrupted",
    stoppedMessage: "Stopped, won't be answered",
    heldMessage: "Held, goes along with your next message",
    queuedMessage: "Queued, the coordinator gets to it soon",
    replyToQuestionTag: "Answer to question",
    pendingApprovalMessageTag: "Pending permission reminder",
    pendingApprovalJumpHint: "Use the option buttons on the pending approval card below.",
    yesNudgeTitle: "Permission requires clicking an option button",
    yesNudgeBody:
      "Typed \"yes\" replies cannot grant tool permissions. Click an option on the pending approval card instead.",
    jumpToApprovalCard: "Jump to approval card",
    sendAsTextAnyway: "Send as message anyway",
    dismissNudge: "Dismiss",
    closedTaskOfferTitle: (taskNumber: number, taskTitle?: string) =>
      taskTitle
        ? `Task #${taskNumber} (${taskTitle}) cannot accept messages`
        : `Task #${taskNumber} cannot accept messages`,
    closedTaskReason: (taskNumber: number, state: string) =>
      `Task #${taskNumber} is ${formatTaskStateEn(state)} and cannot accept new messages.`,
    closedTaskGenericReason: (taskNumber: number) =>
      `Task #${taskNumber} cannot accept messages in its current state.`,
    closedTaskOfferHint:
      "Send the same message to the coordinator instead, or keep editing.",
    sendToCoordinatorInstead: "Send to Coordinator",
    keepEditing: "Keep editing",
    anchorRemoveLabel: "Remove Board anchor",
    historicalAnchorNote: "Historical reference",
    anchorRevPrefix: "rev",
  },
  cards: {
    kinds: {
      task_created: "Task created",
      task_routed: "Routed message",
      task_ready: "Ready to merge",
      task_failed: "Task failed",
      task_stalled: "Attention · stalled",
      task_base_behind: "Base behind",
      approval: "Approval required",
      question: "Question",
      acceptance_blocked: "Hidden acceptance",
      task_landed: "Merged",
      task_worker_finished: "Worker finished · integration pending",
    },
    inspectTask: "Open Task",
    overlapWarning: "Overlapping Board feature paths",
    routedChipPrefix: "→",
    reassignedFrom: "Reassigned from",
    reassignButton: "Reassign",
    reassignToLabel: "Reassign queued message to:",
    confirmReassign: "Move",
    cancelReassign: "Cancel",
    deliveryLabels: {
      queued: "Queued",
      delivered: "Delivered",
      cancelled: "Cancelled",
      failed: "Failed",
    },
    checksPassed: "Checks passed",
    checksPartial: "Partial checks",
    checksUnavailable: "Checks unavailable",
    landButton: "Merge",
    diffButton: "Diff",
    checksButton: "Checks",
    rebaseRetestButton: "Rebase & retest",
    discardButton: "Discard",
    cancelTaskButton: "Cancel task",
    supersededReason: "Superseded by a newer candidate",
    supersededCardReason: "Superseded by a newer update",
    alreadyLandedReason: "Already merged",
    landingInProgressReason: "Merging in progress",
    hostCheckRunningReason: "Host check running…",
    taskUnavailableReason: "Task unavailable",
    notReadyReason: "Task is no longer ready",
    landRefusedTitle: "Merge refused",
    landRefusedCandidateLabel: "Candidate",
    landRefusal: {
      pathSeparator: ", ",
      pathsWithMore: (paths: string, remaining: number) => `${paths} and ${remaining} more`,
      localChangesTracked: (paths: string) =>
        `The checkout has local changes in ${paths}. Commit or move these changes, then click Merge again.`,
      localChangesTrackedNoPaths:
        "The checkout has local changes. Commit or move these changes, then click Merge again.",
      localChangesUntracked: (paths: string) =>
        `The checkout has local files in ${paths}. Move these files out of the checkout, then click Merge again.`,
      localChangesUntrackedNoPaths:
        "The checkout has local files. Move these files out of the checkout, then click Merge again.",
      ignoredOverlap: (paths: string) =>
        `Merge would overwrite ignored local files (${paths}). Move them out of the checkout, then click Merge again.`,
      ignoredOverlapNoPaths:
        "Merge would overwrite ignored local files. Move them out of the checkout, then click Merge again.",
      wrongBranch: (currentBranch: string, expectedBranch: string) =>
        `The checkout is on branch ${currentBranch}. Switch to ${expectedBranch}, then click Merge again.`,
      wrongBranchDetached: (expectedBranch: string) =>
        `The checkout is not on a branch. Switch to ${expectedBranch}, then click Merge again.`,
      wrongBranchUnknown:
        "The checkout is on the wrong branch. Switch to the target branch, then click Merge again.",
      gitOperation:
        "Finish the Git operation in the checkout, then click Merge again.",
      hiddenIndex: (paths: string) =>
        `Git skips changes to ${paths}. Set Git to check these files again, then click Merge again.`,
      hiddenIndexNoPaths:
        "Git skips changes to some files in the index. Set Git to check them again, then click Merge again.",
      conflicts: (paths: string) =>
        `Resolve the Git conflicts in ${paths}, then click Merge again.`,
      conflictsNoPaths:
        "Resolve the Git conflicts in the checkout, then click Merge again.",
      recoveryNeeded: (paths: string) =>
        `The last Merge was interrupted. Check ${paths} in the checkout, then click Merge again.`,
      recoveryNeededNoPaths:
        "The last Merge was interrupted. Check the branch, index, and files in the checkout, then click Merge again.",
      candidateChanged:
        "The Task has a newer candidate since you clicked Merge. Review the latest candidate, then click Merge again.",
    },
    mergeRebuildingTitle: "Rebuilding",
    mergeRebuildingNotice: (targetBranch: string) =>
      `${targetBranch} moved since this was checked. Rebuilding and retesting; click Merge again when it's ready.`,
    openLandButton: "Open Merge",
    conflictMarkersBadge: "Conflict markers",
    conflictMarkersTipLabel: "Worker tip",
    conflictMarkersSummary: (count: number) =>
      `Conflict markers were left in ${count} ${count === 1 ? "file" : "files"}`,
    conflictMarkersOverflow: (count: number) =>
      `+${count} more ${count === 1 ? "file" : "files"}`,
    stallReasons: {
      no_activity: "No worker activity for 3+ minutes",
      waiting_overdue: "Waiting state unanswered for 5+ minutes",
      ready_overdue: "Ready to merge for 30+ minutes",
    },
    stallCleared: "Cleared",
    stallSince: (time: string) => `Since ${time}`,
    baseBehindSummary: (branch: string, count: number) =>
      `${branch} advanced by ${count} commit${count === 1 ? "" : "s"}`,
    approvalResolved: "Resolved",
    approvalCancelled: "Cancelled",
    approvalAlwaysConfirmTitle: "Allow without asking again?",
    approvalAlwaysConfirmProceed: "Confirm",
    approvalAlwaysConfirmBack: "Back",
    approvalOptions: {
      allow_once: "Allow once",
      allow_always: "Always allow",
      reject_once: "Reject once",
      reject_always: "Always reject",
    },
    approvalButtonsOnlyNote: "Choose an option button to resolve (typed replies are ignored).",
    questionPlaceholder: "Type your answer…",
    questionSubmit: "Answer",
    questionDeclineLabel: "Not now",
    questionDeclineAnswer: "Never mind, leave it.",
    questionMoreBelow: "Scroll for more",
    taskConfirmationQuestion: (title: string) => `Start another Task, “${title}”?`,
    taskConfirm: "Confirm",
    taskDecline: "Decline",
    taskConfirmed: "Confirmed",
    taskDeclined: "Declined",
    questionSubmitting: "Sending…",
    questionAnswered: "Answered",
    questionCancelled: "Cancelled",
    questionSuperseded: "Replaced by your message",
    landedSummary: (branch: string) => `Merged into ${branch}`,
    personInstructionsCount: (count: number) => `Your instructions · ${count}`,
    rebuildingEvent: "The target branch moved. Rebuilding and retesting on the new target.",
    landRefusedMergedLater: "Merged later",
  },
  task: {
    backToBoardInspector: "← Board inspector",
    closeTaskPanel: "Close Task panel",
    status: {
      queued: "Queued",
      working: "Working",
      rebuilding: "Rebuilding",
      reviewing: "Reviewing",
      needsApproval: "Needs approval",
      needsInput: "Needs input",
      waitingOnTask: "Waiting on task",
      ready: "Ready",
      readyUnreviewed: "Ready · Not reviewed",
      readyMergeRefused: "Ready · Merge refused",
      reviewingMergeRefused: "Reviewing · Merge refused",
      baseBehind: (count: number) => `Base behind (${count})`,
      landing: "Merging",
      landed: "Merged",
      failed: "Failed",
      interrupted: "Interrupted",
      coordinatorHandling: "Coordinator handling",
      cancelled: "Cancelled",
      discarded: "Discarded",
    },
    tabs: {
      thread: "Thread",
      diff: "Diff",
      checks: "Checks",
      land: "Merge",
    },
    actions: {
      continue: "Continue",
      continuing: "Continuing…",
      continueMessage: "Continue",
      cancel: "Cancel",
      cancelling: "Cancelling…",
      discard: "Discard",
      discarding: "Discarding…",
      rebaseRetest: "Rebase & retest",
      rebasing: "Rebasing…",
      land: "Merge",
      landing: "Merging…",
    },
    briefHeading: "Brief",
    firstBriefHeading: "First brief",
    briefExpand: "Show full brief",
    briefCollapse: "Show less",
    metadataHeading: "Worktree & Base",
    candidateBaseLabel: "Candidate base",
    dispatchBaseLabel: "Dispatch base",
    effectiveModeLabel: "Mode",
    workerLabel: "Worker",
    waitHeading: "Waiting",
    blockedStatusLabel: "Blocked",
    blockedHeading: "Blocked",
    blockedByPrerequisite: (
      taskNumber: number,
      state: "failed" | "cancelled" | "discarded",
    ) => `Blocked by #${taskNumber} (${state})`,
    blockedDetail: (
      taskNumber: number,
      state: "failed" | "cancelled" | "discarded",
    ) =>
      state === "failed"
        ? `Prerequisite #${taskNumber} failed.`
        : `Prerequisite #${taskNumber} was ${state}.`,
    threadEmpty: "No messages or worker events yet.",
    threadLoading: "Loading task thread…",
    timeline: {
      toolStatus: {
        pending: "pending",
        in_progress: "in progress",
        completed: "completed",
        failed: "failed",
        cancelled: "cancelled",
        interrupted: "interrupted",
      },
      output: "Output",
      thought: "Thought",
      plan: "Plan",
      subagent: "Subagent",
      subagentStatus: { Running: "Running", Done: "Done" },
      sessionStatus: {
        starting: "starting",
        idle: "idle",
        running: "running",
        awaiting_approval: "awaiting approval",
        error: "error",
        closed: "closed",
        interrupted: "interrupted",
      },
      turnEnded: (reason: string) => `Turn ended: ${reason}`,
      stopReasons: {
        end_turn: "end of turn",
        cancelled: "cancelled",
        max_tokens: "max tokens",
        refusal: "refusal",
        error: "error",
      },
    },
    messageBoxPlaceholder: "Message this Task directly… (Enter to send, Shift+Enter for newline)",
    readyFollowupNote: "Sending a follow-up to a ready Task clears its current candidate and starts a new turn.",
    reviewWaitsForLimit: (time: string) => `Review waits for the usage limit, until ${time}`,
    reviewWaitsUntil: (time: string) => `Review at ${time}`,
    reviewStoppedBrief: "Review stopped · next message continues",
    reviewingFollowupNote:
      "Sending a follow-up to a Task under review supersedes the review and starts a new turn.",
    diffEmpty: "No diff patch available yet.",
    diffStatHeading: "Diff stat",
    diffPatchHeading: "Unified diff",
    widenPanel: "Wider",
    narrowPanel: "Narrow",
    widenPanelTitle: "Widen panel for reading",
    narrowPanelTitle: "Restore panel width",
    diff: {
      filesHeading: (count: number) => `${count} ${count === 1 ? "file" : "files"} changed`,
      jumpToFile: (path: string) => `Jump to ${path}`,
      foldFile: (path: string) => `Collapse ${path}`,
      expandFile: (path: string) => `Expand ${path}`,
      binaryBadge: "Binary",
      binaryNotice: "Binary file not shown.",
      renamedWithoutChanges: "Renamed without content changes.",
      modeChangedOnly: "File mode changed.",
      emptyFileNotice: "Empty file.",
      statusAdded: "Added",
      statusDeleted: "Deleted",
      statusRenamed: "Renamed",
      statusCopied: "Copied",
      lockFileTag: "Lock file",
      boardFileTag: "Board",
      unfinishedNotice: "Worker is still writing — this isn't the final diff",
      truncatedNotice: "Diff is large; only the first part is shown.",
    },
    checksEmpty: "No integration checks recorded yet.",
    checksUnavailableTitle: "Checks unavailable",
    checksUnavailableBody:
      "No check command is configured on the Board for this candidate. You can still merge after confirming explicitly.",
    checksPartialTitle: "Partial checks",
    checksPartialBody: (skippedCount: number) =>
      `${skippedCount} test${skippedCount === 1 ? " was" : "s were"} skipped during integration checks. Review the omissions before merging.`,
    checksPartialLandedBody: (skippedCount: number) =>
      `${skippedCount} test${skippedCount === 1 ? " was" : "s were"} skipped during integration checks.`,
    checksCountsLabel: "Results",
    checksFailureKindLabel: "Failure kind",
    checksSetupLabel: "Setup",
    checksCommandLabel: "Command",
    checksCwdLabel: "Working dir",
    checksExitCodeLabel: "Exit code",
    checksTimeoutLabel: "Timeout",
    checksFinishedLabel: "Finished",
    landTitle: "Integration candidate",
    landCandidateSha: "Candidate SHA",
    landTargetBranch: "Target branch",
    landChecksLabel: "Checks",
    landHostCheckLabel: "Host",
    landHostCheckRunningNote:
      "Host check is running on this Mac. Merge, Rebase & retest, discard, and Task messages wait until it finishes.",
    landBaseBehindWarning: (count: number) =>
      `Target branch is ahead by ${count} commit${count === 1 ? "" : "s"}. Rebase & retest is recommended before merging.`,
    landNotReadyNote: (state: string) =>
      `Merging is available when the Task is ready (currently ${formatTaskStateEn(state)}).`,
    landReviewingNote:
      "The coordinator hasn't finished its review. You can still merge this candidate after confirming.",
    landReviewStoppedNote:
      "Review stopped after Stop. Your next message continues it, or you can merge now after confirming.",
    landUnreviewedConfirmTitle: "Not reviewed yet — Merge anyway?",
    landUnreviewedConfirmBody: (shortSha: string) =>
      `The coordinator hasn't reviewed candidate ${shortSha} yet. Confirm merging without waiting for a review verdict.`,
    landUnreviewedConfirmProceed: "Merge anyway",
    landChecksUnavailableConfirmTitle: "Confirm Merge without checks",
    landChecksUnavailableConfirmBody:
      "Checks were not run for this candidate. Confirm merging without automated checks.",
    landConfirmProceed: "Confirm Merge without checks",
    landPartialChecksConfirmTitle: "Confirm Merge with partial checks",
    landPartialChecksConfirmBody: (skippedCount: number, shortSha: string) =>
      `${skippedCount} test${skippedCount === 1 ? " was" : "s were"} skipped for candidate ${shortSha}. Confirm merging with partial check coverage.`,
    landPartialConfirmProceed: "Confirm Merge with partial checks",
    landConfirmCandidateLabel: "Candidate",
    landConfirmCancel: "Cancel",
    discardConfirmTitle: (taskNumber: number) => `Discard Task #${taskNumber}?`,
    discardConfirmBody: (dependentTaskNumbers?: readonly number[]) => {
      const nums = dependentTaskNumbers ?? [];
      if (nums.length === 0) {
        return "Its changes will be permanently deleted. This cannot be undone.";
      }
      if (nums.length === 1) {
        return `Its changes will be permanently deleted. #${nums[0]} builds on it; the coordinator will propose what happens to it.`;
      }
      const list =
        nums.length === 2
          ? `#${nums[0]} and #${nums[1]}`
          : `${nums.slice(0, -1).map(n => `#${n}`).join(", ")}, and #${nums[nums.length - 1]}`;
      return `Its changes will be permanently deleted. ${list} build on it; the coordinator will propose what happens to them.`;
    },
    discardConfirmProceed: "Discard Task",
    discardConfirmCancel: "Cancel",
    candidateChangedNotice:
      "The candidate SHA changed on the server. The Task panel has refreshed with the latest state.",
    commit: {
      heading: "Commit",
      oneCommit: "1 commit",
      onTarget: (branch: string) => `on ${branch}`,
      addedToTarget: (branch: string) => `added to ${branch}`,
      authorLabel: "Author",
      committerLabel: "Committer",
      editButton: "Edit",
      subjectInlineLabel: "Commit",
      editSubjectTitle: "Edit commit message",
      subjectLabel: "Subject",
      subjectPlaceholder: "Short summary of the change",
      bodyLabel: "Body (optional)",
      bodyPlaceholder: "Additional details for the commit message",
      saveRecheckNotice:
        "Saving rebuilds and runs the checks again. Click Merge once it's ready.",
      saveButton: "Update message and recheck",
      savingButton: "Updating…",
      cancelEditButton: "Cancel",
      unsavedBlocksMerge:
        "Save or cancel your commit message edit before merging.",
      openEditLink: "Go to edit",
      recheckingTitle: "Checking with the updated commit message",
      recheckingBody:
        "Rebuilding and running checks again. Click Merge once it's ready.",
      identityFallbackNotice:
        "No Git user name or email is configured for this repository. Yggdrasill's default identity is used for this commit.",
      signingRequestedNotice:
        "This repository asks for signed commits, but Merge creates an unsigned commit.",
      legacyHeading: "Commits in this earlier candidate",
      legacyCount: (count: number) => `${count} ${count === 1 ? "commit" : "commits"}`,
      legacyLoading: "Loading commits…",
      legacyEmpty: "Built by an earlier version; commit details are unavailable.",
      legacyBoardChangedNotice:
        "This earlier candidate also updates .yggdrasill/board.json.",
      errors: {
        subjectEmpty: "Enter a commit subject.",
        subjectTooLong: (max: number) => `Keep the subject within ${max} characters.`,
        subjectControlChars: "Use a single line without control characters.",
        bodyTooLong: (max: number) => `Keep the body within ${max.toLocaleString("en-US")} characters.`,
        bodyControlChars: "Remove control characters from the body.",
        internalIdentifiers: "Remove internal identifiers such as Task #1 or Ygg-Task.",
        invalidGeneric: "Check the commit message and try again.",
        candidateChangedNew:
          "This Task has a newer candidate. Review the latest state, then save your message again.",
        candidateChangedNone:
          "This candidate is no longer current. Wait until the Task is Ready again, then try again.",
        taskNotReady:
          "This Task is no longer Ready, so the commit message can't be changed right now.",
        queuedFollowUp:
          "A follow-up message is waiting for the worker. Let it finish before changing the commit message.",
        hostCheckRunning:
          "A host check is running for this Task. Wait for it to finish, then save your message again.",
        privateCommitMessage:
          "Remove private data, secrets, or internal identifiers from the commit message, then try again.",
        notFound:
          "This Task could not be found. Reopen a Task from the project and try again.",
        saveFailed: "Could not update the commit message. Try again.",
      },
    },
  },
  checks: {
    outcomes: {
      passed: "Checks passed",
      partial: "Partial checks",
      unavailable: "Checks unavailable",
      failed: "Checks failed",
      timed_out: "Checks timed out",
      error: "Check error",
    },
    countsSummary: (counts: { passed: number; failed: number; skipped: number }) =>
      `${counts.passed} passed · ${counts.failed} failed · ${counts.skipped} skipped`,
    partialSublabel: (skippedCount: number) =>
      `Partial checks (${skippedCount} skipped)`,
    skips: {
      cleanPassed: (passed: number, skipped: number, branch?: string) =>
        `Checks passed · ${passed} passed · ${skipped} skipped (${
          branch ? `same as ${branch}` : "same as target"
        })`,
      newHeading: (count: number) => `${count} newly skipped or missing`,
      moreSameAsBranch: (count: number, branch?: string) =>
        `${count} more same as ${branch ?? "target"}`,
      knownListToggle: (count: number, branch?: string) =>
        `${count} skipped (same as ${branch ?? "target"})`,
      uncomparedListHeading: (count: number) =>
        `${count} skipped ${count === 1 ? "test" : "tests"}`,
      omitted: (count: number) => `and ${count} more not listed`,
      changes: {
        newly_skipped: "newly skipped",
        missing: "missing",
        added: "new, skipped",
      },
      notComparedReasons: {
        nothing_passed: () => "No test passed in this check, so it needs your confirmation.",
        unnamed: (branch?: string) =>
          `The test report did not name every skipped test, so they could not be compared with ${branch ?? "the target branch"}.`,
        target_failed: (branch?: string) =>
          `The check on ${branch ?? "the target branch"} did not finish, so skipped tests could not be compared.`,
        target_timed_out: (branch?: string) =>
          `The check on ${branch ?? "the target branch"} timed out, so skipped tests could not be compared.`,
        target_unnamed: (branch?: string) =>
          `The test report on ${branch ?? "the target branch"} was missing or did not name every skipped test, so they could not be compared.`,
      },
      readyPartialNewSkips: (count: number) => `${count} newly skipped or missing`,
      readyPartialNotCompared: (branch?: string) =>
        `not compared with ${branch ?? "the target branch"}`,
      readyPartialNothingPassed: "no test passed",
    },
    diffFlagsAriaLabel: "Candidate diff flags",
    diffFlags: {
      testsChanged: "Tests changed",
      existingTestsModified: "Existing tests modified",
      testsAdded: "Tests added",
      testEntryPointsChanged: "Test entry points changed",
      dependencyFilesChanged: "Dependency files changed",
    },
    failureKindBadges: {
      setup: "Setup failed",
      runner: "Runner failed",
      tests: "Tests failed",
    },
    failureKindNames: {
      setup: "Setup",
      runner: "Runner",
      tests: "Tests",
    },
    confinedBoundaryLabel: "Confined",
    hostBoundaryLabel: "Host",
    runHostCheckButton: "Run full check on host",
    runningHostCheckButton: "Running on host…",
    hostCheckRunningLabel: "Host check running…",
    hostCheckRunningDetail: (shortSha: string) =>
      `Running full check for candidate ${shortSha} on this Mac…`,
    hostCheckConfirmTitle: "Run full check on host",
    hostCheckConfirmBody: (shortSha: string) =>
      `This runs candidate ${shortSha}'s code directly on this Mac outside the sandbox. Review the diff before running.`,
    hostCheckConfirmProceed: "Run on host",
    hostCheckReviewDiff: "Review diff",
    hostCheckFailedFallback: "Host check request failed",
    hostPassedSublabel: "Host check passed",
    hostFailedSublabel: "Host check failed",
    hostPassedWaivesPartial: (shortSha: string) =>
      `Host check passed for candidate ${shortSha}. Merge no longer requires partial-check confirmation.`,
    hostFailedKeepsPartial:
      "Host check did not pass. Merge still requires partial-check confirmation.",
    setupOutcomes: {
      skipped: "Skipped",
      passed: "Passed",
      failed: "Failed",
      timed_out: "Timed out",
      error: "Error",
    },
    setupExitCode: (code: number) => `exit ${code}`,
    falsification: {
      heading: "Revert check (reference only)",
      provisionalLabel: "Candidate result",
      outcomes: {
        completed: "Completed",
        declined: "Declined",
        skipped: "Skipped",
        error: "Error",
      },
      verdicts: {
        falsified: "Falsified",
        unfalsified: "Still passing",
        error: "Errored",
        missing: "Missing",
      },
      verdictExplanations: {
        falsified: "failed by assertion without the change",
        unfalsified: "still passes without the change",
        missing: "could not run on the control",
        error: "errored, not evidence",
      },
      countsSummary: (counts: {
        falsified: number;
        unfalsified: number;
        error: number;
        missing: number;
      }) =>
        `${counts.falsified} falsified · ${counts.unfalsified} still passing · ${counts.error} errored · ${counts.missing} missing`,
      taskHeadline: (counts: {
        falsified: number;
        unfalsified: number;
        error: number;
        missing: number;
      }) => {
        const total = counts.falsified + counts.unfalsified + counts.error + counts.missing;
        const prefix = `Your ${total} ${total === 1 ? "test" : "tests"}: `;
        if (counts.falsified === total) {
          return `${prefix}${total} falsified`;
        }
        if (counts.unfalsified === total) {
          return `${prefix}${total} still ${total === 1 ? "passes" : "pass"} without the change`;
        }
        if (counts.missing === total) {
          return `${prefix}${total} missing on the control — ${total === 1 ? "its" : "their"} module does not exist without the change`;
        }
        if (counts.error === total) {
          return `${prefix}${total} errored on the control`;
        }
        const parts: string[] = [];
        if (counts.falsified > 0) parts.push(`${counts.falsified} falsified`);
        if (counts.unfalsified > 0) {
          parts.push(
            `${counts.unfalsified} still ${counts.unfalsified === 1 ? "passes" : "pass"} without the change`,
          );
        }
        if (counts.missing > 0) parts.push(`${counts.missing} missing on the control`);
        if (counts.error > 0) parts.push(`${counts.error} errored`);
        return `${prefix}${parts.join(" · ")}`;
      },
      otherTestsSummary: (counts: {
        falsified: number;
        unfalsified: number;
        error: number;
        missing: number;
      }): string | null => {
        const total = counts.falsified + counts.unfalsified + counts.error + counts.missing;
        if (total <= 0) return null;
        if (counts.falsified === 0 && counts.error === 0 && counts.missing === 0) {
          return `${total} other ${total === 1 ? "test" : "tests"} unaffected`;
        }
        const parts: string[] = [];
        if (counts.falsified > 0) parts.push(`${counts.falsified} falsified`);
        if (counts.error > 0) parts.push(`${counts.error} errored`);
        if (counts.missing > 0) parts.push(`${counts.missing} missing`);
        if (counts.unfalsified > 0) parts.push(`${counts.unfalsified} unaffected`);
        return `${total} other ${total === 1 ? "test" : "tests"}: ${parts.join(" · ")}`;
      },
      casesSummary: (count: number) => `${count} ${count === 1 ? "case" : "cases"}`,
      allCasesSummary: (count: number) => `All ${count} ${count === 1 ? "case" : "cases"}`,
      moreTaskCasesNote: (remaining: number) => `+${remaining} more in full list`,
    },
    review: {
      outcomes: {
        approved: "Approved",
        concern: "Concern",
        not_reviewed: "Not reviewed",
      },
      notReviewedReasons: {
        no_coordinator: "No coordinator for this project",
        coordinator_unavailable: "Coordinator session was unavailable",
        coordinator_interrupted: "Coordinator was interrupted",
        coordinator_failed: "Coordinator errored or couldn't start",
        review_interrupted: "Review was interrupted",
        no_activity: "Coordinator stopped reporting activity",
        no_verdict: "Coordinator gave no verdict after a reminder",
      },
      reworkRounds: (count: number) => `${count} review ${count === 1 ? "round" : "rounds"}`,
      mergeNoteLabel: "Before merging",
    },
  },
  settings: {
    title: "Settings",
    tabs: {
      agents: "Agents",
      project: "Project",
      profiles: "Profiles",
      browsers: "Browsers",
      history: "History",
    },
    coordinatorSectionTitle: "Project coordinator",
    coordinatorProfileLabel: "Coordinator profile",
    selectProfilePlaceholder: "Select a compatible profile…",
    applyCoordinator: "Update coordinator",
    instructionsLabel: "Project instructions (Markdown)",
    decisionsLabel: "Durable decisions (Markdown)",
    maxConcurrentLabel: "Max concurrent Tasks",
    workerAutonomyLabel: "Task workers",
    workerAutonomyTimingNote:
      "Applies immediately, including to running Tasks (Claude and Codex workers only): switching to Autonomous answers waiting approvals with \"allow once\" and runs the rest without asking; switching to Ask applies to the next command.",
    workerAutonomySaving: "Saving…",
    workerAutonomySaved: "Saved · in effect now",
    workerAutonomySaveFailed: (reason: string) => `Not saved: ${reason}`,
    workerAutonomyAskLabel: "Ask",
    workerAutonomyAskBody: "Commands may raise approval cards.",
    workerAutonomyAutonomousLabel: "Autonomous",
    workerAutonomyAutonomousBody:
      "Workers don't ask, and they can only change their own copy of the project.",
    workerAutonomyDefaultPill: "Default for new projects",
    workerAutonomyStillProtectedLabel: "Still protected (both modes):",
    workerAutonomyStillProtectedBody:
      "Merge stays your action; workers' Git cannot push (a guardrail in their Git environment, not an absolute guarantee); credential files such as ~/.ssh, ~/.aws, ~/.npmrc and the GitHub CLI config cannot be read; workers can write only to their worktree, their temp folder and their agent's own state, never to your agent settings.",
    workerAutonomyNotProtectedLabel: "Not protected:",
    workerAutonomyNotProtectedBody:
      "commands run without asking; any website is reachable; files not on the deny list can be read, including Keychain items that command-line tools store.",
    workerAutonomyMacOsNote: "Requires macOS.",
    autoFalsifyLabel: "Automatic revert falsification",
    autoFalsifyHint: "Adds a reference-only revert check for eligible Tasks. Off by default.",
    invalidMaxConcurrent: "Max concurrent Tasks must be a positive integer.",
    savedNotice: "Project settings saved.",
    saveFailedFallback: "Failed to save settings",
    saveSettings: "Save settings",
    savingSettings: "Saving…",
    exportJson: "Export JSON",
    discardChangesTitle: "Discard unsaved changes?",
    discardChangesBody: "Closing Settings now will discard your unsaved edits.",
    discardChangesConfirm: "Discard",
    keepEditing: "Keep editing",
    historyNotice: "Board drafts and other standalone sessions for this project.",
    managedSessionsTitle: "Coordinator & Task sessions",
    managedSessionsNotice: "Live and completed project coordinator and Task worker session logs.",
    managedRoleCoordinator: "Coordinator",
    managedRoleWorker: "Task worker",
    historyEventSystemBriefing: "System briefing",
    historyEventServerWake: "Server wake",
    historyEventReviewWake: "Review wake",
    historyEventTaskPrompt: "Task prompt",
    historyEventReviewRework: "Review rework",
    historyEventUserMessage: "User message",
    historyEventAgentMessage: "Agent message",
    historyEventAgentThought: "Agent thought",
    historyEventToolCall: "Tool call",
    historyEventApproval: "Approval",
    historyEventTurnEnd: "Turn end",
    historyEventStatusNotice: "Status notice",
    historyEventPlan: "Plan",
    historyEventSubagent: "Subagent",
    historyEventError: "Error",
    historyStatusBadges: {
      starting: "Starting",
      idle: "Idle",
      running: "Running",
      awaiting_approval: "Awaiting approval",
      error: "Error",
      closed: "Closed",
      interrupted: "Interrupted",
      quota: "Quota exhausted",
    },
    historyRunStatusBadges: {
      running: "Running",
      done: "Done",
      error: "Error",
      cancelled: "Cancelled",
    },
    historySessionTitleCoordinator: "Project coordinator",
    historySessionTitleUntitled: "Untitled session",
    legacySessionsTitle: "Board drafts and other sessions",
    legacyRunsTitle: "Legacy orchestration runs",
    noLegacySessions: "No other sessions recorded for this project.",
    noLegacyRuns: "No legacy runs recorded for this project.",
    historyNoEvents: "No recorded session events.",
    historyEventsFoldedEmpty: "Session events folded empty.",
    languageLabel: "Language",
    languageHint: "Interface language for this browser",
    closeSettings: "Close settings",
    settingsSectionsLabel: "Settings sections",
  },
  agents: {
    openAgentSettings: "Open agent settings",
    noCoordinatorSentence:
      "Set a coordinator in Agent settings to start the conversation.",
    composerDisabledReason: "Set a coordinator in Agent settings to send messages.",
    scopeLabel: "Scope",
    scopeAppDefaults: "App defaults",
    scopeThisProject: "This project",
    appDefaultsCaption: "Applies to new projects",
    thisProjectCaption: "Settings for the active project.",
    noProjectSelectedHint: "Select or add a project to edit project-specific agent settings.",
    modeOrchestration: "Orchestration",
    coordinatorHeading: "Coordinator",
    coordinatorHint: "One MCP-capable agent drives the conversation and plans Tasks.",
    coordinatorProfileAriaLabel: "Coordinator profile",
    coordinatorModelAriaLabel: "Coordinator model",
    selectCoordinatorPlaceholder: "Choose coordinator",
    noEligibleCoordinators: "No eligible MCP-capable coordinators are ready.",
    currentCoordinatorIneligibleNote:
      "The current coordinator is unavailable or needs login. Choose an eligible replacement.",
    workersHeading: "Workers",
    workersHint: "Allowed agent and model pairs for delegated Tasks.",
    workerProfileAriaLabel: (index: number) => `Worker ${index} profile`,
    workerModelAriaLabel: (index: number) => `Worker ${index} model`,
    addWorker: "Add worker",
    removeWorker: "Remove worker",
    coordinatorOnly: "Coordinator only",
    coordinatorOnlyHint: "No workers are configured in the allowed pool.",
    firstWorkerOnSaveHint: "Becomes the first worker when you save.",
    asksBeforeActing: "Asks before acting",
    statusNotSet: "Not set",
    statusLoggedIn: "Logged in",
    statusUnverified: "Unverified",
    statusChecking: "Checking…",
    statusNeedsLogin: "Needs login",
    statusUnavailable: "Unavailable",
    optionChecking: (name: string) => `${name} — Checking…`,
    unverifiedReasons: {
      timeout: "Check timed out",
      incomplete: "Check could not complete",
      failed: (reason: string) => `Check could not complete: ${reason}`,
      noLoginStatus: "This agent does not report login status",
    },
    checkingCoordinatorsHint: "Checking installed agents…",
    unverified: "Unverified",
    agentDefaultModel: "Agent default",
    agentDefaultModelWithProfile: (model: string) => `Agent default (${model})`,
    modelIdTooltip: (name: string, id: string) => `${name} (${id})`,
    modelCustomPlaceholder: "Agent default",
    modelCheckingHint: "checking",
    modelDropdownToggle: "Show discovered models",
    checking: "Checking…",
    checkingCount: (count: number) => `Checking ${count}…`,
    notLoggedIn: "Needs login",
    needsLoginSummary: (count: number) => `Needs login (${count})`,
    unavailableSummary: (count: number) => `Unavailable (${count})`,
    couldNotCheckSummary: (count: number) => `Couldn't be checked (${count})`,
    recheck: "Recheck",
    recheckAll: "Recheck all",
    copyHint: "Copy",
    copiedHint: "Copied",
    advancedProfiles: "Advanced: profiles",
    saveAppDefaults: "Save defaults",
    saveProjectAgents: "Save",
    saving: "Saving…",
    savedAppDefaultsNotice: "App default agent settings saved.",
    savedProjectAgentsNotice: "Project agent settings saved.",
    saveFailedFallback: "Failed to save agent settings",
    loadFailedFallback: "Failed to load agent settings",
    checkFailedFallback: "Check failed",
    notInstalledReason: "Not installed",
    antigravityAccounts: {
      sectionHeading: "Antigravity accounts",
      addAccountButton: "Add account",
      addAccountNameLabel: "Account name",
      addAccountNamePlaceholder: "e.g. Work or Personal",
      addAccountSubmit: "Add",
      addAccountAdding: "Adding…",
      addAccountNameRequired: "Enter a name for this account.",
      addAccountFailed: "Could not add account.",
      builtInNote: "Uses this computer's sign-in",
      signedOutStatus: "Signed out",
      signedOutReason: "Sign in to choose as coordinator or worker.",
      optionSignedOut: (name: string) => `${name} — Sign in first`,
      signInButton: "Sign in",
      signingInButton: "Starting…",
      signOutButton: "Sign out",
      signingOutButton: "Signing out…",
      deleteButton: "Delete",
      deletingButton: "Deleting…",
      cancelButton: "Cancel",
      confirmSignOutPrompt: (name: string) => `Sign out of "${name}"?`,
      confirmDeletePrompt: (name: string) => `Delete "${name}" and its saved sign-in?`,
      stepsAriaLabel: (name: string) => `Sign in to ${name}`,
      step1Label: "1. Open Google's sign-in page",
      openGoogleLink: "Open Google sign-in",
      stepStarting: "Preparing Google sign-in link…",
      step2Label: "2. Paste the code or callback address",
      codePlaceholder: "Code or https://antigravity.google/oauth-callback?…",
      codeAriaLabel: "Sign-in code or callback address",
      submitCodeButton: "Continue",
      verifyingLabel: "Verifying with Antigravity…",
      step3DoneTitle: "3. Done — signed in.",
      step3ModelsLabel: (models: string) => `Models: ${models}`,
      step3LoadingModels: "Loading models…",
      dismissDoneButton: "Done",
      expiresInMinutes: (minutes: number) => `Expires in ${minutes} min`,
      expiresSoon: "Expires in <1 min",
      invalidLinkError: "Received an unexpected sign-in link. Start the sign-in again.",
      failures: {
        code_rejected: "Antigravity refused the code. Start the sign-in again.",
        expired: "The sign-in expired. Start it again.",
        agent_failed: "Antigravity could not complete sign-in. Check agy and your connection, then try again.",
      },
      errors: {
        profile_in_use: "This account is in use by a working session.",
        sign_in_unsupported: "This entry uses this computer's sign-in.",
        already_signed_in: "This account is already signed in. Sign out first to sign in again.",
        sign_in_not_waiting: "This sign-in is no longer waiting for a code.",
        sign_in_code_invalid: "Paste the code from Google's page or the address of that page. This sign-in is still waiting.",
        profile_busy: "This account is busy with another sign-in or removal.",
        not_signed_in: "Sign in to this account before choosing it as coordinator or worker.",
        fallback: "Sign-in request failed.",
      },
    },
  },
  auth: {
    signInTitle: "Sign in",
    signInBody: "Open the link printed in the terminal.",
    checkingTitle: "Checking session…",
    checkingBody: "Connecting to Yggdrasill.",
    unreachableTitle: "Server not reachable — retrying…",
    unreachableBody: "Check that Yggdrasill is running. This page will reconnect automatically.",
    pairingTitle: "Signing in…",
    pairingBody: "Exchanging your one-time pairing link.",
    pairNextAction: "Restart Yggdrasill or create a new link from a signed-in browser.",
    pairFailureTitles: {
      consumed: "Pairing link already used",
      expired: "Pairing link expired",
      revoked: "Pairing link no longer valid",
      invalid: "Invalid pairing link",
      rate_limited: "Too many sign-in attempts",
      missing: "Missing pairing token",
      network: "Could not reach server",
      unknown: "Sign-in failed",
    },
    pairFailureMessages: {
      consumed: "This pairing link has already been used.",
      expired: "This pairing link has expired.",
      revoked: "This pairing link is no longer valid because the server was restarted or the link was revoked.",
      invalid: "This pairing link is invalid.",
      rate_limited: "Too many failed sign-in attempts. Wait a moment and try again.",
      rate_limited_wait: (seconds: number) =>
        `Too many failed sign-in attempts. Wait ${seconds}s and try again.`,
      missing: "No pairing token was found in this link.",
      network: "Could not reach the Yggdrasill server to complete sign-in.",
      unknown: "Could not sign in with this pairing link.",
    },
    browsers: {
      description: "Signed-in browsers stay connected across Yggdrasill restarts.",
      thisBrowserBadge: "This browser",
      revoke: "Revoke",
      revoking: "Revoking…",
      signOut: "Sign out",
      signingOut: "Signing out…",
      createLink: "Create link for another browser",
      creatingLink: "Creating link…",
      copyLink: "Copy",
      copiedLink: "Copied",
      linkShownOnceNote: "One-time link — shown once. Valid for 5 minutes.",
      linkExpiresPrefix: "Expires",
      empty: "No active browser sessions.",
      loading: "Loading signed-in browsers…",
      refresh: "Refresh",
      lastUsedLabel: "Last active",
      createdLabel: "Signed in",
      expiresLabel: "Expires",
      unknownBrowser: "Browser session",
    },
  },
  markdown: {
    copyLabel: "Copy",
    copyAriaLabel: "Copy Markdown",
    copiedLabel: "Copied",
    copyFailedLabel: "Copy failed",
  },
  addProject: {
    title: "Add project",
    subtitle: "Enter the absolute path to a project folder.",
    closeDialog: "Close dialog",
    pathLabel: "Folder path",
    pathPlaceholder: "/path/to/your/project",
    choosingFolder: "Choosing folder…",
    chooserAlreadyOpen: "The folder chooser is already open.",
    chooserFailedFallback: "Could not open the folder chooser.",
    addFailedFallback: "Failed to add project",
    dismissError: "Dismiss error",
    cancel: "Cancel",
    submit: "Add project",
    adding: "Adding…",
    gitInitTitle: "Create a Git repository?",
    gitInitFirstCommitTitle: "Create a first commit?",
    gitInitMissingRepo:
      "This folder is not a Git repository yet. Create one on main with an empty first commit?",
    gitInitNoCommits:
      "This Git repository has no commits yet. Create an empty first commit to open it?",
    gitInitFilesSafe: "Files in this folder will not be changed or committed.",
    gitInitStagedSafe: "Files and staged changes in this folder will not be changed or committed.",
    gitInitCreateRepo: "Create repository",
    gitInitCreateCommit: "Create first commit",
    gitInitCreating: "Creating…",
    gitInitDecline: "Don't create",
    folderMissingTitle: "Create folder and Git repository?",
    folderMissingBody:
      "This folder doesn't exist yet. Create it and initialize a Git repository on main?",
    folderMissingNote:
      "Creates this folder inside the existing parent folder with an empty first commit.",
    folderMissingCreate: "Create folder",
  },
  serverMessageFormats: {
    parentFolderMissing: (parent: string) =>
      `The folder “${parent}” doesn't exist. Create it first, or choose another place.`,
  },
  serverMessages: {
    chooseAbsolutePath: "Choose an absolute folder path.",
    chooseExistingFolder: "Choose an existing folder.",
    folderMissing: "This folder doesn't exist yet.",
    homeFolderNotAllowed: "Choose a folder other than your home folder or its parents.",
    insideGitRepository: "This folder is inside a Git repository. Choose the repository root.",
    chooseGitCheckoutRoot: "Choose a Git checkout root.",
    notGitRepository: "This folder has no Git repository.",
    linkedGitNotAllowed: "Cannot initialize a linked .git directory.",
    chooseGitBranch: "Choose a Git checkout on a branch.",
    noCommits: "This branch has no commits.",
    cannotOpenRepository: "Cannot open this Git repository. Check the folder and its permissions.",
    pickerUnavailable: "Folder picker is unavailable on this platform.",
    pickerAlreadyOpen: "The folder chooser is already open.",
    pickerFailed: "Could not pick a folder.",
    coordinatorRequired: "Select a coordinator in agent settings first.",
    sessionServiceUnavailable: "Session service is unavailable.",
    projectNotFound: "Project not found.",
    serverStopping: "Server is stopping.",
    coordinatorProfileChanged: "The coordinator's profile changed before startup.",
    agentUnavailable: "Agent is unavailable.",
    invalidModelId: "Invalid model ID.",
    coordinatorNeedsMcp: "Coordinator requires HTTP or stdio MCP support.",
    modelRejected:
      "Could not apply and verify the requested model. Check the profile and model selection.",
    sessionClosed: "Session was closed.",
    turnRequestLimit: "Agent reached its turn request limit.",
    noOutputLogin: "Agent returned nothing — it may need login.",
    promptFailed: "Agent prompt failed.",
    refusedSelectedModel: "The agent refused the selected model.",
    coordinatorBusy: "Coordinator is busy.",
    workerTurnInterruptedRestart: "Worker turn interrupted by a server restart.",
    contextNotRestored: "Context could not be restored.",
    sendMessageToContinue: "Send a message to continue the interrupted worker turn.",
    worktreeVerifiedContinue: "Task worktree verified. Resume or send a message to continue.",
    worktreeVerifyFailedRestart: "Task worktree or Git evidence could not be verified after restart.",
    hostCheckRestartedReady:
      "The server restarted before saving a host check result. The Task is still ready. Review the candidate and run the host check again.",
    antigravitySwitchedToAsk:
      "Antigravity stopped when switched to Ask. Continue to start it with approvals.",
    antigravityQuotaExhausted: "Antigravity quota exhausted. Choose another model in the profile.",
    antigravityLoginRequired: "Sign in with agy in a terminal, then check this profile again.",
    antigravityUnknownModel: "Unknown Antigravity model. Check the profile and choose an available model.",
    antigravityStartFailed: "Antigravity could not start. Check the profile and agy installation.",
    antigravityPromptFailed: "Antigravity could not complete the prompt.",
    buildingIntegrationCandidate: "Building the integration candidate.",
  },
  toolKinds: {
    read: "Read",
    edit: "Edit",
    delete: "Delete",
    move: "Move",
    search: "Search",
    execute: "Run command",
    think: "Think",
    fetch: "Fetch",
    switch_mode: "Switch mode",
    other: "Tool",
  },
  taskActivity: {
    thinking: "Thinking",
    read: "Reading files",
    edit: "Editing files",
    search: "Searching files",
    execute: "Running a command",
    fetch: "Fetching",
    working: "Working",
    changedFiles: (count: number) => `${count} ${count === 1 ? "file" : "files"} changed`,
    lastStep: (stepLabel: string, ago: string) => `Last step: ${stepLabel}, ${ago}`,
    makingProgress: "making progress",
    silentMinutes: (minutes: number) => `nothing for ${minutes} min`,
    silentHours: (hours: number, minutes: number) =>
      minutes ? `nothing for ${hours} h ${minutes} min` : `nothing for ${hours} h`,
    stepKinds: {
      read: "read files",
      edit: "edited files",
      search: "searched",
      execute: "ran a command",
      fetch: "fetched",
      working: "worked",
    },
    stepAgo: {
      seconds: (s: number) => `${s}s ago`,
      minutes: (m: number) => `${m}m ago`,
      hours: (h: number) => `${h}h ago`,
    },
  },
  coordinatorTrouble: {
    notRunningTitle: "Coordinator isn't running",
    waiting: (count: number) => count === 1
      ? "1 message is waiting for the coordinator."
      : `${count} messages are waiting for the coordinator.`,
    waitingHeld: (count: number) => count === 1
      ? "Coordinator isn't running. 1 waiting message goes along with your next message."
      : `Coordinator isn't running. ${count} waiting messages go along with your next message.`,
    tryAgain: "Try again",
    startNow: "Start now",
    starting: "Starting…",
    notStarted: (reason: string) => `Not started: ${reason}`,
    configurationChanged: "The coordinator's profile changed since this project last used it.",
    profileChanged: (profile: string) => `The profile “${profile}” changed since this project last used it.`,
    confirmSend: (profile: string) =>
      `The profile “${profile}” changed since this project last used it. Confirming sends this project's conversation to it as it is now.`,
    nextMessageConfirms: "Your next message asks you to confirm it first.",
    changeKinds: {
      agent: "agent",
      command: "command",
      address: "service address",
      account: "key or account",
      proxy: "proxy",
      setting: "setting",
    },
    changedVariable: (kind: string, name: string, change: "added" | "removed" | "changed") =>
      `${change === "added" ? "new " : ""}${kind} (${name})${change === "removed" ? " removed" : ""}`,
    whatChanged: (items: readonly string[], more: number) =>
      `What changed: ${items.join(", ")}${more ? ` and ${more} more` : ""}.`,
    confirmAndSend: "Confirm and send",
    confirmAndStart: "Confirm and start",
    confirming: "Confirming…",
    notConfirmed: (reason: string) => `Not confirmed: ${reason}`,
    busy: "The coordinator is busy. Try again when it has finished.",
    nothingWaiting: "No message is waiting any more.",
    errorStatus: "Error",
  },
  coordinatorActivity: {
    idle: "Coordinator idle",
    starting: "Starting…",
    thinking: "Thinking…",
    thinkingShort: "Thinking",
    awaitingApproval: "Awaiting approval",
    usingTool: (toolLabel: string) => `Using ${toolLabel}…`,
    usingToolShort: (toolLabel: string) => `Using ${toolLabel}`,
    runningTests: "Running the tests…",
    runningTestsShort: "Running the tests",
    responding: "Responding…",
    stepsJust: {
      looked: "just looked at the project",
      board: "just updated the Board",
      task: "just updated a Task",
      reviewed: "just reviewed",
      asked: "just asked",
    },
    stepsAgo: {
      looked: (ago: string) => `looked at the project ${ago}`,
      board: (ago: string) => `updated the Board ${ago}`,
      task: (ago: string) => `updated a Task ${ago}`,
      reviewed: (ago: string) => `reviewed ${ago}`,
      asked: (ago: string) => `asked ${ago}`,
    },
    acceptanceCheckingBaseline: "Checking hidden acceptance tests on main",
    acceptanceCheckingRevision: "Checking a revised acceptance package",
    acceptanceCheckingBaselineMany: (count: number) =>
      `Checking ${count} hidden acceptance packages on main`,
    acceptanceCheckingRevisionMany: (count: number) =>
      `Checking ${count} revised acceptance packages`,
    acceptanceCheckingMixedMany: (count: number) =>
      `Checking ${count} hidden acceptance packages`,
  },
  approvalContext: {
    touchesCheckout: "Writes in your project folder",
    reviewTaskWaiting: (taskNumber: number) => `Review of #${taskNumber} is waiting for this approval`,
    reviewWaitingForApproval: "Review waiting for your approval",
    showApproval: "Show approval",
  },
  codedNotices: {
    modeNote: (mode: string, friendlyLabel?: string | null) =>
      friendlyLabel ? `Effective mode: ${friendlyLabel} (${mode})` : `Effective mode: ${mode}`,
  },
  legibility: {
    reconnectingLastKnown: "Reconnecting · last known state",
    coordinatorOrigin: "Coordinator",
    unknownWorker: "Agent worker",
    workerTooltip: (label: string) => `Worker: ${label}`,
    phases: {
      worker: "Working",
      integrating: "Integrating",
      checking: "Checking",
      acceptance: "Reviewing",
      repairing: "Fixing",
    },
    states: {
      queued: "Queued",
      working: "Working",
      rebuilding: "Rebuilding",
      reviewing: "Reviewing",
      waiting: "Needs you",
      needsApproval: "Needs approval",
      needsReply: "Needs reply",
      ready: "Ready",
      readyUnreviewed: "Ready · Not reviewed",
      readyMergeRefused: "Ready · Merge refused",
      reviewingMergeRefused: "Reviewing · Merge refused",
      merging: "Merging",
      merged: "Merged",
      failed: "Failed",
      interrupted: "Interrupted",
      coordinatorHandling: "Coordinator handling",
      cancelled: "Cancelled",
      discarded: "Discarded",
      stalled: "Stalled",
      waitingOverdue: "Waiting on you",
      readyOverdue: "Ready to merge",
    },
    attempt: (n: number) => `Attempt ${n}`,
    attemptWithReason: (n: number, reason: string) => `Attempt ${n} · ${reason}`,
    attemptReasons: {
      message: "new wish",
      review: "review findings",
      checks: "failed checks",
      base: "changed base",
    },
    taskNumberTitle: (n: number, title: string) => `#${n} ${title}`,
    shortNumber: (n: number) => `#${n}`,
    routedPrefix: "→",
    reassign: "Reassign",
    merge: "Merge",
    diff: "Diff",
    mergeConflict: {
      retrying: (filesText: string) => `Merge conflict in ${filesText} · Retrying`,
      paused: (filesText: string) => `Merge conflict in ${filesText}`,
      genericRetrying: "Merge conflict · Retrying",
      genericPaused: "Merge conflict",
      failedIn: (filesText: string) => `Failed: merge conflict in ${filesText}`,
    },
    liveCounts: {
      working: (n: number) => `${n} working`,
      needsYou: (n: number) => `${n} needs you`,
      ready: (n: number) => `${n} ready`,
    },
    liveBarMoreTasks: (count: number) => `+${count} more`,
    decisionsTray: {
      heading: (count: number) => `${count} needs you`,
      moreCount: (remaining: number) => `+${remaining} more`,
      showAll: (count: number) => `Show all (${count})`,
      collapseExtra: "Show next only",
      showFullCommand: "Show all",
      hideFullCommand: "Show less",
      commandLabel: "Command",
      qaQuestionPrefix: "Q: ",
      qaAnswerSeparator: " — A: ",
      qaLine: (question: string, answer: string) => `Q: ${question} — A: ${answer}`,
    },
    elapsed: {
      seconds: (s: number) => `${s}s`,
      minutesSeconds: (m: number, s: number) => `${m}m ${s}s`,
      minutes: (m: number) => `${m}m`,
      hoursMinutes: (h: number, m: number) => `${h}h ${m}m`,
    },
    stalledFor: (duration: string) => `Stalled for ${duration}`,
    waitingFor: (duration: string) => `Waiting for ${duration}`,
    startedAt: (time: string) => `Started ${time}`,
    relativeTime: {
      justNow: "just now",
      minutesAgo: (m: number) => `${m}m ago`,
      hoursAgo: (h: number) => `${h}h ago`,
      daysAgo: (d: number) => `${d}d ago`,
    },
  },
  boardTruth: {
    noDecisions: "No decisions pending",
    failedTasks: (n: number) => `${n} failed ${n === 1 ? "Task" : "Tasks"}`,
    planned: (n: number) => `${n} planned`,
    untested: (n: number) => `${n} untested`,
    notRunYet: (n: number) => `${n} not run yet`,
    tasksMerged: (n: number) => `${n} ${n === 1 ? "Task" : "Tasks"} merged`,
    problemKinds: {
      failure: "A test failed",
      acceptance: "Acceptance raised a concern",
      failed_task: "Task failed",
      parked_task: "Task stopped",
      runner_error: "The check run failed",
      report_problem: "The test report can't be used",
    },
    commitTo: (branch: string) => `Commit to ${branch}`,
    committing: "Committing…",
    pendingHint: (branch: string) => `The Board has edits that are not on ${branch} yet`,
    pendingCountHint: (branch: string, count: number) =>
      `${count} Board ${count === 1 ? "edit is" : "edits are"} not on ${branch} yet`,
    boardMenu: "Board menu",
    localOnlyTitle: "Only on this computer",
    localOnlyNote: "The Board stays local until you share it.",
    shareBoard: "Share Board",
    sharingBoard: "Sharing…",
    shareBoardHint: (branch: string) => `Commit .yggdrasill/board.json to ${branch}`,
    refused: (reason: string) => `Not done: ${reason}`,
    refusals: {
      paths: (paths: string) => `Local changes are in the way: ${paths}. Commit or move them, then try again.`,
      wrongBranch: (branch: string) => `The project folder is not on ${branch}. Switch to it, then try again.`,
      gitOperation: "Finish the Git operation in the project folder, then try again.",
      interrupted: (paths: string, next: string) => `The last commit of the Board was interrupted, and ${paths} needs your review. ${next}`,
      interruptedBranch: (branch: string) => `Switch the project folder back to ${branch}, then try again.`,
      interruptedUntracked: "Move the file out of the project folder, then try again.",
      interruptedRestore: (command: string) => `Keep a copy of any changes you want, run "${command}" there, then try again.`,
      changed: "The Board or the branch just changed. This is the latest state, so please check it and try again.",
    },
    divergedBadge: "Board versions differ",
    divergedTitle: "Two versions of the Board",
    boardVersion: "Your Board edits",
    branchVersion: (branch: string) => `On ${branch}`,
    revision: (rev: number | null) => (rev === null ? "Unknown revision" : `Revision ${rev}`),
    commit: (sha: string) => `commit ${sha}`,
    keepBoard: "Keep Board edits",
    keepBoardHint: (branch: string) => `Your edits stay, ready to commit to ${branch}.`,
    useBranch: "Use the branch version",
    useBranchHint: (branch: string) => `The Board shows what is on ${branch}; your edits are set aside.`,
    askReconcile: "Ask coordinator to reconcile",
    reconcileMessage: (branch: string, boardVersion: string, branchVersion: string) =>
      `The Board has two versions: my Board edits (${boardVersion}) and the one on branch ${branch} (${branchVersion}). Please reconcile them, and check with me before dropping anything from either side.`,
    close: "Close",
    checksNotSetUp: "Checks not set up",
    reportProblems: {
      missing: "No test report",
      empty: "The test report is empty",
      invalid: "The test report can't be read",
      unmatched: "The test report matches no sample",
      unlocated: "Some test results can't be tied to a file",
      packageFailure: "Package failed outside its tests",
    },
    runnerError: "The check run failed",
    askConfigure: "Ask coordinator to configure",
    askFix: "Ask coordinator to fix",
    askBind: "Ask coordinator to bind",
    configureMessage:
      "Please set up checks for this project: there is no test command yet. Set a test command that writes a JUnit report to $YGG_JUNIT_PATH.",
    fixMessage: (problem: string, detail: string) => `Please fix this project's checks. ${problem}: ${detail}`,
    unboundCount: (n: number) => `${n} unbound ${n === 1 ? "test" : "tests"}`,
    unlinkedCount: (n: number) => `${n} ${n === 1 ? "test" : "tests"} not linked to a feature`,
    bindMessage: (feature: string) => `Bind the unbound tests for “${feature}”.`,
    bindProjectMessage: "Bind the unbound tests to the Board.",
    sending: "Sending…",
    sent: "Sent to coordinator",
    waitingForCoordinator: "Waiting for the coordinator",
    sendFailed: (reason: string) => `Not sent: ${reason}`,
    noCoordinator: "No coordinator is set up.",
    openAgentSettings: "Open agent settings",
    unverifiedHint: "The test passes, but no independent acceptance check has proved it yet.",
    frozenBinding: (rev: number) => `Checked with frozen binding (rev ${rev})`,
  },
  boardFilters: {
    featuresPrefix: "Features",
    featurePillTitle: (label: string, count: number) =>
      `${label}: ${count} ${count === 1 ? "feature" : "features"}`,
    groupLabel: "Filter features",
    working: "Working",
    planned: "Planned",
    merged: "Merged",
    problems: "Problems",
    verified: "Verified",
    deferred: "Deferred",
    more: "More",
    clearFilter: "Show all",
    failed: "Failed",
    stale: "Stale",
    untested: "Untested",
    notRunYet: "Not run yet",
    changed: "Changed",
    unmapped: "Unmapped files",
    unmappedTitle: (count: number) =>
      count === 0 ? "Every file belongs to a feature" : count === 1 ? "1 file belongs to no feature" : `${count} files belong to no feature`,
    unmappedMore: (count: number) => `and ${count} more`,
  },
  boardStatus: {
    working: "Working",
    executing: "Executing",
    needsYou: "Needs you",
    waiting: "Waiting",
    planned: "Planned",
    merged: "Merged",
    failed: "Failed",
    untested: "Untested",
    notRunYet: "Not run yet",
    noTest: "No test",
    drafting: "Drafting",
    passedUnfalsified: "Passed",
    passedVerified: "Verified",
    recheck: "Re-check",
    problem: "Problem",
    workingNow: "Working now",
    mergedTasks: "Merged tasks",
    touchedTasks: "Touched by other Tasks",
    declaredScope: "Declared",
    observedScope: "Observed",
  },
  profiles: {
    intro: "Configure agent × endpoint/env × model profiles. Secret values are write-only.",
    refresh: "Refresh",
    loading: "Loading…",
    endpointsUnavailable:
      "Some server endpoints (/api/profiles or /api/agents) are not available yet.",
    savedProfilesAriaLabel: "Saved profiles",
    newProfileButton: "+ New profile",
    loadingProfiles: "Loading profiles…",
    noProfiles: "No profiles yet.",
    defaultBadge: "Default",
    newProfileHeading: "New profile",
    defaultProfileFallback: "Default profile",
    readOnlyHeading: (name: string) => `${name} (read-only)`,
    editProfileHeading: (name: string) => `Edit ${name}`,
    profileFallback: "profile",
    anthropicTemplateButton: "Template: Anthropic-compatible endpoint",
    anthropicTemplateTitle:
      "Pre-fill ANTHROPIC_BASE_URL and secret ANTHROPIC_AUTH_TOKEN for the Claude agent",
    templateAppliedNotice:
      "Template applied. Fill in your endpoint base URL and secret token.",
    readOnlyNote:
      'Default profiles are managed by the agent registry. Click "+ New profile" or use a template to create a custom profile.',
    nameLabel: "Name",
    namePlaceholder: "e.g. Claude Code · DeepSeek",
    agentLabel: "Agent",
    selectAgentPlaceholder: "Select an agent…",
    agentUnavailableSuffix: (reason?: string) =>
      reason ? ` (unavailable: ${reason})` : " (unavailable)",
    claudeUnavailableWarn: (reason?: string) =>
      `Claude agent unavailable${reason ? `: ${reason}` : ""}`,
    modelLabel: "Model (optional)",
    modelPlaceholder: "e.g. deepseek-chat, glm-4.7",
    defaultModeLabel: "Default permission mode (optional)",
    defaultModePlaceholder: "Agent mode ID",
    envHeading: "Environment variables",
    addEnvRow: "+ Add row",
    exampleBaseUrlsLabel: "Example base URLs (no tokens):",
    noEnvVars: "No custom environment variables.",
    envKeyPlaceholder: "KEY",
    envKeyAriaLabel: "Environment key",
    envValuePlaceholder: "Value",
    envValueAriaLabel: (key?: string) => `Value for ${key || "env variable"}`,
    envSecretSavedPlaceholder: (mask: string) => `${mask} (saved — leave blank to keep)`,
    envSecretPlaceholder: "Enter secret value (write-only)",
    envApiTokenPlaceholder: "Enter API token (stored write-only)",
    secretStoredTitle: "Stored securely on server",
    secretCheckboxLabel: "Secret",
    removeRowTitle: "Remove row",
    removeRowAriaLabel: (key?: string) => `Remove ${key || "row"}`,
    createdNotice: (name: string) => `Created profile "${name}".`,
    savedNotice: (name: string) => `Saved changes to "${name}".`,
    deletedNotice: (name: string) => `Deleted profile "${name}".`,
    saveFailedFallback: "Failed to save profile",
    deleteFailedFallback: "Failed to delete profile",
    deleting: "Deleting…",
    deleteProfile: "Delete profile",
    saving: "Saving…",
    createProfile: "Create profile",
    saveChanges: "Save changes",
    validation: {
      nameRequired: "Profile name is required.",
      agentRequired: "An agent must be selected.",
      unknownAgent: (agentId: string) => `Unknown agent "${agentId}".`,
      agentUnavailable: (name: string, reason?: string) =>
        `Agent "${name}" is unavailable${reason ? `: ${reason}` : "."}`,
      missingEnvKey: (rowNumber: number) => `Environment row ${rowNumber} is missing a key.`,
      invalidEnvKey: (key: string) =>
        `Environment key "${key}" cannot contain "=" or null characters.`,
      duplicateEnvKey: (key: string) => `Duplicate environment key "${key}".`,
      invalidEnvValue: (key: string) =>
        `Environment value for "${key}" cannot contain null characters.`,
    },
  },
} as const;

type WidenStrings<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => WidenStrings<R>
    : T extends readonly (infer U)[]
      ? readonly WidenStrings<U>[]
      : T extends object
        ? { readonly [K in keyof T]: WidenStrings<T[K]> }
        : T;

export type StringsCatalog = WidenStrings<typeof STRINGS_EN>;

export const STRINGS_ZH: StringsCatalog = {
  mergeWait: {
    line: "检查通过后自动合并",
    lineAfter: (taskNumber: number) => `#${taskNumber} 处理完后，检查通过即自动合并`,
    takeBack: "撤回",
    takeBackTitle: "撤回这次合并点击",
    takeBackFailed: "没能撤回合并，请再试一次。",
    checkedAgain: "正在重新检查，通过后可以合并",
    alreadyStarted: "合并已经开始。",
    sectionTitle: "自动合并中",
    status: "等待自动合并",
    fittingToTask: (taskNumber: number) => `正在适配 #${taskNumber} 的改动`,
    resolvingConflict: "正在解决合并冲突",
    clickAgainAfterRepair: "不会自动合并，就绪后再点一次合并。",
    conflictResolved: "冲突已解决并重新检查，再点一次合并即可。",
    fallback: (reason: string) => `没有自动合并：${reason}。`,
    reasons: {
      checks_incomplete: "部分检查被跳过或无法运行",
      checks_failed: "新的检查未通过",
      conflict: "与目标分支有冲突",
      not_approved: "主 Agent 没有批准",
      acceptance_failed: "验收未通过",
      worker_changed: "worker 不得不做了改动",
      new_message: "任务收到了新消息",
      interrupted: "任务在合并前停下了",
    },
  },
  chain: {
    onTopOf: (taskNumber: number) => `基于 #${taskNumber}`,
    mergeFirst: (taskNumber: number) => `先合并 #${taskNumber}`,
    mergeFirstExplain: (taskNumber: number) =>
      `基于 #${taskNumber}，需要先合并 #${taskNumber}。`,
    mergeLineButton: (firstNumber: number, lastNumber: number) =>
      `合并 #${firstNumber} 到 #${lastNumber}`,
    mergeLineBusy: "正在依次合并…",
    mergingInOrder: "正在按顺序合并",
    mergingInOrderProgress: (current: number, total: number) =>
      `正在按顺序合并，第 ${current} / ${total} 项`,
    readyLineTitle: (count: number) => `${count} 个任务，按顺序合并`,
    mergeLineHeading: (count: number) => `按顺序合并 ${count} 个任务`,
    mergeLineConfirm: (firstNumber: number, lastNumber: number) =>
      `合并 #${firstNumber} 到 #${lastNumber}`,
    mergeLineClose: "关闭",
    mergeLineMoreBelow: "向下滚动查看更多",
    mergeLineUnsavedBlock: "请先保存或取消提交信息的修改，再合并整条线。",
    dependencyWait: {
      ready: (taskNumber: number) => `等待 #${taskNumber} 就绪`,
      merge: (taskNumber: number) => `等待 #${taskNumber} 合并`,
      changed: (taskNumber: number) => `#${taskNumber} 有改动，等待重新检查`,
      line_full: (taskNumber: number) => `连续任务已满 · 等待 #${taskNumber} 合并`,
      project_full: (taskNumber: number) => `项目待合并数已满 · 等待 #${taskNumber} 合并`,
      blocked: (taskNumber: number) => `被 #${taskNumber} 阻塞`,
    },
    disabled: {
      confirmation_required: (taskNumber: number) =>
        `不能一次合并整条线：#${taskNumber} 需要确认。`,
      not_ready: (taskNumber: number) =>
        `暂时不能一次合并：#${taskNumber} 尚未就绪。`,
      not_approved: (taskNumber: number) =>
        `暂时不能一次合并：#${taskNumber} 尚未通过审查。`,
      base_changed: (taskNumber: number) =>
        `暂时不能一次合并：#${taskNumber} 需要重新构建。`,
      busy: (taskNumber: number) =>
        `暂时不能一次合并：#${taskNumber} 正在处理中。`,
    },
    stop: {
      title: "依次合并已停下",
      mergedSome: (numbers: readonly number[]) =>
        `已合并 ${numbers.map(n => `#${n}`).join("、")}。`,
      mergedNone: "尚未合并任何任务。",
      stoppedAt: (taskNumber: number, reason: string) =>
        `在 #${taskNumber} 处停下：${reason}`,
      reasons: {
        candidate_changed: "候选提交已有变化，请查看后再点合并。",
        not_ready: "它已不再就绪。",
        confirmation_required: "它需要单独确认。",
        target_moved: "目标分支已有新提交，就绪后再点合并。",
        interrupted: "合并被中断。",
        land_refused_fallback: "合并被拒绝。",
      },
      restReady: "其余任务仍处于就绪状态，需要重新点击合并。",
    },
    diffScope: {
      label: "改动范围",
      thisTask: "仅此任务",
      wholeLine: "整条线改动",
      showingTaskOnTopOf: (taskNumber: number, belowNumber: number) =>
        `当前显示 #${taskNumber} 在 #${belowNumber} 基础上的改动。`,
      showingTaskAlone: (taskNumber: number) =>
        `当前显示 #${taskNumber} 自身的改动。`,
      showingWholeLine: (taskNumber: number, targetBranch: string, shortBaseSha: string) =>
        `当前显示截至 #${taskNumber} 整条线相对于 ${targetBranch}（@${shortBaseSha}）的全部改动。`,
    },
  },
  waiting: {
    minutes: (minutes: number) => `已等 ${minutes} 分钟`,
    hours: (hours: number, minutes: number) => minutes ? `已等 ${hours} 小时 ${minutes} 分钟` : `已等 ${hours} 小时`,
    days: (days: number) => `已等 ${days} 天`,
    project: (count: number) => `${count} 项等你处理`,
    readyLabel: "可以合并",
    withoutFeatureTitle: "不属于任何功能",
    notRunning: "未在运行",
  },
  notifications: {
    label: "有事等我处理时发通知",
    hint: "仅对本浏览器生效。只在 Yggdrasill 开着、而你没在看它时发出。",
    denied: "浏览器阻止了本页面的通知。请在地址旁的网站设置里允许通知，再打开此开关。",
    unanswered: "浏览器没有允许通知。请再次打开此开关并选择“允许”。",
    unsupported: "当前浏览器无法在这里显示通知。请使用支持通知的浏览器。",
    separator: " · ",
    kinds: {
      approvals: (count: number) => `${count} 项审批等你处理`,
      questions: (count: number) => `${count} 个问题等你回答`,
      ready: (count: number) => `${count} 个任务可以合并`,
    },
  },
  boardEvidence: {
    verification: "验证记录",
    revertHeading: "回退检查记录",
    verifyHint: "运行诊断性检查（仅供参考）",
    taskRef: (number: number) => `任务 #${number}`,
    viaTaskRef: (number: number) => `来自任务 #${number}`,
    structureProof: (shortSha: string) => `验收（结构）@${shortSha}`,
    revert: STRINGS_EN.boardEvidence.revert,
  },
  board: {
    rootBreadcrumb: "看板",
    backToBoard: "← 看板",
    closeBranchPanel: "关闭分支面板",
    closeBranchPanelHint: "关闭分支面板（Esc）",
    backToBranch: "返回分支",
    backToBranchHint: "返回分支（Esc）",
    backToFeature: "返回功能",
    backToFeatureHint: "返回功能（Esc）",
    escHintTitle: "按 Esc 返回上一级",
    moveButton: "移动",
    moveFeatureHint: "移动功能（M）",
    moveDialog: {
      title: (feature: string) => `移动“${feature}”`,
      hint: "选择一个空位，或选择另一个功能与它交换位置。也可以用方向键和回车键，按退出键取消。",
      close: "关闭",
      cancel: "取消",
      places: "位置",
      current: "当前",
      swap: "交换",
      swapWith: (feature: string) => `与 ${feature} 交换`,
      nextPlace: "下一个位置",
      emptyPlace: "空位",
    },
    unsortedBranch: "未分类",
    views: {
      tree: "分支树",
      graph: "关系图",
    },
    lenses: {
      all: "全部",
      attention: "需关注",
    },
    actions: {
      runTests: "运行测试",
      runningTests: "正在运行测试…",
      markAsRead: "标为已读",
      draftBoard: "起草看板",
      rearrange: "重新排列",
      askAgent: "询问 Agent",
    },
    composer: {
      placeholder: "向主 Agent 发消息…（#n 发给任务）",
      sentToCoordinator: "已发给主 Agent",
      sentToTask: (taskNumber: number) => `已发给 #${taskNumber}`,
      waitingForCoordinator: (count: number) => `${count} 条消息正在等待主 Agent`,
      openConversation: "查看对话",
      coordinatorReplyLabel: "主 Agent",
      coordinatorQuestionLabel: "主 Agent 提问",
    },
    counts: {
      failed: "失败",
      stale: "已过期",
      untested: "未测",
      notRunYet: "还没运行",
      noTest: "没有测试",
      passed_verified: "已验证",
      passed_unfalsified: "通过",
      changed: "有改动",
      active: "进行中",
      unmapped: "未映射",
      deferred: "已推迟",
    },
    attentionTags: {
      failed: "失败",
      stale: "已过期",
      untested: "未测",
      changed_since_seen: "有改动",
      active: "进行中",
      pending_decision: "等你处理",
    },
    railTitles: {
      attention: "需要关注",
      sinceLastSeen: "自上次查看以来",
      workingNow: "正在处理",
      checkNext: "接下来检查",
      dependsOn: "依赖于",
      behaviours: "预期行为",
      samples: "样例",
      paths: "路径",
    },
    layers: {
      fact: "事实",
      hypothesis: "待验证",
      verdict: "由人裁决",
    },
    reasons: {
      test_changed_since_binding: "测试在绑定后发生了变化。",
      test_changed_since_run: "测试在运行后发生了变化。",
      feature_code_changed_since_run: "功能代码在测试运行后发生了变化。",
      run_had_uncommitted_changes: "测试运行时有未提交的更改。",
      no_test_bound: "此样例尚未绑定测试。",
      not_in_last_run: "上次运行未包含此测试。",
      result_not_located: "测试运行了，但无法确定结果属于哪个文件。",
      skipped: "此测试被跳过了。",
      no_run_yet: "尚未运行测试。",
      deferred: "已推迟。",
    },
    railEmpty: {
      nothingNeedsYou: "暂无待决定事项",
      noBranchFeatures: "此分支暂无功能。",
      noBehaviours: "暂无预期行为记录。",
      noSamples: "此功能尚未关联样例。",
      noPaths: "尚未映射文件路径。",
      noHistory: "此样例暂无运行历史。",
    },
    railControls: {
      showMore: (count: number) => `展开其余 ${count} 项`,
      showFewer: "收起",
      moreCommits: (count: number) => `另有 ${count} 次提交`,
      moreRelations: (count: number) => `其余 ${count} 项`,
      evidence: "依据",
      quoteMissing: "文件中未找到该引用",
      recheckRelation: "此关系需要重新核查。",
      noRelations: "此看板暂无功能关系。",
      jumpToSession: "在对话模式中打开会话",
    },
    l2: {
      example: "示例",
      input: "输入",
      output: "输出",
      reasons: "原因",
      failureMessage: "失败信息",
      testSource: "测试源码",
      sourceNotFound: "未找到测试源码。",
      historyHeading: (count: number) => `运行历史 (${count})`,
      verify: "验证",
      verifying: "正在验证…",
      startingVerification: "正在启动验证…",
      verifyRunningNote: (head: string, base: string) => `正在将 @${head} 与 @${base} 对比验证…`,
      verifyAlreadyRunning: "看板验证正在运行。",
      loadErrorTitle: "无法加载样例",
      loading: "正在加载样例…",
      retry: "重试",
      failureKinds: {
        errorLabel: "错误（未到达断言）",
        errorDescription: "错误 — 测试抛出异常，未到达断言。",
        assertionLabel: "断言失败",
        assertionDescription: "断言失败 — 测试到达断言但结果不匹配。",
      },
      historyResult: {
        passed: "通过",
        failed: "失败",
        skipped: "跳过",
        error: "错误（未到达断言）",
        assertion: "断言失败",
      },
    },
    commits: (count: number) => `+${count} 次提交`,
    changedSinceSeen: "上次查看后有更改",
    failedSinceSeen: "上次查看后失败",
    testFailed: "测试失败。",
    featureCount: (count: number) => `${count} 个功能`,
    branchPassedSamples: (count: number) => `${count} 个样例通过`,
    branchVerifiedSamples: (count: number) => `其中 ${count} 个有独立验收证明`,
    branchNotRunYet: (count: number) => `${count} 个还没运行`,
    branchNoTest: (count: number) => `${count} 个没有测试`,
    plannedSample: (numbers: readonly number[]) =>
      `计划中 · ${numbers.map(number => `任务 #${number}`).join("、")}`,
    branchStatusCount: (
      count: number,
      status: "failed" | "stale" | "untested" | "passed_verified" | "passed_unfalsified",
    ) =>
      ({
        failed: `${count} 个失败`,
        stale: `${count} 个已过期`,
        untested: `${count} 个没测`,
        passed_unfalsified: `${count} 个通过`,
        passed_verified: `${count} 个样例已验证`,
      })[status],
    tally: ({
      withoutTest,
      failed,
      passed,
      skipped,
      unlinked,
    }: {
      withoutTest?: number;
      failed?: number;
      passed?: number;
      skipped?: number;
      unlinked?: number;
    }) =>
      [
        withoutTest && `${withoutTest} 项没有测试`,
        failed && `${failed} 项失败`,
        passed && `${passed} 项通过`,
        skipped && `${skipped} 项跳过`,
        unlinked && `${unlinked} 项未绑定`,
      ]
        .filter(Boolean)
        .join(" · "),
    sampleGroup: {
      heading: "测试分组",
      allTestsInFile: (file: string) => `${file} 中的全部测试`,
      otherTestsInFile: (file: string) => `${file} 中的其余测试`,
      classLabel: (name: string) => `类 ${name}`,
      suiteLabel: (name: string) => `套件 ${name}`,
      prefixLabel: (prefix: string) => `前缀 ${prefix}`,
      totalTests: (count: number) => `共 ${count} 项测试`,
      failedOfTotal: (failed: number, total: number) =>
        total === 1 ? "1 项测试失败" : `${total} 项测试中 ${failed} 项失败`,
      allPassed: (count: number) => `${count} 项测试通过`,
      allSkipped: (count: number) => `${count} 项测试跳过`,
      passedAndSkipped: (passed: number, skipped: number) =>
        `${passed} 项通过 · ${skipped} 项跳过`,
      failedCount: (count: number) => `${count} 项失败`,
      skippedCount: (count: number) => `${count} 项跳过`,
      passedCount: (count: number) => `${count} 项通过`,
      failedLabel: "失败",
      skippedLabel: "跳过",
      passedTestsToggle: (count: number) => `查看 ${count} 项通过的测试`,
      moreTests: (count: number) => `另有 ${count} 项`,
      unverifiedHint: "测试通过了，还没有独立的验收来证明。",
    },
    statusSentenceNotRunYet: (count: number, total: number) =>
      `${total} 个样例中有 ${count} 个还没运行。`,
    statusSentenceNoTest: (count: number, total: number) =>
      `${total} 个样例中有 ${count} 个没有测试。`,
    statusSentence: (
      count: number,
      total: number,
      status: "failed" | "stale" | "untested" | "passed_verified" | "passed_unfalsified",
      explanation?: string,
    ) => {
      const outcome = ({
        failed: "失败",
        stale: "已过期",
        untested: "没测",
        passed_unfalsified: "通过但无独立验收证明",
        passed_verified: "通过且已验证",
      })[status];
      return `${total} 个样例中有 ${count} 个${outcome}${explanation ? `：${explanation}` : "。"}`;
    },
    lastRun: (run: {
      commit: string;
      startedAtLabel: string;
      exitCode: number | null;
      timedOut?: boolean;
      timeoutSec?: number;
      error?: string;
      resultCount: number;
      omitResultCount?: boolean;
    }) => {
      const outcome = run.timedOut
        ? run.timeoutSec === undefined
          ? "超时"
          : `在 ${run.timeoutSec} 秒后超时`
        : run.exitCode
          ? `失败（退出码 ${run.exitCode}）`
          : run.error
            ? "失败"
            : run.exitCode === null
              ? "未完成"
              : "已完成";
      const base = [
        `上次运行${outcome}`,
        run.commit.slice(0, 7),
        run.startedAtLabel,
        run.omitResultCount ? null : `${run.resultCount} 条结果`,
      ]
        .filter(Boolean)
        .join(" · ");
      return run.error ? `${base} · ${run.error}` : base;
    },
    disabledReasons: {
      testsRunning: "测试正在运行。",
      noBaseCommit: "此功能没有可用的基准提交，请提供一个。",
      verifyRunning: "看板验证正在运行。",
      noTestCommand: "未配置测试命令。",
      noCommit: "项目暂无可标记的提交。",
      hostCheckRunning: "本机检查正在运行。",
      mergeBlocked: "打开任务查看阻止合并的原因。",
      groupNoProof: "按组绑定的测试不支持独立验收证明。",
    },
    empty: {
      noProjectBody: "添加本地 Git 仓库以查看功能看板。",
      loadingTitle: "正在加载看板…",
      loadingBody: (projectName: string) => `正在获取 ${projectName} 的看板数据。`,
      noBoardTitle: (projectName: string) => `${projectName} 暂无看板`,
      noBoardBody: "看板模式用来梳理项目的功能、预期行为和实时测试样例。",
      noBoardHint: "可以让主 Agent 检查仓库并起草初始看板。看板只保存在这台电脑上，直到你选择共享。",
      draftBoard: "起草看板",
      draftMessage: "请起草看板并绑定现有测试。",
      draftSendingButton: "正在发送…",
      draftWaitingButton: "正在等待主 Agent…",
      draftQueuedButton: "已排队，等待主 Agent…",
      draftRunningButton: "正在起草…",
      draftOutlineProgress: "大约一分钟后先出大纲，然后逐个分支补全并绑定测试。",
      draftBranchesProgress: "正在逐个分支补全并绑定测试…",
      refresh: "刷新",
      loadErrorTitle: "无法加载看板",
      unknownError: "未知错误",
      noFeaturesTitle: "此看板暂无功能",
      noFeaturesBody: "使用主 Agent 起草看板，以梳理用户可见功能并绑定测试。",
    },
    noRunsYet: "尚无测试运行记录",
    runningTestsMeta: "正在运行测试…",
    verifyingSampleMeta: "正在验证样例…",
    updatingAfterMerge: "正在更新看板…",
    graphHelpSummary: (shown: number, total: number) =>
      `箭头指向改动后需要顺带检查的功能。当前显示 ${shown} / ${total} 条关系。`,
    graphHelpShortcutSuffix: "查看当前聚焦功能的关系。",
    m8: {
      titles: {
        needsYou: "需要你处理",
        readyToMerge: "可合并",
        waitingForYou: "等你处理",
        comingUp: "即将开始",
        alsoAffects: "也影响",
        upcomingMarker: "计划中的工作即将开始",
        projectWide: "全项目",
        coordinator: "主 Agent",
      },
      review: {
        approved: "评审通过",
        concern: "评审提出疑虑",
        not_reviewed: "未评审",
      },
      checksPartial: (skipped: number) => `检查通过 · 跳过 ${skipped} 项`,
      hostCheckPassed: "本机检查通过",
      acceptance: (
        outcome: "pass" | "fail" | "error" | "infra_error",
        counts: { pass: number; fail: number; error: number },
      ) => {
        const total = counts.pass + counts.fail + counts.error;
        if (outcome === "pass") return `验收通过 · ${counts.pass}/${total}`;
        if (outcome === "fail") {
          return `验收失败 · ${total} 项中 ${counts.fail + counts.error} 项未通过`;
        }
        return outcome === "error" ? "验收出错" : "验收无法运行";
      },
      baseBehind: (count: number) => `基准落后 ${count} 个提交`,
      overdue: "等待合并的时间超出预期",
      confirm: {
        confirmAcceptanceFailed: () => "验收失败，仍要合并",
        confirmChecksUnavailable: () => "没有检查结果，仍要合并",
        confirmPartialChecks: (skipped: number, newSkips?: number) =>
          newSkips
            ? `新跳过或缺失了 ${newSkips} 项测试，仍要合并`
            : `跳过了 ${skipped} 项检查，仍要合并`,
      },
      upcomingState: {
        queued: "排队中",
        waiting: "等待依赖任务",
      },
      blocker: (number: number, state: "failed" | "cancelled" | "discarded") =>
        `任务 #${number} ${
          ({ failed: "已失败", cancelled: "已取消", discarded: "已丢弃" })[state]
        }`,
      confirmationsHeading: "合并确认",
      acceptConfirmationsHint: "请先逐项确认后再合并。",
      emptyAnswerError: "请先输入回复内容。",
      dependsOnPrefix: "前置任务",
      unscopedLabel: "全项目",
      actionFailedFallback: "操作失败。",
      zoomToFeatureLabel: "打开功能",
      diffLinkLabel: "改动",
    },
  },
  acceptance: {
    label: "验收",
    passed: "通过",
    failing: (count?: number) => (count && count > 0 ? `失败（${count}）` : "失败"),
    infraError: "基础设施错误",
    notRun: "未运行",
    checking: "检查中",
    stalled: "已卡住",
    exposed: "存在风险",
    isolation: {
      separated: "隔离运行",
      "in-process": "进程内",
    },
    base: "基线报告",
    counts: (pass: number, fail: number, error: number) =>
      `${pass} 通过 · ${fail} 失败 · ${error} 错误`,
    confirm: (count?: number) =>
      `验收测试失败${count && count > 0 ? `（${count}）` : ""}。仍要合并吗？该改动不会被标记为已验证，相关功能会被标出风险。`,
    confirmInfraError:
      "验收测试发生基础设施错误。仍要合并吗？该改动不会被标记为已验证，相关功能会被标出风险。",
    landAnyway: "仍要合并",
    forceLanded: "强制合并 · 验收失败",
    provenance: "已通过验收验证",
    noProof: "未附验收验证",
    structureProof: "结构",
    concern: (number: number, count?: number) =>
      `任务 #${number} 已强制合并 · 验收失败${count && count > 0 ? `（${count}）` : ""}`,
    defaultImage: "默认镜像",
    setupCommands: "准备命令",
    setupCommand: (row: number) => `准备命令 ${row}`,
    addCommand: "添加准备命令",
    removeCommand: (row: number) => `移除准备命令 ${row}`,
    network: "准备阶段网络",
    bridge: "桥接",
    none: "无网络",
    cacheMounts: "只读缓存挂载",
    hostPath: "宿主机路径",
    containerPath: "容器路径",
    addMount: "添加缓存挂载",
    removeMount: (row: number) => `移除缓存挂载 ${row}`,
    invalidImage: "请输入有效的验收镜像名称。",
    invalidMount: "请为每个缓存挂载填写绝对宿主机路径与容器路径。",
  },
  shell: {
    brand: "Yggdrasill",
    modes: {
      conversation: "对话",
      board: "看板",
    },
    unreadReplies: "主 Agent 有新回复",
    connection: {
      Connected: "已连接",
      Connecting: "连接中…",
      Reconnecting: "重连中…",
      Restarted: "已断开",
      Unauthorized: "已断开",
      Demo: "演示模式",
    },
    serverNotReachableBanner: "无法连接服务端 — 正在重试…",
    serverRestartedBanner: "已退出登录，请打开终端打印的链接。",
    unauthorizedBanner: "已退出登录，请打开终端打印的链接。",
    disconnectedLabel: "已断开",
    disconnectedLastKnown: (label: string) => `上次状态：${label}`,
    disconnectedWorkingGroup: "上次进行中（已断开）",
    disconnectedCoordinatorTitle: "已断开 — 服务端状态未知",
    launchTokenTitle: "登录",
    launchTokenBody: "请打开终端打印的链接。",
    openDemoPreview: "打开演示预览",
    noProjectTitle: "未选择项目",
    noProjectBody: "添加本地 Git 仓库即可开始项目对话和功能看板。",
    addProjectCta: "+ 添加项目",
    loadingProject: "正在加载项目对话…",
    m8BackendUnavailableTitle: "项目对话不可用",
    m8BackendUnavailableBody:
      "当前服务端尚未开放项目对话接口。可在 设置 → 历史记录 查看历史会话，或打开演示预览体验。",
    openSettings: "设置",
    openTaskPanel: "任务面板",
    closeRightPanel: "关闭面板",
    inspectorPanelLabel: "详情面板",
    retry: "重试",
  },
  sidebar: {
    projectsHeading: "项目",
    addProject: "添加项目",
    tasksHeading: "任务",
    noTasks: "暂无任务。",
    groups: {
      needs_you: "需要你",
      working: "进行中",
      up_next: "接下来",
      ready: "就绪",
      done: "已完成",
      closed: "已关闭",
      discarded: "已关闭",
    },
    settingsButton: "设置",
    expandSidebar: "展开侧栏",
    collapseSidebar: "收起侧栏",
    railNavLabel: "侧栏导航",
    sidebarLabel: "项目侧栏",
    drawerLabel: "展开的侧栏抽屉",
  },
  coordinator: {
    pickerTitle: "为此项目选择主 Agent",
    pickerSubtitle:
      "每个项目只有一个由主 Agent 驱动的对话，主 Agent 只读仓库并通过 MCP 管理看板与任务。请选择支持 MCP 的配置开始。",
    noProfilesAvailable: "暂无支持 MCP 的配置。",
    startCoordinator: "启动主 Agent",
    startingCoordinator: "正在启动…",
    noCoordinatorBadge: "未配置主 Agent",
    coordinatorPrefix: "主 Agent：",
    providerChangeTitle: "切换主 Agent 提供方？",
    providerChangeBody:
      "切换提供方会携带项目简报（指令、决策、看板摘要、未完成任务与近期对话）开启新的主 Agent 会话。",
    switchFrom: "原来",
    switchTo: "改为",
    confirmSwitch: "确认切换",
    cancelSwitch: "取消",
    incompatibleMcp: "该 Agent 不支持 MCP",
    unavailableAgent: "Agent 不可用",
    statusPrefix: "状态",
    notRunningStatus: "未运行",
    interruptedStatus: "已中断 · 未运行",
    nextMessageStartsHint: "下一条消息会启动主 Agent。",
    interruptedNextMessageHint: "主 Agent 已中断，当前未运行。下一条消息会启动主 Agent。",
    quotaExhaustedTitle: "主 Agent 配额已用尽",
    quotaModelLabel: "模型：",
    quotaResetsLabel: "限额恢复时间：",
    quotaSinceLabel: "达到限额时间：",
    quotaHints: {
      choose_another_model: "请在 Agent 设置里换一个 Agent 或模型",
    },
  },
  conversation: {
    loadEarlier: "加载更早的消息",
    loadingEarlier: "正在加载…",
    loadEarlierFailed: "加载更早的消息失败",
    emptyTitle: "对话已就绪",
    emptyBody: "向主 Agent 提问、更新看板，或分派后台任务。",
    composerPlaceholder: "向主 Agent 发消息…（以 #n 开头直接发给指定任务，Enter 发送，Shift+Enter 换行）",
    send: "发送",
    sending: "发送中…",
    stop: "停止",
    stopping: "停止中…",
    stoppedSummary: (workingTaskNumbers: readonly number[], runningAcceptanceChecks: number) => {
      const taskPart =
        workingTaskNumbers.length > 0
          ? `任务 ${workingTaskNumbers.map(n => `#${n}`).join("、")}`
          : null;
      const checkPart =
        runningAcceptanceChecks > 0 ? `${runningAcceptanceChecks} 项验收检查` : null;
      if (taskPart && checkPart) {
        return `已停止。${taskPart} 和 ${checkPart}仍在运行。`;
      }
      if (taskPart) {
        return `已停止。${taskPart} 仍在运行。`;
      }
      if (checkPart) {
        return `已停止。${checkPart}仍在运行。`;
      }
      return "已停止。";
    },
    alreadyStoppedNotice: "该轮次已停止。",
    stopFailedGeneric: "无法停止主 Agent 当前轮次。",
    dismissNotice: "关闭提示",
    destinationToCoordinator: "发给主 Agent",
    destinationRouteToTask: (taskNumber: number) => `发给 #${taskNumber}`,
    destinationReadyResetWarning: "发送会重置当前的就绪结果。",
    destinationTaskNotFoundNote: "任务不存在。",
    taskNotFoundError: (taskNumber: number) => `任务 #${taskNumber} 不存在。`,
    retrySend: "重试",
    sendFailedRestarted: "无法发送消息：当前浏览器已退出登录，请打开终端打印的链接。",
    sendFailedUnreachable: "无法发送消息：连接不到服务端，请确认 Yggdrasill 正在运行后重试。",
    sendFailedGeneric: "发送消息失败，请重试。",
    youLabel: "你",
    coordinatorLabel: "主 Agent",
    streamingLabel: "输出中",
    disconnectedStreamingLabel: "已断开",
    interruptedLabel: "已中断",
    stoppedMessage: "已停止，不会再回答",
    heldMessage: "已留着，随你下一条消息一起处理",
    queuedMessage: "已排队，主 Agent 很快会看到",
    replyToQuestionTag: "回答问题",
    pendingApprovalMessageTag: "待审批提醒",
    pendingApprovalJumpHint: "请点击下方待审批卡片上的按钮。",
    yesNudgeTitle: "审批需要点击选项按钮",
    yesNudgeBody: "直接回复“是”无法授予工具权限，请点击待审批卡片上的选项按钮。",
    jumpToApprovalCard: "跳转到审批卡片",
    sendAsTextAnyway: "仍作为普通消息发送",
    dismissNudge: "关闭",
    closedTaskOfferTitle: (taskNumber: number, taskTitle?: string) =>
      taskTitle
        ? `任务 #${taskNumber}（${taskTitle}）无法接收消息`
        : `任务 #${taskNumber} 无法接收消息`,
    closedTaskReason: (taskNumber: number, state: string) =>
      `任务 #${taskNumber} 当前处于「${formatTaskStateZh(state)}」状态，无法接收新消息。`,
    closedTaskGenericReason: (taskNumber: number) =>
      `任务 #${taskNumber} 当前状态无法接收消息。`,
    closedTaskOfferHint: "你可以把这条消息发给主 Agent，或继续编辑。",
    sendToCoordinatorInstead: "发给主 Agent",
    keepEditing: "继续编辑",
    anchorRemoveLabel: "移除看板引用",
    historicalAnchorNote: "历史引用",
    anchorRevPrefix: "版本",
  },
  cards: {
    kinds: {
      task_created: "已创建任务",
      task_routed: "已转发消息",
      task_ready: "可以合并",
      task_failed: "任务失败",
      task_stalled: "注意 · 已卡住",
      task_base_behind: "基准落后",
      approval: "需要审批",
      question: "问题",
      acceptance_blocked: "隐藏验收",
      task_landed: "已合并",
      task_worker_finished: "执行 Agent 已完成 · 等待集成",
    },
    inspectTask: "打开任务",
    overlapWarning: "与其它任务的看板功能路径重叠",
    routedChipPrefix: "→",
    reassignedFrom: "改派自",
    reassignButton: "改派",
    reassignToLabel: "将排队消息改派给：",
    confirmReassign: "移动",
    cancelReassign: "取消",
    deliveryLabels: {
      queued: "排队中",
      delivered: "已送达",
      cancelled: "已取消",
      failed: "失败",
    },
    checksPassed: "检查通过",
    checksPartial: "部分检查",
    checksUnavailable: "检查不可用",
    landButton: "合并",
    diffButton: "改动",
    checksButton: "检查",
    rebaseRetestButton: "变基重测",
    discardButton: "丢弃",
    cancelTaskButton: "取消任务",
    supersededReason: "已被更新的候选提交替代",
    supersededCardReason: "已被更新的状态替代",
    alreadyLandedReason: "已合并",
    landingInProgressReason: "正在合并",
    hostCheckRunningReason: "本机检查运行中…",
    taskUnavailableReason: "任务不可用",
    notReadyReason: "任务已不再就绪",
    landRefusedTitle: "合并被拒绝",
    landRefusedCandidateLabel: "候选提交",
    landRefusal: {
      pathSeparator: "、",
      pathsWithMore: (paths: string, remaining: number) => `${paths} 等另外 ${remaining} 个`,
      localChangesTracked: (paths: string) =>
        `项目文件夹在 ${paths} 有本地改动。提交或移走这些改动后，再点一次合并。`,
      localChangesTrackedNoPaths:
        "项目文件夹中有本地改动。提交或移走这些改动后，再点一次合并。",
      localChangesUntracked: (paths: string) =>
        `项目文件夹中有本地文件 ${paths}。把这些文件移出项目文件夹后，再点一次合并。`,
      localChangesUntrackedNoPaths:
        "项目文件夹中有本地文件。把这些文件移出项目文件夹后，再点一次合并。",
      ignoredOverlap: (paths: string) =>
        `合并会覆盖被忽略的本地文件（${paths}）。把这些文件移出项目文件夹后，再点一次合并。`,
      ignoredOverlapNoPaths:
        "合并会覆盖被忽略的本地文件。把这些文件移出项目文件夹后，再点一次合并。",
      wrongBranch: (currentBranch: string, expectedBranch: string) =>
        `项目文件夹当前在 ${currentBranch} 分支，切到 ${expectedBranch} 后再点合并。`,
      wrongBranchDetached: (expectedBranch: string) =>
        `项目文件夹当前不在任何分支上，切到 ${expectedBranch} 后再点合并。`,
      wrongBranchUnknown:
        "项目文件夹当前不在目标分支上，切到目标分支后再点合并。",
      gitOperation:
        "请先完成项目文件夹中正在进行的 Git 操作，再点一次合并。",
      hiddenIndex: (paths: string) =>
        `Git 正在跳过对 ${paths} 的改动。让 Git 重新检查这些文件后，再点一次合并。`,
      hiddenIndexNoPaths:
        "Git 正在跳过索引中部分文件的改动。让 Git 重新检查这些文件后，再点一次合并。",
      conflicts: (paths: string) =>
        `先解决 ${paths} 中的 Git 冲突，再点一次合并。`,
      conflictsNoPaths:
        "先解决项目文件夹中的 Git 冲突，再点一次合并。",
      recoveryNeeded: (paths: string) =>
        `上一次合并被中断，需要检查 ${paths}。确认无误后，再点一次合并。`,
      recoveryNeededNoPaths:
        "上一次合并被中断，需要检查项目文件夹的分支、暂存区和文件。确认无误后，再点一次合并。",
      candidateChanged:
        "点击合并后任务已有新的候选提交，请查看最新候选提交后再点合并。",
    },
    mergeRebuildingTitle: "正在重建并重测",
    mergeRebuildingNotice: (targetBranch: string) =>
      `上次检查后 ${targetBranch} 分支已有新提交，正在重建并重新测试；就绪后再点击“合并”。`,
    openLandButton: "打开合并",
    conflictMarkersBadge: "存在冲突标记",
    conflictMarkersTipLabel: "执行 Agent 提交",
    conflictMarkersSummary: (count: number) => `有 ${count} 个文件残留冲突标记`,
    conflictMarkersOverflow: (count: number) => `另有 ${count} 个文件`,
    stallReasons: {
      no_activity: "执行 Agent 已超过 3 分钟无活动",
      waiting_overdue: "等待状态已超过 5 分钟未处理",
      ready_overdue: "可以合并已超过 30 分钟",
    },
    stallCleared: "已恢复",
    stallSince: (time: string) => `自 ${time} 起`,
    baseBehindSummary: (branch: string, count: number) => `${branch} 已前进 ${count} 次提交`,
    approvalResolved: "已处理",
    approvalCancelled: "已取消",
    approvalAlwaysConfirmTitle: "确认不再询问？",
    approvalAlwaysConfirmProceed: "确认",
    approvalAlwaysConfirmBack: "返回",
    approvalOptions: {
      allow_once: "允许一次",
      allow_always: "始终允许",
      reject_once: "拒绝一次",
      reject_always: "始终拒绝",
    },
    approvalButtonsOnlyNote: "请点击选项按钮处理（直接输入文字不会生效）。",
    questionPlaceholder: "输入你的回复…",
    questionSubmit: "回复",
    questionDeclineLabel: "先不做",
    questionDeclineAnswer: "算了，先不做。",
    questionMoreBelow: "向下滚动查看更多",
    taskConfirmationQuestion: (title: string) => `要再创建一个任务“${title}”吗？`,
    taskConfirm: "确认",
    taskDecline: "拒绝",
    taskConfirmed: "已确认",
    taskDeclined: "已拒绝",
    questionSubmitting: "发送中…",
    questionAnswered: "已回复",
    questionCancelled: "已取消",
    questionSuperseded: "已由你的消息替代",
    landedSummary: (branch: string) => `已合并到 ${branch}`,
    personInstructionsCount: (count: number) => `你的指令 · ${count}`,
    rebuildingEvent: "目标分支有了新提交，正在新的目标上重建并重新测试。",
    landRefusedMergedLater: "后来已合并",
  },
  task: {
    backToBoardInspector: "← 返回看板",
    closeTaskPanel: "关闭任务面板",
    status: {
      queued: "排队中",
      working: "进行中",
      rebuilding: "正在重建",
      reviewing: "审查中",
      needsApproval: "需要审批",
      needsInput: "需要回复",
      waitingOnTask: "等待依赖任务",
      ready: "就绪",
      readyUnreviewed: "就绪 · 未审查",
      readyMergeRefused: "就绪 · 合并被拒绝",
      reviewingMergeRefused: "审查中 · 合并被拒绝",
      baseBehind: (count: number) => `基准落后（${count}）`,
      landing: "正在合并",
      landed: "已合并",
      failed: "失败",
      interrupted: "已中断",
      coordinatorHandling: "主 Agent 处理中",
      cancelled: "已取消",
      discarded: "已丢弃",
    },
    tabs: {
      thread: "对话",
      diff: "改动",
      checks: "检查",
      land: "合并",
    },
    actions: {
      continue: "继续",
      continuing: "继续中…",
      continueMessage: "继续",
      cancel: "取消",
      cancelling: "取消中…",
      discard: "丢弃",
      discarding: "丢弃中…",
      rebaseRetest: "变基重测",
      rebasing: "变基中…",
      land: "合并",
      landing: "正在合并…",
    },
    briefHeading: "任务说明",
    firstBriefHeading: "最初任务要求",
    briefExpand: "展开全部",
    briefCollapse: "收起",
    metadataHeading: "工作树与基准",
    candidateBaseLabel: "候选基准",
    dispatchBaseLabel: "派发基准",
    effectiveModeLabel: "模式",
    workerLabel: "执行 Agent",
    waitHeading: "等待中",
    blockedStatusLabel: "已阻塞",
    blockedHeading: "已阻塞",
    blockedByPrerequisite: (
      taskNumber: number,
      state: "failed" | "cancelled" | "discarded",
    ) => `被 #${taskNumber} 阻塞（${formatTaskStateZh(state)}）`,
    blockedDetail: (
      taskNumber: number,
      state: "failed" | "cancelled" | "discarded",
    ) =>
      state === "failed"
        ? `前置任务 #${taskNumber} 失败。`
        : `前置任务 #${taskNumber} 已${formatTaskStateZh(state)}。`,
    threadEmpty: "暂无消息或执行记录。",
    threadLoading: "正在加载任务对话…",
    timeline: {
      toolStatus: {
        pending: "等待中",
        in_progress: "进行中",
        completed: "已完成",
        failed: "失败",
        cancelled: "已取消",
        interrupted: "已中断",
      },
      output: "输出",
      thought: "思考",
      plan: "计划",
      subagent: "子 Agent",
      subagentStatus: { Running: "运行中", Done: "已完成" },
      sessionStatus: {
        starting: "启动中",
        idle: "空闲",
        running: "运行中",
        awaiting_approval: "等待审批",
        error: "出错",
        closed: "已关闭",
        interrupted: "已中断",
      },
      turnEnded: (reason: string) => `本轮结束：${reason}`,
      stopReasons: {
        end_turn: "正常结束",
        cancelled: "已取消",
        max_tokens: "达到长度上限",
        refusal: "被拒绝",
        error: "出错",
      },
    },
    messageBoxPlaceholder: "直接给此任务发消息…（Enter 发送，Shift+Enter 换行）",
    readyFollowupNote: "向已就绪任务追加消息会清除当前候选提交并开始新一轮执行。",
    reviewWaitsForLimit: (time: string) => `审查等额度恢复，${time} 后继续`,
    reviewWaitsUntil: (time: string) => `${time} 后审查`,
    reviewStoppedBrief: "审查已停 · 发下一条消息继续",
    reviewingFollowupNote: "向审查中的任务追加消息会取代当前审查并开始新一轮执行。",
    diffEmpty: "暂无改动。",
    diffStatHeading: "改动统计",
    diffPatchHeading: "改动内容",
    widenPanel: "加宽",
    narrowPanel: "还原",
    widenPanelTitle: "加宽面板以便阅读",
    narrowPanelTitle: "恢复面板宽度",
    diff: {
      filesHeading: (count: number) => `改动了 ${count} 个文件`,
      jumpToFile: (path: string) => `跳到 ${path}`,
      foldFile: (path: string) => `收起 ${path}`,
      expandFile: (path: string) => `展开 ${path}`,
      binaryBadge: "二进制",
      binaryNotice: "二进制文件，未显示内容。",
      renamedWithoutChanges: "仅重命名，内容未改动。",
      modeChangedOnly: "仅改动了文件权限。",
      emptyFileNotice: "空文件。",
      statusAdded: "新增",
      statusDeleted: "删除",
      statusRenamed: "重命名",
      statusCopied: "复制",
      lockFileTag: "锁文件",
      boardFileTag: "看板",
      unfinishedNotice: "执行 Agent 还在写，这不是最终改动",
      truncatedNotice: "改动较长，这里只显示前面部分。",
    },
    checksEmpty: "尚未记录集成检查。",
    checksUnavailableTitle: "检查不可用",
    checksUnavailableBody: "看板尚未配置检查命令。你仍可在明确确认后合并此候选提交。",
    checksPartialTitle: "部分检查",
    checksPartialBody: (skippedCount: number) =>
      `集成检查期间跳过了 ${skippedCount} 项测试。合并前请确认这些跳过项。`,
    checksPartialLandedBody: (skippedCount: number) =>
      `集成检查期间跳过了 ${skippedCount} 项测试。`,
    checksCountsLabel: "结果",
    checksFailureKindLabel: "失败类型",
    checksSetupLabel: "环境准备",
    checksCommandLabel: "命令",
    checksCwdLabel: "工作目录",
    checksExitCodeLabel: "退出码",
    checksTimeoutLabel: "超时",
    checksFinishedLabel: "完成时间",
    landTitle: "集成候选提交",
    landCandidateSha: "候选 SHA",
    landTargetBranch: "目标分支",
    landChecksLabel: "检查",
    landHostCheckLabel: "本机",
    landHostCheckRunningNote:
      "正在本机运行完整检查。合并、变基重测、丢弃和发送任务消息需等检查完成后进行。",
    landBaseBehindWarning: (count: number) =>
      `目标分支已前进 ${count} 次提交，建议合并前先变基并重新测试。`,
    landNotReadyNote: (state: string) =>
      `仅当任务就绪时才能合并（当前状态：${formatTaskStateZh(state)}）。`,
    landReviewingNote: "主 Agent 还没审查完。你仍可在确认后合并此候选提交。",
    landReviewStoppedNote: "已停止审查，发下一条消息会继续；也可以确认后直接合并。",
    landUnreviewedConfirmTitle: "尚未审查 — 仍要合并？",
    landUnreviewedConfirmBody: (shortSha: string) =>
      `主 Agent 还没审查完候选提交 ${shortSha}。确认不等待审查结论直接合并。`,
    landUnreviewedConfirmProceed: "仍要合并",
    landChecksUnavailableConfirmTitle: "确认无检查直接合并",
    landChecksUnavailableConfirmBody: "此候选提交未运行自动化检查。确认在没有检查的情况下合并。",
    landConfirmProceed: "确认无检查合并",
    landPartialChecksConfirmTitle: "确认带部分检查合并",
    landPartialChecksConfirmBody: (skippedCount: number, shortSha: string) =>
      `候选提交 ${shortSha} 跳过了 ${skippedCount} 项测试。确认以部分检查覆盖率合并。`,
    landPartialConfirmProceed: "确认部分检查合并",
    landConfirmCandidateLabel: "候选提交",
    landConfirmCancel: "取消",
    discardConfirmTitle: (taskNumber: number) => `丢弃任务 #${taskNumber}？`,
    discardConfirmBody: (dependentTaskNumbers?: readonly number[]) => {
      const nums = dependentTaskNumbers ?? [];
      if (nums.length === 0) {
        return "它的改动会永久删除，无法撤销。";
      }
      if (nums.length === 1) {
        return `它的改动会永久删除。#${nums[0]} 建在它上面，主 Agent 会提出怎么处理它。`;
      }
      const list =
        nums.length === 2
          ? `#${nums[0]} 和 #${nums[1]}`
          : `${nums.slice(0, -1).map(n => `#${n}`).join("、")} 和 #${nums[nums.length - 1]}`;
      return `它的改动会永久删除。${list} 建在它上面，主 Agent 会提出怎么处理它们。`;
    },
    discardConfirmProceed: "确认丢弃",
    discardConfirmCancel: "取消",
    candidateChangedNotice: "服务端候选 SHA 已变更，任务面板已刷新为最新状态。",
    commit: {
      heading: "提交内容",
      oneCommit: "1 条提交",
      onTarget: (branch: string) => `将合入 ${branch}`,
      addedToTarget: (branch: string) => `已合入 ${branch}`,
      authorLabel: "作者",
      committerLabel: "提交者",
      editButton: "编辑",
      subjectInlineLabel: "提交",
      editSubjectTitle: "编辑提交信息",
      subjectLabel: "主题",
      subjectPlaceholder: "简短概括这次改动",
      bodyLabel: "正文（可选）",
      bodyPlaceholder: "补充提交信息细节",
      saveRecheckNotice: "保存后会重新构建并运行检查，就绪后再点击“合并”。",
      saveButton: "更新提交信息并重检",
      savingButton: "正在更新…",
      cancelEditButton: "取消",
      unsavedBlocksMerge: "请先保存或取消提交信息的修改，再合并。",
      openEditLink: "查看修改",
      recheckingTitle: "正在用新的提交信息重新检查",
      recheckingBody: "正在重新构建并运行检查，就绪后再点击“合并”。",
      identityFallbackNotice:
        "当前仓库还没有配置 Git 用户名或邮箱，这条提交会使用 Yggdrasill 的默认身份。",
      signingRequestedNotice:
        "当前仓库开启了提交签名要求，但合并创建的提交不会签名。",
      legacyHeading: "旧版候选包含的提交",
      legacyCount: (count: number) => `${count} 条提交`,
      legacyLoading: "正在加载提交列表…",
      legacyEmpty: "这是旧版本构建的候选提交，暂无提交明细。",
      legacyBoardChangedNotice: "这个旧版候选还会改动 .yggdrasill/board.json。",
      errors: {
        subjectEmpty: "请填写提交主题。",
        subjectTooLong: (max: number) => `提交主题不能超过 ${max} 个字符。`,
        subjectControlChars: "主题只能写一行，且不能包含控制字符。",
        bodyTooLong: (max: number) => `提交正文不能超过 ${max} 个字符。`,
        bodyControlChars: "提交正文不能包含控制字符。",
        internalIdentifiers: "请去掉像 Task #1 或 Ygg-Task 这样的内部编号。",
        invalidGeneric: "请检查提交信息后再试。",
        candidateChangedNew: "这个任务已经有了新的候选提交。查看最新状态后，再保存你的提交信息。",
        candidateChangedNone: "当前候选提交已失效。请等任务再次就绪后再试。",
        taskNotReady: "任务目前不在就绪状态，暂时不能修改提交信息。",
        queuedFollowUp: "有一条后续消息正在等 Worker 处理，等它完成后再修改提交信息。",
        hostCheckRunning: "本机完整检查正在运行，等检查完成后再保存你的提交信息。",
        privateCommitMessage: "请去掉提交信息里的私密内容、密钥或内部编号，然后再试。",
        notFound: "找不到这个任务，请从项目中重新打开任务后再试。",
        saveFailed: "没能更新提交信息，请再试一次。",
      },
    },
  },
  checks: {
    outcomes: {
      passed: "检查通过",
      partial: "部分检查",
      unavailable: "检查不可用",
      failed: "检查失败",
      timed_out: "检查超时",
      error: "检查出错",
    },
    countsSummary: (counts: { passed: number; failed: number; skipped: number }) =>
      `${counts.passed} 通过 · ${counts.failed} 失败 · ${counts.skipped} 跳过`,
    partialSublabel: (skippedCount: number) => `部分检查（${skippedCount} 项跳过）`,
    skips: {
      cleanPassed: (passed: number, skipped: number, branch?: string) =>
        `检查通过 · ${passed} 通过 · ${skipped} 跳过（与 ${branch ?? "目标分支"} 相同）`,
      newHeading: (count: number) => `新增跳过或缺失 ${count} 项`,
      moreSameAsBranch: (count: number, branch?: string) =>
        `另有 ${count} 项与 ${branch ?? "目标分支"} 相同`,
      knownListToggle: (count: number, branch?: string) =>
        `查看与 ${branch ?? "目标分支"} 相同的 ${count} 项跳过`,
      uncomparedListHeading: (count: number) => `跳过 ${count} 项测试`,
      omitted: (count: number) => `另有 ${count} 项未列出`,
      changes: {
        newly_skipped: "新跳过",
        missing: "缺失",
        added: "新增但跳过",
      },
      notComparedReasons: {
        nothing_passed: () => "这次检查没有测试通过，需要你确认。",
        unnamed: (branch?: string) =>
          `测试报告没有写出所有跳过测试的名称，无法与 ${branch ?? "目标分支"} 对比。`,
        target_failed: (branch?: string) =>
          `${branch ?? "目标分支"} 上的检查没有跑完，无法对比跳过的测试。`,
        target_timed_out: (branch?: string) =>
          `${branch ?? "目标分支"} 上的检查超时了，无法对比跳过的测试。`,
        target_unnamed: (branch?: string) =>
          `${branch ?? "目标分支"} 的测试报告缺失，或没有写出所有跳过测试的名称，无法对比。`,
      },
      readyPartialNewSkips: (count: number) => `新跳过或缺失 ${count} 项`,
      readyPartialNotCompared: (branch?: string) =>
        `未能与 ${branch ?? "目标分支"} 对比`,
      readyPartialNothingPassed: "没有测试通过",
    },
    diffFlagsAriaLabel: "候选提交改动标记",
    diffFlags: {
      testsChanged: "改动了测试",
      existingTestsModified: "修改了已有测试",
      testsAdded: "新增了测试",
      testEntryPointsChanged: "改动了测试入口",
      dependencyFilesChanged: "改动了依赖文件",
    },
    failureKindBadges: {
      setup: "准备失败",
      runner: "运行器失败",
      tests: "测试失败",
    },
    failureKindNames: {
      setup: "环境准备",
      runner: "运行器",
      tests: "测试",
    },
    confinedBoundaryLabel: "沙箱",
    hostBoundaryLabel: "本机",
    runHostCheckButton: "在本机运行完整检查",
    runningHostCheckButton: "正在本机运行…",
    hostCheckRunningLabel: "本机检查运行中…",
    hostCheckRunningDetail: (shortSha: string) => `正在本机运行候选提交 ${shortSha} 的完整检查…`,
    hostCheckConfirmTitle: "在本机运行完整检查",
    hostCheckConfirmBody: (shortSha: string) =>
      `这会在沙箱外直接在本机运行候选提交 ${shortSha} 的代码。运行前请先查看改动。`,
    hostCheckConfirmProceed: "在本机运行",
    hostCheckReviewDiff: "查看改动",
    hostCheckFailedFallback: "本机检查请求失败",
    hostPassedSublabel: "本机检查通过",
    hostFailedSublabel: "本机检查失败",
    hostPassedWaivesPartial: (shortSha: string) =>
      `候选提交 ${shortSha} 已通过本机完整检查，合并时不再需要部分检查确认。`,
    hostFailedKeepsPartial: "本机检查未通过，合并时仍需确认部分检查覆盖率。",
    setupOutcomes: {
      skipped: "已跳过",
      passed: "通过",
      failed: "失败",
      timed_out: "超时",
      error: "错误",
    },
    setupExitCode: (code: number) => `退出码 ${code}`,
    falsification: {
      heading: "回退检查（仅供参考）",
      provisionalLabel: "候选结果",
      outcomes: {
        completed: "已完成",
        declined: "已跳过",
        skipped: "已跳过",
        error: "出错",
      },
      verdicts: {
        falsified: "已证伪",
        unfalsified: "仍通过",
        error: "出错",
        missing: "缺失",
      },
      verdictExplanations: {
        falsified: "去掉改动后断言失败",
        unfalsified: "去掉改动后仍然通过",
        missing: "对照组上无法运行",
        error: "执行出错，不作为证据",
      },
      countsSummary: (counts: {
        falsified: number;
        unfalsified: number;
        error: number;
        missing: number;
      }) =>
        `${counts.falsified} 已证伪 · ${counts.unfalsified} 仍通过 · ${counts.error} 出错 · ${counts.missing} 缺失`,
      taskHeadline: (counts: {
        falsified: number;
        unfalsified: number;
        error: number;
        missing: number;
      }) => {
        const total = counts.falsified + counts.unfalsified + counts.error + counts.missing;
        const prefix = `你的 ${total} 项测试：`;
        if (counts.falsified === total) return `${prefix}${total} 项已证伪`;
        if (counts.unfalsified === total) return `${prefix}${total} 项去掉改动后仍通过`;
        if (counts.missing === total) return `${prefix}${total} 项在对照组缺失`;
        if (counts.error === total) return `${prefix}${total} 项在对照组出错`;
        const parts: string[] = [];
        if (counts.falsified > 0) parts.push(`${counts.falsified} 项已证伪`);
        if (counts.unfalsified > 0) parts.push(`${counts.unfalsified} 项仍通过`);
        if (counts.missing > 0) parts.push(`${counts.missing} 项缺失`);
        if (counts.error > 0) parts.push(`${counts.error} 项出错`);
        return `${prefix}${parts.join(" · ")}`;
      },
      otherTestsSummary: (counts: {
        falsified: number;
        unfalsified: number;
        error: number;
        missing: number;
      }): string | null => {
        const total = counts.falsified + counts.unfalsified + counts.error + counts.missing;
        if (total <= 0) return null;
        if (counts.falsified === 0 && counts.error === 0 && counts.missing === 0) {
          return `其余 ${total} 项测试未受影响`;
        }
        const parts: string[] = [];
        if (counts.falsified > 0) parts.push(`${counts.falsified} 项已证伪`);
        if (counts.error > 0) parts.push(`${counts.error} 项出错`);
        if (counts.missing > 0) parts.push(`${counts.missing} 项缺失`);
        if (counts.unfalsified > 0) parts.push(`${counts.unfalsified} 项未受影响`);
        return `其余 ${total} 项测试：${parts.join(" · ")}`;
      },
      casesSummary: (count: number) => `${count} 项用例`,
      allCasesSummary: (count: number) => `全部 ${count} 项用例`,
      moreTaskCasesNote: (remaining: number) => `完整列表中还有 ${remaining} 项`,
    },
    review: {
      outcomes: {
        approved: "已通过审查",
        concern: "有顾虑",
        not_reviewed: "未审查",
      },
      notReviewedReasons: {
        no_coordinator: "项目没有主 Agent",
        coordinator_unavailable: "主 Agent 会话不可用",
        coordinator_interrupted: "主 Agent 已中断",
        coordinator_failed: "主 Agent 出错或无法启动",
        review_interrupted: "审查已中断",
        no_activity: "主 Agent 长时间没有动态",
        no_verdict: "提醒后主 Agent 仍未给出审查结果",
      },
      reworkRounds: (count: number) => `${count} 轮审查`,
      mergeNoteLabel: "合并前注意",
    },
  },
  settings: {
    title: "设置",
    tabs: {
      agents: "Agent",
      project: "项目",
      profiles: "配置",
      browsers: "浏览器",
      history: "历史记录",
    },
    coordinatorSectionTitle: "项目主 Agent",
    coordinatorProfileLabel: "主 Agent 配置",
    selectProfilePlaceholder: "选择兼容的配置…",
    applyCoordinator: "更新主 Agent",
    instructionsLabel: "项目说明（Markdown）",
    decisionsLabel: "长期决策（Markdown）",
    maxConcurrentLabel: "最大并发任务数",
    workerAutonomyLabel: "任务 Worker",
    workerAutonomyTimingNote:
      "立即生效，包括运行中的任务（仅限 Claude 和 Codex worker）：切到“自主”会以“允许一次”通过待处理审批并免确认执行后续操作，切到“询问”从下一条命令起生效。",
    workerAutonomySaving: "正在保存…",
    workerAutonomySaved: "已保存 · 已生效",
    workerAutonomySaveFailed: (reason: string) => `未保存：${reason}`,
    workerAutonomyAskLabel: "询问",
    workerAutonomyAskBody: "执行命令可能会弹出审批卡片。",
    workerAutonomyAutonomousLabel: "自主",
    workerAutonomyAutonomousBody: "Worker 不会询问，而且只能改动它自己那份项目副本。",
    workerAutonomyDefaultPill: "新项目默认",
    workerAutonomyStillProtectedLabel: "仍受保护（两种模式）：",
    workerAutonomyStillProtectedBody:
      "合并始终由你操作；worker 的 Git 无法推送（来自其 Git 环境的护栏，而非绝对保证）；无法读取 ~/.ssh、~/.aws、~/.npmrc 和 GitHub CLI 配置等凭证文件；worker 只能写入自己的工作树、临时目录及对应 Agent 的状态目录，不能修改你的 Agent 设置。",
    workerAutonomyNotProtectedLabel: "不受保护：",
    workerAutonomyNotProtectedBody:
      "命令无需确认即可运行；任意网站均可访问；未在拒绝列表中的文件可读，包括命令行工具存入钥匙串的条目。",
    workerAutonomyMacOsNote: "需要 macOS。",
    autoFalsifyLabel: "自动回退证伪检查",
    autoFalsifyHint: "为符合条件的任务附加仅供参考的回退检查，默认关闭。",
    invalidMaxConcurrent: "最大并发任务数必须为正整数。",
    savedNotice: "项目设置已保存。",
    saveFailedFallback: "保存设置失败",
    saveSettings: "保存设置",
    savingSettings: "保存中…",
    exportJson: "导出 JSON",
    discardChangesTitle: "放弃未保存的更改？",
    discardChangesBody: "现在关闭设置将丢弃尚未保存的更改。",
    discardChangesConfirm: "放弃",
    keepEditing: "继续编辑",
    historyNotice: "此项目的看板起草与其他独立会话记录。",
    managedSessionsTitle: "主 Agent 与任务会话",
    managedSessionsNotice: "进行中及已完成的项目主 Agent 与任务 worker 会话日志。",
    managedRoleCoordinator: "主 Agent",
    managedRoleWorker: "任务 Worker",
    historyEventSystemBriefing: "系统简报",
    historyEventServerWake: "服务端唤醒",
    historyEventReviewWake: "审查唤醒",
    historyEventTaskPrompt: "任务提示",
    historyEventReviewRework: "审查返工",
    historyEventUserMessage: "用户消息",
    historyEventAgentMessage: "Agent 消息",
    historyEventAgentThought: "Agent 思考",
    historyEventToolCall: "工具调用",
    historyEventApproval: "审批",
    historyEventTurnEnd: "回合结束",
    historyEventStatusNotice: "状态提示",
    historyEventPlan: "计划",
    historyEventSubagent: "子 Agent",
    historyEventError: "错误",
    historyStatusBadges: {
      starting: "正在启动",
      idle: "空闲",
      running: "运行中",
      awaiting_approval: "等待审批",
      error: "错误",
      closed: "已关闭",
      interrupted: "已中断",
      quota: "额度已用尽",
    },
    historyRunStatusBadges: {
      running: "运行中",
      done: "已完成",
      error: "错误",
      cancelled: "已取消",
    },
    historySessionTitleCoordinator: "项目主 Agent",
    historySessionTitleUntitled: "未命名会话",
    legacySessionsTitle: "看板起草与其他会话",
    legacyRunsTitle: "历史编排运行",
    noLegacySessions: "此项目暂无其他会话记录。",
    noLegacyRuns: "此项目暂无历史编排运行记录。",
    historyNoEvents: "暂无记录的会话事件。",
    historyEventsFoldedEmpty: "会话事件已折叠为空。",
    languageLabel: "语言",
    languageHint: "此浏览器的界面语言",
    closeSettings: "关闭设置",
    settingsSectionsLabel: "设置分类",
  },
  agents: {
    openAgentSettings: "打开 Agent 设置",
    noCoordinatorSentence: "请在 Agent 设置中配置主 Agent 以开始此项目的对话。",
    composerDisabledReason: "请先在 Agent 设置中配置主 Agent 再发送消息。",
    scopeLabel: "作用范围",
    scopeAppDefaults: "应用默认",
    scopeThisProject: "当前项目",
    appDefaultsCaption: "用于新项目",
    thisProjectCaption: "当前选中项目的配置。",
    noProjectSelectedHint: "请先选择或添加项目以编辑项目级 Agent 设置。",
    modeOrchestration: "编排",
    coordinatorHeading: "主 Agent",
    coordinatorHint: "由一个支持 MCP 的 Agent 驱动对话并规划任务。",
    coordinatorProfileAriaLabel: "主 Agent 配置",
    coordinatorModelAriaLabel: "主 Agent 模型",
    selectCoordinatorPlaceholder: "选择主 Agent",
    noEligibleCoordinators: "暂无可用且支持 MCP 的主 Agent。",
    currentCoordinatorIneligibleNote:
      "当前主 Agent 不可用或需要登录，请选择其他可用配置。",
    workersHeading: "Worker 池",
    workersHint: "允许分派给后台任务的 Agent 与模型组合。",
    workerProfileAriaLabel: (index: number) => `Worker ${index} 配置`,
    workerModelAriaLabel: (index: number) => `Worker ${index} 模型`,
    addWorker: "添加 Worker",
    removeWorker: "移除 Worker",
    coordinatorOnly: "仅主 Agent",
    coordinatorOnlyHint: "当前允许池中未配置 Worker。",
    firstWorkerOnSaveHint: "保存后将自动成为首个 Worker。",
    asksBeforeActing: "操作前会询问",
    statusNotSet: "未设置",
    statusLoggedIn: "已登录",
    statusUnverified: "未验证",
    statusChecking: "检查中…",
    statusNeedsLogin: "需要登录",
    statusUnavailable: "不可用",
    optionChecking: (name: string) => `${name} — 检查中…`,
    unverifiedReasons: {
      timeout: "检查超时",
      incomplete: "检查未能完成",
      failed: (reason: string) => `检查未能完成：${reason}`,
      noLoginStatus: "该 Agent 未报告登录状态",
    },
    checkingCoordinatorsHint: "正在检查已安装的 Agent…",
    unverified: "未验证",
    agentDefaultModel: "Agent 默认",
    agentDefaultModelWithProfile: (model: string) => `Agent 默认（${model}）`,
    modelIdTooltip: (name: string, id: string) => `${name}（${id}）`,
    modelCustomPlaceholder: "Agent 默认",
    modelCheckingHint: "检查中",
    modelDropdownToggle: "显示已发现的模型",
    checking: "检查中…",
    checkingCount: (count: number) => `正在检查 ${count} 项…`,
    notLoggedIn: "需要登录",
    needsLoginSummary: (count: number) => `需要登录（${count}）`,
    unavailableSummary: (count: number) => `不可用（${count}）`,
    couldNotCheckSummary: (count: number) => `未能检查（${count}）`,
    recheck: "重新检查",
    recheckAll: "全部重新检查",
    copyHint: "复制",
    copiedHint: "已复制",
    advancedProfiles: "高级：配置管理",
    saveAppDefaults: "保存默认设置",
    saveProjectAgents: "保存",
    saving: "保存中…",
    savedAppDefaultsNotice: "已保存应用默认 Agent 设置。",
    savedProjectAgentsNotice: "已保存项目 Agent 设置。",
    saveFailedFallback: "保存 Agent 设置失败",
    loadFailedFallback: "加载 Agent 设置失败",
    checkFailedFallback: "检查失败",
    notInstalledReason: "未安装",
    antigravityAccounts: {
      sectionHeading: "Antigravity 账号",
      addAccountButton: "添加账号",
      addAccountNameLabel: "账号名称",
      addAccountNamePlaceholder: "例如：工作或个人",
      addAccountSubmit: "添加",
      addAccountAdding: "添加中…",
      addAccountNameRequired: "请输入账号名称。",
      addAccountFailed: "添加账号失败。",
      builtInNote: "使用本机登录",
      signedOutStatus: "未登录",
      signedOutReason: "登录后才能选为主 Agent 或执行 Agent。",
      optionSignedOut: (name: string) => `${name} — 请先登录`,
      signInButton: "登录",
      signingInButton: "正在启动…",
      signOutButton: "退出登录",
      signingOutButton: "正在退出…",
      deleteButton: "删除",
      deletingButton: "正在删除…",
      cancelButton: "取消",
      confirmSignOutPrompt: (name: string) => `退出“${name}”的登录？`,
      confirmDeletePrompt: (name: string) => `删除“${name}”及其登录状态？`,
      stepsAriaLabel: (name: string) => `登录 ${name}`,
      step1Label: "1. 打开 Google 登录页",
      openGoogleLink: "打开 Google 登录页",
      stepStarting: "正在准备 Google 登录链接…",
      step2Label: "2. 粘贴验证码或跳转后的网址",
      codePlaceholder: "验证码或 https://antigravity.google/oauth-callback?…",
      codeAriaLabel: "登录验证码或回调网址",
      submitCodeButton: "提交",
      verifyingLabel: "正在向 Antigravity 验证…",
      step3DoneTitle: "3. 完成 — 已登录。",
      step3ModelsLabel: (models: string) => `可用模型：${models}`,
      step3LoadingModels: "正在加载模型…",
      dismissDoneButton: "完成",
      expiresInMinutes: (minutes: number) => `${minutes} 分钟后过期`,
      expiresSoon: "1 分钟内过期",
      invalidLinkError: "收到异常的登录链接，请重新开始登录。",
      failures: {
        code_rejected: "Antigravity 拒绝了验证码，请重新开始登录。",
        expired: "登录已过期，请重新开始。",
        agent_failed: "Antigravity 未能完成登录，请检查 agy 安装和网络后重试。",
      },
      errors: {
        profile_in_use: "此账号正被运行中的会话使用。",
        sign_in_unsupported: "此项使用本机登录。",
        already_signed_in: "此账号已登录，请先退出后再重新登录。",
        sign_in_not_waiting: "当前登录已不再等待验证码。",
        sign_in_code_invalid: "请粘贴 Google 页面上的验证码或跳转后的网址，当前登录仍在等待。",
        profile_busy: "此账号正在进行其他登录或移除操作。",
        not_signed_in: "请先登录此账号，再选为主 Agent 或执行 Agent。",
        fallback: "登录请求失败。",
      },
    },
  },
  auth: {
    signInTitle: "登录",
    signInBody: "请打开终端打印的链接。",
    checkingTitle: "正在检查会话…",
    checkingBody: "正在连接 Yggdrasill。",
    unreachableTitle: "无法连接服务端 — 正在重试…",
    unreachableBody: "请确认 Yggdrasill 正在运行，本页会自动重连。",
    pairingTitle: "正在登录…",
    pairingBody: "正在核验一次性配对链接。",
    pairNextAction: "请重启 Yggdrasill，或在已登录浏览器中重新生成配对链接。",
    pairFailureTitles: {
      consumed: "配对链接已使用",
      expired: "配对链接已过期",
      revoked: "配对链接已失效",
      invalid: "无效的配对链接",
      rate_limited: "登录尝试过于频繁",
      missing: "缺少配对令牌",
      network: "无法连接服务端",
      unknown: "登录失败",
    },
    pairFailureMessages: {
      consumed: "此配对链接已被使用过。",
      expired: "此配对链接已过期。",
      revoked: "服务端已重启或链接已被撤销，此配对链接不再有效。",
      invalid: "此配对链接无效。",
      rate_limited: "登录失败次数过多，请稍后再试。",
      rate_limited_wait: (seconds: number) => `登录失败次数过多，请等待 ${seconds} 秒后再试。`,
      missing: "此链接中未找到配对令牌。",
      network: "无法连接 Yggdrasill 服务端以完成登录。",
      unknown: "无法使用此配对链接登录。",
    },
    browsers: {
      description: "已登录的浏览器在 Yggdrasill 重启后仍会保持连接。",
      thisBrowserBadge: "当前浏览器",
      revoke: "撤销",
      revoking: "撤销中…",
      signOut: "退出登录",
      signingOut: "正在退出…",
      createLink: "为其他浏览器创建链接",
      creatingLink: "正在创建…",
      copyLink: "复制",
      copiedLink: "已复制",
      linkShownOnceNote: "一次性链接 — 仅显示一次，5 分钟内有效。",
      linkExpiresPrefix: "过期时间",
      empty: "暂无活跃的浏览器会话。",
      loading: "正在加载已登录的浏览器…",
      refresh: "刷新",
      lastUsedLabel: "最近活跃",
      createdLabel: "登录时间",
      expiresLabel: "过期时间",
      unknownBrowser: "浏览器会话",
    },
  },
  markdown: {
    copyLabel: "复制",
    copyAriaLabel: "复制 Markdown",
    copiedLabel: "已复制",
    copyFailedLabel: "复制失败",
  },
  addProject: {
    title: "添加项目",
    subtitle: "输入项目文件夹的绝对路径。",
    closeDialog: "关闭对话框",
    pathLabel: "文件夹路径",
    pathPlaceholder: "/你的/项目/路径",
    choosingFolder: "正在选择文件夹…",
    chooserAlreadyOpen: "文件夹选择器已打开。",
    chooserFailedFallback: "无法打开文件夹选择器。",
    addFailedFallback: "添加项目失败",
    dismissError: "关闭错误提示",
    cancel: "取消",
    submit: "添加项目",
    adding: "正在添加…",
    gitInitTitle: "创建 Git 仓库？",
    gitInitFirstCommitTitle: "创建首个提交？",
    gitInitMissingRepo: "此文件夹还没有 Git 仓库。要在 main 分支上初始化仓库并创建一条空提交吗？",
    gitInitNoCommits: "此 Git 仓库还没有提交记录。要创建一条空的首个提交以打开该项目吗？",
    gitInitFilesSafe: "文件夹中的文件不会被修改或提交。",
    gitInitStagedSafe: "文件夹中的文件和已暂存的改动不会被修改或提交。",
    gitInitCreateRepo: "创建仓库",
    gitInitCreateCommit: "创建首个提交",
    gitInitCreating: "正在创建…",
    gitInitDecline: "不创建",
    folderMissingTitle: "创建文件夹和 Git 仓库？",
    folderMissingBody: "这个文件夹还不存在。要创建这个文件夹并初始化一个 Git 仓库吗？",
    folderMissingNote: "会在已有的上级文件夹里新建这一级文件夹，并在 main 分支上创建一条空提交。",
    folderMissingCreate: "创建文件夹",
  },
  serverMessageFormats: {
    parentFolderMissing: (parent: string) =>
      `文件夹“${parent}”不存在。请先创建它，或换一个位置。`,
  },
  serverMessages: {
    chooseAbsolutePath: "请选择文件夹的绝对路径。",
    chooseExistingFolder: "请选择已存在的文件夹。",
    folderMissing: "这个文件夹还不存在。",
    homeFolderNotAllowed: "不能选择主目录或其上级目录，请换一个文件夹。",
    insideGitRepository: "该文件夹位于 Git 仓库内部，请选择仓库根目录。",
    chooseGitCheckoutRoot: "请选择 Git 工作区的根目录。",
    notGitRepository: "此文件夹还没有 Git 仓库。",
    linkedGitNotAllowed: "无法初始化使用符号链接 .git 的目录。",
    chooseGitBranch: "请选择位于分支上的 Git 工作区。",
    noCommits: "当前分支还没有提交记录。",
    cannotOpenRepository: "无法打开此 Git 仓库，请检查文件夹及其权限。",
    pickerUnavailable: "此平台不支持文件夹选择器。",
    pickerAlreadyOpen: "文件夹选择器已打开。",
    pickerFailed: "无法选择文件夹。",
    coordinatorRequired: "请先在 Agent 设置中选择主 Agent。",
    sessionServiceUnavailable: "会话服务暂不可用。",
    projectNotFound: "未找到该项目。",
    serverStopping: "服务正在停止。",
    coordinatorProfileChanged: "主 Agent 的配置在启动前已改动，请重新确认。",
    agentUnavailable: "该 Agent 不可用。",
    invalidModelId: "模型 ID 无效。",
    coordinatorNeedsMcp: "主 Agent 需要支持 HTTP 或 stdio MCP。",
    modelRejected: "无法应用并验证所选模型，请检查配置与模型选择。",
    sessionClosed: "会话已关闭。",
    turnRequestLimit: "Agent 已达到单轮请求次数上限。",
    noOutputLogin: "Agent 没有返回任何内容，可能需要先登录。",
    promptFailed: "Agent 执行失败。",
    refusedSelectedModel: "Agent 拒绝了所选模型。",
    coordinatorBusy: "主 Agent 正忙，请等它完成后再试。",
    workerTurnInterruptedRestart: "服务重启导致此轮执行中断。",
    contextNotRestored: "未能恢复上下文。",
    sendMessageToContinue: "点击继续或发一条消息即可接着执行。",
    worktreeVerifiedContinue: "工作树已验证，点击继续或发一条消息即可接着执行。",
    worktreeVerifyFailedRestart: "服务重启后未能验证工作树或 Git 状态。",
    hostCheckRestartedReady:
      "服务在保存宿主机检查结果前重启。任务仍已就绪，请复查候选提交后重新运行宿主机检查。",
    antigravitySwitchedToAsk: "切换到询问模式后 Antigravity 已停下，点击继续以在审批模式下启动。",
    antigravityQuotaExhausted: "Antigravity 额度已用完，请换一个模型。",
    antigravityLoginRequired: "请在终端用 agy 登录，再重新检查此配置。",
    antigravityUnknownModel: "未知的 Antigravity 模型，请检查配置并选择可用模型。",
    antigravityStartFailed: "无法启动 Antigravity，请检查配置和 agy 安装。",
    antigravityPromptFailed: "Antigravity 未能完成此次执行。",
    buildingIntegrationCandidate: "正在生成集成候选提交",
  },
  toolKinds: {
    read: "读取",
    edit: "编辑",
    delete: "删除",
    move: "移动",
    search: "搜索",
    execute: "执行命令",
    think: "思考",
    fetch: "获取",
    switch_mode: "切换模式",
    other: "工具",
  },
  taskActivity: {
    thinking: "思考中",
    read: "正在读文件",
    edit: "正在改文件",
    search: "正在搜索",
    execute: "正在运行命令",
    fetch: "正在获取",
    working: "正在处理",
    changedFiles: (count: number) => `已改 ${count} 个文件`,
    lastStep: (stepLabel: string, ago: string) => `上一步：${stepLabel}，${ago}`,
    makingProgress: "有新进展",
    silentMinutes: (minutes: number) => `${minutes} 分钟没有动静`,
    silentHours: (hours: number, minutes: number) =>
      minutes ? `${hours} 小时 ${minutes} 分钟没有动静` : `${hours} 小时没有动静`,
    stepKinds: {
      read: "读文件",
      edit: "改文件",
      search: "搜索",
      execute: "运行命令",
      fetch: "获取内容",
      working: "处理步骤",
    },
    stepAgo: {
      seconds: (s: number) => `${s} 秒前`,
      minutes: (m: number) => `${m} 分钟前`,
      hours: (h: number) => `${h} 小时前`,
    },
  },
  coordinatorTrouble: {
    notRunningTitle: "主 Agent 未运行",
    waiting: (count: number) => `${count} 条消息正在等待主 Agent。`,
    waitingHeld: (count: number) =>
      `主 Agent 当前未运行，${count} 条留着的消息会随你下一条消息一起处理。`,
    tryAgain: "重试",
    startNow: "立即启动",
    starting: "启动中…",
    notStarted: (reason: string) => `未启动：${reason}`,
    configurationChanged: "主 Agent 的配置在本项目上次使用后有改动。",
    profileChanged: (profile: string) => `配置“${profile}”在本项目上次使用后有改动。`,
    confirmSend: (profile: string) =>
      `配置“${profile}”在本项目上次使用后有改动。确认后，本项目的对话会按它现在的设置发给它。`,
    nextMessageConfirms: "发送下一条消息时会先请你确认。",
    changeKinds: {
      agent: "Agent",
      command: "启动命令",
      address: "服务地址",
      account: "密钥或账号",
      proxy: "代理",
      setting: "设置",
    },
    changedVariable: (kind: string, name: string, change: "added" | "removed" | "changed") =>
      `${change === "added" ? "新增" : change === "removed" ? "移除" : ""}${kind}（${name}）`,
    whatChanged: (items: readonly string[], more: number) =>
      `改动：${items.join("、")}${more ? `，另有 ${more} 项` : ""}。`,
    confirmAndSend: "确认并发送",
    confirmAndStart: "确认并启动",
    confirming: "确认中…",
    notConfirmed: (reason: string) => `未确认：${reason}`,
    busy: "主 Agent 正忙，请等它完成后再试。",
    nothingWaiting: "已经没有等待中的消息。",
    errorStatus: "出错",
  },
  coordinatorActivity: {
    idle: "主 Agent 空闲",
    starting: "正在启动…",
    thinking: "思考中…",
    thinkingShort: "思考中",
    awaitingApproval: "等待审批",
    usingTool: (toolLabel: string) => `正在使用${toolLabel}…`,
    usingToolShort: (toolLabel: string) => `正在使用${toolLabel}`,
    runningTests: "正在运行测试…",
    runningTestsShort: "正在运行测试",
    responding: "正在回复…",
    stepsJust: {
      looked: "刚看了项目",
      board: "刚更新了看板",
      task: "刚更新了任务",
      reviewed: "刚审查了任务",
      asked: "刚提了问题",
    },
    stepsAgo: {
      looked: (ago: string) => `${ago}看了项目`,
      board: (ago: string) => `${ago}更新了看板`,
      task: (ago: string) => `${ago}更新了任务`,
      reviewed: (ago: string) => `${ago}审查了任务`,
      asked: (ago: string) => `${ago}提了问题`,
    },
    acceptanceCheckingBaseline: "正在 main 上跑隐藏验收测试",
    acceptanceCheckingRevision: "正在检查修订后的隐藏验收测试",
    acceptanceCheckingBaselineMany: (count: number) =>
      `正在 main 上跑 ${count} 套隐藏验收测试`,
    acceptanceCheckingRevisionMany: (count: number) =>
      `正在检查 ${count} 套修订后的隐藏验收测试`,
    acceptanceCheckingMixedMany: (count: number) =>
      `正在跑 ${count} 套隐藏验收测试`,
  },
  approvalContext: {
    touchesCheckout: "会写入你的项目文件夹",
    reviewTaskWaiting: (taskNumber: number) => `#${taskNumber} 的审查正在等这项审批`,
    reviewWaitingForApproval: "审查在等你审批",
    showApproval: "查看审批",
  },
  codedNotices: {
    modeNote: (mode: string, friendlyLabel?: string | null) =>
      friendlyLabel ? `有效模式：${friendlyLabel}（${mode}）` : `有效模式：${mode}`,
  },
  legibility: {
    reconnectingLastKnown: "正在重新连接 · 显示最近已知状态",
    coordinatorOrigin: "主 Agent",
    unknownWorker: "执行 Agent",
    workerTooltip: (label: string) => `执行 Agent：${label}`,
    phases: {
      worker: "执行中",
      integrating: "集成中",
      checking: "检查中",
      acceptance: "审查中",
      repairing: "修复中",
    },
    states: {
      queued: "排队中",
      working: "进行中",
      rebuilding: "正在重建",
      reviewing: "审查中",
      waiting: "需要你处理",
      needsApproval: "需要审批",
      needsReply: "需要回复",
      ready: "已就绪",
      readyUnreviewed: "已就绪 · 未审查",
      readyMergeRefused: "已就绪 · 合并被拒绝",
      reviewingMergeRefused: "审查中 · 合并被拒绝",
      merging: "正在合并",
      merged: "已合并",
      failed: "已失败",
      interrupted: "已中断",
      coordinatorHandling: "主 Agent 处理中",
      cancelled: "已取消",
      discarded: "已丢弃",
      stalled: "已停滞",
      waitingOverdue: "等待你处理",
      readyOverdue: "等待合并",
    },
    attempt: (n: number) => `第 ${n} 次尝试`,
    attemptWithReason: (n: number, reason: string) => `第 ${n} 次尝试 · ${reason}`,
    attemptReasons: {
      message: "新要求",
      review: "审查意见",
      checks: "检查未通过",
      base: "基准已变",
    },
    taskNumberTitle: (n: number, title: string) => `#${n} ${title}`,
    shortNumber: (n: number) => `#${n}`,
    routedPrefix: "→",
    reassign: "改派",
    merge: "合并",
    diff: "改动",
    mergeConflict: {
      retrying: (filesText: string) => `${filesText} 存在合并冲突 · 正在重试`,
      paused: (filesText: string) => `${filesText} 存在合并冲突`,
      genericRetrying: "存在合并冲突 · 正在重试",
      genericPaused: "存在合并冲突",
      failedIn: (filesText: string) => `失败：${filesText} 存在合并冲突`,
    },
    liveCounts: {
      working: (n: number) => `${n} 项进行中`,
      needsYou: (n: number) => `${n} 项需要你`,
      ready: (n: number) => `${n} 项已就绪`,
    },
    liveBarMoreTasks: (count: number) => `还有 ${count} 项`,
    decisionsTray: {
      heading: (count: number) => `${count} 项需要你`,
      moreCount: (remaining: number) => `还有 ${remaining} 项`,
      showAll: (count: number) => `展开全部 (${count})`,
      collapseExtra: "仅显示下一项",
      showFullCommand: "展开全部",
      hideFullCommand: "收起",
      commandLabel: "命令",
      qaQuestionPrefix: "问：",
      qaAnswerSeparator: " — 答：",
      qaLine: (question: string, answer: string) => `问：${question} — 答：${answer}`,
    },
    elapsed: {
      seconds: (s: number) => `${s} 秒`,
      minutesSeconds: (m: number, s: number) => `${m} 分 ${s} 秒`,
      minutes: (m: number) => `${m} 分钟`,
      hoursMinutes: (h: number, m: number) => `${h} 小时 ${m} 分`,
    },
    stalledFor: (duration: string) => `已停滞 ${duration}`,
    waitingFor: (duration: string) => `已等待 ${duration}`,
    startedAt: (time: string) => `开始于 ${time}`,
    relativeTime: {
      justNow: "刚刚",
      minutesAgo: (m: number) => `${m} 分钟前`,
      hoursAgo: (h: number) => `${h} 小时前`,
      daysAgo: (d: number) => `${d} 天前`,
    },
  },
  boardTruth: {
    noDecisions: "暂无待决定事项",
    failedTasks: (n: number) => `${n} 个任务失败`,
    planned: (n: number) => `${n} 项计划中`,
    untested: (n: number) => `${n} 项没测`,
    notRunYet: (n: number) => `${n} 项还没运行`,
    tasksMerged: (n: number) => `${n} 个任务已合并`,
    problemKinds: {
      failure: "有测试失败",
      acceptance: "验收提出了疑虑",
      failed_task: "任务失败",
      parked_task: "任务已停下",
      runner_error: "检查运行出错",
      report_problem: "测试报告无法使用",
    },
    commitTo: (branch: string) => `提交到 ${branch}`,
    committing: "正在提交…",
    pendingHint: (branch: string) => `看板的改动还没有进入 ${branch}`,
    pendingCountHint: (branch: string, count: number) =>
      `看板有 ${count} 项改动还没有进入 ${branch}`,
    boardMenu: "看板菜单",
    localOnlyTitle: "仅保存在这台电脑上",
    localOnlyNote: "看板只留在这台电脑上，共享后其他克隆才能看到。",
    shareBoard: "共享看板",
    sharingBoard: "正在共享…",
    shareBoardHint: (branch: string) => `将 .yggdrasill/board.json 提交到 ${branch}`,
    refused: (reason: string) => `没有完成：${reason}`,
    refusals: {
      paths: (paths: string) => `这些本地改动挡住了：${paths}。提交或移走后再试。`,
      wrongBranch: (branch: string) => `项目文件夹不在 ${branch} 分支上，切过去后再试。`,
      gitOperation: "请先完成项目文件夹中正在进行的 Git 操作，再试一次。",
      interrupted: (paths: string, next: string) => `上次提交看板时被打断了，${paths} 需要你看一下。${next}`,
      interruptedBranch: (branch: string) => `把项目文件夹切回 ${branch} 分支后再试。`,
      interruptedUntracked: "把这个文件移出项目文件夹后再试。",
      interruptedRestore: (command: string) => `先备份想保留的改动，在项目文件夹中运行“${command}”，然后再试。`,
      changed: "看板或分支刚刚有变化。现在显示的是最新状态，请看过后再试。",
    },
    divergedBadge: "看板有两个版本",
    divergedTitle: "看板的两个版本",
    boardVersion: "你在看板上的改动",
    branchVersion: (branch: string) => `${branch} 分支上的版本`,
    revision: (rev: number | null) => (rev === null ? "版本未知" : `版本 ${rev}`),
    commit: (sha: string) => `提交 ${sha}`,
    keepBoard: "保留看板改动",
    keepBoardHint: (branch: string) => `保留你的改动，之后可以提交到 ${branch}。`,
    useBranch: "使用分支版本",
    useBranchHint: (branch: string) => `看板改为 ${branch} 上的内容，你的改动会放到一边。`,
    askReconcile: "请主 Agent 合并两个版本",
    reconcileMessage: (branch: string, boardVersion: string, branchVersion: string) =>
      `看板现在有两个版本：我在看板上的改动（${boardVersion}）和 ${branch} 分支上的版本（${branchVersion}）。请把两者合到一起，要丢掉任何一边的内容前先问我。`,
    close: "关闭",
    checksNotSetUp: "检查还没配置",
    reportProblems: {
      missing: "没有测试报告",
      empty: "测试报告是空的",
      invalid: "测试报告读不出来",
      unmatched: "测试报告对不上任何样例",
      unlocated: "有些测试结果对不上文件",
      packageFailure: "有包在测试之外失败",
    },
    runnerError: "检查运行出错",
    askConfigure: "请主 Agent 配置",
    askFix: "请主 Agent 修复",
    askBind: "请主 Agent 绑定",
    configureMessage:
      "请为本项目配置检查：现在还没有测试命令。请设置一个把 JUnit 报告写到 $YGG_JUNIT_PATH 的测试命令。",
    fixMessage: (problem: string, detail: string) => `请修复本项目的检查。${problem}：${detail}`,
    unboundCount: (n: number) => `${n} 个测试未绑定`,
    unlinkedCount: (n: number) => `${n} 项测试未绑定到功能`,
    bindMessage: (feature: string) => `请把“${feature}”的未绑定测试绑定到看板。`,
    bindProjectMessage: "请把未绑定的测试绑定到看板。",
    sending: "正在发送…",
    sent: "已发给主 Agent",
    waitingForCoordinator: "正在等待主 Agent",
    sendFailed: (reason: string) => `没有发出：${reason}`,
    noCoordinator: "还没有设置主 Agent。",
    openAgentSettings: "打开 Agent 设置",
    unverifiedHint: "测试通过了，但还没有独立的验收来证明。",
    frozenBinding: (rev: number) => `按冻结时的绑定检查（版本 ${rev}）`,
  },
  boardFilters: {
    featuresPrefix: "功能",
    featurePillTitle: (label: string, count: number) => `${label}：${count} 个功能`,
    groupLabel: "筛选功能",
    working: "进行中",
    planned: "已规划",
    merged: "已合并",
    problems: "有问题",
    verified: "已验证",
    deferred: "已推迟",
    more: "更多",
    clearFilter: "显示全部",
    failed: "失败",
    stale: "待重检",
    untested: "未测试",
    notRunYet: "还没运行",
    changed: "已变更",
    unmapped: "未归属的文件",
    unmappedTitle: (count: number) => count === 0 ? "每个文件都属于某个功能" : `${count} 个文件不属于任何功能`,
    unmappedMore: (count: number) => `还有 ${count} 个`,
  },
  boardStatus: {
    working: "进行中",
    executing: "执行中",
    needsYou: "需要你",
    waiting: "等待中",
    planned: "已规划",
    merged: "已合并",
    failed: "失败",
    untested: "未测试",
    notRunYet: "还没运行",
    noTest: "没有测试",
    drafting: "起草中",
    passedUnfalsified: "通过",
    passedVerified: "已验证",
    recheck: "待重检",
    problem: "问题",
    workingNow: "正在处理",
    mergedTasks: "已合并任务",
    touchedTasks: "其他改动过此功能的任务",
    declaredScope: "声明范围",
    observedScope: "实际变更",
  },
  profiles: {
    intro: "配置 Agent、接口/环境变量与模型组合。密钥仅写入，不回显。",
    refresh: "刷新",
    loading: "加载中…",
    endpointsUnavailable: "部分服务端接口（/api/profiles 或 /api/agents）暂不可用。",
    savedProfilesAriaLabel: "已保存的配置",
    newProfileButton: "+ 新建配置",
    loadingProfiles: "正在加载配置…",
    noProfiles: "暂无配置。",
    defaultBadge: "默认",
    newProfileHeading: "新建配置",
    defaultProfileFallback: "默认配置",
    readOnlyHeading: (name: string) => `${name}（只读）`,
    editProfileHeading: (name: string) => `编辑 ${name}`,
    profileFallback: "配置",
    anthropicTemplateButton: "模板：Anthropic 兼容接口",
    anthropicTemplateTitle: "为 Claude Agent 预填 ANTHROPIC_BASE_URL 和密钥 ANTHROPIC_AUTH_TOKEN",
    templateAppliedNotice: "已套用模板，请填写接口地址和密钥。",
    readOnlyNote: "默认配置由 Agent 注册表管理。点击“+ 新建配置”或使用模板来创建自定义配置。",
    nameLabel: "名称",
    namePlaceholder: "例如：Claude Code · DeepSeek",
    agentLabel: "Agent",
    selectAgentPlaceholder: "选择 Agent…",
    agentUnavailableSuffix: (reason?: string) => (reason ? `（不可用：${reason}）` : "（不可用）"),
    claudeUnavailableWarn: (reason?: string) => `Claude Agent 不可用${reason ? `：${reason}` : ""}`,
    modelLabel: "模型（可选）",
    modelPlaceholder: "例如：deepseek-chat、glm-4.7",
    defaultModeLabel: "默认权限模式（可选）",
    defaultModePlaceholder: "Agent 模式 ID",
    envHeading: "环境变量",
    addEnvRow: "+ 添加一行",
    exampleBaseUrlsLabel: "示例接口地址（不含密钥）：",
    noEnvVars: "暂无自定义环境变量。",
    envKeyPlaceholder: "变量名",
    envKeyAriaLabel: "环境变量名",
    envValuePlaceholder: "值",
    envValueAriaLabel: (key?: string) => `${key || "环境变量"} 的值`,
    envSecretSavedPlaceholder: (mask: string) => `${mask}（已保存，留空则保持不变）`,
    envSecretPlaceholder: "输入密钥（仅写入）",
    envApiTokenPlaceholder: "输入 API 密钥（仅写入）",
    secretStoredTitle: "已安全保存在服务端",
    secretCheckboxLabel: "密钥",
    removeRowTitle: "删除此行",
    removeRowAriaLabel: (key?: string) => `删除 ${key || "此行"}`,
    createdNotice: (name: string) => `已创建配置“${name}”。`,
    savedNotice: (name: string) => `已保存“${name}”的改动。`,
    deletedNotice: (name: string) => `已删除配置“${name}”。`,
    saveFailedFallback: "保存配置失败",
    deleteFailedFallback: "删除配置失败",
    deleting: "正在删除…",
    deleteProfile: "删除配置",
    saving: "正在保存…",
    createProfile: "创建配置",
    saveChanges: "保存改动",
    validation: {
      nameRequired: "请填写配置名称。",
      agentRequired: "请选择一个 Agent。",
      unknownAgent: (agentId: string) => `未知的 Agent“${agentId}”。`,
      agentUnavailable: (name: string, reason?: string) =>
        `Agent“${name}”不可用${reason ? `：${reason}` : "。"}`,
      missingEnvKey: (rowNumber: number) => `第 ${rowNumber} 行环境变量缺少变量名。`,
      invalidEnvKey: (key: string) => `环境变量名“${key}”不能包含“=”或空字符。`,
      duplicateEnvKey: (key: string) => `环境变量名“${key}”重复。`,
      invalidEnvValue: (key: string) => `环境变量“${key}”的值不能包含空字符。`,
    },
  },
};

export function getStrings(locale: UiLocale = getUiLocale()): StringsCatalog {
  return locale === "zh" ? STRINGS_ZH : STRINGS_EN;
}

export const STRINGS: StringsCatalog = new Proxy(STRINGS_EN as StringsCatalog, {
  get(_target, prop, receiver) {
    return Reflect.get(getStrings(), prop, receiver);
  },
  has(_target, prop) {
    return Reflect.has(getStrings(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(getStrings());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(getStrings(), prop);
  },
});
