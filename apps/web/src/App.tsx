import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type {
  CreatePresetRequest,
  CreateProfileRequest,
  Preset,
  Profile,
  PublicProfile,
  UpdateProfileRequest,
} from "@ygg/protocol";
import { createApiClient } from "./api/client.js";
import { connectSocket, type ConnectionStatus } from "./api/socket.js";
import { resolveAskAgentSessionId } from "./state/board.js";
import type { AgentCatalogEntry } from "./state/catalog.js";
import {
  deriveProjectRuns,
  type CreateRunPayload,
} from "./state/orchestration.js";
import {
  getProjectBoardView,
  getProjectMode,
  loadPreferences,
  resolveSelectedProjectId,
  savePreferences,
  setProjectBoardView,
  setProjectMode,
  type ColumnCount,
  type UiPreferences,
  type ViewMode,
} from "./state/preferences.js";
import { deriveApprovalsInbox, deriveProjectSessions } from "./state/viewModels.js";
import { initialWorkspace, reduceWorkspace } from "./state/workspace.js";
import { AddProjectDialog } from "./views/AddProjectDialog.js";
import { ApprovalInbox } from "./views/ApprovalInbox.js";
import { BoardView } from "./views/BoardView.js";
import { NewSessionDialog } from "./views/NewSessionDialog.js";
import { ProfilesDialog } from "./views/ProfilesDialog.js";
import { RunLauncherDialog } from "./views/RunLauncherDialog.js";
import { RunsView } from "./views/RunsView.js";
import { SessionGrid } from "./views/SessionGrid.js";
import { TopBar } from "./views/TopBar.js";

function readBrowserStorage() {
  return typeof window !== "undefined" ? window.localStorage : undefined;
}

