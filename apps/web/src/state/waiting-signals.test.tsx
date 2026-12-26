import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardScene, Project, ProjectWaiting, WorkItem } from "@ygg/protocol";
import { createM8StubRuntime, parseDemoConfig } from "../api/m8-stub.js";
import { connectSocketController, type SocketLike, type WebServerMessage } from "../api/socket.js";
import { getStrings } from "../i18n/strings.js";
import { PendingDecisionsTray } from "../views/PendingDecisionsTray.js";
import { ReadyTaskLines } from "../views/ReadyTaskLines.js";
import { SidebarView } from "../views/Sidebar.js";
import { WaitingClockContext, WaitingTime } from "../views/WaitingTime.js";
import { WithoutFeatureSection } from "../views/BoardWithoutFeature.js";
import { NotificationSettings } from "../views/NotificationSettings.js";
import { buildBoardFilterHud, deriveBoardFeatureWorkStatus } from "./board-filters.js";
import { createDraftStore, type DraftStorage } from "./draft-store.js";
import { buildDecisionsTrayViewModel } from "./m8-legibility.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import {
  createTabPresence,
  createWaitingNotifier,
  notificationSetting,
  setNotifications,
  type NotificationEnv,
  type WaitingNotice,
} from "./notifications.js";
import { createRepeatClickCheck } from "./repeat-click.js";
import { formatWaiting, readyLines, tabTitle, totalWaiting } from "./waiting.js";
import { initialWorkspace, reduceWorkspace } from "./workspace.js";

const waiting = (approvals = 0, questions = 0, ready = 0): ProjectWaiting => ({ approvals, questions, ready });
const project = (id: string, numbers?: ProjectWaiting): Project =>
  ({ id, name: id, path: `/w/${id}`, addedAt: "2026-12-01T00:00:00.000Z", ...(numbers && { waiting: numbers }) });

function memoryStorage(data = new Map<string, string>()): DraftStorage & { data: Map<string, string> } {
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: key => void data.delete(key),
  };
}

async function demo(query: string) {
  const runtime = createM8StubRuntime(parseDemoConfig(`?demo=m8${query}`)?.board);
  let workspace = initialWorkspace;
  const stop = runtime.connect(message => {
    if (message.type === "snapshot" || message.type === "project_waiting") {
      workspace = reduceWorkspace(workspace, message);
    }
  }, () => {});
  return { runtime, stop, workspace: () => workspace };
}

describe("tab title and project marks", () => {
  test("sums every project, and shows no number at zero or while one is unknown", () => {
    expect(tabTitle(totalWaiting([project("a", waiting(2)), project("b", waiting(0, 0, 1))]))).toBe("(3) Yggdrasill");
    expect(tabTitle(totalWaiting([project("a", waiting())]))).toBe("Yggdrasill");
    expect(tabTitle(totalWaiting([project("a", waiting(2)), project("old")]))).toBe("Yggdrasill");
  });

  test("the live frame updates a project that isn't open", () => {
    let socket!: SocketLike;
    const received: WebServerMessage[] = [];
    const controller = connectSocketController(null, message => received.push(message), () => {}, {
      baseHref: "http://127.0.0.1/",
      createWebSocket: () => (socket = { onopen: null, onmessage: null, onclose: null, send() {}, close() {} }),
    });
    socket.onmessage!({ data: JSON.stringify({ type: "project_waiting", projectId: "b", waiting: waiting(1) }) });
    controller.stop();
    expect(received).toEqual([{ type: "project_waiting", projectId: "b", waiting: waiting(1) }]);
    const state = reduceWorkspace({ ...initialWorkspace, projects: [project("a", waiting()), project("b", waiting())] },
      received[0] as Parameters<typeof reduceWorkspace>[1]);
    expect(totalWaiting(state.projects)).toBe(1);
  });

  test("the list and the icon rail mark each waiting project by name", () => {
    const props = {
      projects: [project("shop", waiting()), project("conduit", waiting(1, 1))],
      selectedProjectId: "shop",
      taskGroups: groupWorkItemsForSidebar([]),
      selectedTaskId: null,
      selectedFilePath: null,
      canToggleExpandInPlace: false,
      onToggleExpandInPlace() {},
      onSelectProject() {},
      onOpenAddProject() {},
      onSelectTask() {},
      onSelectFile() {},
      onOpenSettings() {},
      connectionStatus: "Connected" as const,
      isDemoMode: true,
      files: [],
      drawerOpen: false,
      onSetDrawerOpen() {},
    };
    for (const sidebarMode of ["expanded", "rail"] as const) {
      const html = renderToStaticMarkup(<SidebarView {...props} sidebarMode={sidebarMode} />);
      expect(html).toContain('aria-label="conduit · 2 waiting for you"');
      expect(html).not.toContain("shop · ");
    }
  });

  test("the demo counts what waits per project, as the server does", async () => {
    const { workspace, stop, runtime } = await demo("&waiting=projects");
    const conduit = () => workspace().projects.find(item => item.id === "conduit")!.waiting!;
    expect(conduit()).toEqual(waiting(1));
    await runtime.m8.resolveApprovalCard("conduit", "conduit-approval", { optionId: "once" });
    expect(conduit()).toEqual(waiting());
    stop();
  });
});

