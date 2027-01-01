// Sign-in and sign-out of Antigravity profiles with their own account. The unmodified agy does both
// in the profile's folder. This passes the link and the code on and never stores, logs or returns them otherwise.
import { randomUUID } from "node:crypto";
import type { AnswerProfileSignInRequest, ProfileSignIn, ProfileSignInFailure } from "@ygg/protocol";
import { spawnAcp } from "../agents/acp/adapter.js";
import { antigravityLaunch } from "../agents/antigravity.js";
import { hasAntigravityFolder, openAntigravityFolder, removeAntigravityFolder } from "../agents/antigravity-folders.js";
import { ApiError } from "../http/errors.js";
import { confineProfileCheck } from "../m8/confinement.js";
import { noBrowserEnv } from "../no-browser.js";
import type { createProfileChecks } from "./checks.js";
import { signInAnswer, signInLink } from "./sign-in-link.js";
import type { Profiles } from "./store.js";

export const signInTimeoutMs = 15 * 60_000;
const linkTimeoutMs = 60_000;
const logoutTimeoutMs = 20_000;

const failures: Record<ProfileSignInFailure, string> = {
  code_rejected: "Antigravity refused the code. Start the sign-in again.",
  expired: "The sign-in expired. Start it again.",
  agent_failed: "Antigravity could not sign in. Check the agy installation and the connection, then try again.",
};

type Launch = {
  agentId: string; command: string; args: string[]; effectiveEnv: NodeJS.ProcessEnv; secretValues: string[];
};
type Flow = {
  signInId: string;
  expiresAt: string;
  state: ProfileSignIn;
  /** Aborting ends agy and everything it started. */
  abort: AbortController;
  /** Set when something else than agy ends the sign-in. */
  ended?: ProfileSignIn;
  /** The `state` of the link that agy printed. */
  linkState?: string;
  send?: (line: string) => void;
  /** The link is there, or the sign-in is over. */
  ready: ReturnType<typeof Promise.withResolvers<void>>;
  done: Promise<void>;
};
export type AccountSessions = {
  working(profileId: string): boolean;
  /** Stops the processes of the profile's idle sessions and removes their state, sign-in copies with it. */
  release(profileId: string): Promise<void>;
};

