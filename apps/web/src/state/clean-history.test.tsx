import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene, WorkItem, WorkItemDetailResponse } from "@ygg/protocol";
import { createHttpM8Client } from "../api/m8-client.js";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { getStrings, setUiLocale, STRINGS_ZH, type UiLocale } from "../i18n/strings.js";
import { BoardPublicationBadge, BoardShareMenu } from "../views/BoardTruth.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { TaskPanel } from "../views/TaskPanel.js";
import {
  buildBoardPublication,
  buildBoardShareAction,
  createBoardSyncController,
  type BoardSyncActionState,
} from "./board-truth.js";
import {
  buildCommitMessagePayload,
  buildCommitPreview,
  createCommitMessageDraft,
  formatCommitMessageRefusal,
  isCommitMessageDirty,
  isCommitMessageMergeBlocked,
} from "./commit-message.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);
const SHA_E = "e".repeat(40);

const noopCallbacks: CardActionCallbacks = {
  onOpenTask: () => {},
  onResolveApproval: async () => {},
  onAnswerQuestion: async () => {},
  onReassignRoute: async () => {},
  onLandTask: async () => ({ status: "accepted" }),
  onRunHostCheckTask: async () => {},
  onRebaseRetestTask: async () => {},
  onCancelTask: async () => {},
  onDiscardTask: async () => {},
};

const plainText = (html: string) =>
  html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");

type ReadyWorkItem = Extract<WorkItem, { state: "ready" | "landing" }> & { state: "ready" };

function makeReadyTask(overrides: Partial<ReadyWorkItem> = {}): ReadyWorkItem {
  return {
    id: "task-1",
    projectId: "records",
    number: 1,
    title: "按记录 ID 精确查找",
    brief: "Implement exact record ID lookup.",
    profileId: "default:codex",
    branch: "ygg/task-1",
    targetBranch: "main",
    featureIds: ["lookup"],
    dependsOn: [],
    overlappingWorkItemIds: [],
    createdAt: "2027-01-01T09:00:00.000Z",
    updatedAt: "2027-01-01T09:05:00.000Z",
    state: "ready",
    baseSha: SHA_A,
    tipSha: SHA_B,
    targetSha: SHA_C,
    candidateSha: SHA_D,
    diffStat: " src/records.ts | 11 +++++++++--\n 1 file changed",
    commit: {
      subject: "fix: match exact record IDs in lookup",
      body: "Preserve exact match ordering before falling back to prefix scans.",
      author: { name: "Lin Chen", email: "lin@records.dev" },
      committer: { name: "Lin Chen", email: "lin@records.dev" },
      identityFallback: false,
      signingRequested: false,
    },
    checks: {
      outcome: "passed",
      candidateSha: SHA_D,
      command: "bun test",
      cwd: ".",
      timeoutSec: 900,
      exitCode: 0,
      finishedAt: "2027-01-01T09:04:00.000Z",
    },
    ...overrides,
  };
}

function renderTaskPanel(
  workItem: WorkItem,
  options?: {
    detail?: WorkItemDetailResponse | null;
    activeTab?: "thread" | "diff" | "checks" | "land";
    commitMessageDraft?: ReturnType<typeof createCommitMessageDraft> | null;
    commitMessageRechecking?: boolean;
  },
): string {
  return renderToStaticMarkup(
    <TaskPanel
      workItem={workItem}
      detail={options?.detail ?? null}
      detailLoading={false}
      detailError={null}
      workerEvents={[]}
      workItems={[workItem]}
      activeTab={options?.activeTab ?? "land"}
      onChangeTab={() => {}}
      onBoardMode={false}
      onClose={() => {}}
      onSendMessage={async () => {}}
      onCancel={async () => {}}
      onDiscard={async () => {}}
      onRebaseRetest={async () => {}}
      onLand={async () => ({ status: "accepted" })}
      onUpdateCommitMessage={async () => ({ status: "accepted", workItem })}
      cardCallbacks={noopCallbacks}
      commitMessageDraft={options?.commitMessageDraft}
      onChangeCommitMessageDraft={() => {}}
      commitMessageRechecking={options?.commitMessageRechecking}
    />,
  );
}