describe("waiting time", () => {
  const since = "2026-12-25T10:00:00.000Z";
  const after = (ms: number) => Date.parse(since) + ms;

  test("appears from one minute, in both languages", () => {
    expect(formatWaiting(since, after(59_999))).toBeNull();
    expect(formatWaiting(undefined, after(600_000))).toBeNull();
    expect(formatWaiting(since, after(13 * 60_000))).toBe("waiting 13 min");
    expect(formatWaiting(since, after(125 * 60_000))).toBe("waiting 2 h 5 min");
    expect(formatWaiting(since, after(50 * 3_600_000))).toBe("waiting 2 d");
    expect(formatWaiting(since, after(13 * 60_000), getStrings("zh"))).toBe("已等 13 分钟");
  });

  test("the tray counts from the card, and a Ready line from readyAt", () => {
    const tray = buildDecisionsTrayViewModel({
      pendingDecisions: [{
        id: "q", projectId: "a", seq: 1, createdAt: since, kind: "card",
        card: { kind: "question", sessionId: "s", text: "Which port?", resolution: null },
      }],
      workItems: [],
    });
    const item = { id: "t", number: 4, title: "Sort tags", state: "ready", readyAt: since } as unknown as WorkItem;
    const html = renderToStaticMarkup(
      <WaitingClockContext.Provider value={() => after(14 * 60_000)}>
        <PendingDecisionsTray
          tray={tray}
          disconnected={false}
          onResolveApproval={async () => {}}
          onAnswerQuestion={async () => {}}
          readyLines={<ReadyTaskLines
            items={readyLines([item])}
            entries={[]}
            disconnected={false}
            landBusyTaskId={null}
            confirmation={null}
            error={null}
            onOpenTask={() => {}}
            onLandClick={() => {}}
            onConfirmLand={() => {}}
            onCancelLand={() => {}}
          />}
        />
        <WaitingTime since={undefined} />
      </WaitingClockContext.Provider>,
    );
    expect(html.match(/waiting 14 min/g)).toHaveLength(2);
    expect(html).toContain('data-tray-ready="t"');
    expect(html).toContain("Sort tags");
  });
});

describe("Ready Tasks in the tray", () => {
  const item = (number: number, state: string) => ({ id: `t${number}`, number, state }) as unknown as WorkItem;

  test("keeps each line in place from the click until the Task leaves", () => {
    const ids = (items: WorkItem[]) => readyLines(items).map(line => line.id);
    expect(ids([item(5, "ready"), item(2, "ready"), item(3, "working")])).toEqual(["t2", "t5"]);
    expect(ids([item(5, "ready"), item(2, "landing")])).toEqual(["t2", "t5"]);
    expect(ids([item(5, "ready"), item(2, "landed")])).toEqual(["t5"]);
  });

  test("a second click on the Task that moved under the pointer is held back", () => {
    const repeated = createRepeatClickCheck();
    const click = { detail: 1, clientX: 100, clientY: 400, timeStamp: 1000 };
    expect(repeated(click, "merge t2")).toBe(false);
    expect(repeated({ ...click, detail: 2, timeStamp: 1200 }, "merge t5")).toBe(true);
  });
});

