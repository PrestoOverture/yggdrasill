import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkItem, WorkItemDetailResponse } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale, type UiLocale } from "../i18n/strings.js";
import type { CardActionCallbacks } from "../views/ConversationCardView.js";
import { TaskPanel } from "../views/TaskPanel.js";
import {
  expandDiffFile,
  getDiffFoldReason,
  isBoardDiffPath,
  isDiffFileFolded,
  isLockFilePath,
  parseUnifiedDiff,
  toggleDiffFileFold,
} from "./task-diff.js";

afterEach(() => setUiLocale("en"));

const markup = (node: React.ReactElement) =>
  renderToStaticMarkup(node).replaceAll("&#x27;", "'");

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

function makeWorkItem(overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    id: "task-diff-1",
    number: 7,
    projectId: "records",
    title: "Refactor record lookup",
    brief: "Trim IDs before lookup.",
    profileId: "default:codex",
    branch: "ygg/task-7",
    targetBranch: "main",
    state: "ready",
    candidateSha: "a".repeat(40),
    checks: {
      outcome: "passed",
      command: "bun test",
      cwd: ".",
      exitCode: 0,
      counts: { passed: 12, failed: 0, skipped: 0 },
      finishedAt: "2026-12-04T09:00:00.000Z",
    },
    createdAt: "2026-12-04T08:50:00.000Z",
    updatedAt: "2026-12-04T09:00:00.000Z",
    ...overrides,
  } as WorkItem;
}

function makeDetail(workItem: WorkItem, diff: string | null): WorkItemDetailResponse {
  return {
    revision: 1,
    workItem,
    messages: [],
    cards: [],
    diff,
  };
}

function renderDiffTab(
  workItem: WorkItem,
  diff: string | null,
  options?: { panelWide?: boolean; onBoardMode?: boolean },
): string {
  return markup(
    <TaskPanel
      workItem={workItem}
      detail={makeDetail(workItem, diff)}
      detailLoading={false}
      detailError={null}
      workerEvents={[]}
      workItems={[workItem]}
      activeTab="diff"
      onChangeTab={() => {}}
      onBoardMode={options?.onBoardMode ?? false}
      onClose={() => {}}
      onSendMessage={async () => {}}
      onCancel={async () => {}}
      onDiscard={async () => {}}
      onRebaseRetest={async () => {}}
      onLand={async () => ({ status: "accepted" })}
      cardCallbacks={noopCallbacks}
      panelWide={options?.panelWide}
    />,
  );
}

