import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AgentEvent, SessionInfo } from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { STRINGS, STRINGS_EN, STRINGS_ZH, getUiLocale, setUiLocale } from "../i18n/strings.js";
import {
  LOCALE_STORAGE_KEY,
  chooseUiLocale,
  detectBrowserLocale,
  parseQueryLocale,
  readSavedUiLocale,
  resolveUiLocale,
  subscribeUiLocale,
  writeSavedUiLocale,
  type LocaleStorage,
} from "./locale.js";
import { groupWorkItemsForSidebar } from "./m8-tasks.js";
import {
  deriveSessionViewModel,
  formatHistoryBriefingPreview,
  getHistoryEventPresentation,
  isHistoryBriefingEvent,
  isHistoryTimelineNearNewest,
  resolveSelectedHistorySessionId,
  scrollHistoryTimelineToNewest,
} from "./viewModels.js";
import { HistoryView } from "../views/HistoryView.js";
import { LanguageSwitcher } from "../views/LanguageSwitcher.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import { Sidebar, SidebarView } from "../views/Sidebar.js";

function memoryStorage(initial?: Record<string, string>): LocaleStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

afterEach(() => {
  setUiLocale("en");
});

describe("first-use 2.1: interface language from browser, Settings, and ?lang=", () => {
  it("uses Chinese for any Chinese browser variant and English otherwise", () => {
    expect(detectBrowserLocale(["zh-CN", "en-US"], "zh-CN")).toBe("zh");
    expect(detectBrowserLocale(["zh-TW"], "zh-TW")).toBe("zh");
    expect(detectBrowserLocale(["zh-Hant-HK"], "zh-Hant-HK")).toBe("zh");
    expect(detectBrowserLocale(["zh-Hans"], "zh-Hans")).toBe("zh");
    expect(detectBrowserLocale(["zh_CN"], "zh_CN")).toBe("zh");
    expect(detectBrowserLocale(["zh"], "zh")).toBe("zh");
    expect(detectBrowserLocale([], "zh-SG")).toBe("zh");
    expect(detectBrowserLocale(["en-US", "zh-CN"], "en-US")).toBe("en");
    expect(detectBrowserLocale(["fr-FR", "de-DE"], "fr-FR")).toBe("en");
    expect(detectBrowserLocale(undefined, undefined)).toBe("en");

    const storage = memoryStorage();
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN", "zh"],
        language: "zh-CN",
      }),
    ).toBe("zh");
  });

  it("lets the Settings choice win over the browser language and survive a reload", () => {
    const storage = memoryStorage();

    // First visit in a Chinese browser -> Chinese.
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("zh");

    // Person chooses English in Settings -> applies immediately and persists.
    setUiLocale("zh");
    const notifications: string[] = [];
    const unsubscribe = subscribeUiLocale(() => notifications.push(getUiLocale()));
    try {
      chooseUiLocale("en", storage);
      expect(getUiLocale()).toBe("en");
      expect(STRINGS.settings.title).toBe(STRINGS_EN.settings.title);
      expect(storage.data.get(LOCALE_STORAGE_KEY)).toBe("en");
      expect(readSavedUiLocale(storage)).toBe("en");
      expect(notifications).toEqual(["en"]);
    } finally {
      unsubscribe();
    }

    // Reload in the same Chinese browser -> still English.
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("en");

    // Choosing 中文 in an English browser persists and wins on reload.
    chooseUiLocale("zh", storage);
    expect(getUiLocale()).toBe("zh");
    expect(STRINGS.settings.title).toBe(STRINGS_ZH.settings.title);
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["en-US"],
        language: "en-US",
      }),
    ).toBe("zh");
  });

  it("lets ?lang= win over both Settings and the browser for that page without overwriting saved choice", () => {
    const storage = memoryStorage({ [LOCALE_STORAGE_KEY]: "en" });

    expect(parseQueryLocale("?lang=zh")).toBe("zh");
    expect(parseQueryLocale("?lang=zh-TW")).toBe("zh");
    expect(parseQueryLocale("?lang=en")).toBe("en");
    expect(parseQueryLocale("?lang=")).toBeNull();
    expect(parseQueryLocale("")).toBeNull();

    // ?lang=zh wins over saved "en" and English browser for this page.
    expect(
      resolveUiLocale({
        search: "?lang=zh",
        storage,
        languages: ["en-US"],
        language: "en-US",
      }),
    ).toBe("zh");
    // Saved preference stays "en" when reopening without ?lang=.
    expect(readSavedUiLocale(storage)).toBe("en");
    expect(
      resolveUiLocale({
        search: "",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("en");

    // ?lang=en wins over saved "zh" and Chinese browser.
    writeSavedUiLocale(storage, "zh");
    expect(
      resolveUiLocale({
        search: "?lang=en",
        storage,
        languages: ["zh-CN"],
        language: "zh-CN",
      }),
    ).toBe("en");
  });

  it("renders English and 中文 each in its own language in Settings even without a project open", () => {
    const renderDialog = () =>
      renderToStaticMarkup(
        <ProjectSettingsDialog
          project={null}
          settings={null}
          conversation={null}
          profiles={[]}
          agents={[]}
          catalogLoading={false}
          profilesUnavailable={false}
          agentsUnavailable={false}
          catalogError={null}
          legacySessions={[]}
          legacyRuns={[]}
          timelines={new Map()}
          pendingProviderChange={null}
          onRefreshCatalog={() => {}}
          onSelectCoordinator={async () => {}}
          onCancelProviderChange={() => {}}
          onUpdateSettings={async () => {}}
          onCreateProfile={async p => ({ ...p, id: "p-1" })}
          onUpdateProfile={async (id, p) => ({ id, name: p.name ?? "p", agentId: "claude", env: [] })}
          onDeleteProfile={async () => {}}
          onClose={() => {}}
        />,
      );

    setUiLocale("en");
    const enHtml = renderDialog();
    expect(enHtml).toContain('data-language-switcher="en"');
    expect(enHtml).toContain(">English<");
    expect(enHtml).toContain(">中文<");
    expect(enHtml).toContain('data-locale-option="en"');
    expect(enHtml).toContain('aria-pressed="true"');

    setUiLocale("zh");
    const zhHtml = renderDialog();
    expect(zhHtml).toContain('data-language-switcher="zh"');
    expect(zhHtml).toContain(">English<");
    expect(zhHtml).toContain(">中文<");
    expect(zhHtml).toContain(STRINGS_ZH.settings.languageLabel);

    const standalone = renderToStaticMarkup(<LanguageSwitcher />);
    expect(standalone).toContain(">English<");
    expect(standalone).toContain(">中文<");
  });

  it("avoids the word 说 in new Chinese UI texts", () => {
    const newZhTexts = [
      STRINGS_ZH.settings.languageLabel,
      STRINGS_ZH.settings.languageHint,
      STRINGS_ZH.settings.closeSettings,
      STRINGS_ZH.settings.settingsSectionsLabel,
      STRINGS_ZH.settings.historyNoEvents,
      STRINGS_ZH.settings.historyEventsFoldedEmpty,
    ];
    for (const text of newZhTexts) {
      expect(text.includes("说"), `Unexpected 说 in: ${text}`).toBe(false);
    }
  });
});

describe("first-use 2.2: sidebar has no Files section, texts, or styles", () => {
  it("omits Files from expanded sidebar, icon rail, and drawer in both languages", () => {
    const props = {
      projects: [],
      selectedProjectId: null,
      taskGroups: groupWorkItemsForSidebar([]),
      selectedTaskId: null,
      canToggleExpandInPlace: false,
      onToggleExpandInPlace: () => {},
      onSelectProject: () => {},
      onOpenAddProject: () => {},
      onSelectTask: () => {},
      onOpenSettings: () => {},
      connectionStatus: "Connected" as const,
      isDemoMode: true,
    };

    for (const locale of ["en", "zh"] as const) {
      setUiLocale(locale);
      const expanded = renderToStaticMarkup(<Sidebar {...props} sidebarMode="expanded" />);
      const rail = renderToStaticMarkup(<Sidebar {...props} sidebarMode="rail" />);
      const drawer = renderToStaticMarkup(
        <SidebarView {...props} sidebarMode="rail" drawerOpen={true} onSetDrawerOpen={() => {}} />,
      );

      for (const html of [expanded, rail, drawer]) {
        expect(html).not.toContain("Files");
        expect(html).not.toContain("文件");
        expect(html).not.toContain("📁");
        expect(html).not.toContain("m8-sidebar-files-body");
        expect(html).not.toContain("m8-file-row");
      }
    }

    expect("filesHeading" in STRINGS_EN.sidebar).toBe(false);
    expect("files" in STRINGS_EN).toBe(false);
    expect("filesHeading" in STRINGS_ZH.sidebar).toBe(false);
    expect("files" in STRINGS_ZH).toBe(false);

    const shellCss = readFileSync(resolve(import.meta.dir, "../views/M8Shell.css"), "utf8");
    expect(shellCss).not.toContain(".m8-file-row");
    expect(shellCss).not.toContain(".m8-sidebar-files-body");
    expect(shellCss).not.toContain(".m8-file-path");
    expect(shellCss).not.toContain(".m8-file-preview-path");
    expect(shellCss).not.toContain(".m8-sidebar-placeholder-note");
  });
});

describe("first-use 2.3: History opens at newest event with briefing collapsed", () => {
  it("collapses coordinator and board-draft system briefings to one line while showing the error", () => {
    const coordSession: SessionInfo = {
      id: "sess-coord-err",
      projectId: "proj-1",
      profileId: "default:codex",
      agentId: "codex",
      title: "Project coordinator",
      cwd: "/repo",
      status: "error",
      role: "coordinator",
      createdAt: "2026-12-04T10:00:00.000Z",
    };
    const coordEvents: AgentEvent[] = [
      {
        kind: "user_message",
        coordinatorTurnKind: "briefing",
        text: "You are this project's coordinator.\n\nSecond line of a long briefing.\nThird line.",
      },
      { kind: "agent_message", messageId: "m-1", text: "Started checking the repo.", final: true },
      { kind: "error", message: "Model not found: does-not-exist" },
    ];

    const draftSession: SessionInfo = {
      id: "sess-draft-err",
      projectId: "proj-1",
      profileId: "default:codex",
      agentId: "codex",
      title: "Draft board",
      cwd: "/repo",
      status: "error",
      createdAt: "2026-12-04T10:05:00.000Z",
    };
    const draftEvents: AgentEvent[] = [
      {
        kind: "user_message",
        text: "The live board can have local edits that are absent from the checkout. Call get_board first.\n\nMore instructions.",
      },
      { kind: "error", message: "The selected model is unavailable." },
    ];

    const coordVm = deriveSessionViewModel(coordSession, coordEvents);
    const draftVm = deriveSessionViewModel(draftSession, draftEvents);

    const draftPresentation = getHistoryEventPresentation(draftSession, draftVm.items[0]!);
    expect(isHistoryBriefingEvent(draftPresentation)).toBe(true);
    expect(draftPresentation.kindCode).toBe("system_briefing");

    expect(formatHistoryBriefingPreview("\n  First line   with  spaces \nSecond line")).toBe(
      "First line with spaces",
    );

    const html = renderToStaticMarkup(
      <HistoryView
        sessions={[coordVm, draftVm]}
        runs={[]}
        timelines={new Map([[coordSession.id, coordEvents], [draftSession.id, draftEvents]])}
        coordinatorSessionId={coordSession.id}
        initialSessionId={draftSession.id}
      />,
    );

    // Both coordinator briefing and board-draft briefing render as collapsed <details> (no open attr).
    expect(html).toContain('<details class="m8-history-event m8-history-briefing" data-history-event-kind="system_briefing">');
    expect(html).not.toContain('m8-history-briefing" data-history-event-kind="system_briefing" open');
    expect(html).toContain('class="m8-history-briefing-summary"');
    expect(html).toContain('class="m8-history-briefing-preview"');
    // Both errors are present in their detail panes.
    expect(html).toContain("Model not found: does-not-exist");
    expect(html).toContain("The selected model is unavailable.");
  });

  it("scrolls the History timeline to the newest event and honors initialSessionId", () => {
    const timeline = { scrollTop: 0, scrollHeight: 1400, clientHeight: 360 };
    scrollHistoryTimelineToNewest(timeline);
    expect(timeline.scrollTop).toBe(1400);
    expect(isHistoryTimelineNearNewest({ scrollTop: 1020, scrollHeight: 1400, clientHeight: 360 })).toBe(true);
    expect(isHistoryTimelineNearNewest({ scrollTop: 0, scrollHeight: 1400, clientHeight: 360 })).toBe(false);

    const makeEntry = (id: string) => ({
      vm: deriveSessionViewModel(
        {
          id,
          projectId: "p1",
          profileId: "default:claude",
          agentId: "claude",
          title: id,
          cwd: "/repo",
          status: "idle",
          createdAt: "2026-12-04T10:00:00.000Z",
        },
        [],
      ),
    });
    const entries = [makeEntry("s-old"), makeEntry("s-new")];
    expect(resolveSelectedHistorySessionId(entries, null, "s-new")).toBe("s-new");
    expect(resolveSelectedHistorySessionId(entries, "s-old", "s-new")).toBe("s-old");
    expect(resolveSelectedHistorySessionId(entries, "missing", "s-new")).toBe("s-new");
    expect(resolveSelectedHistorySessionId(entries, null, null)).toBe("s-old");
  });
});
