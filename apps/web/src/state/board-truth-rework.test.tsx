/** Rework after the board-truth-ui UI acceptance. */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene } from "@ygg/protocol";
import { createM8StubRuntime } from "../api/m8-stub.js";
import type { DemoBoardOptions } from "../api/m8-stub-board.js";
import { setUiLocale, type UiLocale } from "../i18n/strings.js";
import { BoardPublicationBadge } from "../views/BoardTruth.js";
import { ConversationTaskRow } from "../views/ConversationTaskRow.js";
import {
  buildBranchNodeViewModels,
  buildBranchRailViewModel,
  buildFeatureNodeViewModels,
} from "./board-scene.js";
import {
  branchSubtitleLines,
  buildBoardPublication,
  createCoordinatorRequestStore,
  focusIfLost,
  onScreenShift,
} from "./board-truth.js";
import type { TaskRowViewModel } from "./m8-legibility.js";

afterEach(() => setUiLocale("en"));

async function demoScene(options: DemoBoardOptions = {}) {
  const result = await createM8StubRuntime(options).api.getBoardScene("records");
  if (result.status !== "ok") throw new Error("demo scene missing");
  return result.scene as BoardScene;
}

const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every rule that sets the opacity of a Tree feature box, with its class-level specificity. */
function featureOpacityRules() {
  return [...css("../styles.css").matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body], order) => {
    const opacity = /(?:^|;)\s*opacity:\s*([\d.]+)/.exec(body!)?.[1];
    if (opacity === undefined) return [];
    return selectors!.split(",").map(selector => selector.trim())
      // The box itself, not something inside it.
      .filter(selector => /\.board-tree-feature(?![\w-])\S*$/.test(selector))
      .map(selector => ({
        selector,
        order,
        weight: (selector.replace(/:not\(([^)]*)\)/g, " $1").match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g) ?? []).length,
      }));
  });
}

describe("filters in the Tree", () => {
  test("a filter marks every feature as in or out, and nothing without one", async () => {
    const scene = await demoScene({ decisions: "none" });
    for (const key of ["working", "planned", "merged", "problems", "verified", "untested_fact"] as const) {
      const features = buildFeatureNodeViewModels(scene, "all", key);
      expect(features.every(feature => feature.filterMatch !== feature.filterDimmed)).toBe(true);
    }
    expect(buildFeatureNodeViewModels(scene, "all").some(f => f.filterMatch || f.filterDimmed)).toBe(false);
  });

  test.each(["dimmed", "match"])("the %s rule beats salience, hover, focus and selection", state => {
    const rules = featureOpacityRules();
    const own = rules.find(rule => rule.selector.includes(`data-filter-${state}="true"`))!;
    const others = rules.filter(rule => !rule.selector.includes("data-filter-") && !rule.selector.includes("is-dragging"));
    expect(others.length).toBeGreaterThan(5);
    for (const rule of others) {
      expect([rule.selector, own.weight > rule.weight || (own.weight === rule.weight && own.order > rule.order)])
        .toEqual([rule.selector, true]);
    }
  });

  test("the Graph's dimming outranks its selection rule", () => {
    expect(css("../views/BoardGraph.css")).toContain('.board-graph-canvas .board-graph-node[data-filter-dimmed="true"]');
  });
});

test.each([
  ["en", "Checked with frozen binding (rev 4)"],
  ["zh", "按冻结时的绑定检查（版本 4）"],
] as [UiLocale, string][])("the conversation's Ready row names the frozen binding (%s)", (locale, note) => {
  setUiLocale(locale);
  const row = {
    workItemId: "task-1", taskNumber: 1, title: "Search", state: "ready", tone: "ready", statusLabel: "Ready",
    canMerge: true, isMerging: false, mergeRefusal: null, mergeRebuild: null,
    worker: { resolved: false, label: "" },
  } as unknown as TaskRowViewModel;
  const render = (rev?: number) => renderToStaticMarkup(
    <ConversationTaskRow
      row={row} frozenBindingRev={rev} disconnected={false} landBusy={false} landConfirmation={null}
      onOpenTask={() => {}} onLandClick={() => {}} onConfirmLand={() => {}} onCancelLand={() => {}}
    />,
  );
  expect(render(4)).toContain(note);
  expect(render()).not.toContain("frozen-binding");
});

