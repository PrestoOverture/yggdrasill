import { expect, test } from "bun:test";
import { getSessionModeControl } from "./viewModels.js";

test("the permission mode control shows the current label and the agent's options", () => {
  const mode = {
    currentId: "plan",
    available: [
      { id: "default", name: "Default" },
      { id: "plan", name: "Plan", description: "Plan before making edits" },
    ],
  };
  expect(getSessionModeControl({ mode, status: "idle" })).toEqual({
    currentId: "plan",
    currentLabel: "Plan",
    options: mode.available,
    disabled: false,
  });
});

test("the permission mode control is disabled when the agent has no modes", () => {
  expect(getSessionModeControl({ status: "idle" })).toEqual({
    currentId: "",
    currentLabel: "No modes",
    options: [],
    disabled: true,
  });
});
