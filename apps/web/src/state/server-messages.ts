import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";

const PROMPT_ERROR_PREFIX = "Agent prompt failed";
const NO_OUTPUT_LOGIN_PREFIX = "Agent returned nothing — it may need login";

export function localizeServerMessage(
  message: string,
  locale: UiLocale = getUiLocale(),
): string {
  const trimmed = message.trim();
  if (!trimmed) return "";

  const cleaned =
    trimmed.startsWith(`${PROMPT_ERROR_PREFIX}: `) &&
    trimmed.slice(PROMPT_ERROR_PREFIX.length + 2).trim().length > 0
      ? trimmed.slice(PROMPT_ERROR_PREFIX.length + 2).trim()
      : trimmed;

  const boardStrings = getStrings(locale).board.disabledReasons;
  switch (cleaned) {
    case "Board tests are already running":
    case "Board tests are already running.":
    case "Board tests or verification are already running":
    case "Board tests or verification are already running.":
      return boardStrings.testsRunning;
    case "Board verification is already running":
    case "Board verification is already running.":
      return boardStrings.verifyRunning;
    default:
      break;
  }

  if (locale === "en") {
    return cleaned === PROMPT_ERROR_PREFIX ? getStrings("en").serverMessages.promptFailed : cleaned;
  }

  const s = getStrings(locale).serverMessages;
  if (cleaned.startsWith(`${NO_OUTPUT_LOGIN_PREFIX}\n`)) {
    return `${s.noOutputLogin}${cleaned.slice(NO_OUTPUT_LOGIN_PREFIX.length)}`;
  }

  switch (cleaned) {
    case "Select a coordinator in agent settings first":
      return s.coordinatorRequired;
    case "Session service is unavailable":
      return s.sessionServiceUnavailable;
    case "Project not found":
      return s.projectNotFound;
    case "Server is stopping":
      return s.serverStopping;
    case "Coordinator profile changed before startup":
      return s.coordinatorProfileChanged;
    case "Agent is unavailable":
      return s.agentUnavailable;
    case "Invalid model ID":
      return s.invalidModelId;
    case "Coordinator requires HTTP or stdio MCP support":
      return s.coordinatorNeedsMcp;
    case "Could not apply and verify the requested model. Check the profile and model selection.":
      return s.modelRejected;
    case "Session was closed":
      return s.sessionClosed;
    case "Agent reached its turn request limit":
      return s.turnRequestLimit;
    case NO_OUTPUT_LOGIN_PREFIX:
      return s.noOutputLogin;
    case PROMPT_ERROR_PREFIX:
      return s.promptFailed;
    case "Could not start the coordinator: the agent refused the selected model.":
      return s.refusedSelectedModel;
    case "Coordinator is busy":
    case "Coordinator is busy.":
      return s.coordinatorBusy;
    case "Worker turn interrupted by a server restart":
    case "Worker turn interrupted by a server restart.":
      return s.workerTurnInterruptedRestart;
    case "Context could not be restored.":
    case "Context could not be restored":
    case "context not restored":
      return s.contextNotRestored;
    case "Send a message to continue the interrupted worker turn":
    case "Send a message to continue the interrupted worker turn.":
      return s.sendMessageToContinue;
    case "Task worktree verified. Resume or send a message to continue":
    case "Task worktree verified. Resume or send a message to continue.":
      return s.worktreeVerifiedContinue;
    case "Task worktree or Git evidence could not be verified after restart":
    case "Task worktree or Git evidence could not be verified after restart.":
      return s.worktreeVerifyFailedRestart;
    case "The server restarted before saving a host check result. The Task is still ready. Review the candidate and run the host check again.":
      return s.hostCheckRestartedReady;
    case "Antigravity stopped when switched to Ask. Continue to start it with approvals.":
      return s.antigravitySwitchedToAsk;
    case "Antigravity quota exhausted. Choose another model in the profile.":
      return s.antigravityQuotaExhausted;
    case "Sign in with agy in a terminal, then check this profile again.":
      return s.antigravityLoginRequired;
    case "Unknown Antigravity model. Check the profile and choose an available model.":
      return s.antigravityUnknownModel;
    case "Antigravity could not start. Check the profile and agy installation.":
      return s.antigravityStartFailed;
    case "Antigravity could not complete the prompt.":
      return s.antigravityPromptFailed;
    case "Building the integration candidate":
    case "Building the integration candidate.":
      return s.buildingIntegrationCandidate;
    default:
      return cleaned;
  }
}