export function App({ token }: { token: string | null }) {
  const [workspace, dispatch] = useReducer(reduceWorkspace, initialWorkspace);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("Connecting");
  const [preferences, setPreferences] = useState<UiPreferences>(() =>
    loadPreferences(readBrowserStorage()),
  );

  const [agents, setAgents] = useState<readonly AgentCatalogEntry[]>([]);
  const [profiles, setProfiles] = useState<readonly (Profile | PublicProfile)[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [agentsUnavailable, setAgentsUnavailable] = useState(false);
  const [profilesUnavailable, setProfilesUnavailable] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [presets, setPresets] = useState<readonly Preset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const [presetsUnavailable, setPresetsUnavailable] = useState(false);
  const [presetsError, setPresetsError] = useState<string | null>(null);

  const [runsLoading, setRunsLoading] = useState(false);
  const [runsUnavailable, setRunsUnavailable] = useState(false);
  const [runsError, setRunsError] = useState<string | null>(null);

  const [chatTab, setChatTab] = useState<"sessions" | "runs">("sessions");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  const [inboxOpen, setInboxOpen] = useState(false);
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [runLauncherOpen, setRunLauncherOpen] = useState(false);
  const [addProjectOpen, setAddProjectOpen] = useState(false);
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(null);
  const [promptPrefill, setPromptPrefill] = useState<{
    sessionId: string;
    text: string;
    nonce: number;
  } | null>(null);
  const [pendingNewSessionPrefill, setPendingNewSessionPrefill] = useState<{
    projectId: string;
    text: string;
  } | null>(null);
  const prefillNonceRef = useRef(0);

  const api = useMemo(() => (token ? createApiClient(token) : null), [token]);

  useEffect(() => {
    savePreferences(readBrowserStorage(), preferences);
  }, [preferences]);

  useEffect(() => {
    if (!token) return;
    return connectSocket(token, dispatch, status => setConnectionStatus(status));
  }, [token]);

  const refreshCatalog = useCallback(async () => {
    if (!api) return;
    setCatalogLoading(true);
    setCatalogError(null);
    const [agentsResult, profilesResult] = await Promise.all([
      api.listAgents(),
      api.listProfiles(),
    ]);
    setAgents(agentsResult.data);
    setProfiles(profilesResult.data);
    setAgentsUnavailable(agentsResult.notImplemented);
    setProfilesUnavailable(profilesResult.notImplemented);
    const errors = [agentsResult.error, profilesResult.error].filter(Boolean);
    setCatalogError(errors.length > 0 ? errors.join("; ") : null);
    setCatalogLoading(false);
  }, [api]);

  const refreshPresets = useCallback(async () => {
    if (!api) return;
    setPresetsLoading(true);
    setPresetsError(null);
    const result = await api.listPresets();
    setPresets(result.data);
    setPresetsUnavailable(result.notImplemented);
    setPresetsError(result.error ?? null);
    setPresetsLoading(false);
  }, [api]);

  const refreshRuns = useCallback(async () => {
    if (!api) return;
    setRunsLoading(true);
    setRunsError(null);
    const result = await api.listRuns();
    setRunsUnavailable(result.notImplemented);
    setRunsError(result.error ?? null);
    if (!result.notImplemented && !result.error) {
      dispatch({ type: "runs_loaded", runs: result.data });
    }
    setRunsLoading(false);
  }, [api]);

  useEffect(() => {
    if (!api) return;
    void refreshCatalog();
    void refreshPresets();
    void refreshRuns();
  }, [api, refreshCatalog, refreshPresets, refreshRuns]);

  const selectedProjectId = useMemo(
    () => resolveSelectedProjectId(workspace.projects, preferences.selectedProjectId),
    [workspace.projects, preferences.selectedProjectId],
  );

  const selectedProject = useMemo(
    () => workspace.projects.find(project => project.id === selectedProjectId) ?? null,
    [workspace.projects, selectedProjectId],
  );

  const mode = getProjectMode(preferences, selectedProjectId);

  const agentNames = useMemo(
    () => new Map(agents.map(agent => [agent.id, agent.name])),
    [agents],
  );

  const profileNames = useMemo(
    () => new Map(profiles.map(profile => [profile.id, profile.name])),
    [profiles],
  );

  const sessionVms = useMemo(
    () => deriveProjectSessions(workspace, selectedProjectId, { agentNames, profileNames }),
    [workspace, selectedProjectId, agentNames, profileNames],
  );

  const sessionsById = useMemo(
    () => new Map(sessionVms.map(vm => [vm.session.id, vm])),
    [sessionVms],
  );

  const projectRuns = useMemo(
    () => deriveProjectRuns(workspace, selectedProjectId),
    [workspace, selectedProjectId],
  );

  const runningRunCount = useMemo(
    () => projectRuns.filter(run => run.status === "running").length,
    [projectRuns],
  );

  const pendingApprovals = useMemo(
    () => deriveApprovalsInbox(workspace, { agentNames }),
    [workspace, agentNames],
  );

  function handleSelectProject(projectId: string) {
    setPreferences(prev => ({ ...prev, selectedProjectId: projectId || null }));
  }

  function handleChangeMode(nextMode: ViewMode) {
    setPreferences(prev => setProjectMode(prev, selectedProjectId, nextMode));
  }

  function handleChangeColumns(columns: ColumnCount) {
    setPreferences(prev => ({ ...prev, columns }));
  }

  function handleOpenNewSession() {
    setNewSessionOpen(true);
    void refreshCatalog();
  }

  function handleOpenProfiles() {
    setProfilesOpen(true);
    void refreshCatalog();
  }

  function handleOpenNewRun() {
    setRunLauncherOpen(true);
    void refreshCatalog();
    void refreshPresets();
  }

  async function handleCreateProfile(payload: CreateProfileRequest) {
    if (!api) throw new Error("API unavailable");
    const created = await api.createProfile(payload);
    setProfiles(prev => [...prev, created]);
    return created;
  }

  async function handleUpdateProfile(id: string, payload: UpdateProfileRequest) {
    if (!api) throw new Error("API unavailable");
    const updated = await api.updateProfile(id, payload);
    setProfiles(prev => prev.map(p => (p.id === id ? updated : p)));
    return updated;
  }

  async function handleDeleteProfile(id: string) {
    if (!api) throw new Error("API unavailable");
    await api.deleteProfile(id);
    setProfiles(prev => prev.filter(p => p.id !== id));
  }

  async function handleCreatePreset(payload: CreatePresetRequest) {
    if (!api) throw new Error("API unavailable");
    const created = await api.createPreset(payload);
    setPresets(prev => [...prev, created]);
    return created;
  }

  async function handleUpdatePreset(id: string, payload: Partial<CreatePresetRequest>) {
    if (!api) throw new Error("API unavailable");
    const updated = await api.updatePreset(id, payload);
    setPresets(prev => prev.map(p => (p.id === id ? updated : p)));
    return updated;
  }

  async function handleDeletePreset(id: string) {
    if (!api) throw new Error("API unavailable");
    await api.deletePreset(id);
    setPresets(prev => prev.filter(p => p.id !== id));
  }

  async function handleStartRun(payload: CreateRunPayload) {
    if (!api) throw new Error("API unavailable");
    const run = await api.createRun(payload);
    dispatch({ type: "run", run });
    setSelectedRunId(run.id);
    setPreferences(prev => setProjectMode(prev, payload.projectId, "chat"));
    setChatTab("runs");
    return run;
  }

  async function handleCancelRun(runId: string) {
    if (!api) return;
    const updated = await api.cancelRun(runId);
    if (updated) {
      dispatch({ type: "run", run: updated });
    } else {
      void refreshRuns();
    }
  }

  async function handleMergeWorktree(worktreeId: string) {
    if (!api) {
      return { ok: false, conflicts: [], message: "API unavailable" };
    }
    return api.mergeWorktree(worktreeId);
  }

  async function handleDiscardWorktree(worktreeId: string) {
    if (!api) {
      return { ok: false, conflicts: [], message: "API unavailable" };
    }
    return api.discardWorktree(worktreeId);
  }

  async function handleAddProject(path: string) {
    if (!api) return;
    const project = await api.addProject(path);
    dispatch({ type: "project_added", project });
    setPreferences(prev => ({ ...prev, selectedProjectId: project.id }));
  }

  async function handleCreateSession(input: {
    projectId: string;
    profileId: string;
    title?: string;
  }) {
    if (!api) return;
    const session = await api.createSession(input);
    dispatch({ type: "session", session });
    setFocusedSessionId(session.id);
    setChatTab("sessions");
    if (pendingNewSessionPrefill && pendingNewSessionPrefill.projectId === session.projectId) {
      prefillNonceRef.current += 1;
      setPromptPrefill({
        sessionId: session.id,
        text: pendingNewSessionPrefill.text,
        nonce: prefillNonceRef.current,
      });
      setPendingNewSessionPrefill(null);
    }
  }

  function handleJumpToSession(sessionId: string) {
    if (!selectedProjectId) return;
    setPreferences(prev => setProjectMode(prev, selectedProjectId, "chat"));
    setChatTab("sessions");
    setFocusedSessionId(sessionId);
  }

  function handleAskAgent(promptText: string) {
    if (!selectedProjectId) return;
    setPreferences(prev => setProjectMode(prev, selectedProjectId, "chat"));
    setChatTab("sessions");
    const targetSessionId = resolveAskAgentSessionId(
      sessionVms.map(vm => ({ id: vm.session.id, status: vm.status })),
      focusedSessionId,
    );
    if (targetSessionId) {
      setFocusedSessionId(targetSessionId);
      prefillNonceRef.current += 1;
      setPromptPrefill({
        sessionId: targetSessionId,
        text: promptText,
        nonce: prefillNonceRef.current,
      });
      return;
    }

    setPendingNewSessionPrefill({ projectId: selectedProjectId, text: promptText });
    handleOpenNewSession();
  }

  async function handlePrompt(sessionId: string, text: string) {
    if (!api) return;
    await api.sendPrompt(sessionId, text);
  }

  async function handleCancel(sessionId: string) {
    if (!api) return;
    await api.cancelSession(sessionId);
  }

  async function handleSetMode(sessionId: string, modeId: string) {
    if (!api) return;
    await api.setSessionMode(sessionId, modeId);
  }

  async function handleResume(sessionId: string) {
    if (!api) return;
    const session = await api.resumeSession(sessionId);
    if (session) dispatch({ type: "session", session });
  }

  async function handleCloseSession(sessionId: string) {
    if (!api) return;
    await api.closeSession(sessionId);
  }

  async function handleResolveApproval(
    sessionId: string,
    requestId: string,
    optionId: string | null,
  ) {
    if (!api) return;
    await api.resolveApproval(sessionId, { requestId, optionId });
  }

  return (
    <div className="app-shell">
      <TopBar
        projects={workspace.projects}
        selectedProjectId={selectedProjectId}
        onSelectProject={handleSelectProject}
        onOpenAddProject={() => setAddProjectOpen(true)}
        mode={mode}
        onChangeMode={handleChangeMode}
        columns={preferences.columns}
        onChangeColumns={handleChangeColumns}
        onOpenNewSession={handleOpenNewSession}
        onOpenNewRun={handleOpenNewRun}
        onOpenProfiles={handleOpenProfiles}
        pendingApprovalCount={pendingApprovals.length}
        inboxOpen={inboxOpen}
        onToggleInbox={() => setInboxOpen(open => !open)}
        connectionStatus={connectionStatus}
        hasToken={Boolean(token)}
      />

      {inboxOpen && (
        <ApprovalInbox
          items={pendingApprovals}
          onResolve={handleResolveApproval}
          onClose={() => setInboxOpen(false)}
        />
      )}

      <main className="app-main">
        {!token ? (
          <div className="empty-workspace">
            <h2>Launch token required</h2>
            <p>Open the launch URL printed by the server.</p>
          </div>
        ) : mode === "board" && api ? (
          <BoardView
            view={getProjectBoardView(preferences, selectedProjectId)}
            onSetView={view => setPreferences(prev => setProjectBoardView(prev, selectedProjectId, view))}
            api={api}
            project={selectedProject}
            lastSeq={workspace.lastSeq}
            profiles={profiles}
            agents={agents}
            catalogLoading={catalogLoading}
            catalogError={catalogError}
            onRefreshCatalog={() => void refreshCatalog()}
            sessions={sessionVms}
            boardSignal={workspace.boardSignal}
            modalOpen={
              newSessionOpen ||
              addProjectOpen ||
              inboxOpen ||
              profilesOpen ||
              runLauncherOpen
            }
            onOpenAddProject={() => setAddProjectOpen(true)}
            onAskAgent={handleAskAgent}
            onJumpToSession={handleJumpToSession}
          />
        ) : (
          <div className="chat-workspace">
            <div className="chat-subbar" role="tablist" aria-label="Chat sections">
              <button
                type="button"
                role="tab"
                aria-selected={chatTab === "sessions"}
                className={`chat-subtab ${chatTab === "sessions" ? "is-active" : ""}`}
                onClick={() => setChatTab("sessions")}
              >
                <span>Sessions</span>
                <span className="subtab-count">{sessionVms.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chatTab === "runs"}
                className={`chat-subtab ${chatTab === "runs" ? "is-active" : ""}`}
                onClick={() => {
                  setChatTab("runs");
                  void refreshRuns();
                }}
              >
                <span>Runs</span>
                <span className={`subtab-count ${runningRunCount > 0 ? "is-running" : ""}`}>
                  {projectRuns.length}
                </span>
              </button>
            </div>

            {chatTab === "runs" ? (
              <RunsView
                runs={projectRuns}
                presets={presets}
                sessionsById={sessionsById}
                timelines={workspace.timelines}
                selectedRunId={selectedRunId}
                onSelectRun={setSelectedRunId}
                hasProject={Boolean(selectedProject)}
                loading={runsLoading}
                runsUnavailable={runsUnavailable}
                runsError={runsError}
                onRefreshRuns={() => void refreshRuns()}
                onOpenAddProject={() => setAddProjectOpen(true)}
                onOpenNewRun={handleOpenNewRun}
                onCancelRun={handleCancelRun}
                onMergeWorktree={handleMergeWorktree}
                onDiscardWorktree={handleDiscardWorktree}
                onPrompt={handlePrompt}
                onSetMode={handleSetMode}
                onCancelSession={handleCancel}
                onResumeSession={handleResume}
                onCloseSession={handleCloseSession}
                onResolveApproval={handleResolveApproval}
              />
            ) : (
              <SessionGrid
                sessions={sessionVms}
                columns={preferences.columns}
                hasProject={Boolean(selectedProject)}
                focusedSessionId={focusedSessionId}
                promptPrefill={promptPrefill}
                onFocusSession={setFocusedSessionId}
                onOpenAddProject={() => setAddProjectOpen(true)}
                onOpenNewSession={handleOpenNewSession}
                onPrompt={handlePrompt}
                onSetMode={handleSetMode}
                onCancel={handleCancel}
                onResume={handleResume}
                onClose={handleCloseSession}
                onResolveApproval={handleResolveApproval}
              />
            )}
          </div>
        )}
      </main>

      {newSessionOpen && selectedProject && (
        <NewSessionDialog
          project={selectedProject}
          profiles={profiles}
          agents={agents}
          loading={catalogLoading}
          profilesUnavailable={profilesUnavailable}
          agentsUnavailable={agentsUnavailable}
          loadError={catalogError}
          onRefresh={() => void refreshCatalog()}
          onCreate={handleCreateSession}
          onClose={() => {
            setNewSessionOpen(false);
            setPendingNewSessionPrefill(null);
          }}
        />
      )}

      {profilesOpen && (
        <ProfilesDialog
          profiles={profiles}
          agents={agents}
          loading={catalogLoading}
          profilesUnavailable={profilesUnavailable}
          agentsUnavailable={agentsUnavailable}
          loadError={catalogError}
          onRefresh={() => void refreshCatalog()}
          onCreate={handleCreateProfile}
          onUpdate={handleUpdateProfile}
          onDelete={handleDeleteProfile}
          onClose={() => setProfilesOpen(false)}
        />
      )}

      {runLauncherOpen && selectedProject && (
        <RunLauncherDialog
          project={selectedProject}
          presets={presets}
          profiles={profiles}
          agents={agents}
          loadingPresets={presetsLoading}
          presetsUnavailable={presetsUnavailable}
          presetsError={presetsError}
          onRefreshPresets={() => {
            void refreshCatalog();
            void refreshPresets();
          }}
          onCreatePreset={handleCreatePreset}
          onUpdatePreset={handleUpdatePreset}
          onDeletePreset={handleDeletePreset}
          onStartRun={handleStartRun}
          onClose={() => setRunLauncherOpen(false)}
        />
      )}

      {addProjectOpen && (
        <AddProjectDialog
          onAdd={handleAddProject}
          onClose={() => setAddProjectOpen(false)}
        />
      )}
    </div>
  );
}
