import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { Profile, PublicProfile } from "@ygg/protocol";
import { createApiClient } from "./api/client.js";
import { connectSocket, type ConnectionStatus } from "./api/socket.js";
import { resolveAskAgentSessionId } from "./state/board.js";
import type { AgentCatalogEntry } from "./state/catalog.js";
import {
  getProjectMode,
  loadPreferences,
  resolveSelectedProjectId,
  savePreferences,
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

  const [inboxOpen, setInboxOpen] = useState(false);
  const [newSessionOpen, setNewSessionOpen] = useState(false);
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

  useEffect(() => {
    if (!api) return;
    void refreshCatalog();
  }, [api, refreshCatalog]);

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

  function handleAskAgent(promptText: string) {
    if (!selectedProjectId) return;
    setPreferences(prev => setProjectMode(prev, selectedProjectId, "chat"));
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
            api={api}
            project={selectedProject}
            lastSeq={workspace.lastSeq}
            modalOpen={newSessionOpen || addProjectOpen || inboxOpen}
            onOpenAddProject={() => setAddProjectOpen(true)}
            onAskAgent={handleAskAgent}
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
            onCancel={handleCancel}
            onResume={handleResume}
            onClose={handleCloseSession}
            onResolveApproval={handleResolveApproval}
          />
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

      {addProjectOpen && (
        <AddProjectDialog
          onAdd={handleAddProject}
          onClose={() => setAddProjectOpen(false)}
        />
      )}
    </div>
  );
}