describe("kept draft", () => {
  const chip = { featureId: "lookup", featureTitle: "Lookup", boardRev: 4, label: "Lookup" };
  const message = (seq: number, text: string) => ({
    id: `m${seq}`, projectId: "a", seq, createdAt: "2026-12-25T10:00:00.000Z", kind: "message" as const,
    message: { role: "user" as const, text, anchors: [] },
  });

  test("survives a reload per project, with anchors and destination", () => {
    const storage = memoryStorage();
    const store = createDraftStore(storage);
    store.setText("a", "half a mess", "coordinator");
    store.setAnchors("a", [chip]);
    const reloaded = createDraftStore(storage);
    expect(reloaded.get("a")).toMatchObject({ text: "half a mess", anchors: [chip], routeOverride: "coordinator" });
    expect(reloaded.get("b").text).toBe("");
    reloaded.setText("a", "");
    reloaded.setAnchors("a", []);
    expect(storage.data.size).toBe(0);
  });

  test("is gone once sent, and stays when the send fails", () => {
    const storage = memoryStorage();
    const store = createDraftStore(storage);
    store.setText("a", "add import");
    store.beginSend("a", "add import", [], 3);
    store.endSend("a", false);
    expect(createDraftStore(storage).get("a").text).toBe("add import");
    store.beginSend("a", "add import", [], 3);
    store.endSend("a", true);
    expect(storage.data.size).toBe(0);
  });

  test("does not come back when the page reloaded while the send was on its way", () => {
    const storage = memoryStorage();
    const store = createDraftStore(storage);
    store.setText("a", "add import\n");
    store.setAnchors("a", [chip]);
    store.beginSend("a", "add import", [chip], 3);

    const reloaded = createDraftStore(storage);
    reloaded.reconcile("a", [message(3, "add import")]); // an older message with the same words
    expect(reloaded.get("a").text).toBe("add import\n");
    reloaded.reconcile("a", [message(3, "add import"), message(4, "add import")]);
    expect(reloaded.get("a")).toMatchObject({ text: "", anchors: [] });
  });

  test("keeps what was typed while the message was on its way", () => {
    const store = createDraftStore(memoryStorage());
    store.setText("a", "first");
    store.beginSend("a", "first", [], 0);
    store.setText("a", "second");
    store.endSend("a", true);
    expect(store.get("a").text).toBe("second");
  });

  test("works without storage", () => {
    const store = createDraftStore({
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
      removeItem: () => { throw new Error("blocked"); },
    });
    store.setText("a", "hi");
    expect(store.get("a").text).toBe("hi");
  });
});

function env(initial: NotificationPermission | null, answer: NotificationPermission = "granted") {
  const state = { permission: initial, asked: 0 };
  const data = new Map<string, string>();
  const stub: NotificationEnv = {
    permission: () => state.permission,
    requestPermission: async () => {
      state.asked += 1;
      return (state.permission = answer);
    },
    storage: { getItem: key => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) },
  };
  return { stub, state };
}

describe("turning on notifications", () => {
  test("off by default, and only the switch asks", async () => {
    const { stub, state } = env("default");
    expect(notificationSetting(stub)).toBe("off");
    const html = renderToStaticMarkup(<NotificationSettings env={stub} />);
    expect(html).toContain('data-notification-setting="off"');
    expect(state.asked).toBe(0);
    expect(await setNotifications(stub, true)).toBe("on");
    expect(state.asked).toBe(1);
    expect(await setNotifications(stub, false)).toBe("off");
  });

  test("a refused permission or an unable browser leaves it off and is explained", async () => {
    const refused = env("default", "denied");
    expect(await setNotifications(refused.stub, true)).toBe("denied");
    expect(renderToStaticMarkup(<NotificationSettings env={refused.stub} />)).toContain("blocks notifications");
    expect(await setNotifications(env("default", "default").stub, true)).toBe("unanswered");
    const unable = env(null);
    expect(await setNotifications(unable.stub, true)).toBe("unsupported");
    expect(renderToStaticMarkup(<NotificationSettings env={unable.stub} />)).toContain("show notifications here");
  });
});