export function createAccounts({ profiles, checks, launch, sessions, dataDir, fixtureHome, timeoutMs = signInTimeoutMs }: {
  profiles: Profiles;
  checks: ReturnType<typeof createProfileChecks>;
  launch: (profileId: string) => Launch;
  sessions: AccountSessions;
  dataDir?: string;
  fixtureHome?: string;
  timeoutMs?: number;
}) {
  const flows = new Map<string, Flow>();
  const removals = new Map<string, Promise<void>>();
  let stopping = false;

  const running = (flow?: Flow): flow is Flow => !!flow && ["starting", "waiting", "verifying"].includes(flow.state.state);

  function account(profileId: string) {
    if (!profiles.get(profileId).ownSignIn) {
      throw new ApiError(409, "This profile uses the sign-in of this computer", undefined, "sign_in_unsupported");
    }
    if (!dataDir) throw new ApiError(409, "Antigravity accounts require a data directory");
    return dataDir;
  }

  function refuseBusy(profileId: string) {
    if (stopping) throw new ApiError(409, "Server is stopping");
    if (removals.has(profileId)) {
      throw new ApiError(409, "This profile is being signed out or deleted", undefined, "profile_busy");
    }
  }

  function refuseWorking(profileId: string) {
    if (sessions.working(profileId)) {
      throw new ApiError(409, "This account is in use by a working session", undefined, "profile_in_use");
    }
  }

  function end(flow: Flow, state: ProfileSignIn) {
    flow.ended ??= state;
    flow.abort.abort();
  }

  const failed = (flow: Flow, reason: ProfileSignInFailure, error = failures[reason]): ProfileSignIn =>
    ({ state: "failed", signInId: flow.signInId, reason, error });

  /** agy's own server, in the account's folder, as for a profile check. */
  async function confined(dir: string, profileId: string, id: string, config: Launch) {
    const { path } = await openAntigravityFolder(dir, "accounts", profileId);
    const boundary = await confineProfileCheck(dir, id, {
      agentId: config.agentId, command: config.command, args: config.args, env: config.effectiveEnv, fixtureHome,
      antigravity: { folder: path, account: true },
    });
    try {
      const env = { ...config.effectiveEnv, ...boundary.env, ...noBrowserEnv };
      const args = await antigravityLaunch(config.args, env, path, { ownSignIn: true });
      return { boundary, env, args };
    } catch (error) {
      await boundary.dispose();
      throw error;
    }
  }

  async function login(dir: string, profileId: string, flow: Flow, config: Launch) {
    const { boundary, env, args } = await confined(dir, profileId, flow.signInId, config);
    try {
      if (flow.abort.signal.aborted) return;
      const child = Bun.spawn([boundary.command, ...boundary.args, config.command, ...args, "--login"], {
        cwd: boundary.cwd, env, stdin: "pipe", stdout: "pipe", stderr: "pipe",
      });
      const kill = () => child.kill("SIGKILL");
      flow.abort.signal.addEventListener("abort", kill, { once: true });
      flow.send = line => {
        child.stdin.write(`${line}\n`);
        void child.stdin.end();
      };
      // Only for naming a failure. agy's output is neither kept nor shown.
      let tail = "";
      async function read(stream: ReadableStream<Uint8Array>, line: (text: string) => void) {
        const decoder = new TextDecoder();
        let pending = "";
        for await (const chunk of stream) {
          const text = decoder.decode(chunk, { stream: true });
          tail = (tail + text).slice(-4096);
          const lines = (pending + text).split("\n");
          pending = lines.pop()!.slice(-8192);
          lines.forEach(line);
        }
        line(pending);
      }
      const output = read(child.stdout, text => {
        if (flow.linkState || flow.ended) return;
        const link = signInLink(text);
        if (!link) return;
        if (link === "refused") return end(flow, failed(flow, "agent_failed"));
        flow.linkState = link.state;
        flow.state = { state: "waiting", signInId: flow.signInId, expiresAt: flow.expiresAt, url: link.url };
        flow.ready.resolve();
      });
      const errors = read(child.stderr, () => {});
      const code = await child.exited;
      flow.send = undefined;
      // Anything agy left behind could hold its output open.
      await boundary.stopSandbox();
      await Promise.allSettled([output, errors]);
      flow.abort.signal.removeEventListener("abort", kill);
      if (flow.ended) return;
      if (code !== 0 || flow.state.state !== "verifying") {
        flow.ended = failed(flow, flow.state.state === "verifying" && /invalid_grant|invalid_request/i.test(tail)
          ? "code_rejected" : "agent_failed");
      }
    } finally {
      await boundary.dispose();
    }
  }

  async function run(dir: string, profileId: string, flow: Flow, config: Launch) {
    const expiry = setTimeout(() => end(flow, failed(flow, "expired")), timeoutMs);
    const silent = setTimeout(() => { if (!flow.linkState) end(flow, failed(flow, "agent_failed")); }, linkTimeoutMs);
    try {
      // Keep --gemini-dir stable. Until verification commits signedIn, the folder belongs
      // exclusively to this attempt. A previous account may have lost its sign-in on a check.
      await checks.abort(profileId);
      await sessions.release(profileId);
      await removeAntigravityFolder(dir, "accounts", profileId);
      if (!flow.ended) await login(dir, profileId, flow, config);
      if (!flow.ended && await checks.verifySignIn(profileId, flow.abort.signal)) {
        flow.state = { state: "succeeded", signInId: flow.signInId };
      } else {
        flow.ended ??= failed(flow, "agent_failed",
          "Antigravity could not confirm the sign-in. Check the connection and sign in again.");
      }
    } catch {
      flow.ended ??= failed(flow, "agent_failed");
    } finally {
      clearTimeout(expiry);
      clearTimeout(silent);
      if (flow.ended) {
        await removeAntigravityFolder(dir, "accounts", profileId)
          .catch(() => console.warn("Could not remove an unconfirmed Antigravity sign-in"));
        flow.state = flow.ended;
      }
      flow.linkState = undefined;
      flow.ready.resolve();
    }
  }

  async function endFlow(profileId: string) {
    const flow = flows.get(profileId);
    if (!running(flow)) return;
    end(flow, { state: "idle" });
    await checks.abort(profileId);
    await flow.done;
  }

  async function logout(dir: string, profileId: string) {
    const config = launch(profileId);
    const { boundary, env, args } = await confined(dir, profileId, randomUUID(), config);
    let connection: ReturnType<typeof spawnAcp> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      connection = spawnAcp({
        agentId: config.agentId, command: boundary.command, cwd: boundary.cwd,
        args: [...boundary.args, config.command, ...args], profileCheck: true, confined: true,
        env, secretValues: config.secretValues,
      });
      const signOut = connection.initialize().then(() => connection!.logout());
      signOut.catch(() => {});
      await Promise.race([signOut, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Sign-out timed out")), logoutTimeoutMs);
      })]);
    } finally {
      clearTimeout(timer);
      await connection?.close().catch(() => {});
      await boundary.dispose();
    }
  }

  /** Signs the profile out and removes its folder, then does `after`, with nothing else starting meanwhile. */
  async function clear(profileId: string, after?: () => void) {
    const dir = account(profileId);
    refuseBusy(profileId);
    refuseWorking(profileId);
    const removal = (async () => {
      // Sessions of this profile are refused from here on.
      await Promise.resolve();
      await endFlow(profileId);
      await sessions.release(profileId);
      await checks.abort(profileId);
      // Removing the folder removes the sign-in even if agy can't be asked first.
      if (await hasAntigravityFolder(dir, "accounts", profileId)) {
        await logout(dir, profileId).catch(() => console.warn("agy could not sign out before its folder was removed"));
      }
      await removeAntigravityFolder(dir, "accounts", profileId);
      profiles.setSignedIn(profileId, false);
      flows.delete(profileId);
      checks.invalidate(profileId);
      after?.();
    })();
    removals.set(profileId, removal);
    try {
      await removal;
    } finally {
      removals.delete(profileId);
    }
  }

  return {
    /** Whether the profile is being signed out or deleted. */
    removing: (profileId: string) => removals.has(profileId),
    state(profileId: string): ProfileSignIn {
      account(profileId);
      return flows.get(profileId)?.state ?? { state: "idle" };
    },
    /** Starts a sign-in or returns the running one, once its link is there. */
    async start(profileId: string): Promise<ProfileSignIn> {
      const dir = account(profileId);
      refuseBusy(profileId);
      let flow = flows.get(profileId);
      if (!running(flow)) {
        if (profiles.get(profileId).signedIn) {
          throw new ApiError(409, "Sign out before signing in again", undefined, "already_signed_in");
        }
        refuseWorking(profileId);
        const config = launch(profileId);
        const signInId = randomUUID();
        const expiresAt = new Date(Date.now() + timeoutMs).toISOString();
        const next: Flow = {
          signInId, expiresAt, state: { state: "starting", signInId, expiresAt }, abort: new AbortController(),
          ready: Promise.withResolvers<void>(), done: Promise.resolve(),
        };
        flows.set(profileId, next);
        next.done = run(dir, profileId, next, config);
        flow = next;
      }
      await flow.ready.promise;
      return flow.state;
    },
    /** Passes the code on and answers when the sign-in has ended. */
    async answer(profileId: string, { signInId, code }: AnswerProfileSignInRequest): Promise<ProfileSignIn> {
      account(profileId);
      const flow = flows.get(profileId);
      if (!flow || flow.signInId !== signInId || flow.state.state !== "waiting" || !flow.send || flow.ended) {
        throw new ApiError(409, "This sign-in does not wait for a code", undefined, "sign_in_not_waiting");
      }
      const line = signInAnswer(flow.linkState!, code);
      if (!line) {
        throw new ApiError(400, "Paste the code from Google's page, or the address of that page", undefined, "sign_in_code_invalid");
      }
      flow.state = { state: "verifying", signInId, expiresAt: flow.expiresAt };
      flow.send(line);
      await flow.done;
      return flow.state;
    },
    async cancel(profileId: string): Promise<void> {
      account(profileId);
      const flow = flows.get(profileId);
      if (!running(flow)) return;
      end(flow, { state: "idle" });
      await flow.done;
    },
    signOut: (profileId: string) => clear(profileId),
    /** Deletes the profile with its folder. */
    remove: (profileId: string) => clear(profileId, () => profiles.delete(profileId)),
    async stop() {
      stopping = true;
      await Promise.allSettled([...[...flows.keys()].map(endFlow), ...removals.values()]);
    },
  };
}

export type Accounts = ReturnType<typeof createAccounts>;