test.each(["en", "zh"] as UiLocale[])("a branch with verified and unverified passes reports passed and independent proof (%s)", async locale => {
  setUiLocale(locale);
  const scene = await demoScene();
  const branch = buildBranchNodeViewModels(scene, "all").find(entry => entry.branchId === "records")!;
  const rail = buildBranchRailViewModel(scene, "records")!;
  for (const value of [branch.statusLine, branch.ariaLabel, rail.statusLine]) {
    expect(value).toContain(locale === "en" ? "4 samples passed" : "4 个样例通过");
    expect(value).toContain(locale === "en" ? "1 with independent proof" : "其中 1 个有独立验收证明");
    expect(value).not.toMatch(/unfalsified|未证伪/i);
  }
});

describe("staying readable when narrow", () => {
  test("a panel that would run off the right moves back inside, but not past the left edge", () => {
    expect(onScreenShift(100, 320, 720)).toBe(0);
    expect(onScreenShift(600, 320, 720)).toBe(-208);
    expect(onScreenShift(40, 720, 720)).toBe(-32);
  });

  test("a branch subtitle stops before the next branch's name", () => {
    expect(branchSubtitleLines(undefined)).toBeUndefined();
    expect(branchSubtitleLines(108)).toBe(7);
    expect(branchSubtitleLines(43)).toBe(2);
    expect(branchSubtitleLines(10)).toBe(1);
  });
});

test.each(["en", "zh"] as UiLocale[])("two versions with one revision number are told apart by commit (%s)", async locale => {
  const scene = await demoScene({ sync: "diverged" });
  const sync = { ...scene.hud.boardSync!, refRev: 4, branchRev: 4 };
  const publication = buildBoardPublication({ ...scene, hud: { ...scene.hud, boardSync: sync } }, locale);
  if (publication?.state !== "diverged") throw new Error("expected two versions");
  expect(publication.boardCommit).toBe(sync.refSha!.slice(0, 7));
  expect(publication.branchCommit).toBe(scene.hud.head.slice(0, 7));
  expect(publication.boardCommit).not.toBe(publication.branchCommit);
  expect(publication.reconcileMessage).toContain(publication.boardCommit!);
  expect(publication.reconcileMessage).toContain(publication.branchCommit!);
});

test("setting a coordinator clears only the 'no coordinator' failures of that project", async () => {
  const store = createCoordinatorRequestStore(async (_project, message) => {
    if (message === "ok") return;
    throw Object.assign(new Error(message), message === "none" ? { code: "coordinator_required" } : {});
  });
  await store.request("a", "none", "none");
  await store.request("a", "offline", "offline");
  await store.request("a", "sent", "ok");
  await store.request("b", "none", "none");
  store.clearNoCoordinator("a");
  expect(store.get("a", "none")).toBeUndefined();
  expect(store.get("a", "offline")?.status).toBe("failed");
  expect(store.get("a", "sent")?.status).toBe("sent");
  expect(store.get("b", "none")?.status).toBe("failed");
});

describe("keyboard focus", () => {
  test("it moves to the first place that exists, only when it was lost", () => {
    const focused: string[] = [];
    const root = {
      querySelector: (selector: string) =>
        selector === "#gone" ? null : { focus: () => focused.push(selector) },
    } as unknown as ParentNode;
    const body = {};
    focusIfLost(root, ["#gone", "#next", "#later"], { activeElement: body, body });
    focusIfLost(root, ["#next"], { activeElement: {}, body });
    expect(focused).toEqual(["#next"]);
  });

  test("a busy commit stays focusable", async () => {
    const publication = buildBoardPublication(await demoScene({ sync: "pending" }))!;
    const html = renderToStaticMarkup(
      <BoardPublicationBadge
        publication={publication} action={{ busy: true, error: null }} onDispatch={() => {}} locale="en"
      />,
    );
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/\sdisabled=""/);
  });
});
