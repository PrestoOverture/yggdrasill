import { expect, test } from "bun:test";
import { createRedactor, createUpdateMapper } from "../src/agents/acp/updates.js";
import { touchesCheckout } from "../src/m8/checkout-warning.js";

test("approval purpose prefers the agent's redacted description or reason to a command title", () => {
  const mapper = createUpdateMapper(() => {}, createRedactor(["secret"]), true);
  const toolCallId = "a";
  mapper.update({
    sessionUpdate: "tool_call", toolCallId, title: "Inspect a change", kind: "execute",
    rawInput: { description: "Check secret in a scratch directory" },
  }, () => {});
  expect(mapper.permissionText({ toolCallId, title: "git diff" })).toEqual({
    title: "git diff", purpose: "Check •••• in a scratch directory",
  });
  expect(mapper.permissionText({ toolCallId, rawInput: { command: "ls", reason: "Locate secret" } }))
    .toEqual({ title: "ls", purpose: "Locate ••••" });
  expect(mapper.permissionText({ toolCallId: "b", title: "git diff", kind: "execute", rawInput: { command: "git diff" } }))
    .toEqual({ title: "git diff" });
  expect(mapper.permissionText({ toolCallId: "c", title: "acceptance_freeze", rawInput: { description: "Private files" } }))
    .toEqual({ title: "Private acceptance tool" });
});

test("checkout warnings require a recognizable Git write in the registered checkout or a target location", () => {
  const root = "/home/user/repo", common = root + "/.git", worker = common + "/yggdrasill/worktrees/1";
  const shell = (command: string, cwd?: string) =>
    touchesCheckout(root, common, undefined, "/home/user", "execute", [], { command, cwd });
  expect(shell("git checkout main", root)).toBeTrue();
  expect(shell('S="$TMPDIR/review"; cd ~/repo && git worktree add --detach "$S" HEAD; cd "$S" && npm test')).toBeTrue();
  expect(shell('git -C "/home/user/repo" worktree remove /tmp/review')).toBeTrue();
  expect(shell("git checkout main", worker)).toBeFalse();
  expect(shell("git checkout main")).toBeFalse();
  expect(shell("echo 'git worktree add foo'", root)).toBeFalse();
  expect(shell("git worktree list", root)).toBeFalse();
  expect(shell("cd /tmp && git checkout main", root)).toBeFalse();
  const edit = (path: string) => touchesCheckout(root, common, worker, undefined, "edit", [path]);
  expect(edit("local.txt")).toBeFalse();
  expect(edit(root + "-other/file")).toBeFalse();
  expect(edit(root + "/file")).toBeTrue();
  expect(edit(common + "/config")).toBeTrue();
});
