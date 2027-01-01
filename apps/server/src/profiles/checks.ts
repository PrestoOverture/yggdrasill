import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { profileAuthSchema, type AgentChoice, type ProfileCheckResult } from "@ygg/protocol";
import { antigravityAccountLogin, antigravityLaunch } from "../agents/antigravity.js";
import { hasAntigravityFolder, openAntigravityFolder } from "../agents/antigravity-folders.js";
import { spawnAcp } from "../agents/acp/adapter.js";
import { validModel } from "../agents/registry.js";
import { ApiError } from "../http/errors.js";
import { confineProfileCheck, type AntigravityState } from "../m8/confinement.js";
import type { Profiles } from "./store.js";

type Launch = {
  agentId: string; command: string; args: string[]; version?: string; selectedModel?: string;
  effectiveEnv: NodeJS.ProcessEnv; env: Record<string, string>; secretValues: string[];
};

function cacheKey(profileId: string, config: Launch) {
  return createHash("sha256").update(JSON.stringify([profileId, config.agentId, config.command, config.args,
    config.version, config.selectedModel, Object.entries(config.effectiveEnv).sort()])).digest("hex");
}

export function createProfileChecks(profiles: Profiles, launch: (id: string, model?: string) => Launch,
  dataDir?: string, fixtureHome?: string, timeoutMs = 20_000, removing: (profileId: string) => boolean = () => false) {
  const cache = new Map<string, { key: string; model?: string; result: ProfileCheckResult }>();
  const pending = new Map<string, Promise<ProfileCheckResult>>();
  // Invalidation removes the join key immediately. Shutdown still owns the old probe.
  const inFlight = new Set<Promise<ProfileCheckResult>>();
  // Each check of a profile, to stop them before its folder goes.
  const runs = new Map<Promise<ProfileCheckResult>, { profileId: string; controller: AbortController }>();
  const queue: (() => void)[] = [];
  let active = 0;
  const shutdown = new AbortController();

  function invalidate(id: string) {
    cache.delete(id);
    pending.delete(id); // The old request must not publish its result after an edit.
  }
  profiles.onChange(invalidate);

  function cached(id: string) {
    const entry = cache.get(id);
    if (entry && entry.key === cacheKey(id, launch(id, entry.model))) return entry.result;
  }

  async function run(profileId: string, config: Launch, stopped: AbortSignal, verifying = false) {
    const result: ProfileCheckResult = { profileId, auth: "unknown", mcp: false, checkedAt: new Date().toISOString() };
    const signal = AbortSignal.any([shutdown.signal, stopped, AbortSignal.timeout(timeoutMs)]);
    const timeout = Promise.withResolvers<void>();
    const abort = () => timeout.resolve();
    signal.addEventListener("abort", abort, { once: true });
    if (active >= 4) {
      const slot = Promise.withResolvers<void>();
      queue.push(slot.resolve);
      await Promise.race([slot.promise, timeout.promise]);
      const index = queue.indexOf(slot.resolve);
      if (index >= 0) {
        queue.splice(index, 1);
        return { ...result, error: "Profile check timed out" };
      }
    } else active++;
    let connection: ReturnType<typeof spawnAcp> | undefined;
    let boundary: Awaited<ReturnType<typeof confineProfileCheck>> | undefined;

    async function probe() {
      if (!dataDir) throw new Error("Missing data directory");
      const profile = profiles.get(profileId);
      const account = !!profile.ownSignIn;
      let antigravity: AntigravityState | undefined;
      if (account) {
        // The folder may contain an unfinished login. Only that attempt may verify it.
        if ((!verifying && !profile.signedIn) || !await hasAntigravityFolder(dataDir, "accounts", profileId)) {
          result.auth = "unauthenticated";
          result.loginHint = antigravityAccountLogin;
          return;
        }
        const { path } = await openAntigravityFolder(dataDir, "accounts", profileId);
        antigravity = { folder: path, account };
      }
      if (signal.aborted) return;
      const isolated = await confineProfileCheck(dataDir, randomUUID(), {
        agentId: config.agentId, command: config.command, args: config.args, env: config.effectiveEnv, fixtureHome, antigravity,
      });
      if (signal.aborted) return isolated.dispose();
      boundary = isolated;
      const adapter = isolated.adapter ?? config;
      const env = { ...config.effectiveEnv, ...isolated.env };
      const args = config.agentId === "antigravity"
        ? await antigravityLaunch(adapter.args, env, antigravity?.folder ?? join(isolated.env.TMPDIR, "gemini"),
          { ownSignIn: account }) : adapter.args;
      if (signal.aborted) return;
      connection = spawnAcp({
        agentId: config.agentId, command: isolated.command, cwd: isolated.cwd,
        args: [...isolated.args, adapter.command, ...args], profileCheck: true, confined: true,
        env, secretValues: config.secretValues, signInHint: account ? antigravityAccountLogin : undefined,
      });
      await connection.initialize();
      result.mcp = connection.capabilities.mcpHttp || connection.capabilities.mcpStdio;
      const auth = profileAuthSchema.safeParse(await connection.authStatus());
      result.auth = auth.success ? auth.data : "unknown";
      // No raw stderr, account fields or arbitrary adapter diagnostics in public results.
      const values = [...Object.values(config.env), homedir(), config.effectiveEnv.HOME]
        .filter((v): v is string => !!v && v !== config.selectedModel);
      const safe = (s: string) => connection!.redact(s) === s && !values.some(v => s === v || (v.length >= 4 && s.includes(v))) &&
        !/(?:~|\/(?:Users|home)\/|[\w.+-]+@[\w.-]+\.[a-z]+|[\x00-\x1f])/i.test(s);
      if (result.auth === "unauthenticated") {
        result.loginHint = connection.authDescriptions.find(s => s.length <= 200 && safe(s)) ?? "Sign in using the agent CLI.";
        return; // Model discovery can start a session and retry login.
      }
      const model = await connection.discoverModels();
      if (model) {
        result.models = model.available.filter(({ id }) => validModel(id) && safe(id))
          .map(({ id, name }) => ({ id, ...(safe(name) && { name: name.slice(0, 200) }) }));
        if (validModel(model.currentId) && safe(model.currentId)) result.currentModel = model.currentId;
      }
    }
    const probing = probe();
    try {
      await Promise.race([probing, timeout.promise]);
      if (signal.aborted) return { ...result, auth: "unknown" as const, error: "Profile check timed out" };
      return result;
    } catch {
      return { ...result, error: "Could not complete the isolated profile check" };
    } finally {
      signal.removeEventListener("abort", abort);
      try {
        await connection?.close();
        // A timeout can fire while the boundary is still being created. Let the
        // probe finish its own disposal before the slot (and shutdown) is released.
        await probing.catch(() => {});
        await boundary?.dispose();
      } catch {
        console.warn("Could not finish isolated profile check cleanup");
      }
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  }

  return {
    invalidate, cached,
    /** A private check owned and cancelled by the login flow. Ordinary checks cannot join it. */
    async verifySignIn(profileId: string, signal: AbortSignal) {
      const config = launch(profileId);
      const key = cacheKey(profileId, config);
      for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        const result = await run(profileId, config, signal, true);
        signal.throwIfAborted();
        if (result.auth === "unauthenticated") break;
        if (result.auth === "authenticated" && !result.error) {
          // Commit and publish synchronously, only for the configuration that was checked.
          if (key !== cacheKey(profileId, launch(profileId))) break;
          invalidate(profileId);
          profiles.setSignedIn(profileId, true);
          cache.set(profileId, { key, result });
          return true;
        }
      }
      return false;
    },
    /** Ends the checks of one profile and waits for their processes. */
    async abort(profileId: string) {
      invalidate(profileId);
      const own = [...runs].filter(([, run]) => run.profileId === profileId);
      for (const [, run] of own) run.controller.abort();
      await Promise.allSettled(own.map(([request]) => request));
    },
    async stop() {
      shutdown.abort();
      await Promise.allSettled(inFlight);
    },
    list: () => [...cache.keys()].flatMap(id => cached(id) ?? []),
    check({ profileId, model }: AgentChoice) {
      if (shutdown.signal.aborted) throw new ApiError(409, "Server is stopping");
      if (model !== undefined && !validModel(model)) throw new ApiError(400, "Invalid model ID");
      if (removing(profileId)) throw new ApiError(409, "This profile is being signed out or deleted", undefined, "profile_busy");
      const current = pending.get(profileId);
      if (current) return current;
      const config = launch(profileId, model);
      const key = cacheKey(profileId, config);
      // Launched with another model than its own, an agent reports that one and not its default.
      const own = model === undefined ? config : launch(profileId);
      const ownModel = isDeepStrictEqual([config.args, config.effectiveEnv], [own.args, own.effectiveEnv]);
      const controller = new AbortController();
      const request: Promise<ProfileCheckResult> = run(profileId, config, controller.signal).then(result => {
        if (!ownModel) {
          // The default that an earlier check saw still holds.
          const known = cached(profileId)?.currentModel;
          delete result.currentModel;
          if (known) result.currentModel = known;
        }
        if (pending.get(profileId) === request) {
          cache.set(profileId, { key, model, result });
          if (result.auth === "unauthenticated") profiles.setSignedIn(profileId, false);
        }
        return result;
      }).finally(() => {
        inFlight.delete(request);
        runs.delete(request);
        if (pending.get(profileId) === request) pending.delete(profileId);
      });
      inFlight.add(request);
      runs.set(request, { profileId, controller });
      pending.set(profileId, request);
      return request;
    },
  };
}