/** The parts of the Web Locks API the tabs use. */
function fakeLocks(): LockManager {
  const held: { name: string }[] = [];
  const queues = new Map<string, Promise<unknown>>();
  return {
    query: async () => ({ held: [...held] }),
    request: (name: string, options: LockOptions, run: () => Promise<unknown>) => {
      const hold = async () => {
        if (options.signal?.aborted) return;
        const lock = { name };
        held.push(lock);
        try {
          await run();
        } finally {
          held.splice(held.indexOf(lock), 1);
        }
      };
      if (options.mode === "shared") return hold();
      const next = (queues.get(name) ?? Promise.resolve()).then(hold);
      queues.set(name, next);
      return next;
    },
  } as unknown as LockManager;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function tab(locks: LockManager, hidden = true) {
  const state = { hidden, enabled: true };
  const shown: WaitingNotice[] = [];
  const timers: (() => void)[] = [];
  const presence = createTabPresence(locks, "test");
  presence.setListening(true);
  presence.setVisible(!hidden);
  const notifier = createWaitingNotifier({
    enabled: () => state.enabled,
    pageHidden: () => state.hidden,
    claim: presence.claim,
    show: notice => shown.push(notice),
    schedule: fn => timers.push(fn) as unknown as ReturnType<typeof setTimeout>,
    cancel: () => {},
  });
  return {
    state, shown, notifier, presence,
    async due() {
      await settle();
      timers.splice(0).forEach(fn => fn());
      await settle();
    },
  };
}

describe("notifications", () => {
  const quiet = [project("conduit", waiting()), project("shop", waiting())];

  test("a tab that was left hands over, and can speak again after the person comes back", async () => {
    const locks = fakeLocks();
    const left = createTabPresence(locks, "test");
    left.setListening(true);
    const other = createTabPresence(locks, "test");
    other.setListening(true);
    await settle();
    expect([await left.claim(), await other.claim()]).toEqual([true, false]);
    left.dispose();
    await settle();
    expect([await left.claim(), await other.claim()]).toEqual([false, true]);
    left.setListening(true);
    other.dispose();
    await settle();
    expect(await left.claim()).toBe(true);
  });

  test("a new item on a hidden page brings one, naming project and kind only", async () => {
    const one = tab(fakeLocks());
    one.notifier.update(quiet);
    one.notifier.update([project("conduit", waiting(1)), quiet[1]!]);
    await one.due();
    expect(one.shown).toEqual([{ projectId: "conduit", title: "conduit", body: "An approval is needed" }]);
  });

  test("items within a few seconds share one", async () => {
    const one = tab(fakeLocks());
    one.notifier.update(quiet);
    one.notifier.update([project("conduit", waiting(1)), quiet[1]!]);
    one.notifier.update([project("conduit", waiting(2)), project("shop", waiting(0, 0, 1))]);
    await one.due();
    expect(one.shown).toHaveLength(1);
    expect(one.shown[0]!.body).toBe("conduit: 2 approvals are needed\nshop: A Task is ready to merge");
  });

  test("none for what was there on load, while visible, when off or once settled", async () => {
    const one = tab(fakeLocks());
    one.notifier.update([project("conduit", waiting(3))]);
    await one.due();
    one.state.hidden = false;
    one.notifier.update([project("conduit", waiting(4))]);
    one.state.hidden = true;
    await one.due();
    one.state.enabled = false;
    one.notifier.update([project("conduit", waiting(5))]);
    await one.due();
    one.state.enabled = true;
    one.notifier.update([project("conduit", waiting(6))]);
    one.notifier.update([project("conduit", waiting(5))]);
    await one.due();
    expect(one.shown).toEqual([]);
  });

  test("several tabs show an item once, and none while one of them is visible", async () => {
    const locks = fakeLocks();
    const first = tab(locks);
    const second = tab(locks);
    const update = (numbers: ProjectWaiting) =>
      [first, second].forEach(each => each.notifier.update([project("conduit", numbers)]));
    update(waiting());
    update(waiting(1));
    await first.due();
    await second.due();
    expect(first.shown.length + second.shown.length).toBe(1);

    second.presence.setVisible(true);
    update(waiting(2));
    await first.due();
    await second.due();
    expect(first.shown.length + second.shown.length).toBe(1);

    // The speaking tab closes: the other one takes over.
    second.presence.setVisible(false);
    first.presence.dispose();
    update(waiting(3));
    await second.due();
    expect(second.shown).toHaveLength(1);
  });
});

describe("the Board", () => {
  async function scene(query: string): Promise<BoardScene> {
    const { runtime, stop } = await demo(query);
    const response = await runtime.api.getBoardSceneM8!("records");
    stop();
    if (response.status !== "ok") throw new Error(response.status);
    return response.data.scene;
  }

  test("lists running Tasks without a feature when nothing waits", async () => {
    const loose = await scene("&tasks=loose");
    expect(loose.m8!.decisions).toEqual([]);
    expect(loose.m8!.withoutFeature!.map(task => task.title)).toEqual(["Rewrite the README", "Pin the Node version"]);
    const html = renderToStaticMarkup(<WithoutFeatureSection
      tasks={loose.m8!.withoutFeature!}
      disconnected={false}
      onDispatchM8={async () => ({ ok: false, error: "" })}
    />);
    expect(html).toContain("Not tied to a feature");
    expect(html).toContain("Rewrite the README");
    expect(html).toContain('data-executing="true"');
  });

  test("offers Verified only with independent proof or a hidden acceptance package", async () => {
    const keys = async (query: string) =>
      buildBoardFilterHud(await scene(query), null).primaryFilters.map(pill => pill.key);
    expect(await keys("")).toContain("verified");
    expect(await keys("&verified=none")).toContain("verified");
    expect(await keys("&verified=off")).not.toContain("verified");
  });

  test("marks a feature finished without a Task as Merged", async () => {
    const clone = await scene("&merged=clone");
    const [finished] = clone.m8!.filterFeatureIds!.merged;
    expect(finished).toBeDefined();
    expect(clone.m8!.merged).toEqual([]);
    expect(deriveBoardFeatureWorkStatus(clone, finished!).isMerged).toBe(true);
  });
});