describe("task-diff parser and classification", () => {
  test("detects lock files and Board metadata paths", () => {
    expect(isBoardDiffPath(".yggdrasill/board.json")).toBe(true);
    expect(isBoardDiffPath("./.yggdrasill/board.json")).toBe(true);
    expect(isBoardDiffPath("src/board.json")).toBe(false);

    for (const path of [
      "bun.lock",
      "bun.lockb",
      "package-lock.json",
      "apps/web/package-lock.json",
      "pnpm-lock.yaml",
      "yarn.lock",
      "Cargo.lock",
      "poetry.lock",
      "uv.lock",
      "Gemfile.lock",
      "go.sum",
      "Package.resolved",
    ]) {
      expect(isLockFilePath(path), `expected lockfile: ${path}`).toBe(true);
      expect(getDiffFoldReason(path)).toBe("lock");
    }

    expect(getDiffFoldReason(".yggdrasill/board.json")).toBe("board");
    expect(getDiffFoldReason("src/records.ts")).toBeNull();
    expect(isLockFilePath("package.json")).toBe(false);
  });

  test("parses modified, added, deleted, renamed, pure-rename, and binary files and orders lock/board files last", () => {
    const lockLines = Array.from({ length: 400 }, (_, i) => `+  "dep-${i}": "1.0.0",`);
    const rawDiff = [
      "diff --git a/.yggdrasill/board.json b/.yggdrasill/board.json",
      "index 111..222 100644",
      "--- a/.yggdrasill/board.json",
      "+++ b/.yggdrasill/board.json",
      "@@ -1,3 +1,4 @@",
      " {",
      '-  "rev": 1',
      '+  "rev": 2,',
      '+  "trunk": "Updated"',
      " }",
      "diff --git a/package-lock.json b/package-lock.json",
      "index 333..444 100644",
      "--- a/package-lock.json",
      "+++ b/package-lock.json",
      "@@ -1,2 +1,402 @@",
      " {",
      ...lockLines,
      " }",
      "diff --git a/src/app.ts b/src/app.ts",
      "index 555..666 100644",
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -10,4 +10,5 @@ export function run() {",
      "   const a = 1;",
      "-  return a;",
      "+  const b = a + 1;",
      "+  return b;",
      "+  // extra",
      "\\ No newline at end of file",
      "diff --git a/src/old.ts b/src/new.ts",
      "similarity index 86%",
      "rename from src/old.ts",
      "rename to src/new.ts",
      "--- a/src/old.ts",
      "+++ b/src/new.ts",
      "@@ -1,2 +1,2 @@",
      "-export const old = 1;",
      "+export const next = 1;",
      "diff --git a/src/pure-old.ts b/src/pure-new.ts",
      "similarity index 100%",
      "rename from src/pure-old.ts",
      "rename to src/pure-new.ts",
      "diff --git a/src/removed.ts b/src/removed.ts",
      "deleted file mode 100644",
      "--- a/src/removed.ts",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-export const gone = true;",
      "-export const alsoGone = true;",
      "diff --git a/assets/icon.png b/assets/icon.png",
      "new file mode 100644",
      "index 0000000..abcdef1",
      "Binary files /dev/null and b/assets/icon.png differ",
      "",
    ].join("\n");

    const parsed = parseUnifiedDiff(rawDiff);
    expect(parsed.files.map(f => f.path)).toEqual([
      "src/app.ts",
      "src/new.ts",
      "src/pure-new.ts",
      "src/removed.ts",
      "assets/icon.png",
      ".yggdrasill/board.json",
      "package-lock.json",
    ]);

    const app = parsed.files[0]!;
    expect(app).toMatchObject({
      status: "modified",
      additions: 3,
      deletions: 1,
      defaultFolded: false,
      foldReason: null,
    });
    expect(app.lines.map(l => l.kind)).toEqual(["hunk", "ctx", "del", "add", "add", "add", "meta"]);

    const renamed = parsed.files[1]!;
    expect(renamed).toMatchObject({
      path: "src/new.ts",
      previousPath: "src/old.ts",
      status: "renamed",
      additions: 1,
      deletions: 1,
      defaultFolded: false,
    });

    const pureRenamed = parsed.files[2]!;
    expect(pureRenamed).toMatchObject({
      path: "src/pure-new.ts",
      previousPath: "src/pure-old.ts",
      status: "renamed",
      additions: 0,
      deletions: 0,
      lines: [],
    });

    const deleted = parsed.files[3]!;
    expect(deleted).toMatchObject({
      path: "src/removed.ts",
      status: "deleted",
      additions: 0,
      deletions: 2,
    });

    const binary = parsed.files[4]!;
    expect(binary).toMatchObject({
      path: "assets/icon.png",
      status: "added",
      binary: true,
      additions: 0,
      deletions: 0,
      lines: [],
    });

    const board = parsed.files[5]!;
    expect(board).toMatchObject({
      path: ".yggdrasill/board.json",
      additions: 2,
      deletions: 1,
      defaultFolded: true,
      foldReason: "board",
    });

    const lock = parsed.files[6]!;
    expect(lock).toMatchObject({
      path: "package-lock.json",
      additions: 400,
      deletions: 0,
      defaultFolded: true,
      foldReason: "lock",
    });

    expect(parsed.totalAdditions).toBe(406);
    expect(parsed.totalDeletions).toBe(5);
  });

  test("handles GIT binary patch without dumping base85 payload and handles quoted paths", () => {
    const raw = [
      'diff --git "a/dir with spaces/logo.bin" "b/dir with spaces/logo.bin"',
      "index 111..222 100644",
      "GIT binary patch",
      "literal 16",
      "XcmZQzU|<0R00031000^Q0000000000",
      "",
    ].join("\n");
    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0]).toMatchObject({
      path: "dir with spaces/logo.bin",
      binary: true,
      lines: [],
    });
  });

  test("fold override helpers toggle and expand deterministically", () => {
    const lock = { id: "diff-file-1", defaultFolded: true };
    const code = { id: "diff-file-0", defaultFolded: false };

    expect(isDiffFileFolded(lock, {})).toBe(true);
    expect(isDiffFileFolded(code, {})).toBe(false);

    const toggledLock = toggleDiffFileFold({}, lock);
    expect(isDiffFileFolded(lock, toggledLock)).toBe(false);
    expect(isDiffFileFolded(lock, toggleDiffFileFold(toggledLock, lock))).toBe(true);

    const expanded = expandDiffFile({}, lock.id);
    expect(isDiffFileFolded(lock, expanded)).toBe(false);
  });

  test("returns empty files for null or blank diff", () => {
    expect(parseUnifiedDiff(null)).toEqual({ files: [], totalAdditions: 0, totalDeletions: 0 });
    expect(parseUnifiedDiff("   \n")).toEqual({ files: [], totalAdditions: 0, totalDeletions: 0 });
  });
});

