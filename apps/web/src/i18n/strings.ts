export const STRINGS = {
  boardEvidence: {
    verification: "Verification",
    verifyHint: "Run a diagnostic check (reference only)",
    revert: {
      en: {
        heading: "Revert evidence",
        headline: (sha: string | null, checked: boolean) =>
          `${checked ? "Revert-checked" : "Revert check"}${sha ? ` @${sha}` : ""} (reference only)`,
        passed: "passed · not falsified",
        unfalsified: "A bound case still passed on the control",
        error: "The revert check encountered an error",
        missing: "Comparable test results were missing",
        declined: "The revert check was declined",
        changed_since: "Changed since the revert check",
      },
      zh: {
        heading: "回退检查记录",
        headline: (sha: string | null, checked: boolean) =>
          `${checked ? "已做回退检查" : "回退检查"}${sha ? ` @${sha}` : ""}（仅供参考）`,
        passed: "通过 · 未证伪",
        unfalsified: "有绑定的测试用例在回退后仍通过",
        error: "回退检查出错",
        missing: "缺少可比较的测试结果",
        declined: "未执行回退检查",
        changed_since: "回退检查后发生了变更",
      },
    },
  },
  acceptance: {
    label: "Acceptance",
    passed: "passed",
    failing: (count: number) => `failing (${count})`,
    notRun: "not run",
    checking: "checking",
    stalled: "stalled",
    exposed: "exposed",
    base: "Base report",
    counts: (pass: number, fail: number, error: number) =>
      `${pass} passed · ${fail} failed · ${error} errors`,
    confirm: (count?: number) =>
      `Acceptance failing${count === undefined ? "" : ` (${count})`}. Land anyway? This will not be verified and the affected features will be flagged.`,
    landAnyway: "Land anyway",
    forceLanded: "Force-landed · acceptance failing",
    provenance: "Acceptance-verified",
    noProof: "Acceptance verification withheld",
    concern: (number: number, count: number) =>
      `Task #${number} force-landed · acceptance failing (${count})`,
    defaultImage: "Default image",
    setupCommands: "Setup commands",
    setupCommand: "Setup command",
    addCommand: "Add setup command",
    removeCommand: "Remove setup command",
    network: "Setup network",
    bridge: "Bridge",
    none: "None",
    cacheMounts: "Read-only cache mounts",
    hostPath: "Host path",
    containerPath: "Container path",
    addMount: "Add cache mount",
    removeMount: "Remove cache mount",
    invalidImage: "Enter a valid acceptance image name.",
    invalidMount: "Enter absolute host and container paths for each cache mount.",
  },
  shell: {
    brand: "Yggdrasill",
    modes: {
      conversation: "Conversation",
      board: "Board",
    },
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
    openDemoPreview: "Open M8 demo preview (?demo=m8)",
    noProjectTitle: "No project selected",
    noProjectBody: "Add a local Git repository to start a project conversation and feature board.",
    addProjectCta: "+ Add project",
    loadingProject: "Loading project conversation…",
    m8BackendUnavailableTitle: "M8 conversation endpoints unavailable",
    m8BackendUnavailableBody:
      "This server does not expose the M8 project conversation API yet. Legacy sessions and runs remain readable in Settings → History, or you can explore the interactive M8 shell with ?demo=m8.",
    openSettings: "Settings",
    openTaskPanel: "Task panel",
    closeRightPanel: "Close panel",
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
      ready: "Ready",
      done: "Done",
    },
    filesHeading: "Files",
    filesPlaceholder: "Read-only project files will appear here once the files API is available.",
    filesStubHint: "Demo placeholder list (read-only files API pending).",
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
    manageProfiles: "Manage profiles",
    startCoordinator: "Start coordinator",
    startingCoordinator: "Starting…",
    noCoordinatorBadge: "No coordinator",
    coordinatorPrefix: "Coordinator:",
    providerChangeTitle: "Switch coordinator provider?",
    providerChangeBody:
      "Switching providers starts a fresh coordinator session with a bounded project briefing (instructions, decisions, Board summary, open Tasks, and recent turns).",
    confirmSwitch: "Confirm switch",
    cancelSwitch: "Cancel",
    incompatibleMcp: "Agent does not support MCP",
    unavailableAgent: "Agent unavailable",
    statusPrefix: "Status",
  },
  conversation: {
    loadEarlier: "Load earlier messages",
    loadingEarlier: "Loading earlier…",
    loadEarlierFailed: "Failed to load earlier messages",
    emptyTitle: "Conversation ready",
    emptyBody:
      "Ask the coordinator to explore the codebase, update the Board, or spin up background Tasks.",
    composerPlaceholder:
      "Message coordinator… (use #n to route to a Task, Enter to send, Shift+Enter for newline)",
    send: "Send",
    sending: "Sending…",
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
      `Task #${taskNumber} is ${state} and cannot accept new messages.`,
    closedTaskGenericReason: (taskNumber: number) =>
      `Task #${taskNumber} cannot accept messages in its current state.`,
    closedTaskOfferHint:
      "Send the same message to the coordinator instead, or keep editing.",
    sendToCoordinatorInstead: "Send to coordinator instead",
    keepEditing: "Keep editing",
    anchorRemoveLabel: "Remove Board anchor",
    historicalAnchorNote: "Historical reference",
    anchorRevPrefix: "rev",
  },
  cards: {
    kinds: {
      task_created: "Task created",
      task_routed: "Routed message",
      task_ready: "Ready to land",
      task_failed: "Task failed",
      task_stalled: "Attention · stalled",
      task_base_behind: "Base behind",
      approval: "Approval required",
      question: "Question",
      task_landed: "Landed",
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
    landButton: "Land",
    diffButton: "Diff",
    checksButton: "Checks",
    rebaseRetestButton: "Rebase & retest",
    discardButton: "Discard",
    cancelTaskButton: "Cancel task",
    supersededReason: "Superseded by a newer candidate",
    supersededCardReason: "Superseded by a newer update",
    alreadyLandedReason: "Already landed",
    landingInProgressReason: "Landing in progress",
    hostCheckRunningReason: "Host check running…",
    taskUnavailableReason: "Task unavailable",
    notReadyReason: "Task is no longer ready",
    landRefusedTitle: "Land refused",
    landRefusedCandidateLabel: "Candidate",
    openLandButton: "Open Land",
    conflictMarkersBadge: "Conflict markers",
    conflictMarkersTipLabel: "Worker tip",
    conflictMarkersSummary: (count: number) =>
      `Conflict markers were left in ${count} ${count === 1 ? "file" : "files"}`,
    conflictMarkersOverflow: (count: number) =>
      `+${count} more ${count === 1 ? "file" : "files"}`,
    stallReasons: {
      no_activity: "No worker activity for 3+ minutes",
      waiting_overdue: "Waiting state unanswered for 5+ minutes",
      ready_overdue: "Ready to land for 30+ minutes",
    },
    stallCleared: "Cleared",
    baseBehindSummary: (branch: string, count: number) =>
      `${branch} advanced by ${count} commit${count === 1 ? "" : "s"}`,
    approvalResolved: "Resolved",
    approvalCancelled: "Cancelled",
    approvalButtonsOnlyNote: "Choose an option button to resolve (typed replies are ignored).",
    questionPlaceholder: "Type your answer…",
    questionSubmit: "Answer",
    questionSubmitting: "Sending…",
    questionAnswered: "Answered",
    questionCancelled: "Cancelled",
    landedSummary: (branch: string) => `Landed on ${branch}`,
  },
  task: {
    backToBoardInspector: "← Board inspector",
    closeTaskPanel: "Close Task panel",
    tabs: {
      thread: "Thread",
      diff: "Diff",
      checks: "Checks",
      land: "Land",
    },
    actions: {
      cancel: "Cancel",
      cancelling: "Cancelling…",
      discard: "Discard",
      discarding: "Discarding…",
      rebaseRetest: "Rebase & retest",
      rebasing: "Rebasing…",
      land: "Land",
      landing: "Landing…",
    },
    briefHeading: "Brief",
    metadataHeading: "Worktree & Base",
    candidateBaseLabel: "Candidate base",
    dispatchBaseLabel: "Dispatch base",
    effectiveModeLabel: "Mode",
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
    messageBoxPlaceholder: "Message this Task directly… (Enter to send, Shift+Enter for newline)",
    readyFollowupNote: "Sending a follow-up to a ready Task clears its current candidate and starts a new turn.",
    reviewingFollowupNote:
      "Sending a follow-up to a Task under review supersedes the review and starts a new turn.",
    diffEmpty: "No diff patch available yet.",
    diffStatHeading: "Diff stat",
    diffPatchHeading: "Unified diff",
    checksEmpty: "No integration checks recorded yet.",
    checksUnavailableTitle: "Checks unavailable",
    checksUnavailableBody:
      "No check command is configured on the Board for this candidate. You can still land after confirming explicitly.",
    checksPartialTitle: "Partial checks",
    checksPartialBody: (skippedCount: number) =>
      `${skippedCount} test${skippedCount === 1 ? " was" : "s were"} skipped during integration checks. Review the omissions before landing.`,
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
      "Host check is running on this Mac. Land, Rebase & retest, discard, and Task messages wait until it finishes.",
    landBaseBehindWarning: (count: number) =>
      `Target branch is ahead by ${count} commit${count === 1 ? "" : "s"}. Rebase & retest is recommended before landing.`,
    landNotReadyNote: (state: string) =>
      `Landing is available when the Task is ready (currently ${state}).`,
    landReviewingNote:
      "Coordinator review is still in progress. You can still land this candidate after confirming.",
    landUnreviewedConfirmTitle: "Not reviewed yet — Land anyway?",
    landUnreviewedConfirmBody: (shortSha: string) =>
      `Coordinator review is still in progress for candidate ${shortSha}. Confirm landing without waiting for a review verdict.`,
    landUnreviewedConfirmProceed: "Land anyway",
    landChecksUnavailableConfirmTitle: "Confirm Land without checks",
    landChecksUnavailableConfirmBody:
      "Checks were not run for this candidate. Confirm landing without automated checks.",
    landConfirmProceed: "Confirm Land without checks",
    landPartialChecksConfirmTitle: "Confirm Land with partial checks",
    landPartialChecksConfirmBody: (skippedCount: number, shortSha: string) =>
      `${skippedCount} test${skippedCount === 1 ? " was" : "s were"} skipped for candidate ${shortSha}. Confirm landing with partial check coverage.`,
    landPartialConfirmProceed: "Confirm Land with partial checks",
    landConfirmCandidateLabel: "Candidate",
    landConfirmCancel: "Cancel",
    candidateChangedNotice:
      "The candidate SHA changed on the server. The Task panel has refreshed with the latest state.",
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
      `Host check passed for candidate ${shortSha}. Land no longer requires partial-check confirmation.`,
    hostFailedKeepsPartial:
      "Host check did not pass. Land still requires partial-check confirmation.",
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
      }) => {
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
      reworkRounds: (count: number) => `${count} review ${count === 1 ? "round" : "rounds"}`,
    },
  },
  settings: {
    title: "Project settings",
    tabs: {
      coordinator: "Coordinator",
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
      "Takes effect before a worker's next prompt; an in-flight turn finishes first.",
    workerAutonomyAskLabel: "Ask",
    workerAutonomyAskBody: "Commands may raise approval cards.",
    workerAutonomyAutonomousLabel: "Autonomous",
    workerAutonomyAutonomousBody:
      "Workers run local commands and network without approval cards.",
    workerAutonomyStillProtectedLabel: "Still protected (both modes):",
    workerAutonomyStillProtectedBody:
      "Land stays your action; workers' Git cannot push (a guardrail in their Git environment, not an absolute guarantee); credential files such as ~/.ssh, ~/.aws, ~/.npmrc and the GitHub CLI config cannot be read; workers can write only to their worktree, their temp folder and their agent's own state, never to your agent settings.",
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
    historyNotice: "Read-only archive of legacy M1–M7 sessions and orchestration runs for this project.",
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
    legacySessionsTitle: "Legacy sessions",
    legacyRunsTitle: "Legacy orchestration runs",
    noLegacySessions: "No legacy sessions recorded for this project.",
    noLegacyRuns: "No legacy runs recorded for this project.",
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
  files: {
    panelTitle: "File preview",
    placeholderNotice: "Read-only file contents preview is not wired yet (awaiting server files API).",
  },
} as const;
