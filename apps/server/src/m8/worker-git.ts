import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gitFields, gitLine } from "../board/git.js";

export async function workerGitEnvironment(cwd: string, hooks: string): Promise<NodeJS.ProcessEnv> {
  await mkdir(hooks);
  await writeFile(join(hooks, "pre-push"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

  const pushUrls = await gitLine(cwd, "config", "--null", "--get-regexp", "^remote\\..*\\.pushurl$")
    .catch(error => {
      if (error.code === 1 && !error.stderr?.length) return "";
      throw new Error("Could not read Git push URL configuration");
    });
  const deadUrl = "ygg-worker-no-push::";
  const settings: [string, string][] = [
    // Git accepts an empty match, so this also covers ordinary direct URL pushes.
    [`url.${deadUrl}.pushInsteadOf`, ""],
    ["protocol.ygg-worker-no-push.allow", "never"],
    ["credential.helper", ""],
    ["core.hooksPath", hooks],
  ];
  for (const entry of gitFields(pushUrls)) {
    // Explicit push URLs ignore pushInsteadOf. Rewrite those destinations too.
    const url = entry.slice(entry.indexOf("\n") + 1);
    if (url) settings.push([`url.${deadUrl}.insteadOf`, url]);
  }
  const env: NodeJS.ProcessEnv = {
    GIT_CONFIG_PARAMETERS: "", GIT_CONFIG_COUNT: String(settings.length), GIT_TERMINAL_PROMPT: "0",
  };
  for (const [index, [key, value]] of settings.entries()) {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  }
  return env;
}
