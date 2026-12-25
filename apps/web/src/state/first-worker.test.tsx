import { describe, expect, test } from "bun:test";
import type { AgentSettings, UpdateProjectSettingsRequest } from "@ygg/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { createM8StubRuntime } from "../api/m8-stub.js";
import { getStrings, setUiLocale } from "../i18n/strings.js";
import { ProjectSettingsDialog } from "../views/ProjectSettingsDialog.js";
import {
  addWorkerDraftRow,
  buildAppAgentSettingsPatch,
  createOrchestrationDraft,
  executeProjectAgentSettingsSave,
  removeWorkerDraftRow,
  type AgentProfileEntry,
  type OrchestrationDraft,
} from "./agent-settings.js";

let seq = 0;
const rowId = () => `row-${++seq}`;
const coordinator = { profileId: "default:claude" };
const picked = (draft: OrchestrationDraft): OrchestrationDraft => ({ ...draft, coordinatorProfileId: coordinator.profileId });
const addedAndRemoved = (draft: OrchestrationDraft) => {
  const added = addWorkerDraftRow(draft, [{ profile: { id: "default:codex" } } as AgentProfileEntry], rowId);
  return removeWorkerDraftRow(added, added.workers[0]!.rowId);
};

describe("App defaults: the worker list in a save", () => {
  const patch = (saved: AgentSettings | null, draft: OrchestrationDraft) =>
    buildAppAgentSettingsPatch(draft, saved).orchestration;

  test("is left out when nothing was saved and the person didn't touch it", () => {
    const draft = picked(createOrchestrationDraft(undefined, rowId));
    expect(patch(null, draft)).toEqual({ coordinator });
    expect(patch({ orchestration: {} }, draft)).toEqual({ coordinator });
  });

  test("keeps a saved list, the empty one too", () => {
    for (const workers of [[], [{ profileId: "default:codex" }]]) {
      const saved = { orchestration: { coordinator, workers } };
      expect(patch(saved, createOrchestrationDraft(saved.orchestration, rowId))).toEqual({ coordinator, workers });
    }
  });

  test("is sent empty when the person emptied it", () => {
    expect(patch(null, addedAndRemoved(picked(createOrchestrationDraft(undefined, rowId)))))
      .toEqual({ coordinator, workers: [] });
  });
});

describe("This project: the worker list in a save", () => {
  async function save(draft: OrchestrationDraft) {
    const selected: unknown[] = [];
    const patches: UpdateProjectSettingsRequest[] = [];
    await executeProjectAgentSettingsSave({
      currentSettings: null,
      currentConversation: null,
      draft,
      onSelectCoordinator: async choice => { selected.push(choice); return "updated"; },
      onUpdateProjectSettings: async payload => { patches.push(payload); },
    });
    return { selected, patches };
  }

  test("picking the first coordinator sends no list", async () => {
    const result = await save(picked(createOrchestrationDraft(undefined, rowId)));
    expect(result).toEqual({ selected: [coordinator], patches: [] });
  });

  test("a list the person emptied is sent", async () => {
    const result = await save(addedAndRemoved(picked(createOrchestrationDraft(undefined, rowId))));
    expect(result.patches).toEqual([{ agents: { orchestration: { coordinator, workers: [] } } }]);
  });

  test("the demo shows the worker the server added", async () => {
    const runtime = createM8StubRuntime({ setup: "new" });
    const result = await runtime.m8.selectCoordinator("empty-repo", coordinator);
    expect(result.status === "ok" && result.data.settings.agents?.orchestration.workers).toEqual([coordinator]);
  });
});

describe("Settings → Project: what Autonomous means", () => {
  for (const locale of ["en", "zh"] as const) {
    test(`one plain line, marked as the default of new projects (${locale})`, async () => {
      setUiLocale(locale);
      try {
        const { m8 } = createM8StubRuntime();
        const { settings } = await m8.getProjectSettings("empty-repo");
        const html = renderToStaticMarkup(
          <ProjectSettingsDialog
            initialTab="project"
            project={{ id: "empty-repo", name: "New", path: "/new", addedAt: "2026-12-26T00:00:00.000Z" }}
            settings={settings}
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
            onCreateProfile={async profile => ({ ...profile, id: "new" })}
            onUpdateProfile={async id => ({ id, name: "n", agentId: "claude", env: [] })}
            onDeleteProfile={async () => {}}
            onClose={() => {}}
          />,
        );
        const text = getStrings(locale).settings;
        expect(html).toContain(text.workerAutonomyAutonomousBody.replace(/'/g, "&#x27;"));
        expect(html).toContain(text.workerAutonomyDefaultPill);
        expect(html).toContain('data-worker-autonomy="autonomous"');
      } finally {
        setUiLocale("en");
      }
    });
  }
});