describe("3.2 Task Diff tab UI (SC9)", () => {
  for (const locale of ["en", "zh"] as const satisfies readonly UiLocale[]) {
    test(`shows empty notice when Task has no diff yet (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const html = renderDiffTab(makeWorkItem({ state: "queued", candidateSha: undefined }), null);
      expect(html).toContain('data-diff-empty="true"');
      expect(html).toContain(strings.task.diffEmpty);
      expect(html).not.toContain('data-diff-file-list="true"');
    });

    test(`lists changed files with counts, shows code first, folds lock & Board files last, and offers panel widen (${locale})`, () => {
      setUiLocale(locale);
      const strings = getStrings(locale);
      const lockLines = Array.from({ length: 400 }, (_, i) => `+  "lock-line-${i}": true,`);
      const longLine =
        "+const VERY_LONG_TOKEN = \"https://example.com/very/long/path/" +
        "segment_".repeat(25) +
        "\";";
      const diff = [
        "diff --git a/.yggdrasill/board.json b/.yggdrasill/board.json",
        "--- a/.yggdrasill/board.json",
        "+++ b/.yggdrasill/board.json",
        "@@ -1,2 +1,3 @@",
        '-  "rev": 3',
        '+  "rev": 4',
        '+  "hiddenBoardLine": true',
        "diff --git a/bun.lock b/bun.lock",
        "--- a/bun.lock",
        "+++ b/bun.lock",
        "@@ -1,1 +1,401 @@",
        " {",
        ...lockLines,
        "diff --git a/src/code.ts b/src/code.ts",
        "--- a/src/code.ts",
        "+++ b/src/code.ts",
        "@@ -1,3 +1,5 @@",
        " export function a() {",
        "-  return 1;",
        "+  return 2;",
        longLine,
        " }",
        "diff --git a/src/old-file.ts b/src/renamed-file.ts",
        "similarity index 90%",
        "rename from src/old-file.ts",
        "rename to src/renamed-file.ts",
        "--- a/src/old-file.ts",
        "+++ b/src/renamed-file.ts",
        "@@ -1,1 +1,1 @@",
        "-export const x = 1;",
        "+export const x = 2;",
        "diff --git a/src/deleted.ts b/src/deleted.ts",
        "deleted file mode 100644",
        "--- a/src/deleted.ts",
        "+++ /dev/null",
        "@@ -1,1 +0,0 @@",
        "-export const dead = true;",
        "diff --git a/assets/pic.png b/assets/pic.png",
        "new file mode 100644",
        "Binary files /dev/null and b/assets/pic.png differ",
      ].join("\n");

      const html = renderDiffTab(makeWorkItem(), diff);

      // File list heading & jump buttons exist in order (regular files first, board & lock last)
      expect(html).toContain('data-diff-file-list="true"');
      expect(html).toContain(strings.task.diff.filesHeading(6));
      const jumpCodeIdx = html.indexOf('data-diff-file-jump="src/code.ts"');
      const jumpRenamedIdx = html.indexOf('data-diff-file-jump="src/renamed-file.ts"');
      const jumpDeletedIdx = html.indexOf('data-diff-file-jump="src/deleted.ts"');
      const jumpBinaryIdx = html.indexOf('data-diff-file-jump="assets/pic.png"');
      const jumpBoardIdx = html.indexOf('data-diff-file-jump=".yggdrasill/board.json"');
      const jumpLockIdx = html.indexOf('data-diff-file-jump="bun.lock"');
      expect(jumpCodeIdx).toBeGreaterThan(-1);
      expect(jumpCodeIdx).toBeLessThan(jumpRenamedIdx);
      expect(jumpRenamedIdx).toBeLessThan(jumpDeletedIdx);
      expect(jumpDeletedIdx).toBeLessThan(jumpBinaryIdx);
      expect(jumpBinaryIdx).toBeLessThan(jumpBoardIdx);
      expect(jumpBoardIdx).toBeLessThan(jumpLockIdx);

      // Patch sections: code visible first, lock & board files last and folded
      const secCodeIdx = html.indexOf('data-diff-file="src/code.ts"');
      const secBoardIdx = html.indexOf('data-diff-file=".yggdrasill/board.json"');
      const secLockIdx = html.indexOf('data-diff-file="bun.lock"');
      expect(secCodeIdx).toBeGreaterThan(-1);
      expect(secCodeIdx).toBeLessThan(secBoardIdx);
      expect(secBoardIdx).toBeLessThan(secLockIdx);

      // Code file is open and shows hunk, addition, deletion, context lines
      expect(html).toContain('data-diff-file="src/code.ts" data-file-status="modified" data-folded="false"');
      expect(html).toContain("m8-diff-line is-hunk");
      expect(html).toContain("m8-diff-line is-add");
      expect(html).toContain("m8-diff-line is-del");
      expect(html).toContain("m8-diff-line is-ctx");
      expect(html).toContain("VERY_LONG_TOKEN");

      // Renamed, deleted, binary badges and notices
      expect(html).toContain(strings.task.diff.statusRenamed);
      expect(html).toContain("← src/old-file.ts");
      expect(html).toContain(strings.task.diff.statusDeleted);
      expect(html).toContain(strings.task.diff.binaryBadge);
      expect(html).toContain(strings.task.diff.binaryNotice);

      // Lock file and Board file are folded with counts, hiding their 400 lines
      expect(html).toContain('data-diff-file="bun.lock" data-file-status="modified" data-folded="true" data-fold-reason="lock"');
      expect(html).toContain('data-diff-file=".yggdrasill/board.json" data-file-status="modified" data-folded="true" data-fold-reason="board"');
      expect(html).toContain(strings.task.diff.lockFileTag);
      expect(html).toContain(strings.task.diff.boardFileTag);
      expect(html).toContain("+400");
      expect(html).not.toContain("lock-line-0");
      expect(html).not.toContain("hiddenBoardLine");

      // Panel widen button renders in both normal and wide states
      expect(html).toContain('data-action="toggle-panel-wide"');
      expect(html).toContain('aria-pressed="false"');
      expect(html).toContain(`>${strings.task.widenPanel}</button>`);

      const wideHtml = renderDiffTab(makeWorkItem(), diff, { panelWide: true });
      expect(wideHtml).toContain('aria-pressed="true"');
      expect(wideHtml).toContain(`>${strings.task.narrowPanel}</button>`);
    });
  }

  test("CSS wraps long diff lines cleanly and widens the panel in both Conversation and Board modes", () => {
    const cssPath = resolve(import.meta.dir, "../views/M8Shell.css");
    const css = readFileSync(cssPath, "utf8");
    expect(css).toMatch(/\.m8-diff-line\s*\{[^}]*white-space:\s*pre-wrap;[^}]*overflow-wrap:\s*anywhere;/su);
    expect(css).toContain(".m8-right-panel.is-wide");
    expect(css).toContain('.board-rail-pane[data-panel-wide="true"]');
  });

  test("demo diff=rich fixture provides many files, a 400-line lock file, Board file, very long lines, renamed, deleted, and binary files", async () => {
    const runtime = createM8StubRuntime({ diff: "rich" });
    const detail = await runtime.m8.getWorkItemDetail("records", "task-1");
    const parsed = parseUnifiedDiff(detail.diff);

    expect(parsed.files.length).toBeGreaterThanOrEqual(10);
    expect(parsed.files.some(f => f.status === "renamed" && Boolean(f.previousPath))).toBe(true);
    expect(parsed.files.some(f => f.status === "deleted")).toBe(true);
    expect(parsed.files.some(f => f.binary)).toBe(true);
    expect(parsed.files.some(f => f.lines.some(line => line.text.length >= 160))).toBe(true);

    // Lock file and Board file are placed at the end and folded by default
    const tail = parsed.files.slice(-2);
    expect(tail.map(f => f.foldReason)).toEqual(["board", "lock"]);
    expect(tail.every(f => f.defaultFolded)).toBe(true);
    expect(tail[1]!.additions).toBeGreaterThanOrEqual(400);
  });
});