afterEach(() => setUiLocale("en"));

describe("clean-history: commit preview and message editing (SC 8)", () => {
  test.each([
    ["en", "1 commit", "on main", "Edit"],
    ["zh", "1 条提交", "将合入 main", "编辑"],
  ] as [UiLocale, string, string, string][])(
    "shows subject, body, author and 1 commit in Merge tab without another click (%s)",
    (locale, oneCommit, onTarget, editLabel) => {
      setUiLocale(locale);
      const task = makeReadyTask();
      const html = renderTaskPanel(task);
      const text = plainText(html);

      expect(html).toContain('data-commit-preview="single"');
      expect(html).toContain('data-commit-count="1"');
      expect(text).toContain(oneCommit);
      expect(text).toContain(onTarget);
      expect(text).toContain("fix: match exact record IDs in lookup");
      expect(text).toContain("Preserve exact match ordering before falling back to prefix scans.");
      expect(text).toContain("Lin Chen <lin@records.dev>");
      expect(text).toContain(editLabel);
      expect(html).not.toContain('data-commit-notice="identity-fallback"');
      expect(html).not.toContain('data-commit-notice="signing-requested"');
      expect(html).not.toContain('data-commit-committer="true"');
    },
  );

  test("shows committer only when different from author", () => {
    const task = makeReadyTask({
      commit: {
        subject: "fix: lookup",
        author: { name: "Lin Chen", email: "lin@records.dev" },
        committer: { name: "Release Bot", email: "bot@records.dev" },
        identityFallback: false,
        signingRequested: false,
      },
    });
    const html = renderTaskPanel(task);
    expect(html).toContain('data-commit-committer="true"');
    expect(plainText(html)).toContain("Release Bot <bot@records.dev>");
  });

  test.each(["en", "zh"] as UiLocale[])(
    "shows notices for missing Git identity and for signing requested (%s)",
    locale => {
      setUiLocale(locale);
      const task = makeReadyTask({
        commit: {
          subject: "fix: validate paths",
          author: { name: "Yggdrasill", email: "ygg@localhost" },
          committer: { name: "Yggdrasill", email: "ygg@localhost" },
          identityFallback: true,
          signingRequested: true,
        },
      });
      const html = renderTaskPanel(task);
      const text = plainText(html);
      const strings = getStrings(locale).task.commit;

      expect(html).toContain('data-commit-notice="identity-fallback"');
      expect(html).toContain('data-commit-notice="signing-requested"');
      expect(text).toContain(strings.identityFallbackNotice);
      expect(text).toContain(strings.signingRequestedNotice);
    },
  );

  test.each(["en", "zh"] as UiLocale[])(
    "shows legacyCommits and legacyBoardChanged for pre-upgrade candidates without commit (%s)",
    locale => {
      setUiLocale(locale);
      const legacyTask = makeReadyTask({ commit: undefined });
      const detail: WorkItemDetailResponse = {
        revision: 12,
        workItem: legacyTask,
        messages: [],
        cards: [],
        diff: null,
        legacyCommits: [
          { sha: SHA_B, subject: "wip: initial lookup", author: { name: "Yggdrasill", email: "ygg@localhost" } },
          { sha: SHA_D, subject: "Merge Task #1: Search", author: { name: "Yggdrasill", email: "ygg@localhost" } },
        ],
        legacyBoardChanged: true,
      };

      const preview = buildCommitPreview(legacyTask, detail, { locale });
      expect(preview?.kind).toBe("legacy");
      const html = renderTaskPanel(legacyTask, { detail });
      const text = plainText(html);

      expect(html).toContain('data-commit-preview="legacy"');
      expect(html).toContain('data-commit-notice="legacy-board"');
      expect(text).toContain("wip: initial lookup");
      expect(text).toContain("Merge Task #1: Search");
      expect(text).toContain(".yggdrasill/board.json");
      expect(html).not.toContain('data-action="edit-commit-message"');
    },
  );

  test.each(["en", "zh"] as UiLocale[])(
    "unsaved edit disables Merge with reason, explains recheck before saving, and survives tab switches (%s)",
    locale => {
      setUiLocale(locale);
      const task = makeReadyTask();
      const untouched = createCommitMessageDraft(task.commit!);
      expect(isCommitMessageDirty(untouched, task.commit)).toBe(false);
      expect(isCommitMessageMergeBlocked(task, untouched)).toBe(false);

      const edited = { ...untouched, subject: "fix: exact ID lookup ordering" };
      expect(isCommitMessageDirty(edited, task.commit)).toBe(true);
      expect(isCommitMessageMergeBlocked(task, edited)).toBe(true);

      const payload = buildCommitMessagePayload(task.candidateSha, {
        ...edited,
        body: "Line one\r\nLine two\r\n",
      });
      expect(payload).toEqual({
        candidateSha: SHA_D,
        subject: "fix: exact ID lookup ordering",
        body: "Line one\nLine two",
      });

      const emptyBodyPayload = buildCommitMessagePayload(task.candidateSha, {
        ...edited,
        body: "   \r\n  ",
      });
      expect(emptyBodyPayload).toEqual({
        candidateSha: SHA_D,
        subject: "fix: exact ID lookup ordering",
      });

      // Switch to Diff and back to Merge with the same controlled draft
      const diffHtml = renderTaskPanel(task, { activeTab: "diff", commitMessageDraft: edited });
      expect(diffHtml).not.toContain('data-commit-editor="true"');

      const mergeHtml = renderTaskPanel(task, { activeTab: "land", commitMessageDraft: edited });
      const text = plainText(mergeHtml);
      const copy = getStrings(locale).task.commit;

      expect(mergeHtml).toContain('data-commit-editor="true"');
      expect(mergeHtml).toContain('value="fix: exact ID lookup ordering"');
      expect(text).toContain(copy.saveRecheckNotice);
      expect(text).toContain(copy.saveButton);
      expect(mergeHtml).toContain('data-merge-blocked="unsaved-commit-message"');
      expect(text).toContain(copy.unsavedBlocksMerge);
      // Merge button is disabled while unsaved edit exists
      expect(mergeHtml).toMatch(/<button[^>]*class="btn btn-primary"[^>]*disabled=""/);
    },
  );

  test.each(["en", "zh"] as UiLocale[])(
    "shows rechecking notice after saving an edited commit message (%s)",
    locale => {
      setUiLocale(locale);
      const rebuilding: WorkItem = {
        id: "task-1",
        projectId: "records",
        number: 1,
        title: "Search by record ID",
        brief: "Implement exact record ID lookup.",
        profileId: "default:codex",
        branch: "ygg/task-1",
        targetBranch: "main",
        featureIds: ["lookup"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2027-01-01T09:00:00.000Z",
        updatedAt: "2027-01-01T09:06:00.000Z",
        state: "working",
        phase: "checking",
        detail: "Rebuilding and checking on the current target",
      };
      const html = renderTaskPanel(rebuilding, { commitMessageRechecking: true });
      const text = plainText(html);
      const copy = getStrings(locale).task.commit;

      expect(html).toContain('data-commit-rechecking="true"');
      expect(text).toContain(copy.recheckingTitle);
      expect(text).toContain(copy.recheckingBody);
      expect(html).not.toContain('data-merge-rebuilding="true"');
    },
  );

  test("HTTP client handles 202, 400 per-field issues, 404, and all five 409 refusal codes", async () => {
    const originalFetch = globalThis.fetch;
    const calls: { url: string; method?: string; body?: string }[] = [];
    const responses: Response[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return responses.shift()!;
    }) as typeof fetch;

    try {
      const client = createHttpM8Client("tok-1");
      const rebuilding: WorkItem = {
        id: "task-1",
        projectId: "records",
        number: 1,
        title: "Search",
        brief: "Search",
        profileId: "default:codex",
        branch: "ygg/task-1",
        targetBranch: "main",
        featureIds: [],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2027-01-01T09:00:00.000Z",
        updatedAt: "2027-01-01T09:06:00.000Z",
        state: "working",
        phase: "checking",
        detail: "Rebuilding and checking on the current target",
      };

      // 1. 202 Accepted
      responses.push(new Response(JSON.stringify(rebuilding), { status: 202 }));
      const accepted = await client.updateWorkItemCommitMessage("records", "task-1", {
        candidateSha: SHA_D,
        subject: "fix: exact lookup",
        body: "Keep order.",
      });
      expect(accepted).toEqual({ status: "accepted", workItem: rebuilding });
      expect(calls[0]).toEqual({
        url: "/api/projects/records/tasks/task-1/commit-message",
        method: "POST",
        body: JSON.stringify({ candidateSha: SHA_D, subject: "fix: exact lookup", body: "Keep order." }),
      });

      // 2. 400 Invalid request body with per-field issues
      responses.push(
        new Response(
          JSON.stringify({
            error: "Invalid request body",
            issues: [
              { path: "subject", message: "Enter a subject" },
              { path: "body", message: "Remove control characters" },
            ],
          }),
          { status: 400 },
        ),
      );
      const invalid = await client.updateWorkItemCommitMessage("records", "task-1", {
        candidateSha: SHA_D,
        subject: "",
      });
      expect(invalid.status).toBe("refused");
      if (invalid.status !== "refused") throw new Error("expected refused");
      expect(invalid.code).toBe("invalid_request");
      for (const locale of ["en", "zh"] as UiLocale[]) {
        const formatted = formatCommitMessageRefusal(invalid, locale);
        expect(formatted.subjectError).toBeTruthy();
        expect(formatted.bodyError).toBeTruthy();
        expect(formatted.formError).toBeNull();
      }

      // 3. 404 Not found
      responses.push(new Response(JSON.stringify({ error: "Task not found" }), { status: 404 }));
      const notFound = await client.updateWorkItemCommitMessage("records", "task-missing", {
        candidateSha: SHA_D,
        subject: "fix: exact lookup",
      });
      expect(notFound).toMatchObject({ status: "refused", code: "not_found" });

      // 4. All five 409 codes (including candidate_changed with new SHA and with null)
      const conflicts = [
        { error: "The Task candidate changed", code: "candidate_changed", candidateSha: SHA_E },
        { error: "The Task candidate changed", code: "candidate_changed", candidateSha: null },
        { error: "The Task is not ready", code: "task_not_ready" },
        { error: "The Task has a queued follow-up", code: "queued_follow_up" },
        { error: "A host check is already running", code: "host_check_running" },
        { error: "Remove private data", code: "private_commit_message" },
      ] as const;

      for (const payload of conflicts) {
        responses.push(new Response(JSON.stringify(payload), { status: 409 }));
        const refused = await client.updateWorkItemCommitMessage("records", "task-1", {
          candidateSha: SHA_D,
          subject: "fix: exact lookup",
        });
        expect(refused.status).toBe("refused");
        if (refused.status !== "refused") throw new Error("expected refused");
        expect(refused.code).toBe(payload.code);
        if (payload.code === "candidate_changed") {
          expect(refused.candidateSha).toBe(payload.candidateSha);
        }
        for (const locale of ["en", "zh"] as UiLocale[]) {
          const formatted = formatCommitMessageRefusal(refused, locale);
          expect(formatted.formError).toBeTruthy();
          expect(/[\u4e00-\u9fff]/.test(formatted.formError!)).toBe(locale === "zh");
        }
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("demo stub covers preview notices, legacy commits, edit recheck, and refusals", async () => {
    expect(parseDemoConfig("?demo=m8&sync=local&commit=both")!.board).toEqual({
      sync: "local",
      commit: "both",
    });

    const both = createM8StubRuntime({ commit: "both" });
    const task1Both = (await both.m8.listWorkItems("records")).workItems.find(item => item.id === "task-1")!;
    expect(task1Both.commit?.identityFallback).toBe(true);
    expect(task1Both.commit?.signingRequested).toBe(true);

    const legacy = createM8StubRuntime({ commit: "legacy" });
    const legacyDetail = await legacy.m8.getWorkItemDetail("records", "task-1");
    expect(legacyDetail.workItem.commit).toBeUndefined();
    expect(legacyDetail.legacyCommits?.length).toBe(2);
    expect(legacyDetail.legacyBoardChanged).toBe(true);

    const editRuntime = createM8StubRuntime();
    const initial = (await editRuntime.m8.listWorkItems("records")).workItems.find(item => item.id === "task-1")!;
    const bad = await editRuntime.m8.updateWorkItemCommitMessage("records", "task-1", {
      candidateSha: initial.candidateSha!,
      subject: "fix Task #1: lookup",
    });
    expect(bad).toMatchObject({ status: "refused", code: "invalid_request" });

    const ok = await editRuntime.m8.updateWorkItemCommitMessage("records", "task-1", {
      candidateSha: initial.candidateSha!,
      subject: "fix: keep exact record ID order",
      body: "Updated commit body.",
    });
    expect(ok.status).toBe("accepted");
    if (ok.status === "accepted") {
      expect(ok.workItem.state).toBe("working");
      expect(ok.workItem.phase).toBe("checking");
    }

    const queued = createM8StubRuntime({ commit: "refuse-queued" });
    const qTask = (await queued.m8.listWorkItems("records")).workItems.find(item => item.id === "task-1")!;
    expect(
      await queued.m8.updateWorkItemCommitMessage("records", "task-1", {
        candidateSha: qTask.candidateSha!,
        subject: "fix: lookup",
      }),
    ).toMatchObject({ status: "refused", code: "queued_follow_up" });

    const priv = createM8StubRuntime({ commit: "refuse-private" });
    const pTask = (await priv.m8.listWorkItems("records")).workItems.find(item => item.id === "task-1")!;
    expect(
      await priv.m8.updateWorkItemCommitMessage("records", "task-1", {
        candidateSha: pTask.candidateSha!,
        subject: "fix: lookup",
      }),
    ).toMatchObject({ status: "refused", code: "private_commit_message" });
  });
});

describe("clean-history: Board publication badge and share menu (SC 9)", () => {
  async function loadBoard(sync?: "local" | "local-blocked" | "pending") {
    const runtime = createM8StubRuntime(sync ? { sync } : {});
    const read = async () => {
      const res = await runtime.api.getBoardScene("records");
      if (res.status !== "ok") throw new Error("expected board scene");
      return res.scene as BoardScene;
    };
    return { runtime, read, scene: await read() };
  }

  test.each([
    ["en", "Only on this computer", "Share Board", "Commit .yggdrasill/board.json to main"],
    ["zh", "仅保存在这台电脑上", "共享看板", "将 .yggdrasill/board.json 提交到 main"],
  ] as [UiLocale, string, string, string][])(
    "hides Commit-to-branch badge when branch has no Board file and offers sharing in the menu (%s)",
    async (locale, localTitle, shareLabel, shareHint) => {
      setUiLocale(locale);
      const { scene } = await loadBoard("local");

      expect(scene.hud.boardSync?.branchHasBoard).toBe(false);
      expect(scene.hud.boardSync?.state).toBe("pending");
      expect(buildBoardPublication(scene, locale)).toBeNull();

      const share = buildBoardShareAction(scene);
      expect(share).not.toBeNull();
      expect(share?.branch).toBe("main");
      expect(share?.commit?.code).toBe("commit_board");

      const html = renderToStaticMarkup(
        <BoardShareMenu
          share={share!}
          action={{ busy: false, error: null }}
          onDispatch={() => {}}
          locale={locale}
          initialOpen={true}
        />,
      );
      const text = plainText(html);
      expect(html).toContain('data-board-menu="trigger"');
      expect(html).toContain('data-board-action="share"');
      expect(text).toContain(localTitle);
      expect(text).toContain(shareLabel);
      expect(text).toContain(shareHint);
    },
  );

  test("sharing from the menu publishes the Board; later edits then show the Commit-to-branch badge", async () => {
    const demo = await loadBoard("local");
    let scene = demo.scene;
    let actionState: BoardSyncActionState = { busy: false, error: null };

    // Editing while still local keeps it local (no header badge)
    await demo.runtime.api.moveBoardFeature("records", "links", { branchId: "records", place: 2 }, 4);
    scene = await demo.read();
    expect(buildBoardPublication(scene)).toBeNull();
    expect(buildBoardShareAction(scene)).not.toBeNull();

    const controller = createBoardSyncController({
      run: (id, intent) => demo.runtime.api.syncBoard(id, intent),
      refresh: async () => {
        scene = await demo.read();
      },
      onChange: next => {
        actionState = next;
      },
    });

    await controller.dispatch("records", buildBoardShareAction(scene)!.commit!);
    expect(actionState).toEqual({ busy: false, error: null });
    expect(scene.hud.boardSync?.branchHasBoard).toBe(true);
    expect(scene.hud.boardSync?.state).toBe("in_sync");
    expect(buildBoardShareAction(scene)).toBeNull();
    expect(buildBoardPublication(scene)).toBeNull();

    // A later edit on the now-shared Board shows the quiet header badge with pending count
    await demo.runtime.api.moveBoardFeature("records", "links", { branchId: "records", place: 2 }, scene.hud.boardSync!.refRev ?? 5);
    scene = await demo.read();
    const pub = buildBoardPublication(scene);
    expect(pub?.state).toBe("pending");
    if (pub?.state !== "pending") throw new Error("expected pending");
    expect(pub.pendingRevs).toBe(1);
    expect(buildBoardShareAction(scene)).toBeNull();

    const badgeHtml = renderToStaticMarkup(
      <BoardPublicationBadge publication={pub} action={{ busy: false, error: null }} onDispatch={() => {}} locale="en" />,
    );
    expect(plainText(badgeHtml)).toContain("Commit to main");
    expect(badgeHtml).toContain('data-board-pending-revs="1"');
  });

  test("refused share from the menu names the blocking path and keeps the Board local", async () => {
    const demo = await loadBoard("local-blocked");
    let scene = demo.scene;
    let actionState: BoardSyncActionState = { busy: false, error: null };
    const controller = createBoardSyncController({
      run: (id, intent) => demo.runtime.api.syncBoard(id, intent),
      refresh: async () => {
        scene = await demo.read();
      },
      onChange: next => {
        actionState = next;
      },
    });

    await controller.dispatch("records", buildBoardShareAction(scene)!.commit!);
    expect(actionState.error).toContain(".yggdrasill/board.json");
    expect(buildBoardPublication(scene)).toBeNull();
    expect(buildBoardShareAction(scene)).not.toBeNull();

    const html = renderToStaticMarkup(
      <BoardShareMenu
        share={buildBoardShareAction(scene)!}
        action={actionState}
        onDispatch={() => {}}
        locale="en"
        initialOpen={true}
      />,
    );
    expect(html).toContain('data-board-share-error="true"');
    expect(plainText(html)).toContain(".yggdrasill/board.json");
  });

  test("new Chinese copy avoids the word 说", () => {
    const collect = (val: unknown): string[] => {
      if (typeof val === "string") return [val];
      if (typeof val === "function") return [];
      if (val && typeof val === "object") return Object.values(val).flatMap(collect);
      return [];
    };
    const texts = [
      ...collect(STRINGS_ZH.task.commit),
      STRINGS_ZH.task.commit.onTarget("main"),
      STRINGS_ZH.task.commit.addedToTarget("main"),
      STRINGS_ZH.task.commit.legacyCount(2),
      STRINGS_ZH.task.commit.errors.subjectTooLong(120),
      STRINGS_ZH.task.commit.errors.bodyTooLong(4000),
      STRINGS_ZH.boardTruth.boardMenu,
      STRINGS_ZH.boardTruth.localOnlyTitle,
      STRINGS_ZH.boardTruth.localOnlyNote,
      STRINGS_ZH.boardTruth.shareBoard,
      STRINGS_ZH.boardTruth.sharingBoard,
      STRINGS_ZH.boardTruth.shareBoardHint("main"),
      STRINGS_ZH.boardTruth.pendingCountHint("main", 2),
    ];
    for (const value of texts) {
      expect(value.includes("说"), `ZH string contains 说: ${value}`).toBe(false);
    }
  });
});
