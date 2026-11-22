import { describe, expect, test } from "bun:test";
import {
  clampColumns,
  defaultPreferences,
  getProjectMode,
  loadPreferences,
  resolveSelectedProjectId,
  savePreferences,
  setProjectMode,
} from "./preferences.js";

describe("UI preferences", () => {
  test("clamps column count to 1..4", () => {
    expect(clampColumns(0)).toBe(1);
    expect(clampColumns(-3)).toBe(1);
    expect(clampColumns(2)).toBe(2);
    expect(clampColumns(4)).toBe(4);
    expect(clampColumns(9)).toBe(4);
  });

  test("remembers Chat/Board mode per project and round-trips through storage", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    let prefs = setProjectMode(defaultPreferences, "proj-a", "board");
    prefs = { ...prefs, columns: 3, selectedProjectId: "proj-a" };
    savePreferences(storage, prefs);

    const loaded = loadPreferences(storage);
    expect(getProjectMode(loaded, "proj-a")).toBe("board");
    expect(getProjectMode(loaded, "proj-b")).toBe("chat");
    expect(loaded.columns).toBe(3);
    expect(loaded.selectedProjectId).toBe("proj-a");

    const noProjectBoard = setProjectMode(loaded, null, "board");
    expect(getProjectMode(noProjectBoard, null)).toBe("board");
    expect(getProjectMode(noProjectBoard, "proj-b")).toBe("chat");
  });

  test("resolves selected project id safely when project list changes", () => {
    const projects = [
      { id: "p1", name: "One", path: "/one", addedAt: "2026-11-22T00:00:00.000Z" },
      { id: "p2", name: "Two", path: "/two", addedAt: "2026-11-22T00:00:00.000Z" },
    ];
    expect(resolveSelectedProjectId(projects, "p2")).toBe("p2");
    expect(resolveSelectedProjectId(projects, "missing")).toBe("p1");
    expect(resolveSelectedProjectId([], "p1")).toBeNull();
  });
});
