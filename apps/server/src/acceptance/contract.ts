import { acceptanceCheckDescription, acceptanceResultDetailLimit } from "@ygg/protocol";
import { defaultContainerPath } from "./docker.js";

/**
 * What a hidden acceptance package must do, stated for the coordinator that writes it.
 * Keep this in step with runner.ts, docker.ts and packages.ts.
 */
export const acceptancePackageContract = [
  "Package contract.",
  "Entry script: `run.sh` at the package root (required). The runner executes `sh /acceptance/run.sh`.",
  "image, setupCommands and network default to the project's acceptance settings; an image is required.",
  "Package files are mounted read-only at /acceptance ($YGG_ACCEPTANCE).",
  "The working directory is /work, a writable copy of the checkout under test without .git: the base commit during freeze checks, the Task's candidate later.",
  `Environment is cleared except YGG_ACCEPTANCE=/acceptance, YGG_OUT=/out, HOME=/tmp/home, TMPDIR=/tmp and PATH (the image's configured PATH, else ${defaultContainerPath}).`,
  "setupCommands run first with `sh -ec` in /work and may use the network unless network is \"none\". run.sh always runs with the external network off; loopback works.",
  "run.sh must write `$YGG_OUT/results.jsonl`: one JSON object per line, one line per test, unique test names:",
  `{"test":"<name>","kind":"new"|"keep","check":"behaviour"|"structure","outcome":"pass"|"fail"|"error","item":"<optional contract item>","detail":"<optional diagnostic, truncated to ${acceptanceResultDetailLimit} characters>"}.`,
  acceptanceCheckDescription,
  "outcome \"fail\" means an assertion failed; \"error\" means the test could not run. A missing, empty or malformed results.jsonl is an infrastructure error. run.sh's exit code is recorded but does not decide outcomes.",
  "Base check: freeze runs the package twice on the base commit. Every \"new\" test must fail with outcome \"fail\" (not \"error\") and every \"keep\" test must pass in both runs. At least one \"new\" test is required. Both base runs and the candidate run must agree on test names, kinds and checks.",
  "bindings map a \"new\" test name to a Board featureId and optional sampleId; \"keep\" tests cannot be bound.",
  "isolation defaults to \"in-process\". With \"separated\", setup and candidate commands run as an unprivileged user: start candidate commands from run.sh with `/usr/local/bin/ygg-candidate <command> [args...]` (HOME=/tmp/candidate).",
].join(" ");
